from decimal import Decimal
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response
from rest_framework import status
from django.db import transaction
from django.utils import timezone
from django.db.models import Sum, Count, Q
from apps.accounts.auth import IsAdminOrOps, IsStrictAdmin, IsAuthenticatedUser
from apps.accounts.models import User, Driver, WalletTransaction
from apps.accounts.serializers import UserSerializer, DriverSerializer
from apps.bookings.models import Booking
from apps.bookings.serializers import BookingSerializer
from apps.operators.models import Operator, Route as BusRoute, Trip, Seat
from apps.payments.models import Payment, Refund, VerifiedBankTransaction
from apps.payments.verifier import get_merchant_upi_id, normalize_utr
from apps.rides.models import Ride
from apps.rides.serializers import RideSerializer
from apps.rail.models import RailBooking, Train, RailwayStation
from apps.rail.railradar import is_railradar_configured
from apps.rail.serializers import RailBookingSerializer
from apps.notifications.models import NotificationOutbox
from .models import SupportCase, AuditLog, log_audit
from .serializers import SupportCaseSerializer, AuditLogSerializer


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def admin_overview_stats_view(request):
    total_bus_bookings = Booking.objects.count()
    confirmed_bookings = Booking.objects.filter(status='confirmed').count()
    cancelled_bookings = Booking.objects.filter(status='cancelled').count()
    pending_bus = Booking.objects.filter(status='pending_payment').count()

    total_rail_bookings = RailBooking.objects.count()
    pending_rail = RailBooking.objects.filter(status__in=['rac', 'waitlisted']).count()

    total_ride_bookings = Ride.objects.count()
    active_rides = Ride.objects.filter(status__in=['requested', 'matching', 'assigned', 'driver_arriving', 'in_progress']).count()
    completed_rides = Ride.objects.filter(status='completed').count()

    total_all_bookings = total_bus_bookings + total_rail_bookings + total_ride_bookings
    pending_bookings = pending_bus + pending_rail + active_rides

    payment_captured = Payment.objects.filter(status='captured').aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
    rail_rev = RailBooking.objects.exclude(status='cancelled').aggregate(total=Sum('total_amount'))['total'] or Decimal('0.00')
    ride_rev = Ride.objects.filter(status='completed').aggregate(total=Sum('quoted_fare'))['total'] or Decimal('0.00')
    total_revenue = payment_captured + rail_rev + ride_rev
    total_refunded = Refund.objects.filter(status='processed').aggregate(total=Sum('amount'))['total'] or Decimal('0.00')

    total_drivers = Driver.objects.count()
    available_drivers = Driver.objects.filter(is_available=True).count()
    total_customers = User.objects.filter(role='customer').count()
    total_users = User.objects.count()

    open_support_cases = SupportCase.objects.filter(status__in=['open', 'in_progress']).count()
    outbox_pending = NotificationOutbox.objects.filter(status='pending').count()
    outbox_delivered = NotificationOutbox.objects.filter(status='sent').count()

    ticket_conversion_rate = round((confirmed_bookings / total_bus_bookings * 100), 1) if total_bus_bookings > 0 else 100.0

    # Popular routes across Bus & Rail
    route_stats = {}
    for b in Booking.objects.select_related('trip__route').exclude(status='cancelled'):
        r = b.trip.route
        key = f"{r.origin_city} → {r.destination_city}"
        entry = route_stats.setdefault(key, {'route': key, 'service': 'Bus', 'bookings': 0, 'revenue': 0.0})
        entry['bookings'] += 1
        entry['revenue'] += float(b.total_amount)
    for rb in RailBooking.objects.select_related('train__origin_station', 'train__destination_station').exclude(status='cancelled'):
        src = rb.from_station_code or rb.train.origin_station.code
        dst = rb.to_station_code or rb.train.destination_station.code
        key = f"{src} → {dst}"
        entry = route_stats.setdefault(key, {'route': key, 'service': 'Rail', 'bookings': 0, 'revenue': 0.0})
        entry['bookings'] += 1
        entry['revenue'] += float(rb.total_amount)
    popular_routes = sorted(route_stats.values(), key=lambda x: (x['revenue'], x['bookings']), reverse=True)[:6]

    return Response({
        'stats': {
            'total_bookings': total_bus_bookings,
            'total_bus_bookings': total_bus_bookings,
            'total_rail_bookings': total_rail_bookings,
            'total_ride_bookings': total_ride_bookings,
            'total_all_bookings': total_all_bookings,
            'pending_bookings': pending_bookings,
            'confirmed_bookings': confirmed_bookings,
            'cancelled_bookings': cancelled_bookings,
            'ticket_conversion_rate': ticket_conversion_rate,
            'total_revenue': float(total_revenue),
            'total_refunded': float(total_refunded),
            'net_revenue': float(total_revenue - total_refunded),
            'active_rides': active_rides,
            'completed_rides': completed_rides,
            'total_drivers': total_drivers,
            'available_drivers': available_drivers,
            'total_customers': total_customers,
            'total_users': total_users,
            'open_support_cases': open_support_cases,
            'notifications_delivered': outbox_delivered,
            'notifications_pending': outbox_pending,
            'popular_routes': popular_routes,
        }
    })


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def list_support_cases_view(request):
    cases = SupportCase.objects.all().order_by('-created_at')
    return Response({
        'count': cases.count(),
        'results': SupportCaseSerializer(cases, many=True).data
    })


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def create_support_case_view(request):
    data = request.data
    user = request.user

    booking = None
    if data.get('booking_reference'):
        qs = Booking.objects.filter(booking_reference=data.get('booking_reference'))
        if user.role not in ('admin', 'operations_agent'):
            qs = qs.filter(customer=user)
        booking = qs.first()
        if not booking:
            return Response({'error': 'Booking reference not found for your account.'}, status=status.HTTP_404_NOT_FOUND)

    case = SupportCase.objects.create(
        user=user,
        booking=booking,
        subject=data.get('subject', 'General Inquiry'),
        description=data.get('description', ''),
        priority=data.get('priority', 'medium'),
        status='open'
    )

    log_audit(
        actor=user,
        action='SUPPORT_CASE_OPENED',
        resource_type='SupportCase',
        resource_id=case.case_number,
        details={'subject': case.subject, 'priority': case.priority}
    )

    return Response(SupportCaseSerializer(case).data, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([IsAdminOrOps])
def resolve_support_case_view(request, case_number):
    try:
        case = SupportCase.objects.get(case_number=case_number)
    except SupportCase.DoesNotExist:
        return Response({'error': 'Support case not found'}, status=status.HTTP_404_NOT_FOUND)

    case.status = 'resolved'
    case.assigned_to = request.user
    case.resolution_notes = request.data.get('resolution_notes', 'Resolved by operations team')
    case.resolved_at = timezone.now()
    case.save()

    log_audit(
        actor=request.user,
        action='SUPPORT_CASE_RESOLVED',
        resource_type='SupportCase',
        resource_id=case.case_number,
        details={'notes': case.resolution_notes}
    )

    return Response({
        'message': 'Case resolved successfully',
        'case': SupportCaseSerializer(case).data
    })


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def list_audit_logs_view(request):
    logs = AuditLog.objects.all().order_by('-created_at')[:100]
    return Response({
        'count': logs.count(),
        'results': AuditLogSerializer(logs, many=True).data
    })


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def list_admin_rides_view(request):
    rides = Ride.objects.all().order_by('-created_at')
    return Response({
        'count': rides.count(),
        'results': RideSerializer(rides, many=True).data
    })


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def list_admin_drivers_view(request):
    drivers = Driver.objects.select_related('user', 'vehicle').all().order_by('-id')
    return Response({
        'count': drivers.count(),
        'results': DriverSerializer(drivers, many=True).data
    })


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def list_admin_users_view(request):
    users = User.objects.all().order_by('-created_at')
    return Response({
        'count': users.count(),
        'results': UserSerializer(users, many=True).data
    })


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def list_admin_rail_bookings_view(request):
    qs = RailBooking.objects.all().order_by('-created_at')
    return Response({
        'count': qs.count(),
        'results': RailBookingSerializer(qs, many=True).data
    })


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def list_admin_notifications_view(request):
    outbox = NotificationOutbox.objects.all().order_by('-created_at')[:50]
    sensitive_templates = {'admin_2fa', 'admin_2fa_alert', 'password_reset', 'irctc_id_verification'}
    is_admin = request.user.role == 'admin'
    results = []
    for n in outbox:
        is_sensitive = n.template in sensitive_templates
        if is_sensitive and not is_admin:
            continue
        body_val = '[OTP/Verification content redacted for outbox view]' if is_sensitive else n.body
        results.append({
            'id': n.id,
            'recipient': n.recipient,
            'channel': n.channel,
            'template': n.template,
            'title': n.title,
            'body': body_val,
            'status': n.status,
            'delivery_result': n.delivery_result,
            'created_at': n.created_at,
        })
    return Response({'count': len(results), 'results': results})


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def list_admin_transactions_view(request):
    """Unified platform transactions ledger (columns/rows) + analytics datasets for graphs."""
    rows = []

    # 1. Wallet Transactions (Recharges via Admin QR, Wallet Debits, Refunds)
    for wt in WalletTransaction.objects.select_related('user').all().order_by('-created_at'):
        rows.append({
            'id': f"wt_{wt.id}",
            'tx_ref': wt.reference or f"WTX-{wt.id}",
            'user_name': wt.user.get_full_name() or wt.user.username,
            'user_email': wt.user.email,
            'category': (
                'Wallet Recharge' if wt.tx_type == 'credit'
                else ('Refund Credit' if wt.tx_type == 'refund' else 'Wallet Spend')
            ),
            'tx_type': wt.tx_type,
            'payment_method': wt.payment_app or ('Admin UPI QR' if wt.tx_type == 'credit' else 'Raftaar Wallet'),
            'utr_or_ref': wt.utr_number or wt.receiver_upi or wt.reference,
            'amount': float(wt.amount),
            'status': wt.status or 'completed',
            'description': wt.description,
            'created_at': wt.created_at.isoformat(),
        })

    # 2. Razorpay / Bus Payments
    for p in Payment.objects.select_related('booking', 'booking__customer').all().order_by('-created_at'):
        cust = p.booking.customer if p.booking else None
        rows.append({
            'id': f"pay_{p.id}",
            'tx_ref': p.provider_order_id,
            'user_name': (cust.get_full_name() or cust.username) if cust else 'Passenger',
            'user_email': cust.email if cust else '',
            'category': 'Bus Booking',
            'tx_type': 'debit',
            'payment_method': p.provider.title() if p.provider else 'Razorpay',
            'utr_or_ref': p.provider_payment_id or (p.booking.booking_reference if p.booking else ''),
            'amount': float(p.amount),
            'status': p.status,
            'description': f"Bus ticket {p.booking.booking_reference}" if p.booking else 'Bus payment',
            'created_at': p.created_at.isoformat(),
        })

    # 3. Rail PNR Bookings
    for rb in RailBooking.objects.select_related('customer', 'train').all().order_by('-created_at'):
        rows.append({
            'id': f"rail_{rb.id}",
            'tx_ref': f"PNR-{rb.pnr_number}",
            'user_name': rb.customer.get_full_name() or rb.customer.username,
            'user_email': rb.customer.email,
            'category': 'Rail PNR',
            'tx_type': 'debit',
            'payment_method': (rb.payment_method or 'upi').upper(),
            'utr_or_ref': f"{rb.train.train_number} ({rb.class_code})",
            'amount': float(rb.total_amount),
            'status': rb.status,
            'description': f"Rail {rb.from_station_code or rb.train.origin_station.code}->{rb.to_station_code or rb.train.destination_station.code}",
            'created_at': rb.created_at.isoformat(),
        })

    # 4. Local / Outstation Rides
    for r in Ride.objects.select_related('customer').all().order_by('-created_at'):
        rows.append({
            'id': f"ride_{r.id}",
            'tx_ref': r.ride_reference,
            'user_name': r.customer.get_full_name() or r.customer.username,
            'user_email': r.customer.email,
            'category': 'Ride-Hailing',
            'tx_type': 'debit',
            'payment_method': (r.payment_method or 'cash').upper(),
            'utr_or_ref': r.ride_type.replace('_', ' ').title(),
            'amount': float(r.final_fare or r.quoted_fare),
            'status': r.status,
            'description': f"{r.pickup_address} -> {r.drop_address}",
            'created_at': r.created_at.isoformat(),
        })

    rows.sort(key=lambda x: x['created_at'], reverse=True)

    # Analytics for Admin Graphs
    bus_sum = float(Booking.objects.exclude(status='cancelled').aggregate(s=Sum('total_amount'))['s'] or Decimal('0.00'))
    ride_sum = float(Ride.objects.exclude(status='cancelled').aggregate(s=Sum('quoted_fare'))['s'] or Decimal('0.00'))
    rail_sum = float(RailBooking.objects.exclude(status='cancelled').aggregate(s=Sum('total_amount'))['s'] or Decimal('0.00'))
    wallet_topup_sum = float(WalletTransaction.objects.filter(tx_type='credit').aggregate(s=Sum('amount'))['s'] or Decimal('0.00'))

    service_revenue = [
        {'label': 'Bus Coaches', 'amount': round(bus_sum, 2), 'count': Booking.objects.count(), 'color': '#0f766e'},
        {'label': 'Rides & Cabs', 'amount': round(ride_sum, 2), 'count': Ride.objects.count(), 'color': '#2563eb'},
        {'label': 'Rail PNR', 'amount': round(rail_sum, 2), 'count': RailBooking.objects.count(), 'color': '#d97706'},
        {'label': 'Wallet Top-up', 'amount': round(wallet_topup_sum, 2), 'count': WalletTransaction.objects.filter(tx_type='credit').count(), 'color': '#0b0d14'},
    ]

    # Daily trend grouping across all rows (latest 7 unique dates)
    daily_map = {}
    for row in rows:
        day_key = row['created_at'][:10]
        bucket = daily_map.setdefault(day_key, {'date': day_key, 'amount': 0.0, 'count': 0})
        bucket['amount'] += row['amount']
        bucket['count'] += 1
    daily_series = sorted(daily_map.values(), key=lambda d: d['date'])[-7:]

    # Payment method mix
    pm_map = {}
    for row in rows:
        pm = row['payment_method'] or 'Other'
        b = pm_map.setdefault(pm, {'label': pm, 'amount': 0.0, 'count': 0})
        b['amount'] += row['amount']
        b['count'] += 1
    payment_mix = sorted(pm_map.values(), key=lambda p: p['amount'], reverse=True)[:6]

    def _agg_breakdown(qs, field, sum_field=None, color_map=None, label_transform=None):
        agg = {'count': Count('id')}
        if sum_field:
            agg['amount'] = Sum(sum_field)
        palette = color_map or {}
        out = []
        for entry in qs.values(field).annotate(**agg).order_by('-count'):
            raw_key = entry.get(field) or 'unknown'
            label = label_transform(raw_key) if label_transform else str(raw_key).replace('_', ' ').title()
            out.append({
                'key': str(raw_key),
                'label': label,
                'count': entry['count'],
                'amount': round(float(entry.get('amount') or 0), 2),
                'color': palette.get(str(raw_key), '#0f766e'),
            })
        return out

    bus_status_breakdown = _agg_breakdown(
        Booking.objects, 'status', 'total_amount',
        {'confirmed': '#0f766e', 'cancelled': '#dc2626', 'pending': '#d97706'}
    )
    ride_status_breakdown = _agg_breakdown(
        Ride.objects, 'status', 'quoted_fare',
        {'completed': '#0f766e', 'in_progress': '#2563eb', 'matching': '#d97706', 'cancelled': '#dc2626'}
    )
    driver_fleet_mix = _agg_breakdown(
        Driver.objects, 'vehicle__vehicle_type',
        color_map={'bike': '#0f766e', 'auto': '#2563eb', 'cab_economy': '#d97706', 'cab_premium': '#0b0d14'}
    )
    rail_class_breakdown = _agg_breakdown(
        RailBooking.objects, 'class_code', 'total_amount',
        {'3A': '#0f766e', '2A': '#2563eb', '1A': '#0b0d14', 'SL': '#d97706', 'CC': '#0891b2'}
    )
    rail_status_breakdown = _agg_breakdown(
        RailBooking.objects, 'status', 'total_amount',
        {'confirmed': '#0f766e', 'rac': '#2563eb', 'waitlisted': '#d97706', 'cancelled': '#dc2626'}
    )
    upi_ledger_breakdown = _agg_breakdown(
        VerifiedBankTransaction.objects, 'status', 'amount',
        {'unclaimed': '#2563eb', 'claimed': '#0f766e', 'rejected': '#dc2626'}
    )
    user_role_breakdown = _agg_breakdown(
        User.objects, 'role',
        color_map={'customer': '#0f766e', 'driver': '#2563eb', 'operations_agent': '#d97706', 'admin': '#0b0d14'},
        label_transform=lambda k: 'Admin / Ops' if k in ('admin', 'operations_agent') else str(k).title()
    )
    support_health = _agg_breakdown(
        SupportCase.objects, 'status',
        color_map={'resolved': '#0f766e', 'open': '#dc2626', 'in_progress': '#d97706'}
    )
    outbox_health = _agg_breakdown(
        NotificationOutbox.objects, 'channel',
        color_map={'email': '#0f766e', 'sms': '#2563eb', 'push': '#d97706'},
        label_transform=lambda k: str(k).upper()
    )

    # Monthly trend grouping & user registration series
    monthly_map = {}
    for row in rows:
        m_key = row['created_at'][:7]
        mb = monthly_map.setdefault(m_key, {'month': m_key, 'amount': 0.0, 'count': 0})
        mb['amount'] += row['amount']
        mb['count'] += 1
    monthly_series = sorted(monthly_map.values(), key=lambda m: m['month'])[-12:]

    reg_map = {}
    for u in User.objects.all().only('created_at'):
        d_key = u.created_at.strftime('%Y-%m-%d') if u.created_at else ''
        if d_key:
            rb = reg_map.setdefault(d_key, {'date': d_key, 'count': 0})
            rb['count'] += 1
    user_registrations_series = sorted(reg_map.values(), key=lambda x: x['date'])[-14:]

    return Response({
        'count': len(rows),
        'results': rows[:200],
        'analytics': {
            'service_revenue': service_revenue,
            'daily_series': daily_series,
            'monthly_series': monthly_series,
            'user_registrations_series': user_registrations_series,
            'payment_mix': payment_mix,
            'total_volume': round(sum(r['amount'] for r in rows), 2),
            'bus_status_breakdown': bus_status_breakdown,
            'ride_status_breakdown': ride_status_breakdown,
            'driver_fleet_mix': driver_fleet_mix,
            'rail_class_breakdown': rail_class_breakdown,
            'rail_status_breakdown': rail_status_breakdown,
            'upi_ledger_breakdown': upi_ledger_breakdown,
            'user_role_breakdown': user_role_breakdown,
            'support_health': support_health,
            'outbox_health': outbox_health,
        },
    })


@api_view(['GET', 'POST'])
@permission_classes([IsAdminOrOps])
def admin_upi_settlements_view(request):
    """
    Merchant UPI Settlement Database for 6202126937@mbk:
    Admin views settled incoming bank UTRs and records received payments so automated verification
    only approves genuine settled UTRs matching exact amount.
    """
    merchant_upi = get_merchant_upi_id()
    if request.method == 'POST':
        utr = normalize_utr(request.data.get('utr_number'))
        if not utr or len(utr) < 10:
            return Response({'error': 'Valid UTR / Transaction ID (>=10 chars) is required'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            amount = Decimal(str(request.data.get('amount') or '0')).quantize(Decimal('0.01'))
        except Exception:
            return Response({'error': 'Invalid settlement amount'}, status=status.HTTP_400_BAD_REQUEST)
        if amount <= 0:
            return Response({'error': 'Settlement amount must be > ₹0.00'}, status=status.HTTP_400_BAD_REQUEST)

        channel = (request.data.get('payment_channel') or 'Google Pay UPI').strip()
        payer_vpa = (request.data.get('payer_vpa') or '').strip()
        order_ref = (request.data.get('order_reference') or '').strip()
        notes = (request.data.get('notes') or 'Verified received on 6202126937@mbk').strip()

        tx, created = VerifiedBankTransaction.objects.get_or_create(
            utr_number=utr,
            defaults={
                'receiver_upi': merchant_upi,
                'payer_vpa': payer_vpa,
                'payment_channel': channel,
                'amount': amount,
                'order_reference': order_ref,
                'verification_source': 'admin_reconciliation',
                'status': 'unclaimed',
                'notes': notes,
            },
        )
        if not created:
            return Response({'error': f'UTR {utr} already exists in settlement database [{tx.status}]'}, status=status.HTTP_400_BAD_REQUEST)

        log_audit(
            actor=request.user,
            action='MERCHANT_UPI_SETTLEMENT_RECORDED',
            resource_type='VerifiedBankTransaction',
            resource_id=utr,
            details={'amount': str(amount), 'receiver_upi': merchant_upi, 'channel': channel},
        )
        return Response({
            'message': f'Settlement UTR {utr} (₹{amount}) recorded for {merchant_upi}',
            'settlement': {
                'id': tx.id,
                'utr_number': tx.utr_number,
                'receiver_upi': tx.receiver_upi,
                'payment_channel': tx.payment_channel,
                'amount': float(tx.amount),
                'status': tx.status,
                'verification_source': tx.verification_source,
                'created_at': tx.created_at.isoformat(),
            },
        }, status=status.HTTP_201_CREATED)

    qs = VerifiedBankTransaction.objects.all()[:150]
    items = [
        {
            'id': t.id,
            'utr_number': t.utr_number,
            'receiver_upi': t.receiver_upi,
            'payer_vpa': t.payer_vpa,
            'payment_channel': t.payment_channel,
            'amount': float(t.amount),
            'order_reference': t.order_reference,
            'verification_source': t.verification_source,
            'status': t.status,
            'claimed_by_email': t.claimed_by.email if t.claimed_by else '',
            'claimed_reference': t.claimed_reference,
            'claimed_at': t.claimed_at.isoformat() if t.claimed_at else None,
            'notes': t.notes,
            'created_at': t.created_at.isoformat(),
        }
        for t in qs
    ]
    return Response({
        'merchant_upi_id': merchant_upi,
        'count': len(items),
        'unclaimed_count': VerifiedBankTransaction.objects.filter(status='unclaimed').count(),
        'claimed_count': VerifiedBankTransaction.objects.filter(status='claimed').count(),
        'results': items,
    })


@api_view(['PATCH'])
@permission_classes([IsStrictAdmin])
def admin_manage_user_view(request, user_id):
    """Strict Admin-only endpoint to verify users, update account status, or unlock 3h lockouts."""
    target = User.objects.filter(id=user_id).first()
    if not target:
        return Response({'error': 'User not found.'}, status=status.HTTP_404_NOT_FOUND)

    data = request.data
    update_fields = []
    changes = {}

    if 'is_verified' in data:
        target.is_verified = bool(data.get('is_verified'))
        update_fields.append('is_verified')
        changes['is_verified'] = target.is_verified

    if 'status' in data:
        new_status = str(data.get('status') or '').strip().lower()
        if new_status not in ('active', 'suspended'):
            return Response({'error': "Status must be 'active' or 'suspended'."}, status=status.HTTP_400_BAD_REQUEST)
        if target.id == request.user.id and new_status == 'suspended':
            return Response({'error': 'You cannot suspend your own admin account.'}, status=status.HTTP_400_BAD_REQUEST)
        target.status = new_status
        if new_status == 'suspended':
            target.token_version = int(getattr(target, 'token_version', 1) or 1) + 1
            update_fields.append('token_version')
        update_fields.append('status')
        changes['status'] = new_status

    if data.get('unlock'):
        target.failed_login_attempts = 0
        target.login_locked_until = None
        update_fields.extend(['failed_login_attempts', 'login_locked_until'])
        changes['unlocked'] = True

    if update_fields:
        target.save(update_fields=list(dict.fromkeys(update_fields)))
        log_audit(
            actor=request.user,
            action='ADMIN_USER_UPDATED',
            resource_type='User',
            resource_id=str(target.id),
            details={'email': target.email, 'changes': changes},
        )

    return Response({
        'message': f"Updated account {target.email}.",
        'user': UserSerializer(target).data,
    })


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def admin_user_bookings_view(request, user_id):
    """Inspect a specific user's real Bus, Rail, Ride, and Wallet booking history."""
    target = User.objects.filter(id=user_id).first()
    if not target:
        return Response({'error': 'User not found.'}, status=status.HTTP_404_NOT_FOUND)

    bus = Booking.objects.filter(customer=target).select_related('trip__route', 'trip__operator').order_by('-created_at')[:30]
    rail = RailBooking.objects.filter(customer=target).select_related('train').order_by('-created_at')[:30]
    rides = Ride.objects.filter(customer=target).order_by('-created_at')[:30]
    return Response({
        'user': UserSerializer(target).data,
        'bus_bookings': BookingSerializer(bus, many=True).data,
        'rail_bookings': RailBookingSerializer(rail, many=True).data,
        'rides': RideSerializer(rides, many=True).data,
    })


@api_view(['POST'])
@permission_classes([IsAdminOrOps])
def admin_booking_status_view(request, kind, ref):
    """Manage cancellation/confirmation status for Bus or Rail bookings with AuditLog."""
    new_status = str(request.data.get('status') or '').strip().lower()
    if kind == 'bus':
        obj = Booking.objects.filter(booking_reference=ref).first()
        allowed = ('confirmed', 'cancelled', 'pending_payment')
    elif kind == 'rail':
        obj = RailBooking.objects.filter(pnr_number=ref).first()
        allowed = ('confirmed', 'cancelled', 'rac', 'waitlisted')
    else:
        return Response({'error': "Booking type must be 'bus' or 'rail'."}, status=status.HTTP_400_BAD_REQUEST)

    if not obj:
        return Response({'error': 'Booking not found.'}, status=status.HTTP_404_NOT_FOUND)
    if new_status not in allowed:
        return Response({'error': f"Invalid status '{new_status}'."}, status=status.HTTP_400_BAD_REQUEST)

    prev = obj.status
    obj.status = new_status
    if kind == 'rail' and new_status == 'cancelled' and not obj.cancelled_at:
        obj.cancelled_at = timezone.now()
        obj.save(update_fields=['status', 'cancelled_at'])
    else:
        obj.save(update_fields=['status'])

    log_audit(
        actor=request.user,
        action='ADMIN_BOOKING_STATUS_UPDATED',
        resource_type=f'{kind.title()}Booking',
        resource_id=ref,
        details={'previous_status': prev, 'new_status': new_status},
    )
    return Response({'message': f'{kind.title()} booking {ref} updated to {new_status}.', 'status': new_status})


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def admin_refunds_view(request):
    refunds = Refund.objects.select_related('payment', 'payment__booking').all().order_by('-created_at')[:100]
    return Response({
        'count': refunds.count(),
        'results': [
            {
                'id': r.id,
                'payment_id': r.payment_id,
                'provider_order_id': r.payment.provider_order_id,
                'provider_payment_id': r.payment.provider_payment_id or '',
                'booking_reference': r.payment.booking.booking_reference if r.payment.booking else '',
                'amount': float(r.amount),
                'reason': r.reason,
                'provider_refund_id': r.provider_refund_id or '',
                'status': r.status,
                'created_at': r.created_at.isoformat(),
                'processed_at': r.processed_at.isoformat() if r.processed_at else None,
            }
            for r in refunds
        ],
    })


@api_view(['POST'])
@permission_classes([IsStrictAdmin])
def admin_process_refund_view(request, payment_id):
    """Strict Admin-only endpoint to process a refund for a captured payment."""
    reason = (request.data.get('reason') or 'Refund issued by Administrator').strip()[:250]
    credit_wallet = bool(request.data.get('credit_wallet', True))

    with transaction.atomic():
        payment = Payment.objects.select_for_update().select_related('user', 'booking', 'booking__customer').filter(id=payment_id).first()
        if not payment:
            return Response({'error': 'Payment not found.'}, status=status.HTTP_404_NOT_FOUND)
        if payment.status != 'captured':
            return Response({'error': f"Only captured payments can be refunded (current: {payment.status})."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            amount = Decimal(str(request.data.get('amount') or payment.amount)).quantize(Decimal('0.01'))
        except Exception:
            return Response({'error': 'Invalid refund amount.'}, status=status.HTTP_400_BAD_REQUEST)
        if amount <= 0 or amount > payment.amount:
            return Response({'error': f'Refund amount must be between ₹0.01 and ₹{payment.amount}.'}, status=status.HTTP_400_BAD_REQUEST)

        import uuid
        refund = Refund.objects.create(
            payment=payment,
            amount=amount,
            reason=reason,
            provider_refund_id=f"rfnd_{uuid.uuid4().hex[:12]}",
            status='processed',
            processed_at=timezone.now(),
        )
        payment.status = 'refunded' if amount == payment.amount else 'partially_refunded'
        payment.save(update_fields=['status', 'updated_at'])

        beneficiary = payment.user or (payment.booking.customer if payment.booking else None)
        if credit_wallet and beneficiary:
            u = User.objects.select_for_update().get(id=beneficiary.id)
            u.wallet_balance = (u.wallet_balance + amount).quantize(Decimal('0.01'))
            u.save(update_fields=['wallet_balance'])
            WalletTransaction.objects.create(
                user=u,
                tx_type='refund',
                amount=amount,
                description=f"Admin Refund ({payment.provider_order_id}): {reason}",
                reference=refund.provider_refund_id,
                status='completed',
                balance_after=u.wallet_balance,
            )

        log_audit(
            actor=request.user,
            action='ADMIN_PAYMENT_REFUNDED',
            resource_type='Payment',
            resource_id=payment.provider_order_id,
            details={'refund_id': refund.provider_refund_id, 'amount': str(amount), 'reason': reason},
        )

    return Response({
        'message': f'Refund of ₹{amount} processed ({refund.provider_refund_id}).',
        'payment_status': payment.status,
    })


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def admin_rail_inventory_view(request):
    """Real database Train, Station, Availability, and RailRadar API integration status."""
    q = (request.GET.get('q') or '').strip()
    trains_qs = Train.objects.filter(is_active=True).select_related('origin_station', 'destination_station').prefetch_related('classes')
    if q:
        trains_qs = trains_qs.filter(Q(train_number__icontains=q) | Q(name__icontains=q))
    trains = list(trains_qs.order_by('train_number')[:40])

    stations_qs = RailwayStation.objects.all()
    if q:
        stations_qs = stations_qs.filter(Q(code__icontains=q) | Q(name__icontains=q) | Q(city__icontains=q))
    stations = list(stations_qs.order_by('priority', 'code')[:40])

    return Response({
        'summary': {
            'total_trains': Train.objects.filter(is_active=True).count(),
            'total_stations': RailwayStation.objects.count(),
            'rail_bookings_count': RailBooking.objects.count(),
            'railradar_configured': is_railradar_configured(),
        },
        'trains': [
            {
                'id': t.id,
                'train_number': t.train_number,
                'name': t.name,
                'train_type': t.train_type,
                'origin': f"{t.origin_station.name} ({t.origin_station.code})",
                'destination': f"{t.destination_station.name} ({t.destination_station.code})",
                'departure_time': t.departure_time,
                'arrival_time': t.arrival_time,
                'duration_hours': float(t.duration_hours),
                'classes': [
                    {'class_code': c.class_code, 'available_seats': c.available_seats, 'base_fare': float(c.base_fare)}
                    for c in t.classes.all()
                ],
            }
            for t in trains
        ],
        'stations': [
            {'code': s.code, 'name': s.name, 'city': s.city, 'state': s.state, 'zone': s.zone}
            for s in stations
        ],
    })


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def admin_bus_inventory_view(request):
    """Real database Bus Operators, Routes, Trip Schedules, and Seat Availability."""
    operators = list(Operator.objects.all().order_by('-rating'))
    routes = list(BusRoute.objects.all().order_by('origin_city')[:50])
    trips = list(Trip.objects.select_related('operator', 'route').order_by('-departure_datetime')[:40])

    return Response({
        'summary': {
            'total_operators': len(operators),
            'total_routes': BusRoute.objects.count(),
            'total_trips': Trip.objects.count(),
            'available_seats': Seat.objects.filter(status='available').count(),
            'booked_seats': Seat.objects.filter(status='booked').count(),
        },
        'operators': [
            {
                'id': op.id,
                'name': op.name,
                'code': op.code,
                'rating': float(op.rating),
                'support_phone': op.support_phone,
                'support_email': op.support_email,
                'is_active': op.is_active,
            }
            for op in operators
        ],
        'routes': [
            {
                'id': r.id,
                'origin_city': r.origin_city,
                'destination_city': r.destination_city,
                'distance_km': float(r.distance_km),
                'estimated_duration_hours': float(r.estimated_duration_hours),
            }
            for r in routes
        ],
        'trips': [
            {
                'id': tr.id,
                'trip_number': tr.trip_number,
                'operator_name': tr.operator.name,
                'route': f"{tr.route.origin_city} → {tr.route.destination_city}",
                'bus_type': tr.get_bus_type_display(),
                'bus_registration': tr.bus_registration,
                'departure_datetime': tr.departure_datetime.isoformat(),
                'base_fare': float(tr.base_fare),
                'status': tr.status,
                'available_seats': tr.available_seats_count(),
                'total_seats': tr.seats.count(),
            }
            for tr in trips
        ],
    })
