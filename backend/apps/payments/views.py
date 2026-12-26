import os
import uuid
import hmac
import hashlib
from decimal import Decimal
from django.db import transaction
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework import status
from django.utils import timezone
from apps.accounts.auth import IsAuthenticatedUser, IsAdminOrOps
from apps.bookings.models import Booking
from apps.tickets.models import Ticket
from apps.tickets.services import generate_qr_code_image, generate_pdf_ticket
from apps.notifications.services import queue_notification
from apps.support.models import log_audit
from .models import Payment, PaymentEvent, Refund, VerifiedBankTransaction
from .serializers import PaymentSerializer
from .verifier import verify_external_payment_utr, PaymentVerificationError, get_merchant_upi_id, normalize_utr
from .gateway import (
    PaymentGatewayError,
    create_razorpay_order,
    get_razorpay_credentials,
    is_razorpay_configured,
    verify_razorpay_signature,
)

def confirm_booking_and_issue_ticket(booking, payment, actor=None):
    """
    In one safe, repeatable process:
    Confirm booking, consume inventory, create ticket number and QR payload,
    generate PDF ticket, and enqueue notifications.
    """
    with transaction.atomic():
        if booking.status == 'confirmed' and hasattr(booking, 'ticket'):
            return booking.ticket

        # Consume seat inventory permanently with row locks
        from apps.operators.models import Seat as _Seat
        seat_ids = list(booking.passengers.values_list('seat_id', flat=True))
        for seat in _Seat.objects.select_for_update().filter(id__in=seat_ids):
            seat.status = 'booked'
            seat.hold_session_id = None
            seat.hold_expires_at = None
            seat.version += 1
            seat.save()

        # Update booking status
        booking.status = 'confirmed'
        booking.save(update_fields=['status'])

    # Create Ticket record
    ticket, created = Ticket.objects.get_or_create(booking=booking)

    # Confirm upstream Adivaha Bus reservation when booking uses live Adivaha inventory
    if (getattr(booking.trip, 'inventory_source', '') or '').startswith('adv:'):
        try:
            from django.core.cache import cache
            from apps.operators import adivaha
            if adivaha.is_adivaha_configured():
                _, trace_id, result_index = booking.trip.inventory_source.split(':', 2)
                trip_meta = cache.get(f"adivaha_trip:{booking.trip_id}") or {}
                seat_map = cache.get(f"adivaha_seats:{booking.trip_id}") or {}
                bp_list = trip_meta.get('boarding_points') or []
                dp_list = trip_meta.get('dropping_points') or []
                bp_id = str(bp_list[0].get('CityPointIndex', '1')) if bp_list else '1'
                dp_id = str(dp_list[-1].get('CityPointIndex', '1')) if dp_list else '1'

                pax_payload = []
                for idx, bp in enumerate(booking.passengers.all()):
                    name_parts = (bp.name or 'Passenger').strip().split(' ', 1)
                    first_name = name_parts[0]
                    last_name = name_parts[1] if len(name_parts) > 1 else 'Traveler'
                    raw_seat = seat_map.get(bp.seat_label) or {
                        'SeatName': bp.seat_label,
                        'SeatFare': float(bp.seat.price),
                        'SeatIndex': idx + 1,
                        'IsUpper': bp.seat.deck == 'upper',
                    }
                    pax_payload.append({
                        'LeadPassenger': idx == 0,
                        'PassengerId': idx,
                        'Title': 'Ms' if str(bp.gender).lower() == 'female' else 'Mr',
                        'FirstName': first_name,
                        'LastName': last_name,
                        'Email': booking.customer.email or 'customer@raftaar.travel',
                        'Address': booking.boarding_stop or 'Central Terminal',
                        'Gender': 2 if str(bp.gender).lower() == 'female' else 1,
                        'Age': str(bp.age or 25),
                        'Phoneno': ''.join(c for c in (booking.customer.phone or '9876543210') if c.isdigit())[-10:] or '9876543210',
                        'Seat': raw_seat,
                    })

                req_payload = {
                    'order_id': booking.booking_reference,
                    'origin_name': trip_meta.get('origin_name') or booking.trip.route.origin_city,
                    'destination_name': trip_meta.get('destination_name') or booking.trip.route.destination_city,
                    'depart_date': trip_meta.get('depart_date') or booking.trip.departure_datetime.strftime('%Y-%m-%d'),
                    'TraceId': trace_id,
                    'ResultIndex': str(result_index),
                    'BoardingPointId': bp_id,
                    'DroppingPointId': dp_id,
                    'Passenger': pax_payload,
                }
                blk = adivaha.block_bus(req_payload)
                bk_res = adivaha.book_bus(req_payload)
                log_audit(
                    actor=actor or booking.customer,
                    action='ADIVAHA_BUS_BOOKED',
                    resource_type='Booking',
                    resource_id=booking.booking_reference,
                    details={'block': bool(blk), 'book': bool(bk_res), 'trace_id': trace_id},
                )
        except Exception:
            pass
    
    # Generate QR Code and PDF ticket
    qr_url = generate_qr_code_image(ticket.qr_token)
    ticket.qr_image_url = qr_url
    ticket.save()

    pdf_url = generate_pdf_ticket(ticket)
    ticket.pdf_file_path = pdf_url
    ticket.save()

    # Enqueue Email & SMS notifications via Outbox
    customer = booking.customer
    recipient_email = customer.email or 'customer@raftaar.travel'
    recipient_phone = customer.phone or '9876543210'

    queue_notification(
        recipient=recipient_email,
        channel='email',
        template='ticket_delivery',
        event_key=f"ticket_{ticket.ticket_number}",
        title=f"Raftaar Bus E-Ticket Confirmed: {ticket.ticket_number} ({booking.booking_reference})",
        body=(
            f"Hello {customer.get_full_name() or customer.username},\n\n"
            f"Your bus ticket has been confirmed!\n"
            f"Ticket Number: {ticket.ticket_number}\n"
            f"Booking Reference: {booking.booking_reference}\n"
            f"Operator: {booking.trip.operator.name} ({booking.trip.trip_number})\n"
            f"Route: {booking.trip.route.origin_city} -> {booking.trip.route.destination_city}\n"
            f"Boarding Point: {booking.boarding_stop or booking.trip.boarding_point}\n"
            f"Dropping Point: {booking.dropping_stop or booking.trip.dropping_point}\n"
            f"Departure: {booking.trip.departure_datetime.strftime('%d %b %Y %I:%M %p')}\n"
            f"Passengers & Seats: {booking.passenger_summary}\n"
            f"Total Paid: INR {booking.total_amount}\n"
            f"QR Verification Token: {ticket.qr_token}\n\n"
            f"Thank you for travelling with Raftaar Travel!"
        )
    )

    queue_notification(
        recipient=recipient_phone,
        channel='sms',
        template='booking_sms',
        event_key=f"sms_{ticket.ticket_number}",
        title="Raftaar Travel Alert",
        body=f"Confirmed! Raftaar Trip {booking.trip.trip_number}. Seats: {booking.passenger_summary}. Boarding pass: https://raftaar.travel/t/{ticket.ticket_number}"
    )

    log_audit(
        actor=actor or customer,
        action='TICKET_ISSUED_PAYMENT_VERIFIED',
        resource_type='Ticket',
        resource_id=ticket.ticket_number,
        details={
            'booking_ref': booking.booking_reference,
            'qr_token': ticket.qr_token[:10] + '...',
            'payment_id': payment.provider_payment_id
        }
    )

    return ticket

