import math
import uuid
from decimal import Decimal
from django.db import transaction
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework import status
from django.utils import timezone
from apps.accounts.auth import IsAuthenticatedUser
from apps.accounts.models import User, Driver, WalletTransaction
from apps.operators.city_directory import _load_city_catalog
from apps.operators.models import Trip
from apps.operators.serializers import TripListSerializer
from apps.payments.models import Payment
from apps.payments.verifier import verify_external_payment_utr, PaymentVerificationError
from apps.support.models import SupportCase, log_audit
from apps.notifications.services import queue_notification
from .models import Ride, RideLocation, PromoCode
from .serializers import RideSerializer, RideLocationSerializer


def _resolve_coords_from_text(address, default_lat, default_lng):
    """Attempt to resolve city coordinates from offline city catalog when lat/lng aren't supplied."""
    if not address:
        return default_lat, default_lng
    _, by_name = _load_city_catalog()
    cleaned = address.strip().lower()
    if cleaned in by_name:
        return by_name[cleaned]['lat'], by_name[cleaned]['lng']
    # Check comma-separated city segment (e.g. "Connaught Place, New Delhi")
    for part in reversed([p.strip().lower() for p in address.split(',')]):
        if part in by_name:
            return by_name[part]['lat'], by_name[part]['lng']
        if part == 'new delhi' and 'delhi' in by_name:
            return by_name['delhi']['lat'], by_name['delhi']['lng']
    return default_lat, default_lng


def calculate_distance(lat1, lon1, lat2, lon2):
    # Haversine formula with 1.2x road distance factor
    R = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2)**2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2)**2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    dist = R * c * 1.2
    return round(max(dist, 2.0), 1)


