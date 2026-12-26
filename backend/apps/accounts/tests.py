from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import CustomerProfile, Driver, User, Vehicle


class AuthPipelineTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    @override_settings(FIREBASE_PROJECT_ID='')
    def test_customer_and_driver_registration_and_validation(self):
        # Customer registration
        res = self.client.post(
            '/api/auth/register/',
            {
                'email': 'cust@example.com',
                'password': 'Password@123',
                'role': 'customer',
                'phone': '9876543210',
                'first_name': 'Aarav',
            },
            format='json',
        )
        self.assertEqual(res.status_code, 201)
        self.assertIn('token', res.data)
        self.assertTrue(CustomerProfile.objects.filter(user__email='cust@example.com').exists())

        # Duplicate normalized phone must be rejected even if formatted with +91
        dup_phone_res = self.client.post(
            '/api/auth/register/',
            {
                'email': 'other@example.com',
                'password': 'Password@123',
                'role': 'customer',
                'phone': '+919876543210',
            },
            format='json',
        )
        self.assertEqual(dup_phone_res.status_code, 400)

        # Incomplete driver registration must fail with 400
        bad_driver = self.client.post(
            '/api/auth/register/',
            {
                'email': 'drv1@example.com',
                'password': 'Password@123',
                'role': 'driver',
                'phone': '9876543211',
            },
            format='json',
        )
        self.assertEqual(bad_driver.status_code, 400)

        # Complete driver registration succeeds
        ok_driver = self.client.post(
            '/api/auth/register/',
            {
                'email': 'drv1@example.com',
                'password': 'Password@123',
                'role': 'driver',
                'phone': '9876543211',
                'license_number': 'DL-14-2026-009823',
                'vehicle_model': 'Maruti Suzuki Dzire',
                'vehicle_reg': 'DL-01-CZ-4921',
            },
            format='json',
        )
        self.assertEqual(ok_driver.status_code, 201)
        self.assertTrue(Driver.objects.filter(user__email='drv1@example.com').exists())
        self.assertTrue(Vehicle.objects.filter(registration_reference='DL-01-CZ-4921').exists())

    @patch('apps.accounts.views.verify_firebase_phone_id_token')
    def test_three_failed_logins_lock_account_for_three_hours_and_block_phone_login(self, mock_fb_verify):
        user = User.objects.create_user(
            username='locktest',
            email='locktest@example.com',
            password='RightPassword@1',
            role='customer',
            phone='+919811112222',
        )

        # 1st & 2nd wrong attempts -> 401
        for expected_rem in (2, 1):
            r = self.client.post(
                '/api/auth/login/',
                {'identifier': 'locktest@example.com', 'password': 'WrongPassword', 'portal_role': 'customer'},
                format='json',
            )
            self.assertEqual(r.status_code, 401)
            self.assertEqual(r.data['attempts_remaining'], expected_rem)

        # 3rd wrong attempt -> 423 Locked
        r3 = self.client.post(
            '/api/auth/login/',
            {'identifier': 'locktest@example.com', 'password': 'WrongPassword', 'portal_role': 'customer'},
            format='json',
        )
        self.assertEqual(r3.status_code, 423)
        self.assertEqual(r3.data['code'], 'account_locked')

        # Even correct password is blocked while locked
        r_right = self.client.post(
            '/api/auth/login/',
            {'identifier': 'locktest@example.com', 'password': 'RightPassword@1', 'portal_role': 'customer'},
            format='json',
        )
        self.assertEqual(r_right.status_code, 423)

        # Phone OTP login is ALSO blocked while locked
        mock_fb_verify.return_value = {'uid': 'fb-uid-1', 'phone_number': '+919811112222'}
        r_phone = self.client.post(
            '/api/auth/phone-login/',
            {'firebase_id_token': 'dummy-token', 'portal_role': 'customer'},
            format='json',
        )
        self.assertEqual(r_phone.status_code, 423)

        # Once 3 hours pass, login succeeds and resets counters
        User.objects.filter(id=user.id).update(login_locked_until=timezone.now() - timedelta(minutes=1))
        r_unlocked = self.client.post(
            '/api/auth/login/',
            {'identifier': 'locktest@example.com', 'password': 'RightPassword@1', 'portal_role': 'customer'},
            format='json',
        )
        self.assertEqual(r_unlocked.status_code, 200)
        self.assertIn('token', r_unlocked.data)
        user.refresh_from_db()
        self.assertEqual(user.failed_login_attempts, 0)
        self.assertIsNone(user.login_locked_until)

    def test_server_side_logout_revokes_token(self):
        User.objects.create_user(
            username='logoutuser',
            email='logout@example.com',
            password='Password@123',
            role='customer',
        )
        login_res = self.client.post(
            '/api/auth/login/',
            {'identifier': 'logout@example.com', 'password': 'Password@123', 'portal_role': 'customer'},
            format='json',
        )
        self.assertEqual(login_res.status_code, 200)
        token = login_res.data['token']

        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        me_before = self.client.get('/api/auth/me/')
        self.assertEqual(me_before.status_code, 200)

        out_res = self.client.post('/api/auth/logout/')
        self.assertEqual(out_res.status_code, 200)

        me_after = self.client.get('/api/auth/me/')
        self.assertEqual(me_after.status_code, 401)


class FirebaseOtpVerificationTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    @override_settings(FIREBASE_PROJECT_ID='ansari-2a806', FIREBASE_ALLOW_TEST_PHONE_NUMBERS=True)
    @patch('apps.accounts.firebase_auth.google_id_token.verify_firebase_token')
    def test_register_and_phone_login_with_firebase_otp_verification(self, mock_verify_token):
        import time

        now = int(time.time())
        mock_verify_token.return_value = {
            'user_id': 'fb-test-uid-999',
            'sub': 'fb-test-uid-999',
            'phone_number': '+916202126937',
            'auth_time': now,
            'firebase': {'sign_in_provider': 'phone'},
        }

        # 1. Registration without OTP token succeeds even when Firebase is configured
        no_otp_res = self.client.post(
            '/api/auth/register/',
            {
                'email': 'nootpuser@example.com',
                'password': 'Password@123',
                'role': 'customer',
                'phone': '6202126930',
                'first_name': 'Direct',
            },
            format='json',
        )
        self.assertEqual(no_otp_res.status_code, 201)
        self.assertFalse(no_otp_res.data['user']['phone_verified'])

        # 2. Registration with optional Firebase Phone OTP token -> 201 Created & phone_verified=True
        ok_res = self.client.post(
            '/api/auth/register/',
            {
                'email': 'otpuser@example.com',
                'password': 'Password@123',
                'role': 'customer',
                'phone': '6202126937',
                'firebase_id_token': 'valid-register-id-token',
                'first_name': 'Apna',
            },
            format='json',
        )
        self.assertEqual(ok_res.status_code, 201)
        self.assertTrue(ok_res.data['user']['phone_verified'])
        self.assertEqual(ok_res.data['user']['phone'], '+916202126937')

        # 3. Replaying the same register token -> 400 (single-use enforced)
        replay_res = self.client.post(
            '/api/auth/register/',
            {
                'email': 'otpuser2@example.com',
                'password': 'Password@123',
                'role': 'customer',
                'phone': '6202126938',
                'firebase_id_token': 'valid-register-id-token',
            },
            format='json',
        )
        self.assertEqual(replay_res.status_code, 400)

        # 4. Phone OTP Login with a fresh token -> 200 OK
        login_res = self.client.post(
            '/api/auth/phone-login/',
            {
                'firebase_id_token': 'valid-login-id-token',
                'portal_role': 'customer',
            },
            format='json',
        )
        self.assertEqual(login_res.status_code, 200)
        self.assertIn('token', login_res.data)
        self.assertEqual(login_res.data['user']['email'], 'otpuser@example.com')

        # 5. Non-phone provider token rejected -> 401
        mock_verify_token.return_value = {
            'user_id': 'fb-test-uid-999',
            'phone_number': '+916202126937',
            'auth_time': now,
            'firebase': {'sign_in_provider': 'password'},
        }
        bad_provider = self.client.post(
            '/api/auth/phone-login/',
            {'firebase_id_token': 'non-phone-token', 'portal_role': 'customer'},
            format='json',
        )
        self.assertEqual(bad_provider.status_code, 401)


class ProfileAndLanguagePreferenceTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            username='profileuser',
            email='profile@example.com',
            password='Password@123',
            role='customer',
            first_name='Rahul',
            last_name='Verma',
            phone='+919876500001',
        )

    def test_profile_routes_require_authentication(self):
        for endpoint in (
            '/api/auth/profile/',
            '/api/auth/notifications/',
            '/api/auth/payments/',
        ):
            self.assertEqual(self.client.get(endpoint).status_code, 401)
        self.assertEqual(
            self.client.post('/api/auth/change-password/', {'current_password': 'x', 'new_password': 'y'}).status_code,
            401,
        )

    def test_profile_update_language_persists_across_login_and_change_password(self):
        login_res = self.client.post(
            '/api/auth/login/',
            {'identifier': 'profile@example.com', 'password': 'Password@123', 'portal_role': 'customer'},
            format='json',
        )
        self.assertEqual(login_res.status_code, 200)
        token = login_res.data['token']
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

        patch_res = self.client.patch(
            '/api/auth/profile/',
            {
                'first_name': 'Rahul K',
                'preferred_language': 'or',
                'saved_addresses': [{'label': 'Home', 'address': '12 MG Road', 'city': 'Bhubaneswar', 'pincode': '751001'}],
            },
            format='json',
        )
        self.assertEqual(patch_res.status_code, 200)
        self.assertEqual(patch_res.data['user']['preferred_language'], 'or')
        self.assertEqual(len(patch_res.data['user']['saved_addresses']), 1)

        # Logout and log back in: preferred_language must be remembered
        self.client.post('/api/auth/logout/')
        relogin = self.client.post(
            '/api/auth/login/',
            {'identifier': 'profile@example.com', 'password': 'Password@123', 'portal_role': 'customer'},
            format='json',
        )
        self.assertEqual(relogin.status_code, 200)
        self.assertEqual(relogin.data['user']['preferred_language'], 'or')

        # Change password requires correct current_password
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {relogin.data['token']}")
        bad_pw = self.client.post(
            '/api/auth/change-password/',
            {'current_password': 'WrongPassword', 'new_password': 'NewPassword@456', 'confirm_password': 'NewPassword@456'},
            format='json',
        )
        self.assertEqual(bad_pw.status_code, 400)

        ok_pw = self.client.post(
            '/api/auth/change-password/',
            {'current_password': 'Password@123', 'new_password': 'NewPassword@456', 'confirm_password': 'NewPassword@456'},
            format='json',
        )
        self.assertEqual(ok_pw.status_code, 200)
        self.assertIn('token', ok_pw.data)

        # Notifications & payments endpoints return 200 for authenticated user
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {ok_pw.data['token']}")
        self.assertEqual(self.client.get('/api/auth/notifications/').status_code, 200)
        self.assertEqual(self.client.get('/api/auth/payments/').status_code, 200)


