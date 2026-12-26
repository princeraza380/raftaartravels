import hashlib
import secrets
from decimal import Decimal
from datetime import datetime, timedelta
from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.db.models import Q
from django.http import FileResponse, Http404
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework import status

from apps.accounts.auth import IsAuthenticatedUser
from apps.accounts.firebase_auth import (
    FirebaseAuthError,
    is_firebase_configured,
    verify_firebase_phone_id_token,
)
from apps.accounts.models import User, WalletTransaction
from apps.notifications.services import queue_notification
from apps.payments.models import Payment
from apps.payments.verifier import verify_external_payment_utr, PaymentVerificationError
from apps.tickets.services import generate_rail_pdf_ticket
from apps.support.models import SupportCase, log_audit
from .models import (
    RailwayStation,
    Train,
    TrainStop,
    TrainClassAvailability,
    RailBooking,
    RailPassenger,
    RailCateringOrder,
    RetiringRoomBooking,
)
from .serializers import (
    RailwayStationSerializer,
    TrainSerializer,
    TrainStopSerializer,
    RailBookingSerializer,
    RailCateringOrderSerializer,
    RetiringRoomBookingSerializer,
)
from .railradar import (
    fetch_live_train_status,
    fetch_train_details,
    fetch_live_station_board,
    fetch_live_pnr_status,
    fetch_trains_between,
    fetch_seat_availability,
    fetch_train_fare,
    search_stations_lookup,
    search_trains_lookup,
    get_railradar_config,
    is_railradar_configured,
)


def _normalize_run_days(raw_days):
    day_map = {
        'mon': 'Mon', 'monday': 'Mon',
        'tue': 'Tue', 'tuesday': 'Tue',
        'wed': 'Wed', 'wednesday': 'Wed',
        'thu': 'Thu', 'thursday': 'Thu',
        'fri': 'Fri', 'friday': 'Fri',
        'sat': 'Sat', 'saturday': 'Sat',
        'sun': 'Sun', 'sunday': 'Sun',
    }
    if not raw_days:
        return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    out = []
    for d in raw_days:
        mapped = day_map.get(str(d).strip().lower())
        if mapped and mapped not in out:
            out.append(mapped)
    return out or ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']


def _sync_railradar_train(item):
    """
    Ensure a train returned by RailRadar /v1/trains/between exists in local SQLite
    so availability, coach chart, PNR booking, and PDF issuance work on it seamlessly.
    """
    tr_info = item.get('train') or {}
    from_info = item.get('from') or {}
    to_info = item.get('to') or {}
    t_num = str(tr_info.get('number') or '').strip()
    if not t_num:
        return None

    existing = Train.objects.filter(train_number=t_num).select_related('origin_station', 'destination_station').prefetch_related('classes').first()
    if existing:
        return existing

    f_code = (from_info.get('code') or 'NDLS').strip().upper()[:12]
    t_code = (to_info.get('code') or 'MMCT').strip().upper()[:12]
    o_st, _ = RailwayStation.objects.get_or_create(
        code=f_code,
        defaults={'name': from_info.get('name') or f_code, 'city': from_info.get('city') or from_info.get('name') or f_code, 'state': 'India'},
    )
    d_st, _ = RailwayStation.objects.get_or_create(
        code=t_code,
        defaults={'name': to_info.get('name') or t_code, 'city': to_info.get('city') or to_info.get('name') or t_code, 'state': 'India'},
    )
    dur_mins = float(item.get('duration') or 480)
    dur_hrs = Decimal(str(max(1.0, round(dur_mins / 60.0, 1))))
    dist_km = max(30, int(round(float(item.get('distance') or 350))))
    raw_type = (tr_info.get('type') or 'Express').strip()
    t_type = 'Superfast' if 'superfast' in raw_type.lower() else ('Rajdhani' if 'rajdhani' in raw_type.lower() else ('Shatabdi' if 'shatabdi' in raw_type.lower() else ('Vande Bharat' if 'vande' in raw_type.lower() else 'Express')))

    train = Train.objects.create(
        train_number=t_num[:10],
        name=(tr_info.get('name') or f'Train {t_num}')[:150],
        train_type=t_type,
        origin_station=o_st,
        destination_station=d_st,
        departure_time=(from_info.get('departure') or '06:00')[:10],
        arrival_time=(to_info.get('arrival') or '14:00')[:10],
        duration_hours=dur_hrs,
        distance_km=dist_km,
        running_days=_normalize_run_days(tr_info.get('runDays')),
        route_stops=[],
        is_active=True,
    )
    base_sl = Decimal(str(max(120, int(dist_km * 0.55))))
    defaults = [
        ('SL', 'Sleeper (SL)', 'S', base_sl, Decimal('120.00'), 64),
        ('3A', 'AC 3 Tier (3A)', 'B', Decimal(str(max(450, int(dist_km * 1.45)))), Decimal('300.00'), 38),
        ('2A', 'AC 2 Tier (2A)', 'A', Decimal(str(max(650, int(dist_km * 2.15)))), Decimal('400.00'), 18),
        ('1A', 'AC First Class (1A)', 'H', Decimal(str(max(1150, int(dist_km * 3.6)))), Decimal('500.00'), 6),
    ]
    if t_type in ('Vande Bharat', 'Shatabdi'):
        defaults = [
            ('CC', 'AC Chair Car (CC)', 'C', Decimal(str(max(420, int(dist_km * 1.55)))), Decimal('250.00'), 45),
            ('EC', 'Executive Chair Car (EC)', 'E', Decimal(str(max(850, int(dist_km * 2.95)))), Decimal('400.00'), 14),
        ]
    for code, cname, prefix, fare, tatkal, avail in defaults:
        TrainClassAvailability.objects.get_or_create(
            train=train,
            class_code=code,
            defaults={
                'class_name': cname,
                'coach_prefix': prefix,
                'base_fare': fare,
                'tatkal_surcharge': tatkal,
                'available_seats': avail,
            },
        )
    return Train.objects.filter(id=train.id).select_related('origin_station', 'destination_station').prefetch_related('classes').first()


BERTH_CODE_MAP = {
    'Lower': 'LB',
    'Middle': 'MB',
    'Upper': 'UB',
    'Side Lower': 'SL',
    'Side Upper': 'SU',
    'Window Seat': 'WS',
}

MEAL_PRICE_MAP = {
    'No Food': Decimal('0.00'),
    'Veg Meal': Decimal('120.00'),
    'Non-Veg Meal': Decimal('160.00'),
    'Jain Meal': Decimal('120.00'),
}

ECATERING_MENU = [
    {'id': 'thali_veg', 'name': 'Maharaja Veg Deluxe Thali', 'category': 'North Indian', 'veg': True, 'price': 199},
    {'id': 'jain_thali', 'name': 'Satvik Jain Thali (No Onion/Garlic)', 'category': 'Jain Special', 'veg': True, 'price': 189},
    {'id': 'biryani_veg', 'name': 'Subz Dum Biryani & Raita', 'category': 'Biryani', 'veg': True, 'price': 179},
    {'id': 'biryani_chk', 'name': 'Hyderabadi Chicken Dum Biryani', 'category': 'Biryani', 'veg': False, 'price': 249},
    {'id': 'dosa_combo', 'name': 'Masala Dosa, Idli & Filter Coffee', 'category': 'South Indian', 'veg': True, 'price': 135},
    {'id': 'breakfast_egg', 'name': 'Omelette, Bread & Masala Chai', 'category': 'Breakfast', 'veg': False, 'price': 110},
    {'id': 'rail_neer', 'name': 'Rail Neer Packaged Water (1L x 2)', 'category': 'Beverages', 'veg': True, 'price': 30},
]

TDR_REASONS = [
    'Train Late More Than 3 Hours and Passenger Not Travelled',
    'AC Failure in Coach',
    'Coach Not Attached / Lower Class Provided',
    'Train Cancelled / Diverted / Short Terminated',
    'Party Could Not Travel (Partial)',
    'Excess Fare Charged by TTE',
]

RETIRING_ROOM_TYPES = [
    {'type': 'AC Deluxe Double Room', 'rate_12h': 950, 'rate_24h': 1550, 'rate_48h': 2850},
    {'type': 'AC Single Bed Suite', 'rate_12h': 650, 'rate_24h': 1050, 'rate_48h': 1950},
    {'type': 'Non-AC Double Room', 'rate_12h': 420, 'rate_24h': 720, 'rate_48h': 1320},
    {'type': 'Executive AC Dormitory Bed', 'rate_12h': 250, 'rate_24h': 420, 'rate_48h': 780},
]

FLAT_CANCEL_FEES = {
    '1A': Decimal('240.00'),
    'EC': Decimal('240.00'),
    '2A': Decimal('200.00'),
    'FC': Decimal('200.00'),
    '3A': Decimal('180.00'),
    '3E': Decimal('180.00'),
    'CC': Decimal('180.00'),
    'SL': Decimal('120.00'),
    '2S': Decimal('60.00'),
}


def _parse_query_tokens(raw):
    raw = (raw or '').strip()
    if not raw:
        return '', ''
    if '(' in raw and ')' in raw:
        code_part = raw.split('(')[-1].split(')')[0].strip().upper()
        name_part = raw.split('(')[0].strip()
        return code_part, name_part
    return raw.upper(), raw


def _resolve_station_codes(raw_query):
    if not raw_query:
        return []
    code_q, name_q = _parse_query_tokens(raw_query)
    exact_code = list(RailwayStation.objects.filter(code__iexact=code_q).values_list('code', flat=True))
    if exact_code:
        return exact_code
    exact_city = list(RailwayStation.objects.filter(city__iexact=name_q).order_by('priority', 'code').values_list('code', flat=True)[:15])
    if exact_city:
        return exact_city
    exact_name = list(RailwayStation.objects.filter(name__iexact=name_q).order_by('priority', 'code').values_list('code', flat=True)[:15])
    if exact_name:
        return exact_name
    matches = list(
        RailwayStation.objects.filter(
            Q(code__istartswith=code_q) | Q(city__istartswith=name_q) | Q(name__icontains=name_q)
        ).order_by('priority', 'code').values_list('code', flat=True)[:20]
    )
    return matches


