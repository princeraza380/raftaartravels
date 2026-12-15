from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework import status
from decimal import Decimal
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from datetime import timedelta, datetime
from .models import Trip, Seat, Route, Operator, Stop
from .serializers import TripListSerializer, TripDetailSerializer, SeatSerializer
from .city_directory import search_all_cities, get_catalog_stats, find_nearest_city
from .redbus_catalog import ensure_bus_corridor, _create_seats_for_trip
from . import adivaha


def _parse_adivaha_dt(raw_str, fallback_dt):
    raw = (raw_str or '').strip()
    for fmt in ('%Y-%m-%dT%H:%M:%S', '%Y-%m-%d %H:%M:%S', '%m/%d/%Y %H:%M:%S', '%d/%m/%Y %H:%M:%S'):
        try:
            naive = datetime.strptime(raw[:19], fmt)
            return timezone.make_aware(naive, timezone.get_current_timezone())
        except ValueError:
            continue
    return fallback_dt


def _sync_adivaha_trip(res_item, trace_id, origin_label, dest_label):
    """Persist/refresh an Adivaha busSearch result into local Trip/Route/Operator/Seat rows."""
    r_idx = str(res_item.get('ResultIndex') or '1')
    op_id = str(res_item.get('OperatorId') or r_idx)
    op_name = (res_item.get('TravelName') or res_item.get('ServiceName') or f"Coach Operator {op_id}").strip()[:150]
    op, _ = Operator.objects.get_or_create(
        code=f"ADV-{op_id}"[:50],
        defaults={'name': op_name, 'rating': Decimal('4.75'), 'is_active': True},
    )

    o_name = (origin_label or 'Origin').strip().title()[:100]
    d_name = (dest_label or 'Destination').strip().title()[:100]
    route, _ = Route.objects.get_or_create(
        origin_city=o_name,
        destination_city=d_name,
        defaults={'distance_km': Decimal('350.0'), 'estimated_duration_hours': Decimal('7.5'), 'is_active': True},
    )

    dep_dt = _parse_adivaha_dt(res_item.get('DepartureTime'), timezone.now() + timedelta(hours=4))
    arr_dt = _parse_adivaha_dt(res_item.get('ArrivalTime'), dep_dt + timedelta(hours=7))
    if arr_dt <= dep_dt:
        arr_dt = dep_dt + timedelta(hours=6)

    bp_list = res_item.get('BoardingPointsDetails') or []
    dp_list = res_item.get('DroppingPointsDetails') or []
    bp_name = (bp_list[0].get('CityPointName') or bp_list[0].get('CityPointLocation')) if bp_list else f"{o_name} Central Bus Stand"
    dp_name = (dp_list[-1].get('CityPointName') or dp_list[-1].get('CityPointLocation')) if dp_list else f"{d_name} Central Terminal"

    for idx, bp in enumerate(bp_list[:4], start=1):
        Stop.objects.get_or_create(
            route=route,
            stop_order=idx,
            defaults={
                'stop_name': (bp.get('CityPointName') or bp_name)[:150],
                'location_ref': (bp.get('CityPointLocation') or o_name)[:255],
                'arrival_offset_mins': (idx - 1) * 15,
                'departure_offset_mins': (idx - 1) * 15 + 5,
            },
        )
    for idx, dp in enumerate(dp_list[:4], start=10):
        Stop.objects.get_or_create(
            route=route,
            stop_order=idx,
            defaults={
                'stop_name': (dp.get('CityPointName') or dp_name)[:150],
                'location_ref': (dp.get('CityPointLocation') or d_name)[:255],
                'arrival_offset_mins': 300 + (idx - 10) * 15,
                'departure_offset_mins': 305 + (idx - 10) * 15,
            },
        )

    bp_price = res_item.get('BusPrice') or {}
    raw_fare = bp_price.get('PublishedPrice') or bp_price.get('OfferedPrice') or bp_price.get('BasePrice') or 699
    base_fare = Decimal(str(max(120, round(float(raw_fare), 2))))

    raw_type = (res_item.get('BusType') or '').lower()
    if 'electric' in raw_type or 'ev' in raw_type:
        bus_type = 'electric_ac'
    elif 'sleeper' in raw_type and 'semi' not in raw_type:
        bus_type = 'ac_sleeper'
    else:
        bus_type = 'ac_semi_sleeper'

    amenities = ['M-Ticket', 'Charging Point']
    if res_item.get('LiveTrackingAvailable'):
        amenities.append('Live GPS Tracking')
    if 'a/c' in raw_type or 'ac' in raw_type:
        amenities.append('AC Climate Control')

    route_id = str(res_item.get('RouteId') or r_idx)
    trip_num = f"ADV-{route_id[:16]}-{dep_dt.strftime('%d%H%M')}"[:50]
    inv_source = f"adv:{trace_id}:{r_idx}"[:50]

    trip, created = Trip.objects.update_or_create(
        trip_number=trip_num,
        defaults={
            'route': route,
            'operator': op,
            'bus_type': bus_type,
            'departure_datetime': dep_dt,
            'arrival_datetime': arr_dt,
            'boarding_point': str(bp_name)[:200],
            'dropping_point': str(dp_name)[:200],
            'base_fare': base_fare,
            'currency': bp_price.get('CurrencyCode') or 'INR',
            'amenities': amenities,
            'status': 'scheduled',
            'inventory_source': inv_source,
        },
    )
    if not trip.seats.exists():
        _create_seats_for_trip(trip, base_fare)

    cache.set(
        f"adivaha_trip:{trip.id}",
        {
            'trace_id': trace_id,
            'result_index': r_idx,
            'origin_name': o_name,
            'destination_name': d_name,
            'depart_date': dep_dt.strftime('%Y-%m-%d'),
            'boarding_points': bp_list,
            'dropping_points': dp_list,
            'id_proof_required': bool(res_item.get('IdProofRequired', False)),
        },
        timeout=900,  # 15 min TraceId window
    )
    return trip