def _compute_ride_estimates(travel_mode, sub_option, distance_km, duration_mins, days=1):
    estimates = []
    eff_dist = distance_km
    eff_dur = duration_mins

    if travel_mode == 'outside_city':
        is_round_trip = 'round' in (sub_option or '').lower()
        days = max(1, int(days or 1))
        billable_km = max(distance_km * (2 if is_round_trip else 1), 150.0 * days if is_round_trip else 80.0)
        eff_dist = round(billable_km, 1)
        rates = {
            'cab_economy': {'per_km': 13, 'driver_allowance': 300, 'name': 'Outstation Hatchback / Sedan', 'eta': 12},
            'cab_premium': {'per_km': 16, 'driver_allowance': 350, 'name': 'Executive Sedan (Dzire / City)', 'eta': 15},
            'suv_outstation': {'per_km': 21, 'driver_allowance': 450, 'name': 'SUV / Innova Crysta (6+1)', 'eta': 18},
            'tempo_traveller': {'per_km': 29, 'driver_allowance': 650, 'name': 'Tempo Traveller (12 Seater)', 'eta': 30},
        }
        for r_type, rate in rates.items():
            raw_fare = billable_km * rate['per_km'] + (rate['driver_allowance'] * days)
            fare = Decimal(str(round(raw_fare))).quantize(Decimal('1.00'))
            estimates.append({
                'ride_type': r_type,
                'name': rate['name'],
                'fare': fare,
                'currency': 'INR',
                'distance_km': eff_dist,
                'duration_mins': eff_dur,
                'eta_pickup_mins': rate['eta'],
                'note': f"{'Round trip' if is_round_trip else 'One-way'} · includes driver allowance",
            })

    elif travel_mode == 'hourly_rental':
        pkg_map = {
            '2 hrs / 20 km': (2, 20),
            '4 hrs / 40 km': (4, 40),
            '8 hrs / 80 km': (8, 80),
            '12 hrs / 120 km': (12, 120),
        }
        hrs, pkg_km = pkg_map.get(sub_option, (4, 40))
        eff_dist = float(pkg_km)
        eff_dur = hrs * 60
        rates = {
            'cab_economy': {'hourly': 260, 'name': 'Compact Sedan Rental', 'eta': 6},
            'cab_premium': {'hourly': 340, 'name': 'Premium Sedan Rental', 'eta': 8},
            'suv_outstation': {'hourly': 460, 'name': 'SUV Multi-Stop Rental', 'eta': 12},
        }
        for r_type, rate in rates.items():
            fare = Decimal(str(hrs * rate['hourly'])).quantize(Decimal('1.00'))
            estimates.append({
                'ride_type': r_type,
                'name': rate['name'],
                'fare': fare,
                'currency': 'INR',
                'distance_km': eff_dist,
                'duration_mins': eff_dur,
                'eta_pickup_mins': rate['eta'],
                'note': f"{hrs} hrs · {pkg_km} km included",
            })

    elif travel_mode == 'airport_transfer':
        rates = {
            'cab_economy': {'base': 160, 'per_km': 17, 'min': 299, 'name': 'Airport Sedan (2 bags)', 'eta': 5},
            'cab_premium': {'base': 220, 'per_km': 23, 'min': 449, 'name': 'Executive Sedan (3 bags)', 'eta': 7},
            'suv_outstation': {'base': 300, 'per_km': 28, 'min': 649, 'name': 'Airport SUV (5 bags)', 'eta': 9},
        }
        for r_type, rate in rates.items():
            fare = Decimal(str(max(rate['min'], rate['base'] + distance_km * rate['per_km']))).quantize(Decimal('1.00'))
            estimates.append({
                'ride_type': r_type,
                'name': rate['name'],
                'fare': fare,
                'currency': 'INR',
                'distance_km': eff_dist,
                'duration_mins': eff_dur,
                'eta_pickup_mins': rate['eta'],
                'note': 'Includes terminal pickup fee & luggage assistance',
            })

    elif travel_mode == 'tour_package':
        pkg_mult = 1.6 if 'full' in (sub_option or '').lower() or 'day' in (sub_option or '').lower() else 1.0
        eff_dist = round(80.0 * pkg_mult, 1)
        eff_dur = int(240 * pkg_mult)
        rates = {
            'cab_economy': {'base': 1499, 'name': 'Private Tour Sedan (Up to 4 pax)', 'eta': 10},
            'cab_premium': {'base': 2199, 'name': 'Executive Tour Sedan', 'eta': 12},
            'suv_outstation': {'base': 2999, 'name': 'Tour SUV / Innova (Up to 6 pax)', 'eta': 15},
            'tempo_traveller': {'base': 4999, 'name': 'Group Tempo Traveller (12 pax)', 'eta': 25},
        }
        for r_type, rate in rates.items():
            fare = Decimal(str(round(rate['base'] * pkg_mult))).quantize(Decimal('1.00'))
            estimates.append({
                'ride_type': r_type,
                'name': rate['name'],
                'fare': fare,
                'currency': 'INR',
                'distance_km': eff_dist,
                'duration_mins': eff_dur,
                'eta_pickup_mins': rate['eta'],
                'note': sub_option or 'Guided sightseeing itinerary',
            })

    else:
        rates = {
            'bike': {'base': 25, 'per_km': 9, 'min': 35, 'name': 'Bike (Quick solo)', 'eta': 3},
            'auto': {'base': 40, 'per_km': 13, 'min': 50, 'name': 'Auto rickshaw', 'eta': 4},
            'cab_economy': {'base': 60, 'per_km': 16, 'min': 90, 'name': 'Cab economy AC', 'eta': 5},
            'cab_premium': {'base': 90, 'per_km': 22, 'min': 140, 'name': 'Cab premium sedan', 'eta': 7},
        }
        for r_type, rate in rates.items():
            fare = Decimal(str(max(rate['min'], rate['base'] + distance_km * rate['per_km']))).quantize(Decimal('1.00'))
            estimates.append({
                'ride_type': r_type,
                'name': rate['name'],
                'fare': fare,
                'currency': 'INR',
                'distance_km': eff_dist,
                'duration_mins': eff_dur,
                'eta_pickup_mins': rate['eta'],
                'note': 'Point-to-point city ride',
            })

    return estimates, eff_dist, eff_dur


def _can_access_ride(user, ride):
    if user.role in ('admin', 'operations_agent'):
        return True
    if user.role == 'customer':
        return ride.customer_id == user.id
    if user.role == 'driver':
        return ride.driver_id == user.id
    return False


