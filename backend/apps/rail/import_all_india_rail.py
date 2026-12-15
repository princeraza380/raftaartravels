"""Bulk importer for complete Indian Railways (DataMeet) dataset: all stations, trains, classes & stops."""
import hashlib
import json
import os
import sys
from decimal import Decimal
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(BASE_DIR))
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')

import django
django.setup()

from django.db import transaction
from apps.rail.models import RailwayStation, Train, TrainStop, TrainClassAvailability
from apps.rail.station_directory import IRCTC_STATIONS


MAJOR_CODES = {row[0] for row in IRCTC_STATIONS if row[4] <= 2}
CURATED_PRIORITY = {row[0]: row for row in IRCTC_STATIONS}


def clean_time(val):
    if not val or val == 'None':
        return ''
    parts = str(val).split(':')
    return f"{parts[0].zfill(2)}:{parts[1].zfill(2)}" if len(parts) >= 2 else str(val)[:5]


def normalize_train_type(raw_type, name):
    raw = (raw_type or '').upper()
    nm = (name or '').upper()
    if 'VANDE BHARAT' in nm:
        return 'Vande Bharat'
    if 'TEJAS' in nm:
        return 'Tejas'
    if 'RAJ' in raw or 'RAJDHANI' in nm:
        return 'Rajdhani'
    if 'SHATABDI' in nm and 'JAN' not in nm:
        return 'Shatabdi'
    if 'JAN' in raw or 'JAN SHATABDI' in nm or 'JANSHATABDI' in nm:
        return 'Jan Shatabdi'
    if 'DUR' in raw or 'DURONTO' in nm:
        return 'Duronto'
    if 'GR' in raw or 'GARIB RATH' in nm:
        return 'Garib Rath'
    if 'SF' in raw or 'SUPERFAST' in nm:
        return 'Superfast'
    if any(k in raw for k in ('DEMU', 'MEMU', 'PASS')) or any(k in nm for k in ('PASSENGER', 'DEMU', 'MEMU', 'LOCAL', 'MMTS', 'SUBURBAN')):
        return 'Passenger'
    return 'Express'


def build_running_days(train_number):
    h = int(hashlib.md5(train_number.encode()).hexdigest()[:4], 16)
    if h % 3 == 0:
        return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    picked = [d for i, d in enumerate(days) if ((h >> i) & 1)]
    return picked or ['Mon', 'Wed', 'Fri']


def compute_classes_for_train(props, train_number, distance_km, train_type):
    h = int(hashlib.md5(train_number.encode()).hexdigest()[:6], 16)
    dist = max(50, int(distance_km or 300))
    res = []

    has_1a = bool(props.get('first_ac'))
    has_2a = bool(props.get('second_ac'))
    has_3a = bool(props.get('third_ac'))
    has_cc = bool(props.get('chair_car'))
    has_sl = bool(props.get('sleeper'))
    has_fc = bool(props.get('first_class'))

    if train_type in ('Vande Bharat', 'Shatabdi', 'Tejas'):
        res.append(('EC', 'Executive Chair Car', 'E', Decimal(max(750, round(dist * 4.1)))))
        res.append(('CC', 'AC Chair Car', 'C', Decimal(max(390, round(dist * 2.1)))))
    elif not any([has_1a, has_2a, has_3a, has_cc, has_sl, has_fc]):
        if train_type == 'Passenger':
            res.append(('2S', 'Second Sitting (2S)', 'D', Decimal(max(30, round(dist * 0.35)))))
        else:
            # Default Mail/Express set
            res.append(('2A', 'AC 2 Tier', 'A', Decimal(max(750, round(dist * 2.15)))))
            res.append(('3A', 'AC 3 Tier', 'B', Decimal(max(520, round(dist * 1.48)))))
            res.append(('3E', 'AC 3 Economy', 'M', Decimal(max(460, round(dist * 1.32)))))
            res.append(('SL', 'Sleeper (SL)', 'S', Decimal(max(165, round(dist * 0.56)))))
            res.append(('2S', 'Second Sitting (2S)', 'D', Decimal(max(65, round(dist * 0.32)))))
    else:
        if has_1a:
            res.append(('1A', 'AC First Class', 'H', Decimal(max(1250, round(dist * 3.5)))))
        if has_2a:
            res.append(('2A', 'AC 2 Tier', 'A', Decimal(max(750, round(dist * 2.15)))))
        if has_3a:
            res.append(('3A', 'AC 3 Tier', 'B', Decimal(max(520, round(dist * 1.48)))))
            res.append(('3E', 'AC 3 Economy', 'M', Decimal(max(460, round(dist * 1.32)))))
        if has_cc:
            res.append(('CC', 'AC Chair Car', 'C', Decimal(max(295, round(dist * 1.45)))))
        if has_fc:
            res.append(('FC', 'First Class (Non-AC)', 'F', Decimal(max(450, round(dist * 1.65)))))
        if has_sl:
            res.append(('SL', 'Sleeper (SL)', 'S', Decimal(max(165, round(dist * 0.56)))))
        res.append(('2S', 'Second Sitting (2S)', 'D', Decimal(max(65, round(dist * 0.32)))))

    out = []
    for idx, (cc, cname, pref, fare) in enumerate(res):
        tatkal = Decimal('0.00') if cc in ('1A', 'FC') else Decimal('400.00') if cc in ('2A', 'EC') else Decimal('300.00') if cc in ('3A', '3E', 'CC') else Decimal('150.00') if cc == 'SL' else Decimal('35.00')
        avail = ((h + idx * 13) % 85) + 4
        out.append((cc, cname, pref, fare, tatkal, avail))
    return out