@api_view(['GET'])
@permission_classes([AllowAny])
def search_trips_view(request):
    origin = request.GET.get('origin', '').strip()
    destination = request.GET.get('destination', '').strip()
    travel_date = request.GET.get('date', '').strip()
    bus_type = request.GET.get('bus_type', '').strip()
    departure_window = request.GET.get('departure_window', '').strip().lower()
    amenity_filter = request.GET.get('amenity', '').strip().lower()
    primo_only = request.GET.get('primo', '').lower() in ('1', 'true', 'yes')
    sort_by = request.GET.get('sort_by', 'departure').strip().lower()

    parsed_date = None
    if travel_date:
        try:
            parsed_date = datetime.strptime(travel_date, '%Y-%m-%d').date()
        except ValueError:
            parsed_date = None

    def _build_qs():
        now = timezone.now()
        qs = Trip.objects.filter(status='scheduled')
        if parsed_date:
            qs = qs.filter(departure_datetime__date=parsed_date)
        else:
            qs = qs.filter(departure_datetime__gte=now)

        if origin:
            exact_o = qs.filter(route__origin_city__iexact=origin)
            qs = exact_o if exact_o.exists() else qs.filter(route__origin_city__icontains=origin)
        if destination:
            exact_d = qs.filter(route__destination_city__iexact=destination)
            qs = exact_d if exact_d.exists() else qs.filter(route__destination_city__icontains=destination)
        return qs

    # 1. Try Adivaha Live Bus Inventory when ADIVAHA_PID & ADIVAHA_API_KEY are configured
    adv_trips = []
    if origin and destination and adivaha.is_adivaha_configured():
        o_cid = adivaha.resolve_city_id(origin)
        d_cid = adivaha.resolve_city_id(destination)
        search_date_str = (parsed_date or timezone.localdate() + timedelta(days=1)).isoformat()
        if o_cid and d_cid:
            adv_res = adivaha.bus_search(o_cid, d_cid, search_date_str)
            if adv_res and adv_res.get('results'):
                for r_item in adv_res['results'][:25]:
                    t_obj = _sync_adivaha_trip(r_item, adv_res['trace_id'], adv_res.get('origin') or origin, adv_res.get('destination') or destination)
                    adv_trips.append(t_obj.id)

    trips = _build_qs()
    if adv_trips:
        trips = trips.filter(id__in=adv_trips)
    # Dynamic RedBus corridor provisioning fallback if Adivaha isn't configured or returned 0
    elif trips.count() < 2 and origin and destination:
        ensure_bus_corridor(origin, destination, parsed_date)
        trips = _build_qs()

    if bus_type:
        trips = trips.filter(bus_type=bus_type)
    if primo_only:
        trips = trips.filter(operator__rating__gte=4.8)

    if sort_by == 'fare_asc':
        trips = trips.order_by('base_fare')
    elif sort_by == 'fare_desc':
        trips = trips.order_by('-base_fare')
    elif sort_by == 'rating':
        trips = trips.order_by('-operator__rating')
    else:
        trips = trips.order_by('departure_datetime')

    trip_list = list(trips)
    if departure_window in ('morning', 'afternoon', 'evening', 'night'):
        ist_tz = timezone.get_current_timezone()
        if departure_window == 'morning':
            trip_list = [t for t in trip_list if 5 <= timezone.localtime(t.departure_datetime, ist_tz).hour < 12]
        elif departure_window == 'afternoon':
            trip_list = [t for t in trip_list if 12 <= timezone.localtime(t.departure_datetime, ist_tz).hour < 17]
        elif departure_window == 'evening':
            trip_list = [t for t in trip_list if 17 <= timezone.localtime(t.departure_datetime, ist_tz).hour < 21]
        elif departure_window == 'night':
            trip_list = [
                t for t in trip_list
                if timezone.localtime(t.departure_datetime, ist_tz).hour >= 21
                or timezone.localtime(t.departure_datetime, ist_tz).hour < 5
            ]

    if amenity_filter:
        trip_list = [
            t for t in trip_list
            if any(amenity_filter in (a or '').lower() for a in (t.amenities or []))
        ]

    serializer = TripListSerializer(trip_list, many=True)
    return Response({
        'count': len(trip_list),
        'results': serializer.data
    })