def _calc_segment_hours(dep_str, arr_str, day_diff, fallback_hours):
    try:
        t1 = datetime.strptime(dep_str, '%H:%M')
        t2 = datetime.strptime(arr_str, '%H:%M')
        mins = int((t2 - t1).total_seconds() // 60) + (max(0, day_diff) * 24 * 60)
        if mins <= 0:
            mins += 24 * 60
        return round(mins / 60.0, 1)
    except Exception:
        return float(fallback_hours)


def _get_stops_for_train(train):
    if train.route_stops:
        return train.route_stops
    return list(
        train.stops.order_by('sequence').values(
            'sequence',
            'station_code',
            'station_name',
            'arrival',
            'departure',
            'day',
            'distance_km',
            'halt_min',
            'platform',
        )
    )


def _normalize_stop_dict(st):
    if 'code' in st:
        return st
    return {
        'sequence': st.get('sequence', 0),
        'code': st.get('station_code'),
        'name': st.get('station_name'),
        'arrival': st.get('arrival'),
        'departure': st.get('departure'),
        'day': st.get('day', 1),
        'distance_km': st.get('distance_km', 0),
        'halt_min': st.get('halt_min', 2),
        'platform': st.get('platform', 1),
    }


def _build_fare_breakup(cls_avail, quota, fare_factor=Decimal('1.0'), concession=False):
    base = (cls_avail.base_fare * fare_factor).quantize(Decimal('0.01'))
    if concession:
        base = (base * Decimal('0.50')).quantize(Decimal('0.01'))
    tatkal = Decimal('0.00')
    if quota == 'TQ':
        tatkal = cls_avail.tatkal_surcharge
    elif quota == 'PT':
        tatkal = (cls_avail.tatkal_surcharge * Decimal('1.50')).quantize(Decimal('0.01'))
    res_charge = Decimal('40.00') if cls_avail.class_code in ('1A', 'EC', '2A', '3A', '3E', 'CC') else Decimal('20.00')
    sf_charge = Decimal('45.00') if cls_avail.class_code in ('1A', 'EC', '2A', '3A', '3E', 'CC') else Decimal('30.00')
    is_ac = cls_avail.class_code in ('1A', 'EC', '2A', '3A', '3E', 'CC')
    gst = ((base + tatkal + res_charge + sf_charge) * Decimal('0.05')).quantize(Decimal('0.01')) if is_ac else Decimal('0.00')
    total_per_pax = max(Decimal('30.00'), (base + tatkal).quantize(Decimal('0.01')))
    convenience_fee = Decimal('35.40') if is_ac else Decimal('17.70')
    return {
        'base_fare': str(max(Decimal('25.00'), (total_per_pax - res_charge - sf_charge - gst)).quantize(Decimal('0.01'))),
        'reservation_charge': str(res_charge),
        'superfast_charge': str(sf_charge),
        'tatkal_charge': str(tatkal),
        'gst': str(gst),
        'per_pax_fare': str(total_per_pax),
        'convenience_fee': str(convenience_fee),
    }


def _build_6day_availability(train, cls_avail, start_date, quota='GN', current_avail=False):
    results = []
    seed_int = int(hashlib.md5(f"{train.train_number}:{cls_avail.class_code}:{quota}".encode()).hexdigest()[:8], 16)
    base_avail = cls_avail.available_seats
    for offset in range(6):
        d = start_date + timedelta(days=offset)
        delta = ((seed_int + offset * 17) % 27) - 10
        eff = base_avail + delta if offset > 0 else base_avail
        if current_avail:
            if offset == 0:
                curr_seats = max(2, base_avail // 4)
                results.append({
                    'date': d.isoformat(),
                    'label': d.strftime('%a, %d %b'),
                    'status_text': f'CURR_AVBL-{curr_seats}',
                    'state': 'AVL',
                    'confirm_chance': 100,
                })
            else:
                results.append({
                    'date': d.isoformat(),
                    'label': d.strftime('%a, %d %b'),
                    'status_text': 'Chart Awaited',
                    'state': 'NA',
                    'confirm_chance': 0,
                })
        elif quota == 'TQ' and offset > 1:
            results.append({
                'date': d.isoformat(),
                'label': d.strftime('%a, %d %b'),
                'status_text': 'TQ Opens 10AM' if offset == 2 else 'Not Open',
                'state': 'NA',
                'confirm_chance': 0,
            })
        elif eff > 0:
            results.append({
                'date': d.isoformat(),
                'label': d.strftime('%a, %d %b'),
                'status_text': f'AVAILABLE-{eff}',
                'state': 'AVL',
                'confirm_chance': 100,
            })
        elif eff > -8:
            rac_num = abs(eff) + 1 + cls_avail.rac_count
            results.append({
                'date': d.isoformat(),
                'label': d.strftime('%a, %d %b'),
                'status_text': f'RAC {rac_num}',
                'state': 'RAC',
                'confirm_chance': 92,
            })
        else:
            wl_num = abs(eff) - 7 + cls_avail.wl_count
            chance = max(35, 88 - wl_num * 3)
            results.append({
                'date': d.isoformat(),
                'label': d.strftime('%a, %d %b'),
                'status_text': f'GNWL{wl_num + 6}/WL{wl_num}',
                'state': 'WL',
                'confirm_chance': chance,
            })
    return results


@api_view(['GET'])
@permission_classes([AllowAny])
def search_stations_view(request):
    q = (request.GET.get('q') or '').strip()
    try:
        limit = max(10, min(60, int(request.GET.get('limit') or 35)))
    except (TypeError, ValueError):
        limit = 35

    q_hash = hashlib.md5(q.lower().encode('utf-8')).hexdigest()[:12]
    cache_key = f"rail:stations:{q_hash}:{limit}"
    cached_payload = cache.get(cache_key)
    if cached_payload is not None:
        return Response(cached_payload)

    total_stations = cache.get('rail:total_stations')
    if total_stations is None:
        total_stations = RailwayStation.objects.count()
        cache.set('rail:total_stations', total_stations, 3600)

    if not q:
        stations = list(RailwayStation.objects.order_by('priority', 'code')[:limit])
    else:
        code_q, name_q = _parse_query_tokens(q)
        exact = list(RailwayStation.objects.filter(code__iexact=code_q))
        seen = {s.id for s in exact}

        starts = list(
            RailwayStation.objects.filter(
                Q(code__istartswith=code_q) | Q(name__istartswith=name_q) | Q(city__istartswith=name_q)
            ).exclude(id__in=seen).order_by('priority', 'code')[:25]
        )
        seen.update(s.id for s in starts)

        contains_q = (
            Q(code__icontains=code_q)
            | Q(name__icontains=name_q)
            | Q(city__icontains=name_q)
            | Q(state__icontains=name_q)
        )
        contains = list(
            RailwayStation.objects.filter(contains_q).exclude(id__in=seen).order_by('priority', 'code')[:limit]
        )
        seen.update(s.id for s in contains)

        # Multi-word matching (e.g. "kolkata howrah", "parasnath jn")
        words = [w for w in name_q.replace(',', ' ').split() if len(w) >= 2]
        multi_matches = []
        if len(words) > 1:
            multi_filter = Q()
            for w in words:
                multi_filter &= (
                    Q(code__icontains=w)
                    | Q(name__icontains=w)
                    | Q(city__icontains=w)
                    | Q(state__icontains=w)
                )
            multi_matches = list(
                RailwayStation.objects.filter(multi_filter).exclude(id__in=seen).order_by('priority', 'code')[:20]
            )

        stations = (exact + starts + contains + multi_matches)[:limit]

    items = [
        {
            'label': f"{s.name.title() if s.name.isupper() else s.name} ({s.code})",
            'sublabel': (
                f"{s.city.title() if s.city.isupper() else s.city}, {s.state}"
                + (f" · {s.zone}" if s.zone else '')
            ),
            'badge': s.code,
            'code': s.code,
            'city': s.city.title() if s.city.isupper() else s.city,
            'state': s.state,
            'zone': s.zone,
        }
        for s in stations
    ]

    if q and len(q) >= 2 and is_railradar_configured():
        rr_cache_key = f"rail:rr_st:{q_hash}"
        rr_st = cache.get(rr_cache_key)
        if rr_st is None:
            rr_st = search_stations_lookup(q, limit=20)
            if rr_st is not None:
                cache.set(rr_cache_key, rr_st, 3600)
        if rr_st and isinstance(rr_st.get('data'), list):
            seen_codes = {it['code'] for it in items}
            rr_codes = [
                (rs.get('code') or '').strip().upper()
                for rs in rr_st['data']
                if (rs.get('code') or '').strip()
            ]
            db_enrich = {
                s.code: s
                for s in RailwayStation.objects.filter(code__in=rr_codes)
            }
            for rs in rr_st['data']:
                code = (rs.get('code') or '').strip().upper()
                if not code or code in seen_codes:
                    continue
                seen_codes.add(code)
                db_s = db_enrich.get(code)
                city = rs.get('city') or (db_s.city if db_s else '') or ''
                state = (db_s.state if db_s else '') or 'India'
                zone = (db_s.zone if db_s else '') or ''
                sublabel = f"{city}, {state}" if city else f"Indian Railways ({state})"
                if zone:
                    sublabel += f" · {zone}"
                items.append({
                    'label': f"{rs.get('name') or code} ({code})",
                    'sublabel': sublabel,
                    'badge': code,
                    'code': code,
                    'city': city,
                    'state': state,
                    'zone': zone,
                })

    payload = {
        'count': len(items),
        'total_stations': total_stations,
        'results': RailwayStationSerializer(stations, many=True).data,
        'items': items[:limit],
    }
    cache.set(cache_key, payload, 300)
    return Response(payload)


@api_view(['GET'])
@permission_classes([AllowAny])
def autocomplete_trains_view(request):
    """Search across all 5,200+ Indian Railways trains by number or name."""
    q = (request.GET.get('q') or '').strip()
    qs = Train.objects.filter(is_active=True).select_related('origin_station', 'destination_station').prefetch_related('classes')
    if q:
        qs = qs.filter(Q(train_number__icontains=q) | Q(name__icontains=q))
    trains = list(qs[:40])
    items = [
        {
            'train_number': t.train_number,
            'name': t.name,
            'train_type': t.train_type,
            'label': f"{t.train_number} — {t.name}",
            'sublabel': f"{t.origin_station.code} → {t.destination_station.code} ({t.duration_hours}h)",
            'badge': t.train_number,
            'classes': [c.class_code for c in t.classes.all()],
        }
        for t in trains
    ]

    if q and len(q) >= 2 and is_railradar_configured():
        rr_tr = search_trains_lookup(q, limit=15)
        if rr_tr and isinstance(rr_tr.get('data'), list):
            seen_nums = {it['train_number'] for it in items}
            for rt in rr_tr['data']:
                tnum = str(rt.get('number') or '').strip()
                if not tnum or tnum in seen_nums:
                    continue
                seen_nums.add(tnum)
                src = rt.get('source') or ''
                dst = rt.get('dest') or rt.get('destination') or ''
                items.append({
                    'train_number': tnum,
                    'name': rt.get('name') or tnum,
                    'train_type': 'Express',
                    'label': f"{tnum} — {rt.get('name') or tnum}",
                    'sublabel': f"{src} → {dst} · Live RailRadar",
                    'badge': tnum,
                    'classes': ['SL', '3A', '2A', '1A'],
                })

    return Response({
        'count': len(items),
        'total_trains': Train.objects.count(),
        'items': items,
    })


@api_view(['GET'])
@permission_classes([AllowAny])
def search_trains_view(request):
    origin = (request.GET.get('from') or '').strip()
    dest = (request.GET.get('to') or '').strip()
    class_code = (request.GET.get('class_code') or '').strip().upper()
    train_type = (request.GET.get('train_type') or '').strip()
    quota = (request.GET.get('quota') or 'GN').strip().upper()
    date_str = (request.GET.get('date') or '').strip()
    concession = (request.GET.get('concession') or '').lower() in ('1', 'true', 'yes')
    current_avail = (request.GET.get('current_avail') or '').lower() in ('1', 'true', 'yes')
    flexible = (request.GET.get('flexible') or '').lower() in ('1', 'true', 'yes')

    try:
        travel_date = datetime.strptime(date_str, '%Y-%m-%d').date() if date_str else (timezone.localdate() + timedelta(days=1))
    except ValueError:
        travel_date = timezone.localdate() + timedelta(days=1)

    target_weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][travel_date.weekday()]
    origin_codes = _resolve_station_codes(origin)
    dest_codes = _resolve_station_codes(dest)

    # 1. Live RailRadar Trains-Between API when RAILRADAR_API_KEY is configured
    if origin and dest and is_railradar_configured():
        legacy_aliases = {'BCT': 'MMCT', 'MGS': 'DDU', 'ALD': 'PRYJ', 'JHS': 'VGLJ'}
        _, origin_name_tok = _parse_query_tokens(origin)
        _, dest_name_tok = _parse_query_tokens(dest)

        def _expand_codes(codes_list, raw_tok):
            ordered = []
            for c in codes_list:
                mapped = legacy_aliases.get(c, c)
                if mapped not in ordered:
                    ordered.append(mapped)
                if c not in ordered:
                    ordered.append(c)
            if not ordered and raw_tok:
                ordered.append(legacy_aliases.get(raw_tok.upper(), raw_tok))
            return ordered

        f_candidates = _expand_codes(origin_codes, origin_name_tok)[:2]
        t_candidates = _expand_codes(dest_codes, dest_name_tok)[:3]
        # Only try RailRadar if either endpoint resolved in our 8,988-station catalog (keeps strict invalid inputs -> 0)
        rr_trains = []
        seen_train_nums = set()
        got_rr_ok = False
        if origin_codes and dest_codes:
            for fc in f_candidates:
                for tc in t_candidates:
                    if fc == tc:
                        continue
                    rr_between = fetch_trains_between(
                        fc,
                        tc,
                        travel_date=travel_date.isoformat(),
                        by_city=False,
                        live=True,
                    )
                    if rr_between and isinstance(rr_between.get('data'), dict):
                        got_rr_ok = True
                        for item in rr_between['data'].get('trains') or []:
                            num = str((item.get('train') or {}).get('number') or '').strip()
                            if num and num not in seen_train_nums:
                                seen_train_nums.add(num)
                                rr_trains.append(item)
                    if rr_trains and (len(origin_codes) == 1 or len(dest_codes) == 1):
                        break
                if rr_trains and len(origin_codes) == 1 and len(dest_codes) == 1:
                    break

        if got_rr_ok:
            is_today = (travel_date <= timezone.localdate())
            rr_matched = []
            for item in rr_trains:
                live_info = item.get('live')
                live_type = (live_info or {}).get('type', '')
                run_days_norm = _normalize_run_days((item.get('train') or {}).get('runDays'))
                runs_today = (
                    (live_type not in ('not-running', 'cancelled'))
                    if (is_today and live_info)
                    else (target_weekday in run_days_norm and live_type != 'cancelled')
                )
                if not flexible and date_str and not runs_today:
                    continue

                train_obj = _sync_railradar_train(item)
                if not train_obj:
                    continue
                if class_code and not train_obj.classes.filter(class_code=class_code).exists():
                    continue
                if train_type and train_obj.train_type.lower() != train_type.lower():
                    continue

                serialized = TrainSerializer(train_obj, context={'omit_route_stops': True}).data
                serialized['running_days'] = run_days_norm
                serialized['runs_on_selected_date'] = runs_today
                serialized['source'] = 'railradar'

                f_node = item.get('from') or {}
                t_node = item.get('to') or {}
                seg_dist = max(30, int(round(float(item.get('distance') or train_obj.distance_km))))
                dur_mins = float(item.get('duration') or (float(train_obj.duration_hours) * 60))
                seg_dur = round(max(0.5, dur_mins / 60.0), 1)
                day_diff = max(0, int(t_node.get('day') or 1) - int(f_node.get('day') or 1))
                fare_factor = Decimal(str(max(0.25, round(seg_dist / max(1, train_obj.distance_km), 2))))

                serialized['segment'] = {
                    'from_code': (f_node.get('code') or train_obj.origin_station.code).upper(),
                    'from_name': f_node.get('name') or train_obj.origin_station.name,
                    'to_code': (t_node.get('code') or train_obj.destination_station.code).upper(),
                    'to_name': t_node.get('name') or train_obj.destination_station.name,
                    'departure_time': f_node.get('departure') or train_obj.departure_time,
                    'arrival_time': t_node.get('arrival') or train_obj.arrival_time,
                    'day_diff': day_diff,
                    'distance_km': seg_dist,
                    'duration_hours': seg_dur,
                    'fare_factor': float(fare_factor),
                }
                if live_info and (live_type != 'not-running' or is_today):
                    serialized['live_status'] = {
                        'type': live_info.get('type'),
                        'delay_minutes': live_info.get('delayMinutes') or 0,
                        'platform': live_info.get('platform') or '',
                        'expected_arrival': live_info.get('expectedArrivalTime'),
                        'expected_departure': live_info.get('expectedDepartureTime'),
                        'departed_at': live_info.get('departedAt'),
                        'start_date': live_info.get('startDate'),
                    }

                cls_objs = {c.class_code: c for c in train_obj.classes.all()}
                for cdict in serialized['classes']:
                    cobj = cls_objs[cdict['class_code']]
                    seg_fare = (cobj.base_fare * fare_factor).quantize(Decimal('0.01'))
                    if concession:
                        seg_fare = (seg_fare * Decimal('0.50')).quantize(Decimal('0.01'))
                    cdict['segment_base_fare'] = str(max(Decimal('35.00'), seg_fare))
                    cdict['fare_breakup'] = _build_fare_breakup(cobj, quota, fare_factor, concession)
                    cdict['days_availability'] = _build_6day_availability(train_obj, cobj, travel_date, quota, current_avail)

                rr_matched.append(serialized)

            rr_matched.sort(key=lambda t: (0 if t.get('runs_on_selected_date') else 1, t['segment'].get('departure_time') or '99:99'))
            return Response({
                'count': len(rr_matched),
                'total_matched': len(rr_matched),
                'total_trains': Train.objects.count(),
                'total_stations': RailwayStation.objects.count(),
                'travel_date': travel_date.isoformat(),
                'quota': quota,
                'source': 'railradar',
                'results': rr_matched,
                'connecting_options': [],
            })
        elif origin_codes and dest_codes:
            # If RailRadar didn't answer/404'd, fall through to local database corridor search
            pass

    segment_map = {}  # train_id -> (from_stop_dict, to_stop_dict)
    if origin and dest:
        # Strict searched corridor: NEVER fall back to unrelated routes if either endpoint doesn't resolve
        if origin_codes and dest_codes:
            o_stops = TrainStop.objects.filter(station_code__in=origin_codes).values(
                'train_id', 'sequence', 'station_code', 'station_name', 'departure', 'arrival', 'day', 'distance_km'
            )
            o_by_train = {}
            for row in o_stops:
                tid = row['train_id']
                if tid not in o_by_train or row['sequence'] < o_by_train[tid]['sequence']:
                    o_by_train[tid] = row

            d_stops = TrainStop.objects.filter(
                train_id__in=list(o_by_train.keys()),
                station_code__in=dest_codes,
            ).values('train_id', 'sequence', 'station_code', 'station_name', 'departure', 'arrival', 'day', 'distance_km')

            for row in d_stops:
                tid = row['train_id']
                o_row = o_by_train.get(tid)
                if o_row and o_row['sequence'] < row['sequence']:
                    if tid not in segment_map or row['sequence'] < segment_map[tid][1]['sequence']:
                        segment_map[tid] = (o_row, row)
        train_qs = Train.objects.filter(id__in=list(segment_map.keys()), is_active=True)
    elif origin_codes:
        train_ids = list(
            TrainStop.objects.filter(station_code__in=origin_codes).values_list('train_id', flat=True).distinct()[:60]
        )
        train_qs = Train.objects.filter(id__in=train_ids, is_active=True)
    elif dest_codes:
        train_ids = list(
            TrainStop.objects.filter(station_code__in=dest_codes).values_list('train_id', flat=True).distinct()[:60]
        )
        train_qs = Train.objects.filter(id__in=train_ids, is_active=True)
    elif origin or dest:
        train_qs = Train.objects.none()
    else:
        # Browse mode only when both fields are cleared
        train_qs = Train.objects.filter(is_active=True).exclude(train_type='Passenger')

    if class_code:
        train_qs = train_qs.filter(classes__class_code=class_code).distinct()
    if train_type:
        train_qs = train_qs.filter(train_type__iexact=train_type)

    total_matched = train_qs.count()
    trains_list = list(
        train_qs.select_related('origin_station', 'destination_station').prefetch_related('classes')[:50]
    )

    matched = []
    for train in trains_list:
        serialized = TrainSerializer(train, context={'omit_route_stops': True}).data
        cls_objs = {c.class_code: c for c in train.classes.all()}
        pair = segment_map.get(train.id)

        if pair:
            o_row, d_row = pair
            seg_dist = max(30, int(d_row['distance_km']) - int(o_row['distance_km']))
            # Use authoritative origin/destination train timetable times at endpoints
            if o_row['station_code'] == train.origin_station.code and train.departure_time:
                seg_dep = train.departure_time
            else:
                seg_dep = o_row['departure'] if o_row['departure'] not in ('Dest', '', None) else train.departure_time
            if d_row['station_code'] == train.destination_station.code and train.arrival_time:
                seg_arr = train.arrival_time
            else:
                seg_arr = d_row['arrival'] if d_row['arrival'] not in ('Source', '', None) else train.arrival_time
            day_diff = max(0, int(d_row['day']) - int(o_row['day']))
            seg_dur = _calc_segment_hours(seg_dep, seg_arr, day_diff, train.duration_hours)
            fare_factor = Decimal(str(max(0.25, round(seg_dist / max(1, train.distance_km), 2))))

            serialized['segment'] = {
                'from_code': o_row['station_code'],
                'from_name': o_row['station_name'],
                'to_code': d_row['station_code'],
                'to_name': d_row['station_name'],
                'departure_time': seg_dep,
                'arrival_time': seg_arr,
                'day_diff': day_diff,
                'distance_km': seg_dist,
                'duration_hours': seg_dur,
                'fare_factor': float(fare_factor),
            }
        else:
            fare_factor = Decimal('1.00')
            serialized['segment'] = {
                'from_code': train.origin_station.code,
                'from_name': train.origin_station.name,
                'to_code': train.destination_station.code,
                'to_name': train.destination_station.name,
                'departure_time': train.departure_time,
                'arrival_time': train.arrival_time,
                'distance_km': train.distance_km,
                'duration_hours': float(train.duration_hours),
                'fare_factor': 1.0,
            }

        for cdict in serialized['classes']:
            cobj = cls_objs[cdict['class_code']]
            seg_fare = (cobj.base_fare * fare_factor).quantize(Decimal('0.01'))
            if concession:
                seg_fare = (seg_fare * Decimal('0.50')).quantize(Decimal('0.01'))
            cdict['segment_base_fare'] = str(max(Decimal('35.00'), seg_fare))
            cdict['fare_breakup'] = _build_fare_breakup(cobj, quota, fare_factor, concession)
            cdict['days_availability'] = _build_6day_availability(train, cobj, travel_date, quota, current_avail)

        serialized['runs_on_selected_date'] = target_weekday in (train.running_days or [])
        serialized['source'] = 'local_schedule'
        matched.append(serialized)

    if date_str and not flexible:
        running_on_date = [t for t in matched if t.get('runs_on_selected_date')]
        if running_on_date:
            matched = running_on_date
    else:
        matched.sort(key=lambda t: (0 if t.get('runs_on_selected_date') else 1, t['segment'].get('departure_time') or '99:99'))

    # Connecting Trains suggestion via major railway hubs if direct == 0
    connecting = []
    if len(matched) == 0 and origin_codes and dest_codes:
        hubs = ['NDLS', 'CNB', 'BPL', 'NGP', 'HWH', 'MMCT', 'CSMT', 'PUNE', 'SBC', 'SC', 'MAS', 'ADI', 'BRC', 'JP', 'LKO', 'PNBE', 'BZA']
        o_trains = set(TrainStop.objects.filter(station_code__in=origin_codes).values_list('train_id', flat=True)[:200])
        d_trains = set(TrainStop.objects.filter(station_code__in=dest_codes).values_list('train_id', flat=True)[:200])
        for hub in hubs:
            if hub in origin_codes or hub in dest_codes:
                continue
            leg1_ids = list(TrainStop.objects.filter(train_id__in=o_trains, station_code=hub).values_list('train_id', flat=True)[:2])
            leg2_ids = list(TrainStop.objects.filter(train_id__in=d_trains, station_code=hub).values_list('train_id', flat=True)[:2])
            if leg1_ids and leg2_ids:
                t1 = Train.objects.filter(id=leg1_ids[0]).select_related('origin_station', 'destination_station').first()
                t2 = Train.objects.filter(id=leg2_ids[0]).select_related('origin_station', 'destination_station').first()
                if t1 and t2:
                    connecting.append({
                        'via_code': hub,
                        'leg1': {'train_number': t1.train_number, 'name': t1.name, 'departure': t1.departure_time},
                        'leg2': {'train_number': t2.train_number, 'name': t2.name, 'departure': t2.departure_time},
                    })
            if len(connecting) >= 3:
                break

    return Response({
        'count': len(matched),
        'total_matched': total_matched,
        'total_trains': Train.objects.count(),
        'total_stations': RailwayStation.objects.count(),
        'travel_date': travel_date.isoformat(),
        'quota': quota,
        'source': 'local_schedule',
        'results': matched,
        'connecting_options': connecting,
    })


@api_view(['GET'])
@permission_classes([AllowAny])
def live_station_board_view(request, station_code):
    """NTES / RailRadar Live Station Board: all trains arriving/departing at any station."""
    code = station_code.strip().upper()
    station = RailwayStation.objects.filter(code=code).first()

    # 1. Try live RailRadar telemetry when RAILRADAR_API_KEY is configured
    rr_resp = fetch_live_station_board(code, hours=4)
    if rr_resp and isinstance(rr_resp.get('data'), dict):
        rr_data = rr_resp['data']
        rr_trains = rr_data.get('trains') or []
        entries = []
        for item in rr_trains:
            tr_obj = item.get('train') or {}
            st_obj = item.get('stop') or {}
            lv_obj = item.get('live') or {}
            delay = int(lv_obj.get('delayMinutes') or lv_obj.get('arrivalDelayMinutes') or 0)
            entries.append({
                'train_number': tr_obj.get('number') or '',
                'train_name': tr_obj.get('name') or '',
                'train_type': tr_obj.get('type') or 'Express',
                'from': tr_obj.get('source') or '',
                'to': tr_obj.get('destination') or '',
                'arrival': lv_obj.get('expectedArrival') or st_obj.get('arrival') or '--',
                'departure': lv_obj.get('expectedDeparture') or st_obj.get('departure') or '--',
                'halt_min': int(st_obj.get('haltMinutes') or 2),
                'platform': st_obj.get('platform') or lv_obj.get('platform') or '-',
                'delay_min': delay,
                'status': 'On Time' if delay <= 0 else f'Late {delay}m',
            })
        station_info = (
            RailwayStationSerializer(station).data
            if station
            else {
                'code': code,
                'name': (rr_data.get('station') or {}).get('name') or code,
                'city': '',
                'state': '',
            }
        )
        return Response({
            'station': station_info,
            'count': len(entries),
            'trains': entries,
            'source': 'railradar',
            'window': rr_data.get('window'),
        })

    if not station:
        return Response({'error': f'Station {code} not found'}, status=status.HTTP_404_NOT_FOUND)

    stops = (
        TrainStop.objects.filter(station_code=code)
        .select_related('train', 'train__origin_station', 'train__destination_station')
        .order_by('departure', 'arrival')[:60]
    )
    entries = []
    for st in stops:
        tr = st.train
        seed_val = int(hashlib.md5(f"{tr.train_number}:{code}".encode()).hexdigest()[:4], 16)
        delay = (seed_val % 18) if tr.train_type in ('Express', 'Passenger') else (seed_val % 8)
        entries.append({
            'train_number': tr.train_number,
            'train_name': tr.name,
            'train_type': tr.train_type,
            'from': f"{tr.origin_station.name} ({tr.origin_station.code})",
            'to': f"{tr.destination_station.name} ({tr.destination_station.code})",
            'arrival': st.arrival,
            'departure': st.departure,
            'halt_min': st.halt_min,
            'platform': st.platform,
            'delay_min': delay,
            'status': 'On Time' if delay == 0 else f'Late {delay}m',
        })

    return Response({
        'station': RailwayStationSerializer(station).data,
        'count': len(entries),
        'trains': entries,
        'source': 'local_schedule',
    })


@api_view(['GET'])
@permission_classes([AllowAny])
def train_availability_view(request, train_number):
    train = Train.objects.filter(train_number=train_number).prefetch_related('classes').first()
    if not train:
        return Response({'error': 'Train not found'}, status=status.HTTP_404_NOT_FOUND)
    class_code = (request.GET.get('class_code') or '3A').upper()
    quota = (request.GET.get('quota') or 'GN').upper()
    date_str = request.GET.get('date') or ''
    try:
        start_date = datetime.strptime(date_str, '%Y-%m-%d').date() if date_str else (timezone.localdate() + timedelta(days=1))
    except ValueError:
        start_date = timezone.localdate() + timedelta(days=1)

    cls_avail = train.classes.filter(class_code=class_code).first() or train.classes.first()
    if not cls_avail:
        return Response({'error': 'No classes configured for train'}, status=status.HTTP_404_NOT_FOUND)

    return Response({
        'train_number': train.train_number,
        'class_code': cls_avail.class_code,
        'quota': quota,
        'fare_breakup': _build_fare_breakup(cls_avail, quota),
        'days': _build_6day_availability(train, cls_avail, start_date, quota),
    })


@api_view(['GET'])
@permission_classes([AllowAny])
def coach_chart_view(request, train_number):
    train = Train.objects.filter(train_number=train_number).prefetch_related('classes').first()
    if not train:
        return Response({'error': 'Train not found'}, status=status.HTTP_404_NOT_FOUND)

    class_code = (request.GET.get('class_code') or '').upper()
    cls_avail = (
        train.classes.filter(class_code=class_code).first()
        if class_code
        else train.classes.first()
    )
    if not cls_avail:
        return Response({'error': 'Class not found for train'}, status=status.HTTP_404_NOT_FOUND)

    coach_names = [f"{cls_avail.coach_prefix}{i}" for i in range(1, 5)]
    coach = (request.GET.get('coach') or coach_names[0]).upper()
    if coach not in coach_names:
        coach = coach_names[0]

    booked_berths = set(
        RailPassenger.objects.filter(
            booking__train=train,
            booking__class_code=cls_avail.class_code,
            coach=coach,
        ).exclude(current_status='CAN').values_list('berth_number', flat=True)
    )

    is_chair = cls_avail.class_code in ('CC', 'EC', '2S')
    is_two_tier = cls_avail.class_code == '2A'
    is_first = cls_avail.class_code == '1A'

    if is_chair:
        total_berths = 60
        types_cycle = ['WS', 'MS', 'AS', 'AS', 'WS']
    elif is_first:
        total_berths = 24
        types_cycle = ['LB', 'UB', 'LB', 'UB']
    elif is_two_tier:
        total_berths = 48
        types_cycle = ['LB', 'UB', 'LB', 'UB', 'SL', 'SU']
    else:
        total_berths = 72
        types_cycle = ['LB', 'MB', 'UB', 'LB', 'MB', 'UB', 'SL', 'SU']

    seed_val = int(hashlib.md5(f"{train.train_number}:{coach}".encode()).hexdigest()[:6], 16)
    berths = []
    vacant_count = 0
    for num in range(1, total_berths + 1):
        b_type = types_cycle[(num - 1) % len(types_cycle)]
        is_booked = (num in booked_berths) or (((num * 7 + seed_val) % 10) < 6)
        if not is_booked:
            vacant_count += 1
        berths.append({
            'number': num,
            'berth_type': b_type,
            'status': 'BOOKED' if is_booked else 'VACANT',
            'bay': ((num - 1) // len(types_cycle)) + 1,
        })

    return Response({
        'train_number': train.train_number,
        'train_name': train.name,
        'class_code': cls_avail.class_code,
        'coach': coach,
        'coaches': coach_names,
        'total_berths': total_berths,
        'vacant_count': vacant_count,
        'berths': berths,
    })


@api_view(['GET'])
@permission_classes([AllowAny])
def live_train_status_view(request, train_number):
    train = Train.objects.filter(train_number=train_number).first()
    travel_date = (request.GET.get('date') or '').strip() or None

    # 1. Try RailRadar v1 Live Telemetry when RAILRADAR_API_KEY is configured
    rr_resp = fetch_live_train_status(train_number, travel_date=travel_date)
    if rr_resp and isinstance(rr_resp.get('data'), dict):
        d = rr_resp['data']
        cur = d.get('currentLocation') or {}
        cur_code = cur.get('stationCode') or ''
        cur_seq = cur.get('sequence')
        delay_mins = int(d.get('delayMinutes') if d.get('delayMinutes') is not None else (cur.get('delayMinutes') or 0))
        rr_route = d.get('route') or []

        timeline = []
        for idx, st in enumerate(rr_route):
            seq = st.get('sequence', idx + 1)
            raw_status = (st.get('status') or '').lower()
            if cur_code and st.get('stationCode') == cur_code:
                run_state = 'At Station'
            elif raw_status in ('departed', 'passed', 'completed') or (cur_seq is not None and seq < cur_seq):
                run_state = 'Departed'
            else:
                run_state = 'Upcoming'

            arr_delay = st.get('delayArrival')
            dep_delay = st.get('delayDeparture')
            stop_delay = int(dep_delay if dep_delay is not None else (arr_delay if arr_delay is not None else delay_mins))
            timeline.append({
                'code': st.get('stationCode') or '',
                'name': st.get('stationName') or st.get('stationCode') or '',
                'arrival': st.get('actualArrival') or st.get('scheduledArrival') or 'Origin',
                'departure': st.get('actualDeparture') or st.get('scheduledDeparture') or 'End',
                'scheduled_arrival': st.get('scheduledArrival'),
                'scheduled_departure': st.get('scheduledDeparture'),
                'halt_min': 0 if idx in (0, len(rr_route) - 1) else 3,
                'platform': st.get('platform') or '-',
                'day': st.get('departureDay') or st.get('arrivalDay') or 1,
                'distance_km': st.get('distance') or 0,
                'delay_min': max(0, stop_delay),
                'run_state': run_state,
                'lat': st.get('lat'),
                'lng': st.get('lng'),
                'coach_position': st.get('coachPosition') or '',
            })

        train_meta = (
            TrainSerializer(train, context={'omit_route_stops': True}).data
            if train
            else {
                'train_number': d.get('trainNumber') or train_number,
                'name': d.get('trainName') or f"Train {train_number}",
                'train_type': (d.get('train') or {}).get('type') or 'Express',
                'running_days': (d.get('train') or {}).get('runDays') or ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            }
        )
        cur_name = cur.get('stationName') or cur_code
        speed_kmh = cur.get('speedKmh')
        banner = (
            f"Running On Time · {cur_name}"
            if delay_mins <= 0 and cur_name
            else 'Running On Time'
            if delay_mins <= 0
            else f"Running late by {delay_mins} min · {cur_name or 'In Transit'}"
        )
        return Response({
            'train': train_meta,
            'delay_min': max(0, delay_mins),
            'status_banner': banner,
            'current_station_code': cur_code,
            'timeline': timeline,
            'telemetry': {
                'speed_kmh': speed_kmh,
                'bearing_degrees': cur.get('bearingDegrees'),
                'coordinates': cur.get('coordinates'),
                'distance_from_origin_km': cur.get('distanceFromOriginKm'),
                'last_updated_at': d.get('lastUpdatedAt'),
                'is_live': bool(d.get('isLive', True)),
                'tracking_mode': d.get('trackingMode') or 'live',
                'exceptions': d.get('exceptions') or [],
            },
            'source': 'railradar',
        })

    if not train:
        return Response({'error': 'Train not found'}, status=status.HTTP_404_NOT_FOUND)

    stops = [_normalize_stop_dict(s) for s in _get_stops_for_train(train)]
    seed_val = int(hashlib.md5(f"{train.train_number}:{timezone.localdate().isoformat()}".encode()).hexdigest()[:6], 16)
    current_idx = min(max(0, len(stops) - 1), max(1, (seed_val % max(1, len(stops)))))
    delay_mins = (seed_val % 15) if train.train_type in ('Vande Bharat', 'Shatabdi', 'Rajdhani') else (seed_val % 28)

    timeline = []
    for idx, st in enumerate(stops):
        if idx < current_idx:
            run_state = 'Departed'
        elif idx == current_idx:
            run_state = 'At Station'
        else:
            run_state = 'Upcoming'

        timeline.append({
            'code': st.get('code'),
            'name': st.get('name'),
            'arrival': st.get('arrival'),
            'departure': st.get('departure'),
            'halt_min': st.get('halt_min', 0 if idx in (0, len(stops) - 1) else 3),
            'platform': st.get('platform', ((idx + seed_val) % 7) + 1),
            'day': st.get('day', 1),
            'distance_km': st.get('distance_km', 0),
            'delay_min': delay_mins if idx >= current_idx else max(0, delay_mins - 4),
            'run_state': run_state,
        })

    return Response({
        'train': TrainSerializer(train, context={'omit_route_stops': True}).data,
        'delay_min': delay_mins,
        'status_banner': (
            'Running On Time'
            if delay_mins == 0
            else f"Running late by {delay_mins} min · Last reported at {stops[current_idx].get('name', '')}"
            if stops
            else 'Running On Time'
        ),
        'current_station_code': stops[current_idx].get('code') if stops else train.origin_station.code,
        'timeline': timeline,
        'source': 'local_schedule',
    })


@api_view(['GET'])
@permission_classes([AllowAny])
def railradar_status_view(request):
    """Non-secret configuration status for RailRadar Live API."""
    base_url, _ = get_railradar_config()
    return Response({
        'configured': is_railradar_configured(),
        'base_url': base_url,
    })


def _normalize_railradar_route(raw_route):
    """Normalize RailRadar route stops into unified route_stops dictionaries."""
    stops = []
    for idx, st in enumerate(raw_route or [], start=1):
        station_info = st.get('station') if isinstance(st.get('station'), dict) else {}
        code = (station_info.get('code') or st.get('stationCode') or '').strip().upper()
        name = (station_info.get('name') or st.get('stationName') or code).strip()
        if not code:
            continue
        stops.append({
            'sequence': st.get('sequence') or idx,
            'code': code,
            'name': name,
            'arrival': st.get('arrival') or 'Source',
            'departure': st.get('departure') or 'Dest',
            'halt_min': st.get('haltMinutes') if st.get('haltMinutes') is not None else 0,
            'day': st.get('departureDay') or st.get('arrivalDay') or 1,
            'distance_km': round(float(st.get('distance') or 0), 1),
            'platform': st.get('platform') or '—',
        })
    return stops


def _slice_journey_stops(route_stops, from_code, to_code):
    """Return the ordered intermediate stops from from_code to to_code (inclusive)."""
    if not route_stops or not from_code or not to_code:
        return route_stops
    f_up = from_code.strip().upper()
    t_up = to_code.strip().upper()
    start_idx = next((i for i, s in enumerate(route_stops) if (s.get('code') or '').upper() == f_up), None)
    end_idx = next((i for i, s in enumerate(route_stops) if (s.get('code') or '').upper() == t_up), None)
    if start_idx is not None and end_idx is not None and start_idx <= end_idx:
        return route_stops[start_idx : end_idx + 1]
    return route_stops


@api_view(['GET'])
@permission_classes([AllowAny])
def train_schedule_view(request, train_number):
    from_code = (request.GET.get('from') or '').strip().upper()
    to_code = (request.GET.get('to') or '').strip().upper()

    train = Train.objects.filter(train_number=train_number).first()
    rr_cache_key = f"rail:rr_train_details:{train_number}"
    rr_details = cache.get(rr_cache_key)
    if rr_details is None and is_railradar_configured():
        rr_details = fetch_train_details(train_number)
        if rr_details is not None:
            cache.set(rr_cache_key, rr_details, 900)

    if rr_details and isinstance(rr_details.get('data'), dict):
        d = rr_details['data']
        base_payload = TrainSerializer(train).data if train else {
            'train_number': (d.get('train') or {}).get('number') or train_number,
            'name': (d.get('train') or {}).get('name') or f"Train {train_number}",
            'train_type': (d.get('train') or {}).get('type') or 'Express',
            'running_days': (d.get('train') or {}).get('runDays') or [],
            'distance_km': (d.get('train') or {}).get('distance') or 0,
        }
        normalized_stops = _normalize_railradar_route(d.get('route') or [])
        if normalized_stops:
            base_payload['route_stops'] = normalized_stops
        base_payload['journey_stops'] = _slice_journey_stops(
            base_payload.get('route_stops') or [], from_code, to_code
        )
        base_payload['railradar_coaches'] = (d.get('train') or {}).get('coachPosition') or ''
        base_payload['railradar_route'] = d.get('route') or []
        base_payload['source'] = 'railradar'
        return Response(base_payload)

    if not train:
        return Response({'error': 'Train not found'}, status=status.HTTP_404_NOT_FOUND)
    payload = TrainSerializer(train).data
    payload['journey_stops'] = _slice_journey_stops(
        payload.get('route_stops') or [], from_code, to_code
    )
    payload['source'] = 'local_schedule'
    return Response(payload)


@api_view(['GET'])
@permission_classes([AllowAny])
def refund_calculator_view(request):
    """Official IRCTC Cancellation & Refund Rules Calculator."""
    class_code = (request.GET.get('class_code') or '3A').upper()
    ticket_fare = Decimal(str(request.GET.get('fare') or '1500'))
    hours_before = float(request.GET.get('hours_before') or '36')
    ticket_status = (request.GET.get('status') or 'CNF').upper()

    if ticket_status in ('RAC', 'WL'):
        charge = Decimal('60.00')
        rule = 'RAC / Waitlisted ticket cancelled up to 30 min before departure: ₹60 clerkage per passenger'
    elif hours_before > 48:
        charge = FLAT_CANCEL_FEES.get(class_code, Decimal('180.00'))
        rule = f'> 48 hrs before departure: Flat cancellation charge ₹{charge} for class {class_code}'
    elif hours_before >= 12:
        min_flat = FLAT_CANCEL_FEES.get(class_code, Decimal('180.00'))
        charge = max(min_flat, (ticket_fare * Decimal('0.25')).quantize(Decimal('0.01')))
        rule = '48 hrs to 12 hrs before departure: 25% of base fare (subject to flat minimum)'
    elif hours_before >= 4:
        min_flat = FLAT_CANCEL_FEES.get(class_code, Decimal('180.00'))
        charge = max(min_flat, (ticket_fare * Decimal('0.50')).quantize(Decimal('0.01')))
        rule = '12 hrs to 4 hrs before departure: 50% of base fare'
    else:
        charge = ticket_fare
        rule = '< 4 hrs before departure (Confirmed): No refund unless TDR filed'

    refund = max(Decimal('0.00'), ticket_fare - charge).quantize(Decimal('0.01'))
    return Response({
        'class_code': class_code,
        'ticket_fare': str(ticket_fare),
        'cancellation_charge': str(min(ticket_fare, charge)),
        'estimated_refund': str(refund),
        'rule': rule,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def book_rail_ticket_view(request):
    # Enforce verified IRCTC User ID before allowing any train ticket booking
    if not getattr(request.user, 'irctc_verified', False) or not (getattr(request.user, 'irctc_user_id', '') or '').strip():
        return Response(
            {
                'error': 'IRCTC User ID verification required before booking a ticket. Verify your IRCTC ID with OTP first.',
                'code': 'irctc_verification_required',
            },
            status=status.HTTP_403_FORBIDDEN,
        )

    data = request.data
    train_number = (data.get('train_number') or '').strip()
    class_code = (data.get('class_code') or '3A').strip().upper()
    quota = (data.get('quota') or 'GN').strip().upper()
    travel_date_str = data.get('travel_date') or timezone.localdate().isoformat()
    passengers_data = data.get('passengers') or []
    infants_data = data.get('infants') or []
    payment_method = (data.get('payment_method') or 'upi').lower()

    auto_upgrade = bool(data.get('auto_upgrade', True))
    confirm_berth_only = bool(data.get('confirm_berth_only', False))
    vikalp_opted = bool(data.get('vikalp_opted', False))
    travel_insurance = bool(data.get('travel_insurance', True))
    concession = bool(data.get('concession', False))
    coach_preference = (data.get('coach_preference') or '').strip().upper()[:10]
    gst_details = data.get('gst_details') or {}

    if not train_number or not passengers_data:
        return Response({'error': 'train_number and passengers are required'}, status=status.HTTP_400_BAD_REQUEST)

    max_pax = 4 if quota in ('TQ', 'PT') else 6
    if len(passengers_data) > max_pax:
        return Response({'error': f'Maximum {max_pax} passengers allowed under {quota} quota per PNR'}, status=status.HTTP_400_BAD_REQUEST)

    if len(infants_data) > 2:
        return Response({'error': 'Maximum 2 infants without berth allowed per PNR'}, status=status.HTTP_400_BAD_REQUEST)

    if quota == 'SS':
        has_senior = any(
            (p.get('gender', 'male').lower() == 'male' and int(p.get('age', 0)) >= 60)
            or (p.get('gender', 'male').lower() == 'female' and int(p.get('age', 0)) >= 45)
            for p in passengers_data
        )
        if not has_senior:
            return Response(
                {'error': 'Senior Citizen (SS) quota requires Male >= 60 yrs or Female >= 45 yrs'},
                status=status.HTTP_400_BAD_REQUEST,
            )

    try:
        travel_date = datetime.strptime(travel_date_str, '%Y-%m-%d').date()
    except ValueError:
        return Response({'error': 'Invalid travel_date format (YYYY-MM-DD)'}, status=status.HTTP_400_BAD_REQUEST)

    if travel_date < timezone.localdate():
        return Response({'error': 'Travel date cannot be in the past'}, status=status.HTTP_400_BAD_REQUEST)

    # Validate each passenger's age, gender, and quota/concession eligibility
    eligible_seniors = 0
    has_ladies_eligible = False
    for idx, p in enumerate(passengers_data):
        try:
            pax_age = int(p.get('age'))
        except (TypeError, ValueError):
            return Response({'error': f'Invalid passenger age for passenger #{idx + 1}'}, status=status.HTTP_400_BAD_REQUEST)
        if pax_age < 0 or pax_age > 125:
            return Response({'error': 'Passenger age must be between 0 and 125'}, status=status.HTTP_400_BAD_REQUEST)
        pax_gender = str(p.get('gender') or 'male').strip().lower()
        if pax_gender not in ('male', 'female', 'other'):
            return Response({'error': f'Invalid gender for passenger #{idx + 1}'}, status=status.HTTP_400_BAD_REQUEST)
        if (pax_gender == 'male' and pax_age >= 60) or (pax_gender == 'female' and pax_age >= 45):
            eligible_seniors += 1
        if pax_gender == 'female' or pax_age < 12:
            has_ladies_eligible = True

    if quota == 'LD' and not has_ladies_eligible:
        return Response({'error': 'Ladies (LD) quota requires at least one female passenger or child under 12'}, status=status.HTTP_400_BAD_REQUEST)

    if concession and eligible_seniors == 0:
        return Response(
            {'error': 'Senior Citizen concession requires at least one eligible senior passenger (Male >= 60 or Female >= 45).'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    with transaction.atomic():
        firebase_id_token = (data.get('firebase_id_token') or '').strip()
        if (getattr(settings, 'FIREBASE_REQUIRE_BOOKING_OTP', True) and is_firebase_configured()) or firebase_id_token:
            try:
                verified_fb = verify_firebase_phone_id_token(
                    firebase_id_token,
                    purpose='booking',
                    expected_phone=(request.user.phone or ''),
                    max_auth_age_seconds=getattr(settings, 'FIREBASE_BOOKING_OTP_MAX_AGE_SECONDS', 300),
                    consume_single_use=True,
                    user=request.user,
                )
                if not request.user.phone:
                    request.user.phone = verified_fb['phone_number']
                    request.user.firebase_uid = request.user.firebase_uid or verified_fb['uid']
                    request.user.phone_verified = True
                    request.user.phone_verified_at = timezone.now()
                    request.user.save(update_fields=['phone', 'firebase_uid', 'phone_verified', 'phone_verified_at'])
            except FirebaseAuthError as exc:
                return Response(
                    {'error': str(exc), 'code': 'booking_otp_required'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        train = Train.objects.filter(train_number=train_number, is_active=True).first()
        if not train:
            return Response({'error': 'Train not found'}, status=status.HTTP_404_NOT_FOUND)

        cls_avail = TrainClassAvailability.objects.select_for_update().filter(
            train=train, class_code=class_code
        ).first()
        if not cls_avail:
            return Response({'error': f'Class {class_code} not available on train {train_number}'}, status=status.HTTP_400_BAD_REQUEST)

        num_pax = len(passengers_data)
        if confirm_berth_only and cls_avail.available_seats < num_pax:
            return Response(
                {'error': 'Confirmed berths unavailable for all passengers ("Book only if confirm berths" selected).'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from_code = (data.get('from_station_code') or train.origin_station.code).upper()
        to_code = (data.get('to_station_code') or train.destination_station.code).upper()
        boarding_code = (data.get('boarding_station_code') or from_code).upper()

        stops = [_normalize_stop_dict(s) for s in _get_stops_for_train(train)]
        fare_factor = Decimal('1.00')
        if stops:
            idx_from = next((i for i, s in enumerate(stops) if (s.get('code') or '').upper() == from_code), None)
            idx_to = next((i for i, s in enumerate(stops) if (s.get('code') or '').upper() == to_code), None)
            if idx_from is not None and idx_to is not None and idx_from < idx_to:
                seg_km = max(30, int(stops[idx_to].get('distance_km', train.distance_km)) - int(stops[idx_from].get('distance_km', 0)))
                fare_factor = Decimal(str(max(0.25, round(seg_km / max(1, train.distance_km), 2))))

        base_scaled = max(Decimal('35.00'), (cls_avail.base_fare * fare_factor).quantize(Decimal('0.01')))
        tatkal_add = Decimal('0.00')
        if quota == 'TQ':
            tatkal_add = cls_avail.tatkal_surcharge
        elif quota == 'PT':
            tatkal_add = (cls_avail.tatkal_surcharge * Decimal('1.50')).quantize(Decimal('0.01'))

        ticket_fare_sum = Decimal('0.00')
        for p in passengers_data:
            p_age = int(p.get('age'))
            p_gender = str(p.get('gender') or 'male').strip().lower()
            is_senior = (p_gender == 'male' and p_age >= 60) or (p_gender == 'female' and p_age >= 45)
            pax_base = max(Decimal('25.00'), (base_scaled * Decimal('0.50')).quantize(Decimal('0.01'))) if (concession and is_senior) else base_scaled
            ticket_fare_sum += (pax_base + tatkal_add)
        catering_amt = sum(
            MEAL_PRICE_MAP.get(p.get('meal_preference', 'No Food'), Decimal('0.00'))
            for p in passengers_data
        )
        insurance_amt = (Decimal('0.45') * num_pax) if travel_insurance else Decimal('0.00')
        convenience_fee = Decimal('35.40') if class_code in ('EC', 'CC', '1A', '2A', '3A', '3E') else Decimal('17.70')
        total_amount = (ticket_fare_sum + catering_amt + insurance_amt + convenience_fee).quantize(Decimal('0.01'))

        customer = request.user
        verification_receipt = None
        if payment_method == 'wallet':
            u = User.objects.select_for_update().get(pk=customer.pk)
            if u.wallet_balance < total_amount:
                return Response(
                    {'error': f'Insufficient wallet balance (₹{u.wallet_balance}). Need ₹{total_amount}. Recharge wallet or pay via UPI/Card with UTR verification.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            u.wallet_balance -= total_amount
            u.save(update_fields=['wallet_balance'])
        else:
            try:
                verification_receipt = verify_external_payment_utr(
                    payment_method=payment_method,
                    payment_app=data.get('payment_app') or '',
                    utr_number=data.get('utr_number') or data.get('transaction_ref'),
                    expected_amount=total_amount,
                    paid_amount=data.get('paid_amount'),
                    user=customer,
                    claim_reference=f"RAIL-{train.train_number}-{travel_date_str}",
                    dry_run=False,
                )
            except PaymentVerificationError as exc:
                return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        if cls_avail.available_seats >= num_pax:
            booking_status = 'confirmed'
            pax_status = 'CNF'
            cls_avail.available_seats -= num_pax
        elif cls_avail.available_seats > 0 or cls_avail.rac_count < 10:
            booking_status = 'rac'
            pax_status = f'RAC {cls_avail.rac_count + 1}'
            cls_avail.available_seats = max(0, cls_avail.available_seats - num_pax)
            cls_avail.rac_count += num_pax
        else:
            booking_status = 'waitlisted'
            pax_status = f'WL {cls_avail.wl_count + 1}'
            cls_avail.wl_count += num_pax
        cls_avail.save()

        booking = RailBooking.objects.create(
            customer=customer,
            train=train,
            travel_date=travel_date,
            class_code=class_code,
            quota=quota,
            from_station_code=from_code,
            to_station_code=to_code,
            boarding_station_code=boarding_code,
            total_amount=total_amount,
            catering_amount=catering_amt,
            convenience_fee=convenience_fee,
            payment_method=payment_method,
            status=booking_status,
            chart_prepared=False,
            auto_upgrade=auto_upgrade,
            confirm_berth_only=confirm_berth_only,
            vikalp_opted=vikalp_opted,
            travel_insurance=travel_insurance,
            coach_preference=coach_preference,
            gst_details=gst_details if isinstance(gst_details, dict) else {},
            infants=infants_data if isinstance(infants_data, list) else [],
        )

        # Sequential non-colliding coach + berth allocation for this train/date/class
        default_coach = coach_preference or f"{cls_avail.coach_prefix}1"
        taken_berths = set(
            RailPassenger.objects.filter(
                booking__train=train,
                booking__travel_date=travel_date,
                booking__class_code=class_code,
                coach=default_coach,
            ).exclude(current_status='CAN').values_list('berth_number', flat=True)
        )
        next_berth = 1
        allocated_berths = []
        for _ in passengers_data:
            while next_berth in taken_berths:
                next_berth += 1
            taken_berths.add(next_berth)
            allocated_berths.append(next_berth)

        for idx, p in enumerate(passengers_data):
            pref = p.get('berth_preference', 'No Preference')
            b_type = BERTH_CODE_MAP.get(pref, 'WS' if class_code in ('CC', 'EC', '2S') else 'LB')
            RailPassenger.objects.create(
                booking=booking,
                name=p.get('name', f'Passenger {idx + 1}'),
                age=int(p.get('age', 28)),
                gender=p.get('gender', 'male'),
                nationality=p.get('nationality', 'India'),
                berth_preference=pref,
                meal_preference=p.get('meal_preference', 'No Food'),
                coach=default_coach if booking_status == 'confirmed' else 'WAIT',
                berth_number=allocated_berths[idx] if booking_status == 'confirmed' else 0,
                berth_type=b_type,
                booking_status=pax_status,
                current_status=pax_status,
            )

        if payment_method == 'wallet':
            WalletTransaction.objects.create(
                user=u,
                tx_type='debit',
                amount=total_amount,
                description=f"IRCTC Rail PNR {booking.pnr_number} ({train.train_number} {class_code})",
                reference=booking.pnr_number,
                payment_app='Raftaar Wallet',
                status='completed',
                balance_after=u.wallet_balance,
            )
        elif verification_receipt:
            Payment.objects.create(
                provider=verification_receipt['payment_channel'],
                provider_order_id=f"order_RAIL_{booking.pnr_number}",
                provider_payment_id=verification_receipt['utr_number'],
                provider_signature=verification_receipt['verification_id'],
                amount=total_amount,
                currency='INR',
                status='captured',
            )

        recipient_email = customer.email or 'passenger@raftaar.travel'
        queue_notification(
            recipient=recipient_email,
            channel='email',
            template='rail_pnr_ticket',
            event_key=f"pnr_mail_{booking.pnr_number}",
            title=f"IRCTC Rail E-Ticket (ERS) Confirmed - PNR {booking.pnr_number}",
            body=(
                f"Hello {customer.get_full_name() or customer.username},\n\n"
                f"Your IRCTC Train Ticket is confirmed!\n"
                f"PNR: {booking.pnr_number}\n"
                f"Train: {train.train_number} {train.name}\n"
                f"Journey: {from_code} -> {to_code} (Boarding: {boarding_code})\n"
                f"Travel Date: {travel_date} | Class: {class_code} | Quota: {quota}\n"
                f"Status: {booking_status.upper()} | Total: INR {total_amount}\n"
            ),
        )

        queue_notification(
            recipient=customer.phone or recipient_email,
            channel='sms',
            template='rail_pnr_ticket',
            event_key=f"pnr_{booking.pnr_number}",
            title=f"PNR {booking.pnr_number} Booked",
            body=f"Train {train.train_number} {from_code}->{to_code} on {travel_date} ({class_code}/{quota}). Status: {booking_status.upper()}.",
        )

        log_audit(
            actor=customer,
            action='RAIL_TICKET_BOOKED',
            resource_type='RailBooking',
            resource_id=booking.pnr_number,
            details={'train': train.train_number, 'class': class_code, 'quota': quota, 'amount': str(total_amount)},
        )

    res_data = RailBookingSerializer(booking).data
    res_data['email_sent'] = True
    res_data['sent_to_email'] = recipient_email
    res_data['email_notice'] = f"Your IRCTC rail ticket (PNR {booking.pnr_number}) has been sent to {recipient_email}"
    return Response(res_data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsAuthenticatedUser])
def pnr_status_view(request, pnr_number):
    clean_pnr = pnr_number.strip()
    booking = RailBooking.objects.filter(pnr_number=clean_pnr).first()
    if booking:
        if request.user.role not in ('admin', 'operations_agent') and booking.customer_id != request.user.id:
            return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)
        return Response(RailBookingSerializer(booking).data)

    try:
        rr_pnr = fetch_live_pnr_status(clean_pnr)
    except ValueError:
        return Response({'error': 'Invalid PNR format'}, status=status.HTTP_400_BAD_REQUEST)
    if rr_pnr and isinstance(rr_pnr.get('data'), dict):
        d = rr_pnr['data']
        d['pnr_number'] = d.get('pnrNumber') or clean_pnr
        d['source'] = 'railradar'
        return Response(d)

    return Response({'error': f'No rail booking found for PNR {pnr_number}'}, status=status.HTTP_404_NOT_FOUND)


@api_view(['GET'])
@permission_classes([IsAuthenticatedUser])
def list_rail_bookings_view(request):
    user = request.user
    qs = RailBooking.objects.all()
    if user.role not in ('admin', 'operations_agent'):
        qs = qs.filter(customer=user)
    return Response({
        'count': qs.count(),
        'results': RailBookingSerializer(qs, many=True).data,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def change_boarding_point_view(request, pnr_number):
    booking = RailBooking.objects.filter(pnr_number=pnr_number.strip()).first()
    if not booking:
        return Response({'error': 'PNR not found'}, status=status.HTTP_404_NOT_FOUND)
    if request.user.role not in ('admin', 'operations_agent') and booking.customer_id != request.user.id:
        return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)
    if booking.status == 'cancelled':
        return Response({'error': 'Cannot change boarding point for cancelled PNR'}, status=status.HTTP_400_BAD_REQUEST)

    new_code = (request.data.get('boarding_station_code') or '').strip().upper()
    if not new_code:
        return Response({'error': 'boarding_station_code is required'}, status=status.HTTP_400_BAD_REQUEST)

    stops = [_normalize_stop_dict(s) for s in _get_stops_for_train(booking.train)]
    valid_codes = [s.get('code', '').upper() for s in stops]
    if valid_codes and new_code not in valid_codes:
        return Response({'error': f'{new_code} is not a scheduled stop on train {booking.train.train_number}'}, status=status.HTTP_400_BAD_REQUEST)

    booking.boarding_station_code = new_code
    booking.save(update_fields=['boarding_station_code'])
    log_audit(
        actor=request.user,
        action='RAIL_BOARDING_CHANGED',
        resource_type='RailBooking',
        resource_id=booking.pnr_number,
        details={'boarding_station_code': new_code},
    )
    return Response({
        'message': f'Boarding point updated to {new_code}',
        'booking': RailBookingSerializer(booking).data,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def vikalp_opt_view(request, pnr_number):
    """Opt / Update Vikalp alternate trains for a PNR."""
    booking = RailBooking.objects.filter(pnr_number=pnr_number.strip()).first()
    if not booking:
        return Response({'error': 'PNR not found'}, status=status.HTTP_404_NOT_FOUND)
    if request.user.role not in ('admin', 'operations_agent') and booking.customer_id != request.user.id:
        return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)

    trains = request.data.get('vikalp_trains') or []
    booking.vikalp_opted = True
    booking.vikalp_trains = list(trains)[:7]
    booking.save(update_fields=['vikalp_opted', 'vikalp_trains'])
    return Response({
        'message': f'Vikalp opted ({len(booking.vikalp_trains)} alternate train(s)) for PNR {booking.pnr_number}',
        'booking': RailBookingSerializer(booking).data,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def partial_cancel_rail_booking_view(request, pnr_number):
    passenger_ids = request.data.get('passenger_ids') or []
    with transaction.atomic():
        booking = RailBooking.objects.select_for_update().filter(pnr_number=pnr_number.strip()).first()
        if not booking:
            return Response({'error': 'PNR not found'}, status=status.HTTP_404_NOT_FOUND)
        if request.user.role not in ('admin', 'operations_agent') and booking.customer_id != request.user.id:
            return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)
        if booking.status == 'cancelled':
            return Response({'error': 'PNR is already cancelled'}, status=status.HTTP_400_BAD_REQUEST)

        active_pax = list(booking.passengers.select_for_update().exclude(current_status='CAN'))
        target_pax = active_pax if not passenger_ids else [p for p in active_pax if p.id in passenger_ids]

        if not target_pax:
            return Response({'error': 'No active passengers selected to cancel'}, status=status.HTTP_400_BAD_REQUEST)

        total_pax = max(1, booking.passengers.count())
        per_pax_gross = ((booking.total_amount - booking.convenience_fee) / Decimal(total_pax)).quantize(Decimal('0.01'))
        cancel_count = len(target_pax)
        if booking.quota in ('TQ', 'PT') and booking.status == 'confirmed':
            refund_amt = Decimal('0.00')
        else:
            flat_fee = FLAT_CANCEL_FEES.get(booking.class_code, Decimal('120.00'))
            deduction = flat_fee * cancel_count
            refund_amt = max(Decimal('0.00'), (per_pax_gross * cancel_count) - deduction).quantize(Decimal('0.01'))

        cnf_cancelled = 0
        rac_cancelled = 0
        wl_cancelled = 0
        for p in target_pax:
            st = (p.current_status or '').upper()
            if st == 'CNF':
                cnf_cancelled += 1
            elif st.startswith('RAC'):
                rac_cancelled += 1
            elif st.startswith('WL'):
                wl_cancelled += 1
            p.current_status = 'CAN'
            p.save(update_fields=['current_status'])

        remaining_active = booking.passengers.exclude(current_status='CAN').count()
        booking.refund_amount = (booking.refund_amount + refund_amt).quantize(Decimal('0.01'))
        if remaining_active == 0:
            booking.status = 'cancelled'
            booking.cancelled_at = timezone.now()
        booking.save()

        cls_avail = TrainClassAvailability.objects.select_for_update().filter(
            train=booking.train, class_code=booking.class_code
        ).first()
        if cls_avail:
            if rac_cancelled:
                cls_avail.rac_count = max(0, cls_avail.rac_count - rac_cancelled)
            if wl_cancelled:
                cls_avail.wl_count = max(0, cls_avail.wl_count - wl_cancelled)
            if cnf_cancelled:
                cls_avail.available_seats += cnf_cancelled
            cls_avail.save()

            if cnf_cancelled > 0:
                wl_pax = list(
                    RailPassenger.objects.select_for_update().filter(
                        booking__train=booking.train,
                        booking__travel_date=booking.travel_date,
                        booking__class_code=booking.class_code,
                        current_status__regex=r'^(RAC|WL)',
                    ).order_by('booking__created_at', 'id')[:cnf_cancelled]
                )
                for wp in wl_pax:
                    wp.current_status = 'CNF'
                    if wp.coach == 'WAIT':
                        wp.coach = f"{cls_avail.coach_prefix}1"
                        wp.berth_number = wp.berth_number or 12
                    wp.save(update_fields=['current_status', 'coach', 'berth_number'])
                    cls_avail.available_seats = max(0, cls_avail.available_seats - 1)
                    cls_avail.save(update_fields=['available_seats'])
                    if not wp.booking.passengers.exclude(current_status='CNF').exclude(current_status='CAN').exists():
                        wp.booking.status = 'confirmed'
                        wp.booking.save(update_fields=['status'])

        if booking.payment_method == 'wallet' and refund_amt > 0:
            u = User.objects.select_for_update().get(pk=booking.customer_id)
            u.wallet_balance += refund_amt
            u.save(update_fields=['wallet_balance'])
            WalletTransaction.objects.create(
                user=u,
                tx_type='refund',
                amount=refund_amt,
                description=f"IRCTC cancellation refund ({cancel_count} pax) PNR {booking.pnr_number}",
                reference=booking.pnr_number,
                balance_after=u.wallet_balance,
            )

        log_audit(
            actor=request.user,
            action='RAIL_TICKET_CANCELLED',
            resource_type='RailBooking',
            resource_id=booking.pnr_number,
            details={'cancelled_pax': cancel_count, 'refund_amount': str(refund_amt)},
        )

    return Response({
        'message': f"Cancelled {cancel_count} passenger(s) on PNR {booking.pnr_number}. Refund ₹{refund_amt}",
        'refund_amount': str(refund_amt),
        'booking': RailBookingSerializer(booking).data,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def cancel_rail_booking_view(request, pnr_number):
    return partial_cancel_rail_booking_view(request._request, pnr_number)


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def file_tdr_view(request, pnr_number):
    booking = RailBooking.objects.filter(pnr_number=pnr_number.strip()).first()
    if not booking:
        return Response({'error': 'PNR not found'}, status=status.HTTP_404_NOT_FOUND)
    if request.user.role not in ('admin', 'operations_agent') and booking.customer_id != request.user.id:
        return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)
    if booking.tdr_filed:
        return Response({'error': 'TDR has already been filed for this PNR'}, status=status.HTTP_400_BAD_REQUEST)

    reason = (request.data.get('reason') or TDR_REASONS[0]).strip()
    booking.tdr_filed = True
    booking.tdr_reason = reason[:120]
    booking.tdr_status = 'Submitted for Railway Verification'
    booking.save(update_fields=['tdr_filed', 'tdr_reason', 'tdr_status'])

    log_audit(
        actor=request.user,
        action='RAIL_TDR_FILED',
        resource_type='RailBooking',
        resource_id=booking.pnr_number,
        details={'reason': booking.tdr_reason},
    )
    return Response({
        'message': f'TDR filed for PNR {booking.pnr_number}',
        'booking': RailBookingSerializer(booking).data,
    })


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticatedUser])
def e_catering_view(request):
    if request.method == 'GET':
        orders = RailCateringOrder.objects.filter(booking__customer=request.user)
        return Response({
            'menu': ECATERING_MENU,
            'tdr_reasons': TDR_REASONS,
            'orders': RailCateringOrderSerializer(orders, many=True).data,
        })

    data = request.data
    pnr_number = (data.get('pnr_number') or '').strip()
    station_code = (data.get('station_code') or '').strip().upper()
    station_name = (data.get('station_name') or station_code).strip()
    items = data.get('items') or []
    payment_method = (data.get('payment_method') or 'wallet').lower()

    if not pnr_number or not station_code or not items:
        return Response({'error': 'pnr_number, station_code, and items are required'}, status=status.HTTP_400_BAD_REQUEST)

    booking = RailBooking.objects.filter(pnr_number=pnr_number).first()
    if not booking:
        return Response({'error': f'PNR {pnr_number} not found'}, status=status.HTTP_404_NOT_FOUND)
    if request.user.role not in ('admin', 'operations_agent') and booking.customer_id != request.user.id:
        return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)
    if booking.status == 'cancelled':
        return Response({'error': 'Cannot order food on a cancelled PNR'}, status=status.HTTP_400_BAD_REQUEST)

    menu_by_id = {m['id']: m for m in ECATERING_MENU}
    menu_by_name = {m['name'].lower(): m for m in ECATERING_MENU}
    sanitized_items = []
    total_amount = Decimal('0.00')
    for it in items:
        menu_item = menu_by_id.get(it.get('id')) or menu_by_name.get((it.get('name') or '').strip().lower())
        if not menu_item:
            return Response({'error': f"Invalid catering menu item: {it.get('name') or it.get('id')}"}, status=status.HTTP_400_BAD_REQUEST)
        qty = max(1, min(10, int(it.get('qty', 1))))
        item_price = Decimal(str(menu_item['price']))
        total_amount += item_price * qty
        sanitized_items.append({
            'id': menu_item['id'],
            'name': menu_item['name'],
            'qty': qty,
            'price': float(item_price),
        })
    total_amount = total_amount.quantize(Decimal('0.01'))
    if total_amount <= 0:
        return Response({'error': 'Select at least one meal item'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        if payment_method == 'wallet':
            u = User.objects.select_for_update().get(pk=request.user.pk)
            if u.wallet_balance < total_amount:
                return Response({'error': f'Insufficient wallet balance (₹{u.wallet_balance})'}, status=status.HTTP_400_BAD_REQUEST)
            u.wallet_balance -= total_amount
            u.save(update_fields=['wallet_balance'])
        else:
            try:
                verify_external_payment_utr(
                    payment_method=payment_method,
                    payment_app=data.get('payment_app') or '',
                    utr_number=data.get('utr_number') or data.get('transaction_ref'),
                    expected_amount=total_amount,
                    paid_amount=data.get('paid_amount'),
                    user=request.user,
                    claim_reference=f"CATERING-{pnr_number}",
                    dry_run=False,
                )
            except PaymentVerificationError as exc:
                return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        order = RailCateringOrder.objects.create(
            booking=booking,
            station_code=station_code,
            station_name=station_name,
            items=sanitized_items,
            total_amount=total_amount,
            payment_method=payment_method,
            status='confirmed',
        )

        if payment_method == 'wallet':
            WalletTransaction.objects.create(
                user=u,
                tx_type='debit',
                amount=total_amount,
                description=f"IRCTC E-Catering {order.order_reference} @ {station_code}",
                reference=order.order_reference,
                balance_after=u.wallet_balance,
            )

    return Response(RailCateringOrderSerializer(order).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticatedUser])
def retiring_room_view(request):
    """IRCTC Retiring Room / Executive Lounge booking at railway stations using PNR."""
    if request.method == 'GET':
        qs = RetiringRoomBooking.objects.filter(customer=request.user)
        return Response({
            'room_types': RETIRING_ROOM_TYPES,
            'bookings': RetiringRoomBookingSerializer(qs, many=True).data,
        })

    data = request.data
    pnr_number = (data.get('pnr_number') or '').strip()
    station_code = (data.get('station_code') or '').strip().upper()
    room_type = (data.get('room_type') or RETIRING_ROOM_TYPES[0]['type']).strip()
    duration_hours = int(data.get('duration_hours') or 12)
    payment_method = (data.get('payment_method') or 'wallet').lower()

    booking = RailBooking.objects.filter(pnr_number=pnr_number).first()
    if not booking:
        return Response({'error': f'PNR {pnr_number} not found'}, status=status.HTTP_404_NOT_FOUND)
    if request.user.role not in ('admin', 'operations_agent') and booking.customer_id != request.user.id:
        return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)
    if booking.status == 'cancelled':
        return Response({'error': 'Cannot book Retiring Room for a cancelled PNR'}, status=status.HTTP_400_BAD_REQUEST)

    station = RailwayStation.objects.filter(code=station_code).first()
    room_spec = next((r for r in RETIRING_ROOM_TYPES if r['type'] == room_type), RETIRING_ROOM_TYPES[0])
    rate_key = 'rate_48h' if duration_hours >= 48 else ('rate_24h' if duration_hours >= 24 else 'rate_12h')
    total_amount = Decimal(str(room_spec[rate_key])).quantize(Decimal('0.01'))

    with transaction.atomic():
        if payment_method == 'wallet':
            u = User.objects.select_for_update().get(pk=request.user.pk)
            if u.wallet_balance < total_amount:
                return Response({'error': f'Insufficient wallet balance (₹{u.wallet_balance})'}, status=status.HTTP_400_BAD_REQUEST)
            u.wallet_balance -= total_amount
            u.save(update_fields=['wallet_balance'])
        else:
            try:
                verify_external_payment_utr(
                    payment_method=payment_method,
                    payment_app=data.get('payment_app') or '',
                    utr_number=data.get('utr_number') or data.get('transaction_ref'),
                    expected_amount=total_amount,
                    paid_amount=data.get('paid_amount'),
                    user=request.user,
                    claim_reference=f"RROOM-{pnr_number}",
                    dry_run=False,
                )
            except PaymentVerificationError as exc:
                return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        rr = RetiringRoomBooking.objects.create(
            rail_booking=booking,
            customer=request.user,
            station_code=station_code,
            station_name=station.name if station else station_code,
            room_type=room_spec['type'],
            duration_hours=duration_hours,
            check_in_date=booking.travel_date,
            total_amount=total_amount,
            payment_method=payment_method,
            status='confirmed',
        )

        if payment_method == 'wallet':
            WalletTransaction.objects.create(
                user=u,
                tx_type='debit',
                amount=total_amount,
                description=f"IRCTC Retiring Room {rr.booking_ref} @ {station_code}",
                reference=rr.booking_ref,
                balance_after=u.wallet_balance,
            )

    return Response(RetiringRoomBookingSerializer(rr).data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticatedUser])
def rail_madad_view(request):
    """IRCTC Rail Madad (139 / Grievance & Assistance) linked to PNR."""
    if request.method == 'GET':
        cases = SupportCase.objects.filter(user=request.user, subject__startswith='Rail Madad').order_by('-created_at')
        items = [
            {
                'case_number': c.case_number,
                'subject': c.subject,
                'description': c.description,
                'status': c.status,
                'resolution_notes': c.resolution_notes,
                'created_at': c.created_at,
            }
            for c in cases
        ]
        return Response({'complaints': items})

    data = request.data
    pnr_number = (data.get('pnr_number') or '').strip()
    issue_type = (data.get('issue_type') or 'Coach Cleanliness / Water').strip()
    description = (data.get('description') or '').strip()
    if not description:
        return Response({'error': 'Describe your issue for Rail Madad assistance'}, status=status.HTTP_400_BAD_REQUEST)

    case_num = f"MADAD-{secrets.token_hex(3).upper()}"
    sc = SupportCase.objects.create(
        case_number=case_num,
        user=request.user,
        subject=f"Rail Madad · PNR {pnr_number or 'General'} — {issue_type}",
        description=description,
        priority='high' if 'Medical' in issue_type or 'Security' in issue_type else 'medium',
        status='open',
    )
    return Response(
        {
            'case_number': sc.case_number,
            'status': sc.status,
            'message': f'Rail Madad complaint {sc.case_number} registered. Control room notified (Helpline 139).',
        },
        status=status.HTTP_201_CREATED,
    )


@api_view(['GET'])
@permission_classes([IsAuthenticatedUser])
def download_rail_pdf_view(request, pnr_number):
    """Download an executive IRCTC Electronic Reservation Slip (ERS) PDF for a PNR."""
    booking = RailBooking.objects.filter(pnr_number=pnr_number.strip()).first()
    if not booking:
        raise Http404("Rail booking PNR not found")
    if request.user.role not in ('admin', 'operations_agent') and booking.customer_id != request.user.id:
        return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)
    pdf_abs_path = generate_rail_pdf_ticket(booking)
    return FileResponse(
        open(pdf_abs_path, 'rb'),
        content_type='application/pdf',
        filename=f"IRCTC_ERS_{booking.pnr_number}.pdf",
    )