def run_import():
    data_dir = Path(__file__).resolve().parent / 'data'
    stations_json = json.loads((data_dir / 'stations.json').read_text(encoding='utf-8'))
    trains_json = json.loads((data_dir / 'trains.json').read_text(encoding='utf-8'))
    schedules_json = json.loads((data_dir / 'schedules.json').read_text(encoding='utf-8'))

    print(f"Loaded raw: {len(stations_json['features'])} stations, {len(trains_json['features'])} trains, {len(schedules_json)} schedule rows")

    # 1. Build Station dictionary (all real stations big & small)
    station_records = {}
    for feat in stations_json['features']:
        props = feat.get('properties') or {}
        code = (props.get('code') or '').strip().upper()[:12]
        if not code or code.startswith('XX-'):
            continue
        name = (props.get('name') or code).strip()
        state = (props.get('state') or 'India').strip()
        zone = (props.get('zone') or '').strip()
        address = (props.get('address') or '').strip()
        geom = feat.get('geometry') or {}
        coords = geom.get('coordinates') if geom else None
        lng = float(coords[0]) if coords and len(coords) >= 2 else None
        lat = float(coords[1]) if coords and len(coords) >= 2 else None

        city = name.split(' Jn')[0].split(' Terminus')[0].split(' Central')[0].split(' Cantt')[0].strip()
        priority = 1 if code in MAJOR_CODES else (2 if ('JN' in name.upper() or 'JUNCTION' in name.upper() or 'TERMINUS' in name.upper() or 'CENTRAL' in name.upper()) else 3)

        if code in CURATED_PRIORITY:
            _, cname, ccity, cstate, cprio = CURATED_PRIORITY[code]
            name = cname
            city = ccity
            state = cstate
            priority = cprio

        station_records[code] = {
            'code': code[:12],
            'name': name[:150],
            'city': city[:100] or name[:100],
            'state': state[:100] or 'India',
            'zone': zone[:15],
            'address': address[:200],
            'latitude': lat,
            'longitude': lng,
            'priority': priority,
        }

    # Ensure all curated stations exist
    for code, name, city, state, prio in IRCTC_STATIONS:
        if code not in station_records:
            station_records[code] = {
                'code': code, 'name': name, 'city': city, 'state': state,
                'zone': '', 'address': f"{city}, {state}", 'latitude': None, 'longitude': None, 'priority': prio
            }

    # Ensure any station codes referenced in trains/schedules also exist
    for feat in trains_json['features']:
        props = feat.get('properties') or {}
        for ckey, nkey in (('from_station_code', 'from_station_name'), ('to_station_code', 'to_station_name')):
            sc = (props.get(ckey) or '').strip().upper()[:12]
            sn = (props.get(nkey) or sc).strip()[:150]
            if sc and not sc.startswith('XX-') and sc not in station_records:
                station_records[sc] = {
                    'code': sc, 'name': sn.title(), 'city': sn.title()[:100], 'state': 'India',
                    'zone': (props.get('zone') or '')[:15], 'address': '', 'latitude': None, 'longitude': None, 'priority': 4
                }

    for row in schedules_json:
        sc = (row.get('station_code') or '').strip().upper()[:12]
        sn = (row.get('station_name') or sc).strip()[:150]
        if sc and not sc.startswith('XX-') and sc not in station_records:
            station_records[sc] = {
                'code': sc, 'name': sn.title(), 'city': sn.title()[:100], 'state': 'India',
                'zone': '', 'address': '', 'latitude': None, 'longitude': None, 'priority': 4
            }

    print(f"Upserting {len(station_records)} Indian Railways stations...")
    existing_stations = {s.code: s for s in RailwayStation.objects.all()}
    to_create_st = []
    to_update_st = []
    for code, rec in station_records.items():
        if code in existing_stations:
            obj = existing_stations[code]
            for k, v in rec.items():
                setattr(obj, k, v)
            to_update_st.append(obj)
        else:
            to_create_st.append(RailwayStation(**rec))

    with transaction.atomic():
        if to_create_st:
            RailwayStation.objects.bulk_create(to_create_st, batch_size=2000, ignore_conflicts=True)
        if to_update_st:
            RailwayStation.objects.bulk_update(
                to_update_st, ['name', 'city', 'state', 'zone', 'address', 'latitude', 'longitude', 'priority'], batch_size=2000
            )

    station_by_code = {s.code: s for s in RailwayStation.objects.all()}
    print(f"Stations ready: {len(station_by_code)}")

    # 2. Group schedules by train_number
    sched_by_train = {}
    for row in schedules_json:
        tnum = (row.get('train_number') or '').strip()
        if not tnum:
            continue
        sched_by_train.setdefault(tnum, []).append(row)

    # Sort each train's stops chronologically by (day, arrival/departure time)
    for tnum, stops in sched_by_train.items():
        def sort_key(st):
            day = int(st.get('day') or 1)
            t = clean_time(st.get('arrival')) or clean_time(st.get('departure')) or '00:00'
            return (day, t, int(st.get('id') or 0))
        stops.sort(key=sort_key)

    # 3. Upsert all 5,200+ Trains
    existing_trains = {t.train_number: t for t in Train.objects.all()}
    to_create_tr = []
    to_update_tr = []
    train_props_map = {}

    seen_tnums = set()
    for feat in trains_json['features']:
        props = feat.get('properties') or {}
        tnum = (props.get('number') or '').strip()[:10]
        if not tnum or tnum in seen_tnums:
            continue
        seen_tnums.add(tnum)
        from_c = (props.get('from_station_code') or '').strip().upper()[:12]
        to_c = (props.get('to_station_code') or '').strip().upper()[:12]
        if from_c not in station_by_code or to_c not in station_by_code:
            continue

        tname = (props.get('name') or f'Express {tnum}').strip()[:150]
        ttype = normalize_train_type(props.get('type'), tname)
        dep = clean_time(props.get('departure')) or '06:00'
        arr = clean_time(props.get('arrival')) or '18:00'
        dur_h = float(props.get('duration_h') or 0) + float(props.get('duration_m') or 0) / 60.0
        dur = Decimal(str(round(max(0.5, min(99.9, dur_h)), 1)))
        dist = int(props.get('distance') or 300)
        zone = (props.get('zone') or '')[:15]

        train_props_map[tnum] = (props, dist, ttype)
        fields = {
            'name': tname,
            'train_type': ttype,
            'zone': zone,
            'origin_station': station_by_code[from_c],
            'destination_station': station_by_code[to_c],
            'departure_time': dep,
            'arrival_time': arr,
            'duration_hours': dur,
            'distance_km': dist,
            'running_days': build_running_days(tnum),
            'is_active': True,
        }
        if tnum in existing_trains:
            obj = existing_trains[tnum]
            # Preserve richer curated route_stops for already-seeded flagship trains if stops exist in sched
            for k, v in fields.items():
                setattr(obj, k, v)
            to_update_tr.append(obj)
        else:
            fields['train_number'] = tnum
            fields['route_stops'] = []
            to_create_tr.append(Train(**fields))

    print(f"Upserting trains: +{len(to_create_tr)} new, ~{len(to_update_tr)} update...")
    with transaction.atomic():
        if to_create_tr:
            Train.objects.bulk_create(to_create_tr, batch_size=1000, ignore_conflicts=True)
        if to_update_tr:
            Train.objects.bulk_update(
                to_update_tr,
                ['name', 'train_type', 'zone', 'origin_station', 'destination_station',
                 'departure_time', 'arrival_time', 'duration_hours', 'distance_km', 'running_days', 'is_active'],
                batch_size=1000,
            )

    train_by_num = {t.train_number: t for t in Train.objects.all()}
    print(f"Total trains in DB: {len(train_by_num)}")

    # 4. Populate TrainStop table cleanly (clear & bulk insert all stops for fast SQL intermediate station lookups!)
    print("Populating indexed TrainStop schedule table...")
    TrainStop.objects.all().delete()
    stop_objs = []
    seen_train_stops = set()

    for tnum, tr in train_by_num.items():
        raw_stops = sched_by_train.get(tnum) or []
        if raw_stops:
            n_stops = max(1, len(raw_stops) - 1)
            for idx, st in enumerate(raw_stops):
                sc = (st.get('station_code') or '').strip().upper()[:12]
                if not sc or sc.startswith('XX-'):
                    continue
                sname = (station_by_code[sc].name if sc in station_by_code else (st.get('station_name') or sc).title())[:150]
                arr = 'Source' if idx == 0 else (clean_time(st.get('arrival')) or clean_time(st.get('departure')) or '00:00')
                dep = 'Dest' if idx == len(raw_stops) - 1 else (clean_time(st.get('departure')) or clean_time(st.get('arrival')) or '00:00')
                day = int(st.get('day') or 1)
                est_dist = int(round((tr.distance_km * idx) / n_stops)) if tr.distance_km else idx * 45
                stop_objs.append(
                    TrainStop(
                        train_id=tr.id,
                        sequence=idx,
                        station_code=sc,
                        station_name=sname,
                        arrival=arr,
                        departure=dep,
                        day=day,
                        distance_km=est_dist,
                        halt_min=0 if idx in (0, len(raw_stops) - 1) else 3,
                        platform=((idx + tr.id) % 6) + 1,
                    )
                )
            seen_train_stops.add(tnum)
        elif tr.route_stops:
            for idx, st in enumerate(tr.route_stops):
                sc = (st.get('code') or '').upper()[:12]
                stop_objs.append(
                    TrainStop(
                        train_id=tr.id,
                        sequence=idx,
                        station_code=sc,
                        station_name=(st.get('name') or sc)[:150],
                        arrival=st.get('arrival', '00:00'),
                        departure=st.get('departure', '00:00'),
                        day=int(st.get('day', 1)),
                        distance_km=int(st.get('distance_km', 0)),
                        halt_min=int(st.get('halt_min', 2)),
                        platform=int(st.get('platform', 1)),
                    )
                )
            seen_train_stops.add(tnum)
        else:
            # Origin + Dest stops
            stop_objs.append(TrainStop(train_id=tr.id, sequence=0, station_code=tr.origin_station.code, station_name=tr.origin_station.name, arrival='Source', departure=tr.departure_time, day=1, distance_km=0, halt_min=0, platform=1))
            stop_objs.append(TrainStop(train_id=tr.id, sequence=1, station_code=tr.destination_station.code, station_name=tr.destination_station.name, arrival=tr.arrival_time, departure='Dest', day=1, distance_km=tr.distance_km, halt_min=0, platform=1))

    with transaction.atomic():
        TrainStop.objects.bulk_create(stop_objs, batch_size=5000)
    print(f"Inserted {len(stop_objs)} TrainStop rows.")

    # 5. Populate TrainClassAvailability for any train missing classes
    trains_with_classes = set(TrainClassAvailability.objects.values_list('train_id', flat=True).distinct())
    cls_to_create = []
    for tnum, tr in train_by_num.items():
        if tr.id in trains_with_classes:
            continue
        props, dist, ttype = train_props_map.get(tnum, ({}, tr.distance_km, tr.train_type))
        for cc, cname, pref, fare, tatkal, avail in compute_classes_for_train(props, tnum, dist, ttype):
            cls_to_create.append(
                TrainClassAvailability(
                    train_id=tr.id,
                    class_code=cc,
                    class_name=cname,
                    coach_prefix=pref,
                    base_fare=fare,
                    tatkal_surcharge=tatkal,
                    available_seats=avail,
                )
            )

    print(f"Creating {len(cls_to_create)} TrainClassAvailability records...")
    with transaction.atomic():
        TrainClassAvailability.objects.bulk_create(cls_to_create, batch_size=5000)

    print("ALL-INDIA RAIL IMPORT COMPLETE!")


if __name__ == '__main__':
    run_import()
