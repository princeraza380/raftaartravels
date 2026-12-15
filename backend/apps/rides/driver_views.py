from decimal import Decimal
from django.db import transaction
from django.db.models import Sum
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response
from rest_framework import status
from django.utils import timezone
from apps.accounts.auth import IsDriver, IsAuthenticatedUser
from apps.accounts.serializers import DriverSerializer
from apps.support.models import log_audit
from apps.notifications.services import queue_notification
from .models import Ride, RideLocation
from .serializers import RideSerializer


def _redact_otp(ride_list):
    data = RideSerializer(ride_list, many=True).data
    for item in data:
        item.pop('start_otp', None)
    return data


@api_view(['POST'])
@permission_classes([IsDriver])
def toggle_driver_availability_view(request):
    driver_user = request.user
    if not hasattr(driver_user, 'driver_profile'):
        return Response({'error': 'Driver profile not found'}, status=status.HTTP_404_NOT_FOUND)

    dp = driver_user.driver_profile
    is_available = request.data.get('is_available')
    if is_available is None:
        dp.is_available = not dp.is_available
    else:
        dp.is_available = bool(is_available)
    dp.save()

    return Response({
        'driver': driver_user.username,
        'is_available': dp.is_available,
        'service_region': dp.service_region
    })


@api_view(['GET'])
@permission_classes([IsDriver])
def list_driver_offers_view(request):
    """
    Returns all incoming user ride requests (status 'requested' or 'matching'),
    active trips assigned to this driver, completed trip history, and driver profile.
    """
    driver_user = request.user
    driver_profile = (
        DriverSerializer(driver_user.driver_profile).data
        if hasattr(driver_user, 'driver_profile')
        else None
    )

    pending_offers = Ride.objects.filter(status__in=['requested', 'matching']).order_by('-created_at')
    active_assigned = Ride.objects.filter(
        driver=driver_user, status__in=['assigned', 'driver_arriving', 'in_progress']
    ).order_by('-created_at')
    completed_rides = Ride.objects.filter(
        driver=driver_user, status__in=['completed', 'cancelled']
    ).order_by('-created_at')[:20]

    total_earned = (
        Ride.objects.filter(driver=driver_user, status='completed').aggregate(total=Sum('final_fare'))['total']
        or Decimal('0.00')
    )
    today = timezone.localdate()
    today_earned = (
        Ride.objects.filter(driver=driver_user, status='completed', completed_at__date=today).aggregate(
            total=Sum('final_fare')
        )['total']
        or Decimal('0.00')
    )

    return Response({
        'driver_profile': driver_profile,
        'driver_earnings': {
            'total_earned': float(total_earned),
            'today_earned': float(today_earned),
            'completed_count': Ride.objects.filter(driver=driver_user, status='completed').count(),
        },
        'pending_offers': _redact_otp(pending_offers),
        'active_assigned': _redact_otp(active_assigned),
        'completed_rides': _redact_otp(completed_rides),
    })


