from decimal import Decimal
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response
from rest_framework import status
from django.utils import timezone
from django.db.models import Sum, Count
from apps.accounts.auth import IsAdminOrOps, IsAuthenticatedUser
from apps.accounts.models import User, Driver, WalletTransaction
from apps.accounts.serializers import UserSerializer, DriverSerializer
from apps.bookings.models import Booking
from apps.payments.models import Payment, Refund, VerifiedBankTransaction
from apps.payments.verifier import get_merchant_upi_id, normalize_utr
from apps.rides.models import Ride
from apps.rides.serializers import RideSerializer
from apps.rail.models import RailBooking
from apps.rail.serializers import RailBookingSerializer
from apps.notifications.models import NotificationOutbox
from .models import SupportCase, AuditLog, log_audit
from .serializers import SupportCaseSerializer, AuditLogSerializer


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def admin_overview_stats_view(request):
    total_bookings = Booking.objects.count()
    confirmed_bookings = Booking.objects.filter(status='confirmed').count()
    cancelled_bookings = Booking.objects.filter(status='cancelled').count()

    total_revenue = Payment.objects.filter(status='captured').aggregate(total=Sum('amount'))['total'] or Decimal('0.00')
    total_refunded = Refund.objects.filter(status='processed').aggregate(total=Sum('amount'))['total'] or Decimal('0.00')

    active_rides = Ride.objects.filter(status__in=['requested', 'matching', 'assigned', 'driver_arriving', 'in_progress']).count()
    completed_rides = Ride.objects.filter(status='completed').count()
    total_rail_bookings = RailBooking.objects.count()

    total_drivers = Driver.objects.count()
    available_drivers = Driver.objects.filter(is_available=True).count()
    total_users = User.objects.filter(role='customer').count()

    open_support_cases = SupportCase.objects.filter(status__in=['open', 'in_progress']).count()
    outbox_pending = NotificationOutbox.objects.filter(status='pending').count()
    outbox_delivered = NotificationOutbox.objects.filter(status='sent').count()

    ticket_conversion_rate = round((confirmed_bookings / total_bookings * 100), 1) if total_bookings > 0 else 100.0

    return Response({
        'stats': {
            'total_bookings': total_bookings,
            'confirmed_bookings': confirmed_bookings,
            'cancelled_bookings': cancelled_bookings,
            'ticket_conversion_rate': ticket_conversion_rate,
            'total_revenue': float(total_revenue),
            'total_refunded': float(total_refunded),
            'net_revenue': float(total_revenue - total_refunded),
            'active_rides': active_rides,
            'completed_rides': completed_rides,
            'total_rail_bookings': total_rail_bookings,
            'total_drivers': total_drivers,
            'available_drivers': available_drivers,
            'total_customers': total_users,
            'open_support_cases': open_support_cases,
            'notifications_delivered': outbox_delivered,
            'notifications_pending': outbox_pending,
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

    return Response({
        'count': len(rows),
        'results': rows[:200],
        'analytics': {
            'service_revenue': service_revenue,
            'daily_series': daily_series,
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