@api_view(['GET'])
@permission_classes([AllowAny])
def reverse_geocode_view(request):
    """
    Unified location resolver for Web & Android APK:
    - ?lat=...&lng=... : Reverse-geocode GPS coordinates to readable address & nearest city
    - ?q=...           : Forward-geocode city / landmark / street query to {lat, lng, city, address}
    - ?auto=1          : Network/IP geolocation fallback when browser GPS is unavailable/blocked
    """
    import json
    import urllib.parse
    import urllib.request

    q = (request.GET.get('q') or '').strip()
    auto = (request.GET.get('auto') or '').strip().lower() in ('1', 'true', 'yes')

    if q:
        local_hits = search_all_cities(query=q, limit=3, india_only=False)
        if not local_hits and ',' in q:
            for part in reversed([p.strip() for p in q.split(',') if p.strip()]):
                local_hits = search_all_cities(query=part, limit=2, india_only=False)
                if local_hits:
                    break

        best_local = local_hits[0] if local_hits else None
        try:
            url = (
                "https://nominatim.openstreetmap.org/search?format=json&limit=1"
                f"&countrycodes=in&q={urllib.parse.quote(q)}"
            )
            req = urllib.request.Request(url, headers={'User-Agent': 'RaftaarTravel/1.0'})
            with urllib.request.urlopen(req, timeout=2.5) as resp:
                hits = json.loads(resp.read().decode('utf-8'))
                if hits:
                    h = hits[0]
                    lat = float(h['lat'])
                    lng = float(h['lon'])
                    nearest = find_nearest_city(lat, lng)
                    parts = [p.strip() for p in (h.get('display_name') or q).split(',')]
                    addr = ', '.join(parts[:3]) if len(parts) >= 3 else (h.get('display_name') or q)
                    return Response({
                        'lat': round(lat, 6),
                        'lng': round(lng, 6),
                        'address': addr,
                        'city': nearest['name'] if nearest else (best_local['name'] if best_local else q),
                        'source': 'nominatim',
                    })
        except Exception:
            pass

        if best_local:
            return Response({
                'lat': round(float(best_local['lat']), 6),
                'lng': round(float(best_local['lng']), 6),
                'address': f"{best_local['name']}, {best_local['country']}",
                'city': best_local['name'],
                'source': 'catalog',
            })

        return Response({
            'lat': 28.6139,
            'lng': 77.2090,
            'address': q,
            'city': q,
            'source': 'fallback',
        })

    if auto and not (request.GET.get('lat') and request.GET.get('lng')):
        import ipaddress
        lat, lng, city, address = 28.6139, 77.2090, 'New Delhi', 'Connaught Place, New Delhi'
        remote_ip = (request.META.get('REMOTE_ADDR') or '').strip()
        try:
            ip_obj = ipaddress.ip_address(remote_ip)
            if ip_obj.is_global:
                safe_ip = urllib.parse.quote(str(ip_obj), safe='')
                url = f"https://ipapi.co/{safe_ip}/json/"
                req = urllib.request.Request(url, headers={'User-Agent': 'RaftaarTravel/1.0'})
                with urllib.request.urlopen(req, timeout=2.0) as resp:
                    geo = json.loads(resp.read().decode('utf-8'))
                    g_lat = geo.get('latitude') or geo.get('lat')
                    g_lon = geo.get('longitude') or geo.get('lon')
                    if g_lat and g_lon:
                        lat = round(float(g_lat), 6)
                        lng = round(float(g_lon), 6)
                        city = geo.get('city') or city
                        region = geo.get('region') or geo.get('regionName') or ''
                        address = f"{city}, {region}" if region else city
        except Exception:
            pass
        return Response({
            'lat': lat,
            'lng': lng,
            'address': address,
            'city': city,
            'source': 'network',
        })

    try:
        lat = float(request.GET.get('lat'))
        lng = float(request.GET.get('lng'))
    except (TypeError, ValueError):
        return Response({'error': 'Valid lat and lng query parameters are required'}, status=status.HTTP_400_BAD_REQUEST)

    nearest = find_nearest_city(lat, lng)
    address = f"{nearest['name']}, {nearest['country']}" if nearest else f"{lat:.4f}, {lng:.4f}"
    try:
        url = f"https://nominatim.openstreetmap.org/reverse?format=json&lat={lat}&lon={lng}&zoom=16"
        req = urllib.request.Request(url, headers={'User-Agent': 'RaftaarTravel/1.0'})
        with urllib.request.urlopen(req, timeout=3) as resp:
            payload = json.loads(resp.read().decode('utf-8'))
            disp = payload.get('display_name')
            if disp:
                parts = [p.strip() for p in disp.split(',')]
                address = ', '.join(parts[:3]) if len(parts) >= 3 else disp
    except Exception:
        pass

    return Response({
        'lat': lat,
        'lng': lng,
        'address': address,
        'city': nearest['name'] if nearest else '',
        'source': 'gps',
    })