@api_view(['POST'])
@permission_classes([IsDriver])
def accept_ride_view(request, ride_ref):
    driver_user = request.user

    with transaction.atomic():
        updated = Ride.objects.filter(
            ride_reference=ride_ref, status__in=('requested', 'matching')
        ).update(
            driver=driver_user,
            status='assigned',
            assigned_at=timezone.now(),
        )
        if not updated:
            if not Ride.objects.filter(ride_reference=ride_ref).exists():
                return Response({'error': 'Ride not found'}, status=status.HTTP_404_NOT_FOUND)
            return Response(
                {'error': 'This ride request has already been accepted or closed.'},
                status=status.HTTP_409_CONFLICT,
            )
        ride = Ride.objects.select_related('customer', 'driver').get(ride_reference=ride_ref)

    RideLocation.objects.create(
        ride=ride,
        driver=driver_user,
        latitude=ride.pickup_lat + 0.005,
        longitude=ride.pickup_lng + 0.004,
        heading=45.0,
        speed_kmh=30.0,
    )

    queue_notification(
        recipient=ride.customer.phone or ride.customer.email or '9876543210',
        channel='push',
        template='driver_assigned',
        event_key=f"ride_{ride.ride_reference}",
        title='Driver Assigned',
        body=f"Your driver {driver_user.get_full_name() or driver_user.username} accepted your ride!",
    )

    log_audit(
        actor=driver_user,
        action='RIDE_ACCEPTED_BY_DRIVER',
        resource_type='Ride',
        resource_id=ride.ride_reference,
        details={'customer': ride.customer.username, 'fare': str(ride.quoted_fare)},
    )

    ride_data = RideSerializer(ride).data
    ride_data.pop('start_otp', None)
    return Response({
        'message': 'Ride accepted successfully',
        'ride': ride_data
    })


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def update_stage_view(request, ride_ref):
    """
    Transitions:
    assigned -> driver_arriving -> in_progress -> completed
    Allowed for the assigned driver (or admin/operations).
    """
    if request.user.role not in ('driver', 'admin', 'operations_agent'):
        return Response({'error': 'Driver or Admin access required'}, status=status.HTTP_403_FORBIDDEN)

    next_stage = request.data.get('stage')
    try:
        ride = Ride.objects.get(ride_reference=ride_ref)
    except Ride.DoesNotExist:
        return Response({'error': 'Ride not found'}, status=status.HTTP_404_NOT_FOUND)

    if request.user.role == 'driver' and ride.driver_id != request.user.id:
        return Response({'error': 'You are not assigned to this ride.'}, status=status.HTTP_403_FORBIDDEN)

    allowed_transitions = {
        'driver_arriving': ['assigned'],
        'in_progress': ['assigned', 'driver_arriving'],
        'completed': ['in_progress'],
        'cancelled': ['requested', 'matching', 'assigned', 'driver_arriving']
    }

    if next_stage not in allowed_transitions or ride.status not in allowed_transitions[next_stage]:
        return Response({'error': f'Invalid stage transition from {ride.status} to {next_stage}'}, status=status.HTTP_400_BAD_REQUEST)

    # Verify 4-digit start OTP when driver starts the trip
    if next_stage == 'in_progress' and request.user.role == 'driver' and ride.start_otp:
        submitted_otp = (request.data.get('otp') or '').strip()
        if submitted_otp != ride.start_otp:
            return Response(
                {'error': 'Invalid 4-digit start OTP. Ask the passenger for their ride PIN.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

    now = timezone.now()
    ride.status = next_stage

    if next_stage == 'in_progress':
        ride.started_at = now
    elif next_stage == 'completed':
        ride.completed_at = now
        ride.payment_status = 'paid'
        if ride.driver and hasattr(ride.driver, 'driver_profile'):
            dp = ride.driver.driver_profile
            dp.total_trips += 1
            dp.save()

    ride.save()

    log_audit(
        actor=request.user,
        action=f"RIDE_STAGE_{next_stage.upper()}",
        resource_type='Ride',
        resource_id=ride.ride_reference,
        details={'new_stage': next_stage}
    )

    ride_data = RideSerializer(ride).data
    if request.user.role == 'driver':
        ride_data.pop('start_otp', None)
    return Response({
        'message': f'Ride transitioned to {next_stage}',
        'ride': ride_data
    })


@api_view(['POST'])
@permission_classes([IsDriver])
def update_driver_location_view(request):
    driver_user = request.user
    ride_ref = request.data.get('ride_reference')
    lat = float(request.data.get('latitude', 28.6139))
    lng = float(request.data.get('longitude', 77.2090))
    heading = float(request.data.get('heading', 0.0))
    speed = float(request.data.get('speed_kmh', 30.0))

    if hasattr(driver_user, 'driver_profile'):
        dp = driver_user.driver_profile
        dp.current_lat = lat
        dp.current_lng = lng
        dp.save()

    ride = None
    if ride_ref:
        ride = Ride.objects.filter(ride_reference=ride_ref, driver=driver_user).first()
    else:
        ride = Ride.objects.filter(driver=driver_user, status__in=['assigned', 'driver_arriving', 'in_progress']).first()

    loc = None
    if ride:
        loc = RideLocation.objects.create(
            ride=ride,
            driver=driver_user,
            latitude=lat,
            longitude=lng,
            heading=heading,
            speed_kmh=speed
        )

    return Response({
        'status': 'updated',
        'latitude': lat,
        'longitude': lng,
        'recorded_at': loc.recorded_at.isoformat() if loc else timezone.now().isoformat()
    })
