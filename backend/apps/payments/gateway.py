"""Free-tier Razorpay Payment Gateway REST & HMAC-SHA256 Verification Adapter."""
import hmac
import hashlib
import os
from decimal import Decimal
import requests


PLACEHOLDER_KEYS = {
    '',
    'rzp_test_RaftaarTravel2026',
    'rzp_test_secret_change_me',
    'whsec_change_me',
}


class PaymentGatewayError(Exception):
    """Raised when Razorpay gateway configuration, order creation, or signature verification fails."""


def get_razorpay_credentials():
    key_id = (os.environ.get('RAZORPAY_KEY_ID') or '').strip()
    key_secret = (os.environ.get('RAZORPAY_KEY_SECRET') or '').strip()
    return key_id, key_secret


def is_razorpay_configured():
    key_id, key_secret = get_razorpay_credentials()
    return bool(
        key_id
        and key_secret
        and key_id not in PLACEHOLDER_KEYS
        and key_secret not in PLACEHOLDER_KEYS
        and key_id.startswith(('rzp_test_', 'rzp_live_'))
    )


def create_razorpay_order(*, amount_inr, receipt, notes=None, timeout=15):
    """
    Create an authoritative Razorpay Order via https://api.razorpay.com/v1/orders.
    Amount is converted server-side to integer paise.
    """
    if not is_razorpay_configured():
        raise PaymentGatewayError(
            'Razorpay API keys are not configured. Set valid RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env.'
        )

    key_id, key_secret = get_razorpay_credentials()
    amount_paise = int((Decimal(str(amount_inr)).quantize(Decimal('0.01')) * 100))
    if amount_paise < 100:
        raise PaymentGatewayError('Order amount must be at least ₹1.00 (100 paise).')

    payload = {
        'amount': amount_paise,
        'currency': 'INR',
        'receipt': str(receipt)[:40],
        'notes': notes or {},
    }

    try:
        resp = requests.post(
            'https://api.razorpay.com/v1/orders',
            auth=(key_id, key_secret),
            json=payload,
            timeout=timeout,
        )
    except requests.RequestException as exc:
        raise PaymentGatewayError(f'Unable to reach Razorpay API: {exc}') from exc

    if resp.status_code not in (200, 201):
        try:
            err_msg = resp.json().get('error', {}).get('description') or resp.text
        except Exception:
            err_msg = resp.text
        raise PaymentGatewayError(f'Razorpay order creation failed ({resp.status_code}): {err_msg}')

    data = resp.json()
    return {
        'order_id': data['id'],
        'amount_paise': data.get('amount', amount_paise),
        'currency': data.get('currency', 'INR'),
        'key_id': key_id,
        'mode': 'live' if key_id.startswith('rzp_live_') else 'test',
    }


def verify_razorpay_signature(*, order_id, payment_id, signature):
    """Verify Razorpay Checkout HMAC-SHA256 signature: HMAC(order_id + '|' + payment_id, key_secret)."""
    if not is_razorpay_configured():
        raise PaymentGatewayError('Razorpay API keys are not configured on the server.')
    if not order_id or not payment_id or not signature:
        raise PaymentGatewayError('razorpay_order_id, razorpay_payment_id, and razorpay_signature are required.')

    _, key_secret = get_razorpay_credentials()
    message = f'{order_id}|{payment_id}'.encode('utf-8')
    expected = hmac.new(key_secret.encode('utf-8'), message, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, str(signature).strip()):
        raise PaymentGatewayError('Invalid Razorpay payment signature.')
    return True