@api_view(['GET'])
@permission_classes([AllowAny])
def trip_detail_view(request, trip_id):
    try:
        trip = Trip.objects.get(id=trip_id)
    except Trip.DoesNotExist:
        return Response({'error': 'Trip not found'}, status=status.HTTP_404_NOT_FOUND)

    # Clean up expired holds
    now = timezone.now()
    Seat.objects.filter(trip=trip, status='held', hold_expires_at__lt=now).update(
        status='available', hold_session_id=None, hold_expires_at=None
    )

    # Sync real-time seat matrix from Adivaha if this trip uses live Adivaha inventory
    if (trip.inventory_source or '').startswith('adv:') and adivaha.is_adivaha_configured():
        parts = trip.inventory_source.split(':', 2)
        if len(parts) == 3:
            _, trace_id, result_index = parts
            layout_res = adivaha.get_seat_layout(result_index, trace_id)
            seat_rows = ((layout_res or {}).get('SeatLayoutDetails') or {}).get('SeatLayout', {}).get('SeatDetails') or []
            raw_seat_map = {}
            for row_arr in seat_rows:
                if not isinstance(row_arr, list):
                    continue
                for s_item in row_arr:
                    s_name = str(s_item.get('SeatName') or s_item.get('SeatIndex') or '').strip()[:10]
                    if not s_name:
                        continue
                    s_price = s_item.get('SeatFare') or (s_item.get('Price') or {}).get('PublishedPrice') or float(trip.base_fare)
                    is_upper = bool(s_item.get('IsUpper'))
                    is_avail = bool(s_item.get('SeatStatus', True))
                    s_type = 'seater' if int(s_item.get('SeatType') or 1) == 1 else 'single_sleeper'
                    seat_obj, _ = Seat.objects.get_or_create(
                        trip=trip,
                        seat_label=s_name,
                        defaults={'deck': 'upper' if is_upper else 'lower', 'seat_type': s_type, 'price': Decimal(str(round(float(s_price), 2)))},
                    )
                    if seat_obj.status != 'held':
                        seat_obj.status = 'available' if is_avail else 'booked'
                    seat_obj.deck = 'upper' if is_upper else 'lower'
                    seat_obj.price = Decimal(str(round(float(s_price), 2)))
                    seat_obj.save()
                    raw_seat_map[s_name] = s_item
            if raw_seat_map:
                cache.set(f"adivaha_seats:{trip.id}", raw_seat_map, timeout=900)

    serializer = TripDetailSerializer(trip)
    return Response(serializer.data)