@api_view(['POST'])
@permission_classes([AllowAny])
def estimate_fare_view(request):
    data = request.data
    travel_mode = data.get('travel_mode', 'inside_city')
    sub_option = data.get('trip_sub_option', '')
    pickup_address = data.get('pickup_address', 'Connaught Place, New Delhi')
    drop_address = data.get('drop_address', 'DLF Cyber City, Gurugram')

    # Resolve coordinates from input or offline city catalog
    def_p_lat, def_p_lng = _resolve_coords_from_text(pickup_address, 28.6315, 77.2167)
    def_d_lat, def_d_lng = _resolve_coords_from_text(drop_address, 28.4900, 77.0880)

    pickup_lat = float(data.get('pickup_lat') if data.get('pickup_lat') is not None else def_p_lat)
    pickup_lng = float(data.get('pickup_lng') if data.get('pickup_lng') is not None else def_p_lng)
    drop_lat = float(data.get('drop_lat') if data.get('drop_lat') is not None else def_d_lat)
    drop_lng = float(data.get('drop_lng') if data.get('drop_lng') is not None else def_d_lng)

    distance_km = calculate_distance(pickup_lat, pickup_lng, drop_lat, drop_lng)
    duration_mins = int(distance_km * 1.8 + 10) if travel_mode == 'outside_city' else int(distance_km * 2.2 + 6)
    days = max(1, int(data.get('days', 1))) if travel_mode == 'outside_city' else 1
    estimates, distance_km, duration_mins = _compute_ride_estimates(travel_mode, sub_option, distance_km, duration_mins, days=days)

    # Find matching scheduled Express Coaches when outside_city
    matching_coaches = []
    if travel_mode == 'outside_city':
        p_city = pickup_address.split(',')[-1].strip()
        d_city = drop_address.split(',')[-1].strip()
        trips_qs = Trip.objects.filter(status='scheduled')
        if p_city:
            filtered = trips_qs.filter(route__origin_city__icontains=p_city)
            if d_city:
                filtered = filtered.filter(route__destination_city__icontains=d_city)
            if filtered.exists():
                trips_qs = filtered
        matching_coaches = TripListSerializer(trips_qs.order_by('departure_datetime')[:4], many=True).data

    return Response({
        'travel_mode': travel_mode,
        'trip_sub_option': sub_option,
        'pickup_address': pickup_address,
        'drop_address': drop_address,
        'distance_km': distance_km,
        'duration_mins': duration_mins,
        'estimates': estimates,
        'matching_coaches': matching_coaches,
    })

@api_view(['GET'])
@permission_classes([AllowAny])
def list_promos_view(request):
    promos = PromoCode.objects.filter(is_active=True).order_by('code')
    return Response({
        'results': [
            {
                'code': p.code,
                'description': p.description,
                'discount_percent': p.discount_percent,
                'max_discount': float(p.max_discount),
                'min_fare': float(p.min_fare),
                'applicable_mode': p.applicable_mode,
            }
            for p in promos
        ]
    })


