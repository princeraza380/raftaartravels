import os
import json
import django

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
django.setup()

from django.test import Client
from django.utils import timezone


def auth_headers(token):
    return {'HTTP_AUTHORIZATION': f'Bearer {token}'}


def test_full_workflows():
    run_started = timezone.now()
    c = Client(HTTP_HOST='localhost')
    from apps.accounts.models import AuthOTPCode as _OTP
    print("=" * 68)
    print("RAFTAAR TRAVEL - FULL PLATFORM VERIFICATION SUITE")
    print("=" * 68)

    # 0. Verify Protected Routes Reject Unauthenticated Requests (401)
    assert c.get('/api/admin/stats/').status_code == 401
    assert c.get('/api/admin/rail/').status_code == 401
    assert c.get('/api/driver/offers/').status_code == 401
    assert c.get('/api/bookings/').status_code == 401
    assert c.get('/api/auth/wallet/').status_code == 401
    print("OK 0. Unauthenticated access blocked (401)")

    # 1. Separate Portal Logins & Cross-Role Rejection
    assert c.post(
        '/api/auth/login/',
        json.dumps({'identifier': 'customer@raftaar.travel', 'password': 'Pass@1234', 'portal_role': 'admin'}),
        content_type='application/json',
    ).status_code == 403

    cust_token = c.post(
        '/api/auth/login/',
        json.dumps({'identifier': 'customer@raftaar.travel', 'password': 'Pass@1234', 'portal_role': 'customer'}),
        content_type='application/json',
    ).json()['token']

    drv_token = c.post(
        '/api/auth/login/',
        json.dumps({'identifier': 'driver@raftaar.travel', 'password': 'Pass@1234', 'portal_role': 'driver'}),
        content_type='application/json',
    ).json()['token']

    adm_login = c.post(
        '/api/auth/login/',
        json.dumps({'identifier': 'Pansari786', 'password': 'Pansari@123', 'portal_role': 'admin'}),
        content_type='application/json',
    ).json()
    assert adm_login.get('requires_2fa') is True and adm_login.get('challenge_id')
    assert adm_login.get('security_question') == 'Which bike you most like?'

    # Wrong 2FA answer must reject cleanly, never leak sandbox_otp in HTTP JSON, and rotate OTP in DB
    wrong_2fa = c.post(
        '/api/auth/admin-2fa/verify/',
        json.dumps({'challenge_id': adm_login['challenge_id'], 'code': 'honda'}),
        content_type='application/json',
    )
    assert wrong_2fa.status_code == 401 and wrong_2fa.json().get('alert_sent_to_phone') is True
    assert 'sandbox_otp' not in wrong_2fa.json()
    fresh_otp = _OTP.objects.get(challenge_id=adm_login['challenge_id']).code
    assert fresh_otp

    # Valid security answer ('bullet') issues Admin Bearer token
    adm_verify = c.post(
        '/api/auth/admin-2fa/verify/',
        json.dumps({'challenge_id': adm_login['challenge_id'], 'code': 'bullet'}),
        content_type='application/json',
    )
    assert adm_verify.status_code == 200
    adm_token = adm_verify.json()['token']

    # Separate public demo admin account ('demo_admin') works with 2FA ('delhi')
    demo_login = c.post(
        '/api/auth/login/',
        json.dumps({'identifier': 'demo_admin', 'password': 'DemoAdmin@2026', 'portal_role': 'admin'}),
        content_type='application/json',
    ).json()
    assert demo_login.get('requires_2fa') is True and demo_login.get('challenge_id')
    demo_verify = c.post(
        '/api/auth/admin-2fa/verify/',
        json.dumps({'challenge_id': demo_login['challenge_id'], 'code': 'delhi'}),
        content_type='application/json',
    )
    assert demo_verify.status_code == 200 and demo_verify.json().get('token')

    # Verify Forgot Password -> Email OTP -> Create New Password + Token Revocation for User, Driver, Admin
    for role_email, portal_key, orig_pw in [
        ('customer@raftaar.travel', 'customer', 'Pass@1234'),
        ('driver@raftaar.travel', 'driver', 'Pass@1234'),
        ('Pansari786', 'admin', 'Pansari@123'),
    ]:
        pre_reset_token = cust_token if portal_key == 'customer' else None
        fp = c.post(
            '/api/auth/forgot-password/',
            json.dumps({'identifier': role_email, 'portal_role': portal_key}),
            content_type='application/json',
        )
        assert fp.status_code == 200 and fp.json().get('challenge_id') and 'sandbox_otp' not in fp.json()
        fp_otp = _OTP.objects.get(challenge_id=fp.json()['challenge_id']).code
        rp = c.post(
            '/api/auth/reset-password/',
            json.dumps({
                'challenge_id': fp.json()['challenge_id'],
                'code': fp_otp,
                'new_password': 'NewPass@2026',
                'confirm_password': 'NewPass@2026',
            }),
            content_type='application/json',
        )
        assert rp.status_code == 200
        if pre_reset_token:
            assert c.get('/api/auth/me/', **auth_headers(pre_reset_token)).status_code == 401
        chk = c.post(
            '/api/auth/login/',
            json.dumps({'identifier': role_email, 'password': 'NewPass@2026', 'portal_role': portal_key}),
            content_type='application/json',
        )
        assert chk.status_code == 200
        # Restore original password and refresh portal token
        fp2 = c.post('/api/auth/forgot-password/', json.dumps({'identifier': role_email, 'portal_role': portal_key}), content_type='application/json').json()
        fp2_otp = _OTP.objects.get(challenge_id=fp2['challenge_id']).code
        assert c.post('/api/auth/reset-password/', json.dumps({'challenge_id': fp2['challenge_id'], 'code': fp2_otp, 'new_password': orig_pw}), content_type='application/json').status_code == 200
        re_login = c.post('/api/auth/login/', json.dumps({'identifier': role_email, 'password': orig_pw, 'portal_role': portal_key}), content_type='application/json')
        if portal_key == 'customer':
            cust_token = re_login.json()['token']
        elif portal_key == 'driver':
            drv_token = re_login.json()['token']
        elif portal_key == 'admin':
            re_2fa = c.post('/api/auth/admin-2fa/verify/', json.dumps({'challenge_id': re_login.json()['challenge_id'], 'code': 'bullet'}), content_type='application/json')
            adm_token = re_2fa.json()['token']

    assert c.get('/api/admin/stats/', **auth_headers(cust_token)).status_code == 403
    assert c.get('/api/admin/stats/', **auth_headers(drv_token)).status_code == 403
    assert c.get('/api/driver/offers/', **auth_headers(cust_token)).status_code == 403
    print("OK 1. Role auth, Admin 2FA (Pansari786 + security question + wrong-answer phone alert), & Forgot Password (all roles) verified")

    # 2. Wallet Default Balance + Merchant UPI QR (6202126937@mbk) + DB-Backed UTR Verification
    w_before = float(c.get('/api/auth/wallet/', **auth_headers(cust_token)).json()['wallet_balance'])
    qr_res = c.post(
        '/api/auth/wallet/qr/',
        json.dumps({'amount': 5000, 'payment_app': 'Google Pay'}),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert qr_res.status_code == 200 and qr_res.json()['qr_data_url'].startswith('data:image/png;base64,')
    assert qr_res.json()['admin_upi_id'] == '6202126937@mbk' and 'upi://pay?' in qr_res.json()['upi_uri']

    import secrets as _sec
    import time as _time
    from django.core import signing as _sign
    from apps.accounts.auth import TOKEN_MAX_AGE_SECONDS, TOKEN_SALT, decode_auth_token
    from apps.accounts.models import User as _AuthU
    assert TOKEN_MAX_AGE_SECONDS == 5 * 60
    _cust_u = _AuthU.objects.get(username='aman_customer')
    older_active_token = _sign.dumps(
        {'user_id': _cust_u.id, 'role': _cust_u.role, 'tv': _cust_u.token_version, 'iat': int(_time.time()) - 45},
        salt=TOKEN_SALT,
    )
    me_ok = c.get('/api/auth/me/', **auth_headers(older_active_token))
    assert me_ok.status_code == 200 and me_ok.headers.get('X-Refreshed-Token')
    u_dec, _ = decode_auth_token(me_ok.headers['X-Refreshed-Token'])
    assert u_dec.username == 'aman_customer'
    utr = f"4335{_sec.randbelow(90000000) + 10000000}"

    # Random / unsettled 12-digit UTR MUST fail against gateway DB!
    unsettled_top = c.post(
        '/api/auth/wallet/',
        json.dumps({'amount': 5000, 'payment_app': 'Google Pay', 'utr_number': utr, 'paid_amount': 5000}),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert unsettled_top.status_code == 400 and 'not found in payment gateway database' in unsettled_top.json()['error']

    # Settle UTR in Merchant UPI Database (6202126937@mbk) -> now Wallet Recharge succeeds!
    settle_wallet = c.post(
        '/api/admin/upi-settlements/',
        json.dumps({'utr_number': utr, 'amount': 5000, 'payment_channel': 'Google Pay UPI'}),
        content_type='application/json',
        **auth_headers(adm_token),
    )
    assert settle_wallet.status_code == 201

    w_top = c.post(
        '/api/auth/wallet/',
        json.dumps({'amount': 5000, 'payment_app': 'Google Pay', 'utr_number': utr, 'paid_amount': 5000, 'reference': qr_res.json()['reference']}),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert w_top.status_code == 200
    assert float(w_top.json()['wallet_balance']) == w_before + 5000.0
    print(f"OK 2. 5m Session Expiry + 6202126937@mbk DB-UTR Gate + Wallet recharge verified (UPI={qr_res.json()['admin_upi_id']}, Balance ₹{w_top.json()['wallet_balance']})")

    # 3. Google Maps / OSM Geocode (reverse, forward, auto) + Dynamic RedBus Search + Promo/Insurance/Wallet/Reschedule + Email Dispatch
    geo_res = c.get('/api/trips/geocode/?lat=28.6139&lng=77.2090')
    assert geo_res.status_code == 200 and 'Delhi' in geo_res.json().get('city', '')
    fwd_res = c.get('/api/trips/geocode/?q=Jaipur')
    assert fwd_res.status_code == 200 and fwd_res.json().get('lat') and fwd_res.json().get('lng')
    auto_res = c.get('/api/trips/geocode/?auto=1')
    assert auto_res.status_code == 200 and auto_res.json().get('lat') and auto_res.json().get('lng')

    dyn_res = c.get('/api/trips/search/?origin=Indore&destination=Bhopal')
    assert dyn_res.status_code == 200 and len(dyn_res.json()['results']) >= 2
    assert 'redbus_meta' in dyn_res.json()['results'][0]

    # Test Adivaha Bus API v1 integration (PID + x-api-key headers, createToken, getLocations, busSearch, getBusSeatLayOut, blockBus, bookBus)
    assert c.get('/api/trips/adivaha/status/').status_code == 200
    from unittest.mock import patch as _adv_patch
    from django.test import override_settings as _adv_override
    from apps.operators import adivaha as _adv_mod
    _adv_mod._DAILY_TOKEN_STATE['date'] = None
    _adv_mod._CITY_ID_CACHE.clear()
    _adv_calls = []

    class _FakeAdvResp:
        def __init__(self, obj):
            self._b = json.dumps(obj).encode('utf-8')
            self.headers = {}
        def read(self): return self._b
        def __enter__(self): return self
        def __exit__(self, *a): return False

    def _fake_adv_urlopen(req, timeout=8):
        _adv_calls.append((req.full_url, {k.lower(): v for k, v in req.header_items()}))
        if 'action=createToken' in req.full_url:
            return _FakeAdvResp({'status': 200, 'status_message': 'OK'})
        if 'action=getLocations' in req.full_url:
            if 'term=Bangalore' in req.full_url:
                return _FakeAdvResp({'bus': [{'CityName': 'Bangalore', 'CityId': '8463'}]})
            return _FakeAdvResp({'bus': [{'CityName': 'Hyderabad', 'CityId': '9573'}]})
        if 'action=busSearch' in req.full_url:
            return _FakeAdvResp({
                'status': 200,
                'responseData': {
                    'BusSearchResult': {
                        'ResponseStatus': 1,
                        'Error': {'ErrorCode': 0, 'ErrorMessage': ''},
                        'Origin': 'Bangalore',
                        'Destination': 'Hyderabad',
                        'TraceId': 'trace-adv-95220686-demo',
                        'BusResults': [{
                            'ResultIndex': 13,
                            'RouteId': '20000001390',
                            'TravelName': 'Adivaha Volvo Express',
                            'BusType': 'Volvo A/C Sleeper (2+1)',
                            'DepartureTime': '2026-12-05T20:00:00',
                            'ArrivalTime': '2026-12-06T06:00:00',
                            'AvailableSeats': 20,
                            'LiveTrackingAvailable': True,
                            'BoardingPointsDetails': [{'CityPointIndex': 1, 'CityPointName': 'Domlur', 'CityPointLocation': 'Domlur Flyover'}],
                            'DroppingPointsDetails': [{'CityPointIndex': 1, 'CityPointName': 'Abids', 'CityPointLocation': 'Abids Circle'}],
                            'BusPrice': {'CurrencyCode': 'INR', 'PublishedPrice': 999.0},
                        }],
                    }
                },
            })
        if 'action=getBusSeatLayOut' in req.full_url:
            return _FakeAdvResp({
                'status': '200',
                'responseData': {
                    'GetBusSeatLayOutResult': {
                        'ResponseStatus': 1,
                        'Error': {'ErrorCode': 0},
                        'SeatLayoutDetails': {
                            'AvailableSeats': '2',
                            'SeatLayout': {
                                'SeatDetails': [[
                                    {'SeatName': 'A1', 'SeatIndex': 1, 'SeatFare': 999, 'IsUpper': False, 'SeatStatus': True, 'SeatType': 2},
                                    {'SeatName': 'A2', 'SeatIndex': 2, 'SeatFare': 1099, 'IsUpper': True, 'SeatStatus': True, 'SeatType': 2},
                                ]]
                            },
                        },
                    }
                },
            })
        if 'action=blockBus' in req.full_url:
            return _FakeAdvResp({'status': '200', 'responseData': {'BlockResult': {'ResponseStatus': 1, 'Error': {'ErrorCode': 0}}}})
        if 'action=bookBus' in req.full_url:
            return _FakeAdvResp({'status': '200', 'responseData': {'BookResult': {'ResponseStatus': 1, 'Error': {'ErrorCode': 0}, 'TicketNo': 'ADVTKT101'}}})
        return _FakeAdvResp({'status': 200})

    with _adv_override(ADIVAHA_PID='PID_TEST_01', ADIVAHA_API_KEY='ADV_TEST_KEY', ADIVAHA_BUS_BASE_URL='https://api.adivaha.io/bus', ADIVAHA_MODE='staging'):
        assert c.get('/api/trips/adivaha/status/').json()['configured'] is True
        with _adv_patch('urllib.request.urlopen', side_effect=_fake_adv_urlopen):
            adv_srch = c.get('/api/trips/search/?origin=Bangalore&destination=Hyderabad&date=2026-12-05')
            assert adv_srch.status_code == 200 and len(adv_srch.json()['results']) == 1
            adv_trip = adv_srch.json()['results'][0]
            assert adv_trip['operator']['name'] == 'Adivaha Volvo Express'
            adv_det = c.get(f"/api/trips/{adv_trip['id']}/").json()
            adv_seat = next(s for s in adv_det['seats'] if s['seat_label'] == 'A1')
            assert c.post(f"/api/trips/{adv_trip['id']}/hold/", json.dumps({'seat_ids': [adv_seat['id']], 'session_id': 'adv_sess_1'}), content_type='application/json').status_code == 200
            adv_bk = c.post('/api/bookings/create/', json.dumps({
                'trip_id': adv_trip['id'],
                'session_id': 'adv_sess_1',
                'payment_method': 'wallet',
                'passengers': [{'seat_id': adv_seat['id'], 'name': 'Aman Sharma', 'age': 28, 'gender': 'male'}],
            }), content_type='application/json', **auth_headers(cust_token))
            assert adv_bk.status_code == 201 and adv_bk.json()['booking']['status'] == 'confirmed'
            assert any(h.get('pid') == 'PID_TEST_01' and h.get('x-api-key') == 'ADV_TEST_KEY' for _, h in _adv_calls)
            assert any('action=bookBus' in u for u, _ in _adv_calls)
            from apps.operators.models import Trip as _AdvT
            from apps.bookings.models import Booking as _AdvB
            _AdvB.objects.filter(trip_id=adv_trip['id']).delete()
            _AdvT.objects.filter(id=adv_trip['id']).delete()
    _adv_mod._DAILY_TOKEN_STATE['date'] = None
    _adv_mod._CITY_ID_CACHE.clear()

    res = c.get('/api/trips/search/?origin=Delhi&destination=Jaipur&sort_by=fare_asc')
    assert res.status_code == 200 and len(res.json()['results']) >= 1
    test_trip = res.json()['results'][0]

    detail = c.get(f"/api/trips/{test_trip['id']}/").json()
    seat_to_hold = next(s for s in detail['seats'] if s['is_available'])
    session_id = 'test_sess_bus_2026'
    assert c.post(
        f"/api/trips/{test_trip['id']}/hold/",
        json.dumps({'seat_ids': [seat_to_hold['id']], 'session_id': session_id}),
        content_type='application/json',
    ).status_code == 200

    bk_res = c.post(
        '/api/bookings/create/',
        json.dumps({
            'trip_id': test_trip['id'],
            'session_id': session_id,
            'boarding_stop': 'Dhaula Kuan Metro Station',
            'dropping_stop': 'Sindhi Camp Central Bus Stand',
            'passengers': [{'seat_id': seat_to_hold['id'], 'name': 'Priya Nair', 'age': 27, 'gender': 'female'}],
        }),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert bk_res.status_code == 201
    bk = bk_res.json()['booking']
    assert bk['boarding_stop'] == 'Dhaula Kuan Metro Station'

    # Unverified payment without UTR / dummy UTR / wrong amount MUST fail (400)
    assert c.post(
        '/api/payments/verify/',
        json.dumps({'provider_order_id': bk_res.json()['razorpay_order']['order_id'], 'booking_reference': bk['booking_reference']}),
        content_type='application/json',
        **auth_headers(cust_token),
    ).status_code == 400
    assert c.post(
        '/api/payments/verify/',
        json.dumps({'provider_order_id': bk_res.json()['razorpay_order']['order_id'], 'utr_number': '111111111111', 'payment_method': 'upi'}),
        content_type='application/json',
        **auth_headers(cust_token),
    ).status_code == 400

    bus_utr = f"5298{_sec.randbelow(90000000) + 10000000}"
    # Arbitrary 12-digit UTR not in gateway database MUST be rejected (400)!
    assert c.post(
        '/api/payments/cross-verify-utr/',
        json.dumps({'payment_method': 'phonepe', 'payment_app': 'PhonePe', 'utr_number': bus_utr, 'expected_amount': bk['total_amount'], 'paid_amount': bk['total_amount']}),
        content_type='application/json',
        **auth_headers(cust_token),
    ).status_code == 400

    # Record settled payment for 6202126937@mbk in DB -> cross-verification & ticket verify succeed!
    assert c.post(
        '/api/admin/upi-settlements/',
        json.dumps({'utr_number': bus_utr, 'amount': bk['total_amount'], 'payment_channel': 'PhonePe UPI'}),
        content_type='application/json',
        **auth_headers(adm_token),
    ).status_code == 201

    cross_res = c.post(
        '/api/payments/cross-verify-utr/',
        json.dumps({'payment_method': 'phonepe', 'payment_app': 'PhonePe', 'utr_number': bus_utr, 'expected_amount': bk['total_amount'], 'paid_amount': bk['total_amount']}),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert cross_res.status_code == 200 and cross_res.json()['verified'] is True

    verify_res = c.post(
        '/api/payments/verify/',
        json.dumps({
            'provider_order_id': bk_res.json()['razorpay_order']['order_id'],
            'booking_reference': bk['booking_reference'],
            'payment_method': 'phonepe',
            'payment_app': 'PhonePe',
            'utr_number': bus_utr,
            'paid_amount': bk['total_amount'],
        }),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert verify_res.status_code == 200
    tkt = verify_res.json()
    assert tkt.get('email_sent') is True and tkt.get('sent_to_email')
    assert c.get(f"/api/tickets/{tkt['ticket_number']}/pdf/").status_code == 401
    pdf_res = c.get(f"/api/tickets/{tkt['ticket_number']}/pdf/", **auth_headers(cust_token))
    assert pdf_res.status_code == 200 and b'%PDF' in b''.join(pdf_res.streaming_content)[:20]

    board_res = c.post(
        '/api/tickets/validate/',
        json.dumps({'qr_token': tkt['qr_token'], 'action': 'board', 'notes': 'Gate 3'}),
        content_type='application/json',
        **auth_headers(adm_token),
    )
    assert board_res.status_code == 200 and board_res.json()['status'] == 'boarded_successfully'

    # RedBus dynamic corridor Wallet booking + RED30 promo + Insurance + Reschedule
    dyn_trip = dyn_res.json()['results'][0]
    dyn_detail = c.get(f"/api/trips/{dyn_trip['id']}/").json()
    dyn_seat = next(s for s in dyn_detail['seats'] if s['is_available'])
    dyn_sess = 'test_sess_dyn_2026'
    assert c.post(
        f"/api/trips/{dyn_trip['id']}/hold/",
        json.dumps({'seat_ids': [dyn_seat['id']], 'session_id': dyn_sess}),
        content_type='application/json',
    ).status_code == 200
    dyn_bk = c.post(
        '/api/bookings/create/',
        json.dumps({
            'trip_id': dyn_trip['id'],
            'session_id': dyn_sess,
            'boarding_stop': dyn_trip['boarding_point'],
            'dropping_stop': dyn_trip['dropping_point'],
            'payment_method': 'wallet',
            'promo_code': 'RED30',
            'travel_insurance': True,
            'passengers': [{'seat_id': dyn_seat['id'], 'name': 'Rohan Verma', 'age': 29, 'gender': 'male'}],
        }),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert dyn_bk.status_code == 201
    dyn_json = dyn_bk.json()
    assert dyn_json.get('email_sent') is True and dyn_json['booking']['status'] == 'confirmed'
    resch_res = c.post(
        f"/api/bookings/{dyn_json['booking']['booking_reference']}/reschedule/",
        json.dumps({}),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert resch_res.status_code == 200 and resch_res.json().get('sent_to_email')
    print(f"OK 3. Google Geocode, RedBus Dynamic Search (Indore->Bhopal), Wallet+RED30, Email Dispatch & Reschedule verified")

    # 4. Ola/Uber/Rapido Ride-Hailing: Promo + Multi-stop + Wallet + OTP + Share + SOS
    promo_res = c.post(
        '/api/rides/promo/validate/',
        json.dumps({'code': 'RAFTAAR50', 'fare': 300, 'travel_mode': 'inside_city'}),
        content_type='application/json',
    )
    assert promo_res.status_code == 200 and promo_res.json()['discount_amount'] == 100.0

    ride_res = c.post(
        '/api/rides/request/',
        json.dumps({
            'travel_mode': 'inside_city',
            'trip_sub_option': 'Ride now',
            'ride_type': 'cab_economy',
            'pickup_address': 'Connaught Place, New Delhi',
            'drop_address': 'DLF Cyber City, Gurugram',
            'waypoints': ['Dhaula Kuan'],
            'promo_code': 'RAFTAAR50',
            'payment_method': 'wallet',
            'quoted_fare': 270.00,
        }),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert ride_res.status_code == 201
    ride = ride_res.json()
    assert ride['status'] == 'matching'
    assert ride['payment_status'] == 'paid'
    assert len(ride['start_otp']) == 4
    assert ride['share_token']

    # Driver receives request and OTP is redacted from driver offers
    offers = c.get('/api/driver/offers/', **auth_headers(drv_token)).json()['pending_offers']
    matched_offer = next((o for o in offers if o['ride_reference'] == ride['ride_reference']), None)
    assert matched_offer is not None and 'start_otp' not in matched_offer

    assert c.post(f"/api/driver/{ride['ride_reference']}/accept/", json.dumps({}), content_type='application/json', **auth_headers(drv_token)).status_code == 200
    assert c.post(f"/api/driver/{ride['ride_reference']}/stage/", json.dumps({'stage': 'driver_arriving'}), content_type='application/json', **auth_headers(drv_token)).status_code == 200

    # Wrong OTP must be rejected
    assert c.post(f"/api/driver/{ride['ride_reference']}/stage/", json.dumps({'stage': 'in_progress', 'otp': '0000'}), content_type='application/json', **auth_headers(drv_token)).status_code == 400
    # Valid OTP starts ride
    assert c.post(f"/api/driver/{ride['ride_reference']}/stage/", json.dumps({'stage': 'in_progress', 'otp': ride['start_otp']}), content_type='application/json', **auth_headers(drv_token)).status_code == 200

    # Shared public tracking + SOS
    trk = c.get(f"/api/rides/track/{ride['share_token']}/")
    assert trk.status_code == 200 and trk.json()['status'] == 'in_progress'
    sos = c.post(f"/api/rides/{ride['ride_reference']}/sos/", json.dumps({'notes': 'Test SOS'}), content_type='application/json', **auth_headers(cust_token))
    assert sos.status_code == 200

    assert c.post(f"/api/driver/{ride['ride_reference']}/stage/", json.dumps({'stage': 'completed'}), content_type='application/json', **auth_headers(drv_token)).status_code == 200
    assert c.post(f"/api/rides/{ride['ride_reference']}/rate/", json.dumps({'rating': 5, 'feedback': 'Great'}), content_type='application/json', **auth_headers(cust_token)).status_code == 200
    print(f"OK 4. Ride-hailing ({ride['ride_reference']}) Promo, Wallet, OTP, Share Track, SOS & Rating verified")

    # 5. IRCTC-style Complete Rail Suite (8988 stations, 5215 trains, Segment Search, Live Station Board, Coach Chart, NTES, Vikalp, E-Catering, Retiring Room, Refund Calc, Rail Madad)
    st_res = c.get('/api/rail/stations/?q=NDLS')
    assert st_res.status_code == 200 and st_res.json()['total_stations'] >= 8000 and len(st_res.json()['items']) >= 1
    small_st = c.get('/api/rail/stations/?q=Badhal')
    assert small_st.status_code == 200 and any(i['code'] == 'BDHL' for i in small_st.json()['items'])

    # Autocomplete across 5200+ trains + NTES Live Station Board
    tr_auto = c.get('/api/rail/trains/autocomplete/?q=Rajdhani')
    assert tr_auto.status_code == 200 and tr_auto.json()['total_trains'] >= 5000 and len(tr_auto.json()['items']) >= 1
    board_res = c.get('/api/rail/stations/NDLS/live-board/')
    assert board_res.status_code == 200 and board_res.json()['count'] >= 10

    # Intermediate segment search (Kanpur -> Varanasi on Vande Bharat 22436)
    seg_res = c.get('/api/rail/trains/search/?from=CNB&to=BSB')
    assert seg_res.status_code == 200 and any(t['train_number'] == '22436' for t in seg_res.json()['results'])

    # Strict route matching + accurate IRCTC endpoint schedule time (12952 NDLS -> BCT at 16:55)
    raj_res = c.get('/api/rail/trains/search/?from=NDLS&to=BCT')
    assert raj_res.status_code == 200
    raj_train = next((t for t in raj_res.json()['results'] if t['train_number'] == '12952'), None)
    assert raj_train is not None and raj_train['departure_time'] == '16:55', f"Unexpected 12952 time: {raj_train}"
    strict_zero = c.get('/api/rail/trains/search/?from=NDLS&to=NONEXISTENT_XYZ')
    assert strict_zero.status_code == 200 and strict_zero.json()['count'] == 0

    # 6-day availability, coach vacancy chart, NTES live running status, Refund Calc
    avail_res = c.get('/api/rail/trains/22436/availability/?class_code=CC&quota=GN')
    assert avail_res.status_code == 200 and len(avail_res.json()['days']) == 6
    chart_res = c.get('/api/rail/trains/12952/coach-chart/?class_code=3A')
    assert chart_res.status_code == 200 and chart_res.json()['total_berths'] == 72
    live_res = c.get('/api/rail/trains/12952/live-status/')
    assert live_res.status_code == 200 and len(live_res.json()['timeline']) >= 4
    rr_stat = c.get('/api/rail/railradar/status/')
    assert rr_stat.status_code == 200 and rr_stat.json()['base_url'] == 'https://api.railradar.in'

    # Test RailRadar API v1 integration headers & payload normalization (mocked HTTP transport)
    from unittest.mock import patch as _patch
    from django.test import override_settings as _override
    class _FakeResp:
        def __init__(self, data):
            self._b = json.dumps(data).encode('utf-8')
        def read(self): return self._b
        def __enter__(self): return self
        def __exit__(self, *a): return False
    seen_reqs = []
    def _fake_urlopen(req, timeout=6):
        seen_reqs.append((req.full_url, dict(req.header_items())))
        if '/live' in req.full_url and '/trains/' in req.full_url:
            return _FakeResp({
                'success': True,
                'data': {
                    'trainNumber': '12952',
                    'trainName': 'Mumbai Tejas Rajdhani',
                    'delayMinutes': 4,
                    'isLive': True,
                    'trackingMode': 'telemetry',
                    'currentLocation': {'stationCode': 'KOTA', 'stationName': 'Kota Jn', 'sequence': 2, 'speedKmh': 112},
                    'route': [
                        {'sequence': 1, 'stationCode': 'NDLS', 'stationName': 'New Delhi', 'scheduledDeparture': '16:55', 'actualDeparture': '16:57', 'status': 'departed', 'departureDay': 1, 'distance': 0, 'platform': '3'},
                        {'sequence': 2, 'stationCode': 'KOTA', 'stationName': 'Kota Jn', 'scheduledArrival': '21:35', 'actualArrival': '21:39', 'delayArrival': 4, 'status': 'at_station', 'arrivalDay': 1, 'distance': 465, 'platform': '1'},
                    ],
                },
            })
        return _FakeResp({'success': True, 'data': {}})
    with _override(RAILRADAR_API_KEY='rg_test_key_railradar', RAILRADAR_BASE_URL='https://api.railradar.in'):
        assert c.get('/api/rail/railradar/status/').json()['configured'] is True
        def _fake_between_or_live(req, timeout=6):
            seen_reqs.append((req.full_url, dict(req.header_items())))
            if '/trains/between/' in req.full_url:
                return _FakeResp({
                    'success': True,
                    'data': {
                        'from': {'code': 'NDLS', 'name': 'New Delhi'},
                        'to': {'code': 'MMCT', 'name': 'Mumbai Central'},
                        'count': 1,
                        'trains': [
                            {
                                'train': {'number': '12952', 'name': 'Mumbai Central Tejas Rajdhani Express', 'type': 'Rajdhani', 'runDays': ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']},
                                'from': {'code': 'NDLS', 'name': 'New Delhi', 'departure': '16:55', 'day': 1, 'sequence': 1},
                                'to': {'code': 'MMCT', 'name': 'Mumbai Central', 'arrival': '08:35', 'day': 2, 'sequence': 7},
                                'distance': 1384,
                                'duration': 940,
                                'totalHaltsBetween': 5,
                                'live': {'type': 'upcoming', 'startDate': '2026-12-03', 'delayMinutes': 5, 'platform': '3'},
                            }
                        ],
                    },
                })
            return _fake_urlopen(req, timeout=timeout)

        with _patch('urllib.request.urlopen', side_effect=_fake_between_or_live):
            rr_between = c.get('/api/rail/trains/search/?from=NDLS&to=MMCT')
            assert rr_between.status_code == 200 and rr_between.json()['source'] == 'railradar'
            assert rr_between.json()['results'][0]['live_status']['delay_minutes'] == 5
            rr_live = c.get('/api/rail/trains/12952/live-status/')
            assert rr_live.status_code == 200 and rr_live.json()['source'] == 'railradar'
            assert rr_live.json()['telemetry']['speed_kmh'] == 112
            assert seen_reqs and seen_reqs[0][0].startswith('https://api.railradar.in/v1/trains/between/NDLS/MMCT')
            hdrs_lower = {k.lower(): v for k, v in seen_reqs[0][1].items()}
            assert hdrs_lower.get('authorization') == 'Bearer rg_test_key_railradar'
            assert hdrs_lower.get('x-api-key') == 'rg_test_key_railradar'
    ref_res = c.get('/api/rail/refund-calculator/?class_code=3A&fare=2000&hours_before=24&status=CNF')
    assert ref_res.status_code == 200 and float(ref_res.json()['estimated_refund']) == 1500.0

    # IRCTC ID Verification Gate: Unverified user MUST verify IRCTC ID before booking!
    from apps.accounts.models import User as _U
    _U.objects.filter(role='customer').update(irctc_verified=False, irctc_user_id='')
    rail_gate = c.post(
        '/api/rail/book/',
        json.dumps({'train_number': '12015', 'class_code': 'CC', 'quota': 'GN', 'travel_date': '2026-12-05', 'payment_method': 'wallet', 'passengers': [{'name': 'Aman Sharma', 'age': 28, 'gender': 'male'}]}),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert rail_gate.status_code == 403 and rail_gate.json().get('code') == 'irctc_verification_required'

    irctc_send = c.post('/api/auth/irctc/send-otp/', json.dumps({'irctc_user_id': 'aman_irctc99'}), content_type='application/json', **auth_headers(cust_token))
    assert irctc_send.status_code == 200 and 'sandbox_otp' not in irctc_send.json()
    irctc_otp = _OTP.objects.get(challenge_id=irctc_send.json()['challenge_id']).code
    irctc_conf = c.post(
        '/api/auth/irctc/verify-otp/',
        json.dumps({'challenge_id': irctc_send.json()['challenge_id'], 'irctc_user_id': 'aman_irctc99', 'otp_code': irctc_otp}),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert irctc_conf.status_code == 200 and irctc_conf.json()['user']['irctc_verified'] is True

    # Rail booking via UPI WITHOUT UTR must be rejected cleanly (no free ticket!)
    rail_unpaid = c.post(
        '/api/rail/book/',
        json.dumps({
            'train_number': '12015',
            'class_code': 'CC',
            'quota': 'GN',
            'travel_date': '2026-12-05',
            'from_station_code': 'NDLS',
            'to_station_code': 'JP',
            'boarding_station_code': 'NDLS',
            'payment_method': 'upi',
            'passengers': [{'name': 'Aman Sharma', 'age': 28, 'gender': 'male'}],
        }),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert rail_unpaid.status_code == 400

    rail_book = c.post(
        '/api/rail/book/',
        json.dumps({
            'train_number': '12015',
            'class_code': 'CC',
            'quota': 'GN',
            'travel_date': '2026-12-05',
            'from_station_code': 'NDLS',
            'to_station_code': 'JP',
            'boarding_station_code': 'NDLS',
            'travel_insurance': True,
            'auto_upgrade': True,
            'payment_method': 'wallet',
            'passengers': [
                {'name': 'Aman Sharma', 'age': 28, 'gender': 'male', 'berth_preference': 'Window Seat', 'meal_preference': 'Veg Meal'},
                {'name': 'Riya Sharma', 'age': 25, 'gender': 'female', 'berth_preference': 'No Preference', 'meal_preference': 'Jain Meal'},
            ],
        }),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert rail_book.status_code == 201
    assert rail_book.json().get('email_sent') is True and rail_book.json().get('sent_to_email')
    pnr = rail_book.json()['pnr_number']
    assert len(pnr) == 10 and len(rail_book.json()['passengers']) == 2
    assert c.get(f'/api/rail/pnr/{pnr}/pdf/').status_code == 401
    rail_pdf = c.get(f'/api/rail/pnr/{pnr}/pdf/', **auth_headers(cust_token))
    assert rail_pdf.status_code == 200 and b'%PDF' in b''.join(rail_pdf.streaming_content)[:20]
    pax1_id = rail_book.json()['passengers'][0]['id']

    # Change boarding point -> GGN & Opt Vikalp
    bp_res = c.post(f'/api/rail/{pnr}/boarding-point/', json.dumps({'boarding_station_code': 'GGN'}), content_type='application/json', **auth_headers(cust_token))
    assert bp_res.status_code == 200 and bp_res.json()['booking']['boarding_station_code'] == 'GGN'
    vik_res = c.post(f'/api/rail/{pnr}/vikalp/', json.dumps({'vikalp_trains': ['12954', '12926']}), content_type='application/json', **auth_headers(cust_token))
    assert vik_res.status_code == 200 and vik_res.json()['booking']['vikalp_opted'] is True

    # E-Catering, Retiring Room, Rail Madad 139
    cat_res = c.post(
        '/api/rail/catering/',
        json.dumps({
            'pnr_number': pnr,
            'station_code': 'AWR',
            'station_name': 'Alwar Jn',
            'items': [{'id': 'thali_veg', 'name': 'Maharaja Veg Deluxe Thali', 'qty': 1, 'price': 199}],
            'payment_method': 'wallet',
        }),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert cat_res.status_code == 201 and cat_res.json()['order_reference'].startswith('IRCAT-')

    rr_res = c.post(
        '/api/rail/retiring-room/',
        json.dumps({'pnr_number': pnr, 'station_code': 'NDLS', 'room_type': 'AC Single Bed Suite', 'duration_hours': 12, 'payment_method': 'wallet'}),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert rr_res.status_code == 201 and rr_res.json()['booking_ref'].startswith('RROOM-')

    madad_res = c.post(
        '/api/rail/rail-madad/',
        json.dumps({'pnr_number': pnr, 'issue_type': 'AC / Electrical Issue', 'description': 'Coach cooling low'}),
        content_type='application/json',
        **auth_headers(cust_token),
    )
    assert madad_res.status_code == 201 and madad_res.json()['case_number'].startswith('MADAD-')

    # Partial cancellation + TDR claim + full cancel
    p_cancel = c.post(f'/api/rail/{pnr}/partial-cancel/', json.dumps({'passenger_ids': [pax1_id]}), content_type='application/json', **auth_headers(cust_token))
    assert p_cancel.status_code == 200 and float(p_cancel.json()['refund_amount']) > 0
    tdr_res = c.post(f'/api/rail/{pnr}/tdr/', json.dumps({'reason': 'AC Failure in Coach'}), content_type='application/json', **auth_headers(cust_token))
    assert tdr_res.status_code == 200 and tdr_res.json()['booking']['tdr_filed'] is True
    cancel_pnr = c.post(f'/api/rail/{pnr}/cancel/', json.dumps({}), content_type='application/json', **auth_headers(cust_token))
    assert cancel_pnr.status_code == 200 and cancel_pnr.json()['booking']['status'] == 'cancelled'
    print(f"OK 5. Full IRCTC Rail suite verified ({st_res.json()['total_stations']} stations, {tr_auto.json()['total_trains']} trains, Live Board, E-Catering, Retiring Room, Madad, PNR {pnr})")

    # 6. Admin Protected Dashboard Endpoints + Transactions Ledger + Graphs + UPI Settlements (6202126937@mbk)
    for ep in ('/api/admin/stats/', '/api/admin/transactions/', '/api/admin/upi-settlements/', '/api/admin/rides/', '/api/admin/rail/', '/api/admin/drivers/', '/api/admin/users/', '/api/admin/cases/', '/api/admin/audit-logs/', '/api/admin/notifications/', '/api/payments/'):
        assert c.get(ep, **auth_headers(adm_token)).status_code == 200, f"Admin {ep} failed"
    stats = c.get('/api/admin/stats/', **auth_headers(adm_token)).json()['stats']
    tx_data = c.get('/api/admin/transactions/', **auth_headers(adm_token)).json()
    upi_ledger = c.get('/api/admin/upi-settlements/', **auth_headers(adm_token)).json()
    assert upi_ledger['merchant_upi_id'] == '6202126937@mbk' and upi_ledger['count'] >= 2
    assert tx_data['count'] >= 4 and len(tx_data['analytics']['service_revenue']) == 4
    for k in ('bus_status_breakdown', 'ride_status_breakdown', 'driver_fleet_mix', 'rail_class_breakdown', 'rail_status_breakdown', 'upi_ledger_breakdown', 'user_role_breakdown', 'support_health', 'outbox_health'):
        assert k in tx_data['analytics'], f"Missing analytics dataset {k}"
    print(f"OK 6. Admin Dashboard verified (Revenue ₹{stats['total_revenue']}, Unified Transactions={tx_data['count']}, UPI Settlements={upi_ledger['count']})")

    # 7. Security Audit Regression Checks
    assert c.post(f"/api/trips/{test_trip['id']}/release/", json.dumps({'seat_ids': [seat_to_hold['id']]}), content_type='application/json').status_code == 400
    assert c.post('/api/payments/webhook/', json.dumps({'event': 'payment.captured'}), content_type='application/json').status_code in (403, 503)
    assert c.get(f"/api/rides/{ride['ride_reference']}/", **auth_headers(drv_token)).json().get('start_otp') is None
    assert float(ride['final_fare']) > 100.0
    assert c.post('/api/admin/cases/create/', json.dumps({'booking_reference': 'NONEXISTENT-999', 'subject': 'Test'}), content_type='application/json', **auth_headers(cust_token)).status_code == 404
    print("OK 7. Security remediation regressions verified (webhook fail-closed, auth PDFs, OTP redaction, server fare, session-bound release)")

    # Reset demo customer wallet to ₹0.00, IRCTC verification, and remove transient verification artifacts so User/Driver portals remain spotless
    from decimal import Decimal as _D
    from apps.bookings.models import Booking as _B
    from apps.rides.models import Ride as _R
    from apps.rail.models import RailBooking as _RB
    from apps.payments.models import VerifiedBankTransaction as _VBT
    from apps.accounts.models import WalletTransaction as _WTX
    _B.objects.filter(customer__username='aman_customer', created_at__gte=run_started).delete()
    _R.objects.filter(customer__username='aman_customer', created_at__gte=run_started).delete()
    _RB.objects.filter(customer__username='aman_customer', created_at__gte=run_started).delete()
    _WTX.objects.filter(user__username='aman_customer', created_at__gte=run_started).delete()
    _VBT.objects.filter(created_at__gte=run_started, claimed_by__username='aman_customer').delete()
    _U.objects.filter(role='customer').update(wallet_balance=_D('0.00'), irctc_verified=False, irctc_user_id='')

    print("=" * 68)
    print("ALL PLATFORM WORKFLOWS PASSED 100%!")
    print("=" * 68)


if __name__ == '__main__':
    test_full_workflows()