@api_view(['GET'])
@permission_classes([AllowAny])
def adivaha_status_view(request):
    """Non-secret status check for Adivaha Bus API."""
    base_url, _, _, mode = adivaha.get_adivaha_config()
    return Response({
        'configured': adivaha.is_adivaha_configured(),
        'base_url': base_url,
        'mode': mode,
    })

@api_view(['POST'])
@permission_classes([AllowAny])
def hold_seats_view(request, trip_id):
    """
    Temporary seat hold with 5-minute expiry to prevent double-booking.
    """
    seat_ids = request.data.get('seat_ids', [])
    session_id = (request.data.get('session_id') or '').strip()

    if not seat_ids or not session_id:
        return Response({'error': 'seat_ids and session_id are required'}, status=status.HTTP_400_BAD_REQUEST)

    unique_seat_ids = list(dict.fromkeys(seat_ids))
    now = timezone.now()
    with transaction.atomic():
        seats = list(Seat.objects.select_for_update().filter(trip_id=trip_id, id__in=unique_seat_ids))
        if len(seats) != len(unique_seat_ids):
            return Response({'error': 'One or more invalid seats'}, status=status.HTTP_400_BAD_REQUEST)

        for s in seats:
            if s.status == 'booked' or (not s.is_currently_available() and s.hold_session_id != session_id):
                return Response({
                    'error': f"Seat {s.seat_label} is no longer available. Please select another seat."
                }, status=status.HTTP_409_CONFLICT)

        expires_at = now + timedelta(minutes=5)
        for s in seats:
            s.status = 'held'
            s.hold_session_id = session_id
            s.hold_expires_at = expires_at
            s.version += 1
            s.save()

    return Response({
        'message': f'{len(seats)} seat(s) held successfully',
        'session_id': session_id,
        'expires_at': expires_at.isoformat(),
        'seats': SeatSerializer(seats, many=True).data
    })

