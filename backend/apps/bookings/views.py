import os
import uuid
from datetime import timedelta
from decimal import Decimal
from django.conf import settings
from django.db import transaction
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework import status
from django.utils import timezone
from apps.accounts.auth import IsAuthenticatedUser
from apps.accounts.firebase_auth import (
    FirebaseAuthError,
    is_firebase_configured,
    verify_firebase_phone_id_token,
)
from apps.accounts.models import User, WalletTransaction
from apps.operators.models import Trip, Seat
from apps.payments.models import Payment, Refund
from apps.payments.views import confirm_booking_and_issue_ticket
from apps.tickets.models import Ticket
from apps.support.models import log_audit
from apps.notifications.services import queue_notification
from .models import Booking, BookingPassenger
from .serializers import BookingSerializer

BUS_PROMO_MAP = {
    'RED30': Decimal('0.30'),
    'FIRSTBUS': Decimal('0.20'),
    'RAFTAAR50': Decimal('0.25'),
}

@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def create_booking_view(request):
    """
    Step 3 of Travel ticket booking workflow:
    Supports Razorpay order creation OR instant Raftaar Wallet checkout + promo & travel insurance.
    """
    data = request.data
    trip_id = data.get('trip_id')
    passengers_data = data.get('passengers', [])
    session_id = data.get('session_id')
    payment_method = (data.get('payment_method') or 'razorpay').strip().lower()
    promo_code = (data.get('promo_code') or '').strip().upper()
    travel_insurance = bool(data.get('travel_insurance', False))

    if not trip_id or not passengers_data:
        return Response({'error': 'trip_id and passengers are required'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        trip = Trip.objects.get(id=trip_id)
    except Trip.DoesNotExist:
        return Response({'error': 'Trip not found'}, status=status.HTTP_404_NOT_FOUND)

    user = request.user
    firebase_id_token = (data.get('firebase_id_token') or '').strip()
    seat_ids = [p.get('seat_id') for p in passengers_data if p.get('seat_id')]
    if len(seat_ids) != len(passengers_data) or len(set(seat_ids)) != len(passengers_data):
        return Response({'error': 'Mismatch or duplicate selected seats'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        if session_id and Booking.objects.filter(
            customer=user,
            trip=trip,
            hold_session_id=session_id,
            status__in=['pending_payment', 'confirmed'],
        ).exists():
            return Response(
                {'error': 'A booking for this session has already been submitted.'},
                status=status.HTTP_409_CONFLICT,
            )

        if (getattr(settings, 'FIREBASE_REQUIRE_BOOKING_OTP', True) and is_firebase_configured()) or firebase_id_token:
            try:
                verified_fb = verify_firebase_phone_id_token(
                    firebase_id_token,
                    purpose='booking',
                    expected_phone=(user.phone or ''),
                    max_auth_age_seconds=getattr(settings, 'FIREBASE_BOOKING_OTP_MAX_AGE_SECONDS', 300),
                    consume_single_use=True,
                    user=user,
                )
                if not user.phone:
                    user.phone = verified_fb['phone_number']
                    user.firebase_uid = user.firebase_uid or verified_fb['uid']
                    user.phone_verified = True
                    user.phone_verified_at = timezone.now()
                    user.save(update_fields=['phone', 'firebase_uid', 'phone_verified', 'phone_verified_at'])
            except FirebaseAuthError as exc:
                return Response(
                    {'error': str(exc), 'code': 'booking_otp_required'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        seats_list = list(Seat.objects.select_for_update().filter(id__in=seat_ids, trip=trip))
        if len(seats_list) != len(passengers_data):
            return Response({'error': 'Mismatch in selected seats'}, status=status.HTTP_400_BAD_REQUEST)

        for s in seats_list:
            if s.status == 'booked' or (not s.is_currently_available() and s.hold_session_id != session_id):
                return Response(
                    {'error': f'Seat {s.seat_label} is no longer available for booking.'},
                    status=status.HTTP_409_CONFLICT,
                )

        seat_by_id = {s.id: s for s in seats_list}

        # Server-calculated amount with optional promo & ₹15/pax RedBus assurance insurance
        base_sum = sum(s.price for s in seats_list)
        discount_pct = BUS_PROMO_MAP.get(promo_code, Decimal('0.00'))
        discount_amt = min(Decimal('300.00'), (base_sum * discount_pct).quantize(Decimal('0.01')))
        discounted_base = max(Decimal('50.00'), base_sum - discount_amt)
        gst_amount = (discounted_base * Decimal('0.05')).quantize(Decimal('0.01'))
        insurance_amt = (Decimal('15.00') * len(passengers_data)) if travel_insurance else Decimal('0.00')
        total_amount = (discounted_base + gst_amount + insurance_amt).quantize(Decimal('0.01'))

        passenger_summary = ", ".join(
            f"{p.get('name', 'Passenger')} ({seat_by_id[p.get('seat_id')].seat_label})"
            for p in passengers_data
        )

        if payment_method == 'wallet':
            u = User.objects.select_for_update().get(pk=user.pk)
            if u.wallet_balance < total_amount:
                return Response(
                    {'error': f'Insufficient wallet balance (₹{u.wallet_balance}). Recharge via Admin UPI QR or pay via Razorpay.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            u.wallet_balance -= total_amount
            u.save(update_fields=['wallet_balance'])

            booking = Booking.objects.create(
                customer=u,
                trip=trip,
                status='pending_payment',
                total_amount=total_amount,
                currency='INR',
                passenger_summary=passenger_summary,
                boarding_stop=data.get('boarding_stop') or trip.boarding_point,
                dropping_stop=data.get('dropping_stop') or trip.dropping_point,
                hold_session_id=session_id,
                hold_expires_at=seats_list[0].hold_expires_at if seats_list else None,
            )
            for p in passengers_data:
                seat_obj = seat_by_id[p.get('seat_id')]
                BookingPassenger.objects.create(
                    booking=booking,
                    seat=seat_obj,
                    name=p.get('name'),
                    age=p.get('age', 25),
                    gender=p.get('gender', 'male'),
                    seat_label=seat_obj.seat_label,
                )

            order_id = f"order_WAL_{uuid.uuid4().hex[:10]}"
            payment = Payment.objects.create(
                booking=booking,
                provider='wallet',
                provider_order_id=order_id,
                provider_payment_id=f"pay_WAL_{uuid.uuid4().hex[:10]}",
                amount=total_amount,
                currency='INR',
                status='captured',
            )
            WalletTransaction.objects.create(
                user=u,
                tx_type='debit',
                amount=total_amount,
                description=f"Bus Ticket {booking.booking_reference} ({trip.route.origin_city}->{trip.route.destination_city})",
                reference=booking.booking_reference,
                payment_app='Raftaar Wallet',
                status='completed',
                balance_after=u.wallet_balance,
            )
            ticket = confirm_booking_and_issue_ticket(booking, payment, actor=u)

            recipient_email = u.email or 'customer@raftaar.travel'
            return Response({
                'booking': BookingSerializer(booking).data,
                'ticket': {
                    'ticket_number': ticket.ticket_number,
                    'qr_token': ticket.qr_token,
                    'qr_image_url': ticket.qr_image_url,
                    'pdf_file_path': ticket.pdf_file_path,
                },
                'email_sent': True,
                'sent_to_email': recipient_email,
                'email_notice': f"Your bus ticket ({ticket.ticket_number}) has been sent to {recipient_email}",
            }, status=status.HTTP_201_CREATED)

        hold_sid = session_id or f"pending-{user.id}-{uuid.uuid4().hex[:6]}"
        hold_exp = timezone.now() + timedelta(minutes=10)
        for s in seats_list:
            s.status = 'held'
            s.hold_session_id = hold_sid
            s.hold_expires_at = hold_exp
            s.save(update_fields=['status', 'hold_session_id', 'hold_expires_at'])

        booking = Booking.objects.create(
            customer=user,
            trip=trip,
            status='pending_payment',
            total_amount=total_amount,
            currency='INR',
            passenger_summary=passenger_summary,
            boarding_stop=data.get('boarding_stop') or trip.boarding_point,
            dropping_stop=data.get('dropping_stop') or trip.dropping_point,
            hold_session_id=hold_sid,
            hold_expires_at=hold_exp,
        )

        for p in passengers_data:
            seat_obj = seat_by_id[p.get('seat_id')]
            BookingPassenger.objects.create(
                booking=booking,
                seat=seat_obj,
                name=p.get('name'),
                age=p.get('age', 25),
                gender=p.get('gender', 'male'),
                seat_label=seat_obj.seat_label
            )

        # Generate server-side Razorpay order
        provider_order_id = f"order_RT_{uuid.uuid4().hex[:12]}"
        Payment.objects.create(
            booking=booking,
            provider='razorpay',
            provider_order_id=provider_order_id,
            amount=total_amount,
            currency='INR',
            status='pending'
        )

        log_audit(
            actor=user,
            action='BOOKING_CREATED_PENDING_PAYMENT',
            resource_type='Booking',
            resource_id=booking.booking_reference,
            details={'total': str(total_amount), 'seats': [s.seat_label for s in seats_list], 'order_id': provider_order_id}
        )

        return Response({
            'booking': BookingSerializer(booking).data,
            'razorpay_order': {
                'order_id': provider_order_id,
                'amount': int(total_amount * 100), # in paise for Razorpay standard format
                'currency': 'INR',
                'key_id': os.environ.get('RAZORPAY_KEY_ID', 'rzp_test_RaftaarTravel2026'),
                'customer_name': user.get_full_name() or user.username,
                'customer_email': user.email or 'customer@raftaar.travel',
                'customer_phone': user.phone or '9876543210'
            }
        }, status=status.HTTP_201_CREATED)

@api_view(['GET'])
@permission_classes([IsAuthenticatedUser])
def list_bookings_view(request):
    user = request.user
    status_filter = request.GET.get('status')
    bookings = Booking.objects.all()

    if user.role not in ('admin', 'operations_agent'):
        bookings = bookings.filter(customer=user)

    if status_filter:
        bookings = bookings.filter(status=status_filter)

    return Response({
        'count': bookings.count(),
        'results': BookingSerializer(bookings, many=True).data
    })

@api_view(['GET'])
@permission_classes([IsAuthenticatedUser])
def booking_detail_view(request, reference):
    try:
        booking = Booking.objects.get(booking_reference=reference)
    except Booking.DoesNotExist:
        try:
            booking = Booking.objects.get(id=reference)
        except (Booking.DoesNotExist, ValueError):
            return Response({'error': 'Booking not found'}, status=status.HTTP_404_NOT_FOUND)

    if request.user.role not in ('admin', 'operations_agent') and booking.customer_id != request.user.id:
        return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)

    return Response(BookingSerializer(booking).data)

@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def cancel_booking_view(request, reference):
    """
    Cancellation with policy calculation:
    > 12h: 85% refund
    > 4h: 50% refund
    < 4h: Non-refundable (0%)
    """
    with transaction.atomic():
        try:
            booking = Booking.objects.select_for_update().select_related('trip', 'customer').get(booking_reference=reference)
        except Booking.DoesNotExist:
            return Response({'error': 'Booking not found'}, status=status.HTTP_404_NOT_FOUND)

        if request.user.role not in ('admin', 'operations_agent') and booking.customer_id != request.user.id:
            return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)

        if booking.status in ['cancelled', 'refunded']:
            return Response({'error': 'Booking is already cancelled'}, status=status.HTTP_400_BAD_REQUEST)

        reason = request.data.get('reason', 'Customer requested cancellation')
        now = timezone.now()
        dep_time = booking.trip.departure_datetime
        time_diff_hours = (dep_time - now).total_seconds() / 3600.0

        refund_rate = Decimal('0.00')
        if time_diff_hours >= 12:
            refund_rate = Decimal('0.85')
        elif time_diff_hours >= 4:
            refund_rate = Decimal('0.50')

        refund_amount = (booking.total_amount * refund_rate).quantize(Decimal('0.01'))

        booking.status = 'cancelled'
        booking.cancellation_reason = reason
        booking.cancelled_at = now
        booking.refund_eligible_amount = refund_amount
        booking.save()

        seat_ids = list(booking.passengers.values_list('seat_id', flat=True))
        for seat in Seat.objects.select_for_update().filter(id__in=seat_ids):
            seat.release_hold()

        if hasattr(booking, 'ticket'):
            booking.ticket.status = 'cancelled'
            booking.ticket.save()

        payment = booking.payments.select_for_update().filter(status='captured').first()
        if payment and refund_amount > 0:
            Refund.objects.create(
                payment=payment,
                amount=refund_amount,
                reason=f"Cancellation ({int(refund_rate*100)}% policy refund): {reason}",
                provider_refund_id=f"rfnd_RT_{uuid.uuid4().hex[:10]}",
                status='processed',
                processed_at=now
            )
            payment.status = 'refunded' if refund_rate == Decimal('1.00') else 'partially_refunded'
            payment.save(update_fields=['status'])
            if payment.provider == 'wallet':
                u = User.objects.select_for_update().get(pk=booking.customer_id)
                u.wallet_balance += refund_amount
                u.save(update_fields=['wallet_balance'])
                WalletTransaction.objects.create(
                    user=u,
                    tx_type='refund',
                    amount=refund_amount,
                    description=f"Bus Cancellation Refund ({booking.booking_reference})",
                    reference=booking.booking_reference,
                    payment_app='Raftaar Wallet',
                    status='completed',
                    balance_after=u.wallet_balance,
                )

    # Queue notification
    queue_notification(
        recipient=booking.customer.email or 'customer@raftaar.travel',
        channel='email',
        template='booking_cancelled',
        event_key=f"cancel_{booking.booking_reference}",
        title=f"Booking Cancelled: {booking.booking_reference}",
        body=f"Your booking {booking.booking_reference} has been cancelled. Refund of ₹{refund_amount} initiated."
    )

    log_audit(
        actor=booking.customer,
        action='BOOKING_CANCELLED',
        resource_type='Booking',
        resource_id=booking.booking_reference,
        details={'reason': reason, 'refund_amount': str(refund_amount), 'refund_rate': str(refund_rate)}
    )

    return Response({
        'message': 'Booking cancelled successfully',
        'refund_amount': str(refund_amount),
        'booking': BookingSerializer(booking).data
    })


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def reschedule_booking_view(request, reference):
    """RedBus-style free reschedule to another scheduled coach on the same route."""
    with transaction.atomic():
        try:
            booking = Booking.objects.select_for_update().select_related('trip', 'trip__route', 'customer').get(booking_reference=reference)
        except Booking.DoesNotExist:
            return Response({'error': 'Booking not found'}, status=status.HTTP_404_NOT_FOUND)

        if request.user.role not in ('admin', 'operations_agent') and booking.customer_id != request.user.id:
            return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)

        if booking.status != 'confirmed':
            return Response({'error': 'Only confirmed bookings can be rescheduled'}, status=status.HTTP_400_BAD_REQUEST)

        new_trip_id = request.data.get('new_trip_id')
        if new_trip_id:
            new_trip = Trip.objects.filter(
                id=new_trip_id, route=booking.trip.route, status='scheduled'
            ).exclude(id=booking.trip_id).first()
            if not new_trip:
                return Response({'error': 'Alternate coach must belong to the same route'}, status=status.HTTP_404_NOT_FOUND)
        else:
            new_trip = Trip.objects.filter(route=booking.trip.route, status='scheduled').exclude(id=booking.trip_id).first()

        if not new_trip:
            return Response({'error': 'No alternate coach available on this route'}, status=status.HTTP_404_NOT_FOUND)

        if new_trip.base_fare > booking.trip.base_fare:
            return Response({'error': 'Free reschedule is only permitted to a coach with equal or lower base fare.'}, status=status.HTTP_400_BAD_REQUEST)

        old_pax = list(booking.passengers.select_for_update().all())
        needed = len(old_pax)
        avail_seats = list(Seat.objects.select_for_update().filter(
            trip=new_trip, status='available', price__lte=booking.trip.base_fare
        )[:needed])
        if len(avail_seats) < needed:
            return Response({'error': f'Alternate coach {new_trip.trip_number} has fewer than {needed} eligible seats'}, status=status.HTTP_409_CONFLICT)

        old_seat_ids = [bp.seat_id for bp in old_pax]
        for s in Seat.objects.select_for_update().filter(id__in=old_seat_ids):
            s.release_hold()

        for idx, bp in enumerate(old_pax):
            ns = avail_seats[idx]
            ns.status = 'booked'
            ns.save(update_fields=['status'])
            bp.seat = ns
            bp.seat_label = ns.seat_label
            bp.save(update_fields=['seat', 'seat_label'])

        booking.trip = new_trip
        booking.passenger_summary = ", ".join(f"{bp.name} ({bp.seat_label})" for bp in old_pax)
        booking.save(update_fields=['trip', 'passenger_summary'])

    recipient_email = booking.customer.email or 'customer@raftaar.travel'
    queue_notification(
        recipient=recipient_email,
        channel='email',
        template='booking_rescheduled',
        event_key=f"resched_{booking.booking_reference}_{new_trip.id}",
        title=f"Bus Ticket Rescheduled: {booking.booking_reference}",
        body=f"Your booking has been shifted to {new_trip.operator.name} ({new_trip.trip_number}) departing {new_trip.departure_datetime.strftime('%d %b %Y %I:%M %p')}.",
    )
    return Response({
        'message': f"Ticket rescheduled to {new_trip.trip_number} & updated mail sent to {recipient_email}",
        'sent_to_email': recipient_email,
        'booking': BookingSerializer(booking).data,
    })
