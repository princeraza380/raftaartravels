"""
Adivaha Bus Booking API Client (https://docs.adivaha.io/bus/#/operations/busSearch)
Base URL: https://api.adivaha.io/bus
Required Headers: PID, x-api-key, Accept: application/json, Accept-Encoding: gzip
"""

import gzip
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from django.conf import settings
from django.utils import timezone

_DAILY_TOKEN_STATE = {'date': None}
_CITY_ID_CACHE = {}


def get_adivaha_config():
    """Return active (base_url, pid, api_key, mode) from Django settings / .env."""
    base_url = (
        getattr(settings, 'ADIVAHA_BUS_BASE_URL', None)
        or os.environ.get('ADIVAHA_BUS_BASE_URL')
        or 'https://api.adivaha.io/bus'
    ).strip().rstrip('/')
    pid = (
        getattr(settings, 'ADIVAHA_PID', None)
        or os.environ.get('ADIVAHA_PID')
        or ''
    ).strip()
    api_key = (
        getattr(settings, 'ADIVAHA_API_KEY', None)
        or os.environ.get('ADIVAHA_API_KEY')
        or ''
    ).strip()
    mode = (
        getattr(settings, 'ADIVAHA_MODE', None)
        or os.environ.get('ADIVAHA_MODE')
        or 'staging'
    ).strip().lower()
    return base_url, pid, api_key, mode


def is_adivaha_configured():
    _, pid, api_key, _ = get_adivaha_config()
    return bool(
        pid
        and api_key
        and not pid.startswith('your_')
        and not api_key.startswith('your_')
        and pid != 'ADD-YOUR-KEY'
        and api_key != 'ADD-YOUR-KEY'
    )


def _decode_response(raw_bytes):
    if raw_bytes[:2] == b'\x1f\x8b':
        raw_bytes = gzip.decompress(raw_bytes)
    return json.loads(raw_bytes.decode('utf-8'))


def _raw_request(action, method='GET', params=None, body=None, timeout=8):
    base_url, pid, api_key, mode = get_adivaha_config()
    if not is_adivaha_configured():
        return None

    query = {'action': action}
    if params:
        query.update({k: v for k, v in params.items() if v is not None and v != ''})
    url = f"{base_url}/api/?{urllib.parse.urlencode(query)}"

    headers = {
        'Accept': 'application/json',
        'Accept-Encoding': 'gzip',
        'PID': pid,
        'x-api-key': api_key,
        'User-Agent': 'RaftaarTravel/1.0',
    }
    raw_body = None
    if method == 'POST':
        payload = dict(body or {})
        payload.setdefault('action', action)
        payload.setdefault('mode', mode)
        raw_body = json.dumps(payload).encode('utf-8')
        headers['Content-Type'] = 'application/json'

    req = urllib.request.Request(url, data=raw_body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw_bytes = resp.read()
            if (resp.headers.get('Content-Encoding') or '').lower() == 'gzip' and raw_bytes[:2] != b'\x1f\x8b':
                pass
            return _decode_response(raw_bytes)
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError, OSError, Exception):
        return None


def ensure_daily_token(force=False):
    """
    Adivaha recommends calling createToken ONCE per day (or only on ErrorCode 2: Invalid Token).
    """
    today = timezone.localdate().isoformat()
    if not force and _DAILY_TOKEN_STATE.get('date') == today:
        return True
    res = _raw_request('createToken', method='GET', timeout=6)
    if res is not None:
        _DAILY_TOKEN_STATE['date'] = today
        return True
    return False


def _has_invalid_token_error(payload):
    if not isinstance(payload, dict):
        return False
    rd = payload.get('responseData') or {}
    for val in rd.values():
        if isinstance(val, dict):
            err = val.get('Error') or {}
            if err.get('ErrorCode') == 2 or 'invalid token' in str(err.get('ErrorMessage', '')).lower():
                return True
    return False