@api_view(['POST'])
@permission_classes([AllowAny])
def release_seats_view(request, trip_id):
    seat_ids = request.data.get('seat_ids', [])
    session_id = (request.data.get('session_id') or '').strip()

    if not seat_ids or not session_id:
        return Response({'error': 'seat_ids and session_id are required'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        seats = Seat.objects.select_for_update().filter(
            trip_id=trip_id,
            id__in=seat_ids,
            status='held',
            hold_session_id=session_id,
        )
        for s in seats:
            s.release_hold()

    return Response({'message': 'Seat hold released'})

def _format_population(pop):
    if pop >= 1_000_000:
        return f"{pop / 1_000_000:.1f}M"
    if pop >= 1_000:
        return f"{round(pop / 1_000)}k"
    return str(pop)


@api_view(['GET'])
@permission_classes([AllowAny])
def list_locations_view(request):
    query = request.GET.get('q', '').strip()
    query_lower = query.lower()
    loc_type = request.GET.get('type', '').strip().lower()
    origin_filter = request.GET.get('origin', '').strip().lower()
    india_only = request.GET.get('india_only', 'false').lower() in ('1', 'true', 'yes')
    try:
        limit = min(max(int(request.GET.get('limit', 15)), 1), 50)
    except ValueError:
        limit = 15

    routes = Route.objects.filter(is_active=True).prefetch_related('trips', 'stops')
    origins = sorted(list(set(routes.values_list('origin_city', flat=True))))
    destinations = sorted(list(set(routes.values_list('destination_city', flat=True))))

    route_summaries = []
    for r in routes:
        trip_count = r.trips.filter(status='scheduled').count()
        route_summaries.append({
            'origin': r.origin_city,
            'destination': r.destination_city,
            'distance_km': float(r.distance_km),
            'estimated_duration_hours': float(r.estimated_duration_hours),
            'scheduled_trips': trip_count,
            'stops': [s.stop_name for s in r.stops.all()],
        })

    # 1. Build prioritized active route suggestions
    items = []
    seen_labels = set()

    if loc_type == 'destination':
        matching_routes = [
            r for r in route_summaries
            if not origin_filter or origin_filter in r['origin'].lower()
        ]
        for r in matching_routes:
            city = r['destination']
            if city.lower() in seen_labels:
                continue
            if query_lower and query_lower not in city.lower():
                continue
            seen_labels.add(city.lower())
            items.append({
                'label': city,
                'sublabel': f"{r['distance_km']} km · {r['estimated_duration_hours']} hrs from {r['origin']}",
                'badge': f"{r['scheduled_trips']} bus{'es' if r['scheduled_trips'] != 1 else ''}" if r['scheduled_trips'] > 0 else 'Route',
            })
    elif loc_type == 'origin':
        for city in origins:
            if query_lower and query_lower not in city.lower():
                continue
            outgoing = [r for r in route_summaries if r['origin'] == city]
            dest_names = ', '.join(r['destination'] for r in outgoing)
            seen_labels.add(city.lower())
            items.append({
                'label': city,
                'sublabel': f"Direct routes to {dest_names}" if dest_names else 'Active origin hub',
                'badge': f"{len(outgoing)} route{'s' if len(outgoing) != 1 else ''}",
            })
    else:
        for city in origins + destinations:
            if city.lower() in seen_labels:
                continue
            if query_lower and query_lower not in city.lower():
                continue
            seen_labels.add(city.lower())
            items.append({
                'label': city,
                'sublabel': 'Active Raftaar transit city',
                'badge': 'Route',
            })

    # 2. Merge live Adivaha city locations if configured
    if query and len(query) >= 2 and adivaha.is_adivaha_configured():
        for loc in adivaha.get_locations(query):
            cname = (loc.get('CityName') or '').strip()
            cid = str(loc.get('CityId') or '').strip()
            if cname and cname.lower() not in seen_labels:
                seen_labels.add(cname.lower())
                items.append({
                    'label': cname,
                    'sublabel': 'Intercity Bus Hub',
                    'badge': f'City {cid}' if cid else 'Bus',
                })

    # 3. Fill remaining slots from 34,000+ cities in geonamescache (3,779 Indian cities prioritized)
    remaining = max(0, limit - len(items))
    if remaining > 0:
        matches = search_all_cities(query=query, limit=limit + len(seen_labels), india_only=india_only)
        for c in matches:
            lbl_lower = c['name'].lower()
            if lbl_lower in seen_labels:
                continue
            seen_labels.add(lbl_lower)
            pop_str = _format_population(c['population']) if c['population'] else ''
            items.append({
                'label': c['name'],
                'sublabel': f"{c['country']}{' · Pop ' + pop_str if pop_str else ''}",
                'badge': c['countrycode'],
                'lat': c['lat'],
                'lng': c['lng'],
            })
            if len(items) >= limit:
                break

    stats = get_catalog_stats()
    return Response({
        'origins': origins,
        'destinations': destinations,
        'routes': route_summaries,
        'suggestions': [i['label'] for i in items],
        'items': items,
        'catalog_stats': stats,
    })
