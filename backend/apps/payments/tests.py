import hashlib
import hmac
import os
from decimal import Decimal
from unittest.mock import MagicMock, patch

from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.auth import create_auth_token
from apps.accounts.models import User, WalletTransaction
from apps.payments.models import Payment


class RazorpayGatewayTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            username='paytester',
            email='paytester@example.com',
            password='Password@123',
            role='customer',
            phone='+919876543210',
        )
        token = create_auth_token(self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        self.env_patcher = patch.dict(
            os.environ,
            {
                'RAZORPAY_KEY_ID': 'rzp_test_ValidKey12345',
                'RAZORPAY_KEY_SECRET': 'super_secret_test_key_999',
            },
        )
        self.env_patcher.start()

    def tearDown(self):
        self.env_patcher.stop()

    def test_gateway_status_reports_test_mode(self):
        res = self.client.get('/api/payments/gateway-status/')
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['razorpay_configured'])
        self.assertEqual(res.data['mode'], 'test')

    @patch('apps.payments.gateway.requests.post')
    def test_create_order_and_verify_wallet_topup_idempotent(self, mock_post):
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            'id': 'order_RzpTest001',
            'amount': 50000,
            'currency': 'INR',
        }
        mock_post.return_value = mock_resp

        order_res = self.client.post(
            '/api/payments/create-order/',
            {'purpose': 'wallet_topup', 'amount': '500.00'},
            format='json',
        )
        self.assertEqual(order_res.status_code, 200)
        self.assertEqual(order_res.data['order_id'], 'order_RzpTest001')
        self.assertEqual(order_res.data['amount_paise'], 50000)

        payment_id = 'pay_RzpTest999'
        sig = hmac.new(
            b'super_secret_test_key_999',
            f'order_RzpTest001|{payment_id}'.encode('utf-8'),
            hashlib.sha256,
        ).hexdigest()

        # Invalid signature must be rejected
        bad_res = self.client.post(
            '/api/payments/verify-gateway/',
            {
                'razorpay_order_id': 'order_RzpTest001',
                'razorpay_payment_id': payment_id,
                'razorpay_signature': 'invalid_sig',
            },
            format='json',
        )
        self.assertEqual(bad_res.status_code, 400)

        # Valid signature credits wallet once
        ok_res = self.client.post(
            '/api/payments/verify-gateway/',
            {
                'razorpay_order_id': 'order_RzpTest001',
                'razorpay_payment_id': payment_id,
                'razorpay_signature': sig,
            },
            format='json',
        )
        self.assertEqual(ok_res.status_code, 200)
        self.assertEqual(ok_res.data['payment_status'], 'captured')
        self.user.refresh_from_db()
        self.assertEqual(self.user.wallet_balance, Decimal('500.00'))

        # Second call must be idempotent (no double credit)
        dup_res = self.client.post(
            '/api/payments/verify-gateway/',
            {
                'razorpay_order_id': 'order_RzpTest001',
                'razorpay_payment_id': payment_id,
                'razorpay_signature': sig,
            },
            format='json',
        )
        self.assertEqual(dup_res.status_code, 200)
        self.user.refresh_from_db()
        self.assertEqual(self.user.wallet_balance, Decimal('500.00'))
        self.assertEqual(WalletTransaction.objects.filter(user=self.user).count(), 1)
        self.assertEqual(Payment.objects.get(provider_order_id='order_RzpTest001').status, 'captured')
