from decimal import Decimal

from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.auth import create_auth_token
from apps.accounts.models import User
from apps.payments.models import Payment, Refund
from apps.support.models import AuditLog


class AdminDashboardRbacAndActionsTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.customer = User.objects.create_user(
            username='cust_rbac',
            email='cust_rbac@example.com',
            password='Password@123',
            role='customer',
        )
        self.ops = User.objects.create_user(
            username='ops_rbac',
            email='ops_rbac@example.com',
            password='Password@123',
            role='operations_agent',
        )
        self.admin = User.objects.create_user(
            username='admin_rbac',
            email='admin_rbac@example.com',
            password='Password@123',
            role='admin',
            is_staff=True,
        )
        self.payment = Payment.objects.create(
            user=self.customer,
            purpose='wallet_topup',
            provider='razorpay',
            provider_order_id='order_AdminRefund001',
            provider_payment_id='pay_AdminRefund001',
            amount=Decimal('250.00'),
            status='captured',
        )

    def test_rbac_blocks_customer_and_restricts_strict_admin_mutations(self):
        # Unauthenticated -> 401
        self.assertEqual(self.client.get('/api/admin/stats/').status_code, 401)

        # Customer -> 403 on all admin routes
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {create_auth_token(self.customer)}')
        for ep in ('/api/admin/stats/', '/api/admin/rail/inventory/', '/api/admin/bus/inventory/', '/api/admin/refunds/'):
            self.assertEqual(self.client.get(ep).status_code, 403)

        # Operations agent -> 200 on read/inventory, 403 on strict-admin user manage & refund
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {create_auth_token(self.ops)}')
        self.assertEqual(self.client.get('/api/admin/stats/').status_code, 200)
        self.assertEqual(self.client.get('/api/admin/rail/inventory/').status_code, 200)
        self.assertEqual(self.client.get('/api/admin/bus/inventory/').status_code, 200)
        self.assertEqual(
            self.client.patch(f'/api/admin/users/{self.customer.id}/', {'status': 'suspended'}, format='json').status_code,
            403,
        )
        self.assertEqual(
            self.client.post(f'/api/admin/payments/{self.payment.id}/refund/', {}, format='json').status_code,
            403,
        )

    def test_admin_can_manage_user_process_refund_and_record_audit_logs(self):
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {create_auth_token(self.admin)}')

        # Verify & suspend customer
        u_res = self.client.patch(
            f'/api/admin/users/{self.customer.id}/',
            {'is_verified': False, 'status': 'suspended', 'unlock': True},
            format='json',
        )
        self.assertEqual(u_res.status_code, 200)
        self.customer.refresh_from_db()
        self.assertEqual(self.customer.status, 'suspended')
        self.assertFalse(self.customer.is_verified)

        # Process refund -> updates Payment, credits customer wallet, creates Refund + AuditLog
        rf_res = self.client.post(
            f'/api/admin/payments/{self.payment.id}/refund/',
            {'reason': 'Customer duplicate charge', 'credit_wallet': True},
            format='json',
        )
        self.assertEqual(rf_res.status_code, 200)
        self.payment.refresh_from_db()
        self.customer.refresh_from_db()
        self.assertEqual(self.payment.status, 'refunded')
        self.assertEqual(self.customer.wallet_balance, Decimal('250.00'))
        self.assertEqual(Refund.objects.filter(payment=self.payment, status='processed').count(), 1)
        self.assertTrue(AuditLog.objects.filter(action='ADMIN_USER_UPDATED').exists())
        self.assertTrue(AuditLog.objects.filter(action='ADMIN_PAYMENT_REFUNDED').exists())