@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def cross_verify_utr_view(request):
    """
    Pre-flight Automated UTR Cross-Verification endpoint so frontend checkout
    can verify payment method, exact payable amount, and UTR uniqueness/format before finalizing.
    """
    data = request.data
    try:
        receipt = verify_external_payment_utr(
            payment_method=data.get('payment_method') or data.get('payment_app') or 'upi',
            payment_app=data.get('payment_app') or '',
            utr_number=data.get('utr_number') or data.get('provider_payment_id'),
            expected_amount=data.get('expected_amount') or data.get('amount'),
            paid_amount=data.get('paid_amount') or data.get('amount'),
            user=request.user,
            dry_run=True,
        )
    except PaymentVerificationError as exc:
        return Response({'verified': False, 'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    return Response(receipt)


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def verify_payment_view(request):
    """
    Step 4 of Travel booking workflow:
    Strictly cross-verifies payment method, exact payable amount, and UTR / Bank Ref
    before marking payment captured and issuing the digital ticket.
    """
    data = request.data
    provider_order_id = data.get('provider_order_id') or data.get('razorpay_order_id')
    utr_input = (
        data.get('utr_number')
        or data.get('provider_payment_id')
        or data.get('razorpay_payment_id')
        or ''
    )
    payment_method = (data.get('payment_method') or 'upi').strip()
    payment_app = (data.get('payment_app') or '').strip()
    paid_amount = data.get('paid_amount') or data.get('amount')
    provider_signature = data.get('provider_signature') or data.get('razorpay_signature')
    booking_reference = data.get('booking_reference')

    if not provider_order_id and not booking_reference:
        return Response({'error': 'provider_order_id or booking_reference required'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        payment = None
        if provider_order_id:
            payment = Payment.objects.select_for_update().select_related('booking', 'ride').filter(provider_order_id=provider_order_id).first()
        if not payment and booking_reference:
            payment = Payment.objects.select_for_update().select_related('booking', 'ride').filter(booking__booking_reference=booking_reference).first()

        if not payment:
            return Response({'error': 'Payment order not found'}, status=status.HTTP_404_NOT_FOUND)

        owner_id = payment.booking.customer_id if payment.booking else (payment.ride.customer_id if payment.ride else None)
        if request.user.role not in ('admin', 'operations_agent') and (owner_id is None or owner_id != request.user.id):
            return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)

        if not payment.booking:
            return Response({'error': 'This payment order is not associated with a bus booking.'}, status=status.HTTP_400_BAD_REQUEST)

        # Idempotent check inside lock
        if payment.status == 'captured' and payment.booking.status == 'confirmed':
            ticket = payment.booking.ticket
            recipient_email = payment.booking.customer.email or 'customer@raftaar.travel'
            return Response({
                'message': 'Payment already verified and ticket issued',
                'ticket_number': ticket.ticket_number,
                'qr_token': ticket.qr_token,
                'qr_image_url': ticket.qr_image_url,
                'pdf_file_path': ticket.pdf_file_path,
                'booking_reference': payment.booking.booking_reference,
                'email_sent': True,
                'sent_to_email': recipient_email,
            })

        # Automated UTR + Method + Amount Cross-Verification
        try:
            receipt = verify_external_payment_utr(
                payment_method=payment_method,
                payment_app=payment_app,
                utr_number=utr_input,
                expected_amount=payment.amount,
                paid_amount=paid_amount,
                user=request.user,
                claim_reference=payment.booking.booking_reference,
                dry_run=False,
            )
        except PaymentVerificationError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        payment.provider = payment_app or payment_method or payment.provider
        payment.provider_payment_id = receipt['utr_number']
        payment.provider_signature = provider_signature or receipt['verification_id']
        payment.status = 'captured'
        payment.save()

        booking = payment.booking
        ticket = confirm_booking_and_issue_ticket(booking, payment, actor=request.user)

    recipient_email = booking.customer.email or 'customer@raftaar.travel'
    return Response({
        'message': receipt['message'],
        'payment_status': payment.status,
        'verification_receipt': receipt,
        'booking_reference': booking.booking_reference,
        'ticket_number': ticket.ticket_number,
        'qr_token': ticket.qr_token,
        'qr_image_url': ticket.qr_image_url,
        'pdf_file_path': ticket.pdf_file_path,
        'booking_status': booking.status,
        'email_sent': True,
        'sent_to_email': recipient_email,
        'email_notice': f"Your ticket ({ticket.ticket_number}) has been sent to {recipient_email}",
    })

@api_view(['POST'])
@permission_classes([AllowAny])
def razorpay_webhook_view(request):
    """
    Idempotent webhook handler with strict HMAC-SHA256 X-Razorpay-Signature verification
    and automatic VerifiedBankTransaction settlement persistence.
    """
    import json
    from decimal import Decimal
    from django.conf import settings as _dj_settings

    webhook_secret = os.environ.get('RAZORPAY_WEBHOOK_SECRET', '')
    sig_header = request.headers.get('X-Razorpay-Signature') or request.headers.get('x-razorpay-signature') or ''
    raw_body = request.body or b''

    if not webhook_secret or webhook_secret == 'whsec_change_me':
        return Response(
            {'error': 'Razorpay webhook secret is not configured.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    expected_sig = hmac.new(
        webhook_secret.encode('utf-8'),
        raw_body,
        hashlib.sha256,
    ).hexdigest()
    sig_valid = bool(sig_header and hmac.compare_digest(expected_sig, sig_header))
    if not sig_valid:
        return Response(
            {'error': 'Invalid X-Razorpay-Signature webhook signature'},
            status=status.HTTP_403_FORBIDDEN,
        )

    payload = request.data if isinstance(request.data, dict) else json.loads(raw_body.decode('utf-8') or '{}')
    event_id = request.headers.get('x-razorpay-event-id') or payload.get('event_id') or str(uuid.uuid4())
    event_type = payload.get('event', 'payment.captured')

    with transaction.atomic():
        existing_event = PaymentEvent.objects.select_for_update().filter(event_id=event_id).first()
        if existing_event:
            return Response({'status': 'ignored', 'reason': 'Duplicate event ID already processed'})

        event_record = PaymentEvent.objects.create(
            event_id=event_id,
            provider='razorpay',
            event_type=event_type,
            payload=payload,
            signature_verified=True,
            processing_status='received',
        )

        if event_type == 'payment.captured':
            entity = payload.get('payload', {}).get('payment', {}).get('entity', {})
            order_id = entity.get('order_id')
            payment_id = entity.get('id')
            acquirer_utr = normalize_utr(entity.get('acquirer_data', {}).get('rrn') or entity.get('utr') or payment_id or '')
            amt_paise = entity.get('amount')
            amt_inr = None

            if acquirer_utr and amt_paise is not None:
                amt_inr = (Decimal(str(amt_paise)) / Decimal('100')).quantize(Decimal('0.01'))
                VerifiedBankTransaction.objects.get_or_create(
                    utr_number=acquirer_utr,
                    defaults={
                        'receiver_upi': get_merchant_upi_id(),
                        'payer_vpa': entity.get('vpa') or '',
                        'payment_channel': (entity.get('method') or 'Razorpay UPI').upper(),
                        'amount': amt_inr,
                        'order_reference': order_id or '',
                        'verification_source': 'razorpay_webhook',
                        'status': 'unclaimed',
                    },
                )

            if order_id and amt_inr is not None:
                payment = Payment.objects.select_for_update().filter(provider_order_id=order_id).first()
                if payment and payment.status != 'captured' and payment.amount.quantize(Decimal('0.01')) == amt_inr:
                    payment.provider_payment_id = acquirer_utr or payment_id
                    payment.provider_signature = sig_header or 'webhook_hmac_verified'
                    payment.status = 'captured'
                    payment.save()
                    _fulfill_gateway_payment(payment, payment_id or acquirer_utr, sig_header or 'webhook_hmac_verified')

        event_record.processing_status = 'processed'
        event_record.processed_at = timezone.now()
        event_record.save()

    return Response({'status': 'processed', 'event_id': event_id, 'signature_verified': True})

@api_view(['GET'])
@permission_classes([IsAuthenticatedUser])
def gateway_status_view(request):
    """Return whether Razorpay gateway keys are configured and current mode."""
    key_id, _ = get_razorpay_credentials()
    configured = is_razorpay_configured()
    mode = 'unconfigured'
    if configured:
        mode = 'live' if key_id.startswith('rzp_live_') else 'test'
    return Response({
        'razorpay_configured': configured,
        'mode': mode,
        'key_id': key_id if configured else '',
        'merchant_upi': get_merchant_upi_id(),
    })


def _fulfill_gateway_payment(payment, razorpay_payment_id, razorpay_signature, actor=None):
    """Idempotently fulfill a captured Razorpay gateway payment across all supported purposes."""
    from apps.accounts.models import User as _User, WalletTransaction as _WalletTx

    if payment.purpose == 'bus_booking' and payment.booking:
        ticket = confirm_booking_and_issue_ticket(payment.booking, payment, actor=actor)
        recipient_email = payment.booking.customer.email or 'customer@raftaar.travel'
        return {
            'purpose': 'bus_booking',
            'booking_reference': payment.booking.booking_reference,
            'ticket_number': ticket.ticket_number,
            'qr_token': ticket.qr_token,
            'qr_image_url': ticket.qr_image_url,
            'pdf_file_path': ticket.pdf_file_path,
            'booking_status': payment.booking.status,
            'email_sent': True,
            'sent_to_email': recipient_email,
            'email_notice': f"Your ticket ({ticket.ticket_number}) has been sent to {recipient_email}",
        }

    if payment.purpose == 'rail_booking' and payment.rail_booking:
        rb = payment.rail_booking
        if rb.status == 'cancelled':
            raise PaymentGatewayError('Cannot capture payment for a cancelled rail booking.')
        return {
            'purpose': 'rail_booking',
            'pnr_number': rb.pnr_number,
            'booking_status': rb.status,
        }

    if payment.purpose == 'ride' and payment.ride:
        ride = payment.ride
        if ride.payment_status != 'paid':
            ride.payment_status = 'paid'
            ride.save(update_fields=['payment_status'])
        return {
            'purpose': 'ride',
            'ride_reference': ride.ride_reference,
            'payment_status': ride.payment_status,
        }

    if payment.purpose == 'wallet_topup' and payment.user_id:
        user_obj = _User.objects.select_for_update().get(id=payment.user_id)
        if not _WalletTx.objects.filter(reference=razorpay_payment_id, user=user_obj).exists():
            user_obj.wallet_balance = (user_obj.wallet_balance + payment.amount).quantize(Decimal('0.01'))
            user_obj.save(update_fields=['wallet_balance'])
            _WalletTx.objects.create(
                user=user_obj,
                tx_type='credit',
                amount=payment.amount,
                description='Razorpay Gateway Wallet Top-up',
                reference=razorpay_payment_id,
                payment_app='Razorpay',
                utr_number=razorpay_payment_id,
                receiver_upi=get_merchant_upi_id(),
                status='completed',
                balance_after=user_obj.wallet_balance,
            )
            log_audit(
                actor=actor or user_obj,
                action='WALLET_TOPUP_RAZORPAY',
                resource_type='User',
                resource_id=str(user_obj.id),
                details={'amount': str(payment.amount), 'payment_id': razorpay_payment_id},
            )
        return {
            'purpose': 'wallet_topup',
            'wallet_balance': str(user_obj.wallet_balance),
        }

    return {'purpose': payment.purpose}


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def create_gateway_order_view(request):
    """
    Create an authoritative Razorpay Order for bus_booking, rail_booking, ride, or wallet_topup.
    For bookings/rides, the amount is always read from the server database record.
    """
    data = request.data
    purpose = (data.get('purpose') or 'bus_booking').strip()
    reference = (data.get('reference') or '').strip()

    booking = None
    rail_booking = None
    ride = None

    if purpose == 'bus_booking':
        booking = Booking.objects.filter(booking_reference=reference, customer=request.user).first()
        if not booking:
            return Response({'error': 'Bus booking not found.'}, status=status.HTTP_404_NOT_FOUND)
        if booking.status == 'confirmed':
            return Response({'error': 'This booking is already confirmed.'}, status=status.HTTP_400_BAD_REQUEST)
        amount_inr = booking.total_amount
        receipt = booking.booking_reference
    elif purpose == 'rail_booking':
        from apps.rail.models import RailBooking
        rail_booking = RailBooking.objects.filter(pnr_number=reference, customer=request.user).first()
        if not rail_booking:
            return Response({'error': 'Rail booking not found.'}, status=status.HTTP_404_NOT_FOUND)
        amount_inr = rail_booking.total_amount
        receipt = rail_booking.pnr_number
    elif purpose == 'ride':
        from apps.rides.models import Ride
        ride = Ride.objects.filter(ride_reference=reference, customer=request.user).first()
        if not ride:
            return Response({'error': 'Ride not found.'}, status=status.HTTP_404_NOT_FOUND)
        amount_inr = ride.final_fare or ride.quoted_fare
        receipt = ride.ride_reference
    elif purpose == 'wallet_topup':
        try:
            amount_inr = Decimal(str(data.get('amount') or '0')).quantize(Decimal('0.01'))
        except Exception:
            return Response({'error': 'Invalid top-up amount.'}, status=status.HTTP_400_BAD_REQUEST)
        if amount_inr < Decimal('10.00') or amount_inr > Decimal('50000.00'):
            return Response(
                {'error': 'Wallet top-up must be between ₹10.00 and ₹50,000.00.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        receipt = f"WLT-{request.user.id}-{uuid.uuid4().hex[:8].upper()}"
    else:
        return Response({'error': f"Unsupported payment purpose '{purpose}'."}, status=status.HTTP_400_BAD_REQUEST)

    try:
        order = create_razorpay_order(
            amount_inr=amount_inr,
            receipt=receipt,
            notes={'purpose': purpose, 'reference': receipt, 'user_id': str(request.user.id)},
        )
    except PaymentGatewayError as exc:
        return Response({'error': str(exc), 'code': 'gateway_unavailable'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

    Payment.objects.create(
        user=request.user,
        purpose=purpose,
        booking=booking,
        rail_booking=rail_booking,
        ride=ride,
        provider='razorpay',
        provider_order_id=order['order_id'],
        amount=amount_inr,
        currency='INR',
        status='pending',
    )

    return Response({
        **order,
        'purpose': purpose,
        'reference': receipt,
        'amount_inr': str(amount_inr),
        'name': 'Raftaar Travel',
        'description': f"Raftaar Travel ({purpose.replace('_', ' ').title()})",
        'prefill': {
            'name': request.user.get_full_name() or request.user.username,
            'email': request.user.email or '',
            'contact': request.user.phone or '',
        },
    })


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def verify_gateway_payment_view(request):
    """
    Verify Razorpay Checkout HMAC-SHA256 signature and atomically fulfill the order.
    """
    data = request.data
    order_id = (data.get('razorpay_order_id') or data.get('provider_order_id') or '').strip()
    payment_id = (data.get('razorpay_payment_id') or data.get('provider_payment_id') or '').strip()
    signature = (data.get('razorpay_signature') or data.get('provider_signature') or '').strip()

    if not order_id or not payment_id or not signature:
        return Response(
            {'error': 'razorpay_order_id, razorpay_payment_id, and razorpay_signature are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        verify_razorpay_signature(order_id=order_id, payment_id=payment_id, signature=signature)
    except PaymentGatewayError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        payment = Payment.objects.select_for_update().select_related(
            'booking', 'rail_booking', 'ride', 'user'
        ).filter(provider_order_id=order_id).first()

        if not payment:
            return Response({'error': 'Payment order not found.'}, status=status.HTTP_404_NOT_FOUND)

        owner_id = (
            payment.user_id
            or (payment.booking.customer_id if payment.booking else None)
            or (payment.rail_booking.customer_id if payment.rail_booking else None)
            or (payment.ride.customer_id if payment.ride else None)
        )
        if request.user.role not in ('admin', 'operations_agent') and owner_id != request.user.id:
            return Response({'error': 'Access denied.'}, status=status.HTTP_403_FORBIDDEN)

        if payment.status == 'captured':
            result = _fulfill_gateway_payment(payment, payment.provider_payment_id or payment_id, signature, actor=request.user)
            return Response({'message': 'Payment already verified.', 'payment_status': 'captured', **result})

        payment.provider = 'razorpay'
        payment.provider_payment_id = payment_id
        payment.provider_signature = signature
        payment.status = 'captured'
        payment.save(update_fields=['provider', 'provider_payment_id', 'provider_signature', 'status', 'updated_at'])

        try:
            result = _fulfill_gateway_payment(payment, payment_id, signature, actor=request.user)
        except PaymentGatewayError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    return Response({
        'message': 'Payment verified via Razorpay gateway.',
        'payment_status': 'captured',
        'provider_order_id': order_id,
        'provider_payment_id': payment_id,
        **result,
    })


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def list_payments_view(request):
    payments = Payment.objects.all().order_by('-created_at')
    return Response({
        'count': payments.count(),
        'results': PaymentSerializer(payments, many=True).data
    })