@api_view(['POST'])
@permission_classes([AllowAny])
def validate_promo_view(request):
    code = (request.data.get('code') or '').strip().upper()
    fare = Decimal(str(request.data.get('fare', '0')))
    travel_mode = (request.data.get('travel_mode') or '').strip()

    promo = PromoCode.objects.filter(code__iexact=code, is_active=True).first()
    if not promo:
        return Response({'error': 'Invalid or expired promo code'}, status=status.HTTP_404_NOT_FOUND)

    if promo.applicable_mode and travel_mode and promo.applicable_mode != travel_mode:
        return Response(
            {'error': f'Promo {promo.code} applies only to {promo.applicable_mode.replace("_", " ")} trips'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if fare < promo.min_fare:
        return Response(
            {'error': f'Minimum fare of ₹{promo.min_fare} required for {promo.code}'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    raw_discount = (fare * Decimal(promo.discount_percent) / Decimal('100')).quantize(Decimal('0.01'))
    discount = min(raw_discount, promo.max_discount)
    final_fare = max(Decimal('0.00'), fare - discount)

    return Response({
        'valid': True,
        'code': promo.code,
        'description': promo.description,
        'discount_amount': float(discount),
        'final_fare': float(final_fare),
    })


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def request_ride_view(request):
    data = request.data
    travel_mode = data.get('travel_mode', 'inside_city')
    trip_sub_option = data.get('trip_sub_option', '')
    passengers_count = int(data.get('passengers_count', 1))
    ride_type = data.get('ride_type', 'cab_economy')
    pickup_address = data.get('pickup_address', 'Connaught Place, New Delhi')
    drop_address = data.get('drop_address', 'DLF Cyber City, Gurugram')
    waypoints = data.get('waypoints') or []
    payment_method = (data.get('payment_method') or 'upi').lower()
    promo_code_str = (data.get('promo_code') or '').strip().upper()

    def_p_lat, def_p_lng = _resolve_coords_from_text(pickup_address, 28.6315, 77.2167)
    def_d_lat, def_d_lng = _resolve_coords_from_text(drop_address, 28.4900, 77.0880)

    pickup_lat = float(data.get('pickup_lat') if data.get('pickup_lat') is not None else def_p_lat)
    pickup_lng = float(data.get('pickup_lng') if data.get('pickup_lng') is not None else def_p_lng)
    drop_lat = float(data.get('drop_lat') if data.get('drop_lat') is not None else def_d_lat)
    drop_lng = float(data.get('drop_lng') if data.get('drop_lng') is not None else def_d_lng)
    distance_km = calculate_distance(pickup_lat, pickup_lng, drop_lat, drop_lng)
    duration_mins = int(distance_km * 1.8 + 10) if travel_mode == 'outside_city' else int(distance_km * 2.2 + 6)
    days = max(1, int(data.get('days', 1))) if travel_mode == 'outside_city' else 1

    # Always compute authoritative quoted_fare on the server (never trust client-supplied quoted_fare)
    estimates, eff_dist, eff_dur = _compute_ride_estimates(travel_mode, trip_sub_option, distance_km, duration_mins, days=days)
    matched = next((e for e in estimates if e['ride_type'] == ride_type), None)
    if not matched:
        return Response({'error': f'Unsupported ride_type {ride_type} for {travel_mode}'}, status=status.HTTP_400_BAD_REQUEST)

    customer = request.user
    quoted_fare = Decimal(str(matched['fare']))
    distance_km = min(999.99, float(eff_dist))
    duration_mins = int(eff_dur)
    # Add ₹30 per intermediate waypoint stop
    if waypoints:
        quoted_fare += Decimal('30.00') * len(waypoints)

    discount_amount = Decimal('0.00')
    applied_code = ''
    if promo_code_str:
        promo = PromoCode.objects.filter(code__iexact=promo_code_str, is_active=True).first()
        if promo and quoted_fare >= promo.min_fare and (not promo.applicable_mode or promo.applicable_mode == travel_mode):
            raw_disc = (quoted_fare * Decimal(promo.discount_percent) / Decimal('100')).quantize(Decimal('0.01'))
            discount_amount = min(raw_disc, promo.max_discount)
            applied_code = promo.code

    final_fare = max(Decimal('1.00'), quoted_fare - discount_amount)
    payment_status = 'pending'

    with transaction.atomic():
        verification_receipt = None
        if payment_method == 'wallet':
            u = User.objects.select_for_update().get(pk=customer.pk)
            if u.wallet_balance < final_fare:
                return Response(
                    {'error': f'Insufficient wallet balance (₹{u.wallet_balance}). Need ₹{final_fare}. Top up wallet or pay via UPI/Cash.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            u.wallet_balance -= final_fare
            u.save(update_fields=['wallet_balance'])
            payment_status = 'paid'
        elif payment_method != 'cash':
            try:
                verification_receipt = verify_external_payment_utr(
                    payment_method=payment_method,
                    payment_app=data.get('payment_app') or '',
                    utr_number=data.get('utr_number') or data.get('transaction_ref'),
                    expected_amount=final_fare,
                    paid_amount=data.get('paid_amount'),
                    user=customer,
                    claim_reference=f"RIDE-{pickup_address[:16]}",
                    dry_run=False,
                )
            except PaymentVerificationError as exc:
                return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
            payment_status = 'paid'

        ride = Ride.objects.create(
            customer=customer,
            travel_mode=travel_mode,
            trip_sub_option=trip_sub_option,
            passengers_count=passengers_count,
            ride_type=ride_type,
            pickup_address=pickup_address,
            pickup_lat=pickup_lat,
            pickup_lng=pickup_lng,
            drop_address=drop_address,
            drop_lat=drop_lat,
            drop_lng=drop_lng,
            waypoints=waypoints,
            distance_km=Decimal(str(round(distance_km, 2))),
            estimated_duration_mins=duration_mins,
            quoted_fare=quoted_fare,
            promo_code=applied_code,
            discount_amount=discount_amount,
            final_fare=final_fare,
            currency='INR',
            payment_method=payment_method,
            payment_status=payment_status,
            status='matching'
        )

        if payment_method == 'wallet':
            WalletTransaction.objects.create(
                user=u,
                tx_type='debit',
                amount=final_fare,
                description=f"Ride {ride.ride_reference} ({pickup_address} -> {drop_address})",
                reference=ride.ride_reference,
                payment_app='Raftaar Wallet',
                status='completed',
                balance_after=u.wallet_balance,
            )
        elif verification_receipt:
            Payment.objects.create(
                ride=ride,
                provider=verification_receipt['payment_channel'],
                provider_order_id=f"order_RIDE_{ride.ride_reference}",
                provider_payment_id=verification_receipt['utr_number'],
                provider_signature=verification_receipt['verification_id'],
                amount=final_fare,
                currency='INR',
                status='captured',
            )

    # Optional explicit auto_assign only if caller asks for it
    auto_assign = data.get('auto_assign', False)
    if auto_assign:
        driver_user = User.objects.filter(role='driver', driver_profile__is_available=True).first()
        if not driver_user:
            driver_user = User.objects.filter(role='driver').first()

        if driver_user:
            ride.driver = driver_user
            ride.status = 'assigned'
            ride.assigned_at = timezone.now()
            ride.save()

            RideLocation.objects.create(
                ride=ride,
                driver=driver_user,
                latitude=pickup_lat + 0.005,
                longitude=pickup_lng + 0.004,
                heading=45.0,
                speed_kmh=30.0
            )

            queue_notification(
                recipient=customer.phone or '9876543210',
                channel='push',
                template='driver_assigned',
                event_key=f"ride_{ride.ride_reference}",
                title="Driver Assigned",
                body=f"Your driver {driver_user.get_full_name() or driver_user.username} is arriving in 4 mins."
            )

    log_audit(
        actor=customer,
        action='RIDE_REQUESTED',
        resource_type='Ride',
        resource_id=ride.ride_reference,
        details={'pickup': pickup_address, 'drop': drop_address, 'fare': str(quoted_fare)}
    )

    return Response(RideSerializer(ride).data, status=status.HTTP_201_CREATED)

@api_view(['GET'])
@permission_classes([IsAuthenticatedUser])
def get_ride_detail_view(request, ride_ref):
    try:
        ride = Ride.objects.get(ride_reference=ride_ref)
    except Ride.DoesNotExist:
        try:
            ride = Ride.objects.get(id=ride_ref)
        except (Ride.DoesNotExist, ValueError):
            return Response({'error': 'Ride not found'}, status=status.HTTP_404_NOT_FOUND)

    user = request.user
    if not _can_access_ride(user, ride):
        return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)

    data = RideSerializer(ride).data
    if user.role == 'driver':
        data.pop('start_otp', None)
    return Response(data)

@api_view(['GET'])
@permission_classes([IsAuthenticatedUser])
def list_rides_view(request):
    user = request.user
    rides = Ride.objects.all()

    if user.role == 'customer':
        rides = rides.filter(customer=user)
    elif user.role == 'driver':
        rides = rides.filter(driver=user)

    return Response({
        'count': rides.count(),
        'results': RideSerializer(rides, many=True).data
    })

@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def cancel_ride_view(request, ride_ref):
    with transaction.atomic():
        try:
            ride = Ride.objects.select_for_update().get(ride_reference=ride_ref)
        except Ride.DoesNotExist:
            return Response({'error': 'Ride not found'}, status=status.HTTP_404_NOT_FOUND)

        if not _can_access_ride(request.user, ride):
            return Response({'error': 'You are not authorized to cancel this ride'}, status=status.HTTP_403_FORBIDDEN)

        if request.user.role == 'driver' and ride.status in ['in_progress', 'completed', 'cancelled']:
            return Response({'error': 'Drivers cannot cancel a ride that is already in progress or closed'}, status=status.HTTP_400_BAD_REQUEST)

        if ride.status in ['completed', 'cancelled']:
            return Response({'error': 'Ride is already closed'}, status=status.HTTP_400_BAD_REQUEST)

        ride.status = 'cancelled'
        ride.cancellation_reason = request.data.get('reason', 'Customer requested cancellation')
        ride.cancelled_by = request.user.role
        ride.save()

        # Refund wallet if paid via wallet
        if ride.payment_method == 'wallet' and ride.payment_status == 'paid' and ride.final_fare:
            u = User.objects.select_for_update().get(pk=ride.customer_id)
            u.wallet_balance += ride.final_fare
            u.save(update_fields=['wallet_balance'])
            WalletTransaction.objects.create(
                user=u,
                tx_type='refund',
                amount=ride.final_fare,
                description=f"Refund for cancelled ride {ride.ride_reference}",
                reference=ride.ride_reference,
                balance_after=u.wallet_balance,
            )

    res_data = RideSerializer(ride).data
    if request.user.role == 'driver':
        res_data.pop('start_otp', None)
    return Response({
        'message': 'Ride cancelled successfully',
        'ride': res_data
    })


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def trigger_sos_view(request, ride_ref):
    try:
        ride = Ride.objects.get(ride_reference=ride_ref)
    except Ride.DoesNotExist:
        return Response({'error': 'Ride not found'}, status=status.HTTP_404_NOT_FOUND)

    if not _can_access_ride(request.user, ride):
        return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)

    ride.sos_triggered = True
    ride.save(update_fields=['sos_triggered'])

    notes = request.data.get('notes', 'Customer pressed emergency SOS during active trip')
    case = SupportCase.objects.create(
        user=request.user,
        ride=ride,
        subject=f"URGENT SOS ALERT: Ride {ride.ride_reference}",
        description=f"{notes}. Route: {ride.pickup_address} -> {ride.drop_address}. Driver: {ride.driver.username if ride.driver else 'Unassigned'}",
        priority='urgent',
        status='open',
    )

    log_audit(
        actor=request.user,
        action='SOS_EMERGENCY_TRIGGERED',
        resource_type='Ride',
        resource_id=ride.ride_reference,
        details={'case_number': case.case_number, 'notes': notes},
    )

    queue_notification(
        recipient='safety-desk@raftaar.travel',
        channel='sms',
        template='sos_alert',
        event_key=f"sos_{ride.ride_reference}",
        title=f"SOS Alert {ride.ride_reference}",
        body=f"Emergency case {case.case_number} raised for ride {ride.ride_reference}.",
    )

    sos_ride_data = RideSerializer(ride).data
    if request.user.role == 'driver':
        sos_ride_data.pop('start_otp', None)
    return Response({
        'message': 'Emergency SOS alert sent to Raftaar Safety Desk',
        'case_number': case.case_number,
        'ride': sos_ride_data,
    })


@api_view(['GET'])
@permission_classes([AllowAny])
def track_shared_ride_view(request, share_token):
    ride = Ride.objects.filter(share_token=share_token).first()
    if not ride:
        return Response({'error': 'Shared ride link not found or expired'}, status=status.HTTP_404_NOT_FOUND)

    ser = RideSerializer(ride).data
    return Response({
        'ride_reference': ser['ride_reference'],
        'travel_mode_display': ser['travel_mode_display'],
        'ride_type_display': ser['ride_type_display'],
        'pickup_address': ser['pickup_address'],
        'drop_address': ser['drop_address'],
        'status': ser['status'],
        'status_display': ser['status_display'],
        'driver_name': ride.driver.first_name if ride.driver else None,
        'driver_vehicle': ser['driver_vehicle'],
        'latest_location': ser['latest_location'],
        'sos_triggered': ser['sos_triggered'],
    })

@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def rate_ride_view(request, ride_ref):
    try:
        ride = Ride.objects.get(ride_reference=ride_ref)
    except Ride.DoesNotExist:
        return Response({'error': 'Ride not found'}, status=status.HTTP_404_NOT_FOUND)

    if request.user.role not in ('admin', 'operations_agent') and ride.customer_id != request.user.id:
        return Response({'error': 'You can only rate your own ride'}, status=status.HTTP_403_FORBIDDEN)

    if ride.status != 'completed':
        return Response({'error': 'Only completed rides can be rated'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        rating = int(request.data.get('rating', 5))
    except (TypeError, ValueError):
        return Response({'error': 'Rating must be an integer between 1 and 5'}, status=status.HTTP_400_BAD_REQUEST)
    if rating < 1 or rating > 5:
        return Response({'error': 'Rating must be between 1 and 5'}, status=status.HTTP_400_BAD_REQUEST)
    feedback = str(request.data.get('feedback', '') or '')[:500]

    ride.rating = rating
    ride.feedback = feedback
    ride.save()

    # Recalculate driver average rating
    if ride.driver and hasattr(ride.driver, 'driver_profile'):
        dp = ride.driver.driver_profile
        all_ratings = Ride.objects.filter(driver=ride.driver, rating__isnull=False).values_list('rating', flat=True)
        if all_ratings:
            dp.rating_summary = round(Decimal(sum(all_ratings) / len(all_ratings)), 2)
            dp.save()

    return Response({
        'message': 'Thank you for your rating!',
        'ride': RideSerializer(ride).data
    })
