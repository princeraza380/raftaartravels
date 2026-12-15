"""
RailRadar API v1 Integration Client (https://railradar.in/docs)
Base URL: https://api.railradar.in
Authentication: Authorization: Bearer <RAILRADAR_API_KEY> & X-Api-Key headers.
"""

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from django.conf import settings


def get_railradar_config():
    """Return active (base_url, api_key) reading .env / Django settings cleanly."""
    base_url = (
        getattr(settings, 'RAILRADAR_BASE_URL', None)
        or os.environ.get('RAILRADAR_BASE_URL')
        or 'https://api.railradar.in'
    ).strip().rstrip('/')
    api_key = (
        getattr(settings, 'RAILRADAR_API_KEY', None)
        or os.environ.get('RAILRADAR_API_KEY')
        or ''
    ).strip()
    return base_url, api_key


def is_railradar_configured():
    _, api_key = get_railradar_config()
    return bool(api_key and not api_key.startswith('rg_your_'))


def railradar_request(path, params=None, method='GET', body=None, timeout=6):
    """
    Call any RailRadar /v1/... endpoint with ApiKeyAuth headers.
    Returns parsed `data` dictionary/envelope or None when key is missing or upstream fails.
    """
    base_url, api_key = get_railradar_config()
    if not api_key or api_key.startswith('rg_your_'):
        return None

    clean_path = path if path.startswith('/') else f'/{path}'
    url = f"{base_url}{clean_path}"
    if params:
        clean_params = {k: v for k, v in params.items() if v is not None and v != ''}
        if clean_params:
            url = f"{url}?{urllib.parse.urlencode(clean_params)}"

    headers = {
        'Authorization': f'Bearer {api_key}',
        'X-Api-Key': api_key,
        'Accept': 'application/json',
        'User-Agent': 'RaftaarTravel/1.0',
    }
    raw_body = None
    if body is not None:
        raw_body = json.dumps(body).encode('utf-8')
        headers['Content-Type'] = 'application/json'

    req = urllib.request.Request(url, data=raw_body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode('utf-8'))
            if isinstance(payload, dict) and payload.get('success') is False:
                return None
            return payload
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError, Exception):
        return None


def _safe_segment(val, pattern=r'^[A-Za-z0-9_-]{1,25}$'):
    import re
    s = str(val or '').strip()
    if not re.match(pattern, s) or s in ('.', '..'):
        raise ValueError(f'Invalid RailRadar path segment: {s[:20]}')
    return urllib.parse.quote(s, safe='')


def fetch_live_train_status(train_number, travel_date=None, halts_only=True, include_coordinates=True):
    """GET /v1/trains/{number}/live — live position, delay, telemetry speed & timeline."""
    params = {
        'haltsOnly': 'true' if halts_only else 'false',
        'includeCoordinates': 'true' if include_coordinates else 'false',
    }
    if travel_date:
        params['date'] = str(travel_date)
    return railradar_request(f"/v1/trains/{_safe_segment(train_number)}/live", params=params)


def fetch_train_details(train_number, halts_only=True):
    """GET /v1/trains/{number} — timetable, halt sequence, coaches, speed & runDays."""
    return railradar_request(
        f"/v1/trains/{_safe_segment(train_number)}",
        params={'haltsOnly': 'true' if halts_only else 'false'},
    )


def fetch_live_station_board(station_code, hours=4):
    """GET /v1/stations/{code}/live — upcoming live arrivals/departures & platform numbers."""
    code = _safe_segment(str(station_code or '').strip().upper())
    return railradar_request(f"/v1/stations/{code}/live", params={'hours': int(hours)})


def fetch_coach_composition(train_number):
    """GET /v1/trains/{number}/coaches — live coach position / rake order."""
    return railradar_request(f"/v1/trains/{_safe_segment(train_number)}/coaches")


def fetch_live_pnr_status(pnr_number):
    """GET /v1/pnr/{pnr} — live PNR status lookup."""
    return railradar_request(f"/v1/pnr/{_safe_segment(pnr_number)}")


def fetch_trains_between(from_code, to_code, travel_date=None, by_city=False, live=True):
    """GET /v1/trains/between/{from}/{to} — actual trains running between two stations/cities."""
    seg_pat = r'^[A-Za-z0-9 _.-]{1,40}$' if by_city else r'^[A-Za-z0-9_-]{1,20}$'
    f_val = str(from_code or '').strip() if by_city else str(from_code or '').strip().upper()
    t_val = str(to_code or '').strip() if by_city else str(to_code or '').strip().upper()
    f_code = _safe_segment(f_val, pattern=seg_pat)
    t_code = _safe_segment(t_val, pattern=seg_pat)
    params = {
        'live': 'true' if live else 'false',
        'byCity': 'true' if by_city else 'false',
    }
    if travel_date:
        params['date'] = str(travel_date)
    return railradar_request(f"/v1/trains/between/{f_code}/{t_code}", params=params)


def fetch_seat_availability(train_number, source, destination, journey_date, class_code, quota_code='GN'):
    """GET /v1/trains/{number}/seats — live IRCTC seat availability calendar."""
    num = _safe_segment(train_number)
    return railradar_request(
        f"/v1/trains/{num}/seats",
        params={
            'source': str(source).strip().upper(),
            'destination': str(destination).strip().upper(),
            'journeyDate': str(journey_date),
            'classCode': str(class_code).strip().upper(),
            'quotaCode': str(quota_code).strip().upper(),
        },
    )


def fetch_train_fare(train_number, source, destination, journey_date, class_code, quota_code='GN'):
    """GET /v1/trains/{number}/fare — live class fare calculation."""
    num = _safe_segment(train_number)
    return railradar_request(
        f"/v1/trains/{num}/fare",
        params={
            'source': str(source).strip().upper(),
            'destination': str(destination).strip().upper(),
            'journeyDate': str(journey_date),
            'classCode': str(class_code).strip().upper(),
            'quotaCode': str(quota_code).strip().upper(),
        },
    )


def search_stations_lookup(q, limit=20):
    """GET /v1/lookup/search/stations — live Indian Railways station search."""
    return railradar_request('/v1/lookup/search/stations', params={'q': str(q).strip(), 'limit': int(limit)})


def search_trains_lookup(q, limit=20):
    """GET /v1/lookup/search/trains — live Indian Railways train autocomplete."""
    return railradar_request('/v1/lookup/search/trains', params={'q': str(q).strip(), 'limit': int(limit)})