def adivaha_call(action, method='GET', params=None, body=None, timeout=8):
    """Execute an Adivaha request with daily token check and single automatic retry on Invalid Token."""
    if not is_adivaha_configured():
        return None
    ensure_daily_token(force=False)
    res = _raw_request(action, method=method, params=params, body=body, timeout=timeout)
    if _has_invalid_token_error(res):
        ensure_daily_token(force=True)
        res = _raw_request(action, method=method, params=params, body=body, timeout=timeout)
    return res


def get_locations(term):
    """GET /api/?action=getLocations (staging) or busLocations (production)."""
    _, _, _, mode = get_adivaha_config()
    action = 'busLocations' if mode == 'production' else 'getLocations'
    res = adivaha_call(action, method='GET', params={'term': str(term or '').strip()})
    if not isinstance(res, dict):
        return []
    return res.get('bus') or []


def resolve_city_id(city_name):
    """Resolve human city name -> Adivaha numeric CityId."""
    key = (city_name or '').strip().lower()
    if not key:
        return None
    if key in _CITY_ID_CACHE:
        return _CITY_ID_CACHE[key]
    hits = get_locations(city_name)
    for item in hits:
        cname = (item.get('CityName') or '').strip().lower()
        cid = str(item.get('CityId') or '').strip()
        if cid and (cname == key or key in cname or cname in key):
            _CITY_ID_CACHE[key] = cid
            return cid
    if hits and hits[0].get('CityId'):
        cid = str(hits[0]['CityId']).strip()
        _CITY_ID_CACHE[key] = cid
        return cid
    return None


def bus_search(origin_id, destination_id, depart_date):
    """POST /api/?action=busSearch -> returns {'trace_id', 'origin', 'destination', 'results'}."""
    res = adivaha_call(
        'busSearch',
        method='POST',
        body={
            'origin_id': str(origin_id),
            'destination_id': str(destination_id),
            'depart_date': str(depart_date),
        },
        timeout=10,
    )
    if not isinstance(res, dict):
        return None
    sr = (res.get('responseData') or {}).get('BusSearchResult') or {}
    if sr.get('Error', {}).get('ErrorCode', 0) != 0 and not sr.get('BusResults'):
        return None
    return {
        'trace_id': sr.get('TraceId') or '',
        'origin': sr.get('Origin') or '',
        'destination': sr.get('Destination') or '',
        'results': sr.get('BusResults') or [],
    }


def get_seat_layout(result_index, trace_id):
    """POST /api/?action=getBusSeatLayOut -> live seat matrix & fares."""
    res = adivaha_call(
        'getBusSeatLayOut',
        method='POST',
        body={'ResultIndex': str(result_index), 'TraceId': str(trace_id)},
        timeout=8,
    )
    if not isinstance(res, dict):
        return None
    return (res.get('responseData') or {}).get('GetBusSeatLayOutResult')


def get_boarding_points(result_index, trace_id):
    """POST /api/?action=getBoardingPoints -> live boarding & dropping points."""
    res = adivaha_call(
        'getBoardingPoints',
        method='POST',
        body={'ResultIndex': str(result_index), 'TraceId': str(trace_id)},
        timeout=8,
    )
    if not isinstance(res, dict):
        return None
    return (res.get('responseData') or {}).get('GetBusRouteDetailResult')


def block_bus(payload):
    """POST /api/?action=blockBus -> tentatively hold seats for 5-8 minutes."""
    res = adivaha_call('blockBus', method='POST', body=payload, timeout=10)
    if not isinstance(res, dict):
        return None
    return (res.get('responseData') or {}).get('BlockResult')


def book_bus(payload):
    """POST /api/?action=bookBus -> confirm booked ticket."""
    res = adivaha_call('bookBus', method='POST', body=payload, timeout=12)
    if not isinstance(res, dict):
        return None
    return (res.get('responseData') or {}).get('BookResult')


def get_booking_details(bus_id, order_id=''):
    """POST /api/?action=getBookDetails -> retrieve booking details."""
    res = adivaha_call(
        'getBookDetails',
        method='POST',
        body={'BusId': str(bus_id), 'order_id': str(order_id)},
        timeout=8,
    )
    if not isinstance(res, dict):
        return None
    return (res.get('responseData') or {}).get('GetBookingDetailResult')
