"""Automated Database-Backed Payment & UTR Verification Engine."""
import hashlib
import os
import re
from decimal import Decimal
from django.db import transaction
from django.utils import timezone
from apps.accounts.models import WalletTransaction
from apps.payments.models import Payment, PaymentEvent, VerifiedBankTransaction


MERCHANT_UPI_ID = os.environ.get('ADMIN_UPI_ID', '6202126937@mbk')

ALLOWED_DIGITAL_METHODS = {
    'upi': 'UPI (NPCI)',
    'upi qr': 'Merchant UPI QR',
    'google pay': 'Google Pay UPI',
    'gpay': 'Google Pay UPI',
    'google_pay': 'Google Pay UPI',
    'phonepe': 'PhonePe UPI',
    'paytm': 'Paytm UPI',
    'bhim': 'BHIM UPI',
    'card': 'Debit / Credit Card',
    'netbanking': 'NetBanking',
    'razorpay': 'Razorpay UPI / Card',
}

UPI_METHODS = {'upi', 'upi qr', 'google pay', 'gpay', 'google_pay', 'phonepe', 'paytm', 'bhim'}

DUMMY_SEEDS = (
    '123456789012',
    '012345678901',
    '987654321098',
    '1234567890',
    '0987654321',
    'TEST',
    'FAKE',
    'DUMMY',
    'DEMO',
    'MOCK',
    'SAMPLE',
)


class PaymentVerificationError(ValueError):
    """Raised when amount, payment channel, wallet balance, or database UTR verification fails."""


def normalize_utr(raw_utr):
    return re.sub(r'[\s\-]+', '', str(raw_utr or '')).upper()


def get_merchant_upi_id():
    return os.environ.get('ADMIN_UPI_ID', MERCHANT_UPI_ID) or '6202126937@mbk'


def verify_external_payment_utr(
    *,
    payment_method,
    utr_number,
    expected_amount,
    paid_amount=None,
    payment_app='',
    user=None,
    claim_reference='',
    dry_run=False,
):
    """
    Database-backed automated payment & UTR verification:
    1. Verifies payment method / app is an allowed payment channel.
    2. Verifies exact paid amount matches server-calculated expected_amount.
    3. Enforces strict UTR format & rejects repeated/sequential dummy inputs.
    4. Queries VerifiedBankTransaction in database (transactions received at 6202126937@mbk
       via signed webhooks or merchant settlement sync):
         - MUST exist in database (blocks arbitrary random 12-digit numbers!)
         - MUST match receiver UPI ID (6202126937@mbk)
         - MUST be 'unclaimed' (anti-replay / double-spend protection)
         - MUST match exact INR amount
    5. Atomically locks and claims VerifiedBankTransaction (when dry_run=False).
    """
    method_key = (payment_method or '').strip().lower()
    app_key = (payment_app or '').strip().lower()
    lookup_key = app_key if app_key in ALLOWED_DIGITAL_METHODS else method_key

    if lookup_key not in ALLOWED_DIGITAL_METHODS:
        raise PaymentVerificationError(
            f"Unsupported payment method '{payment_method or payment_app}'. Choose Wallet, Google Pay, PhonePe, Paytm, BHIM UPI, or Card/NetBanking."
        )

    channel_label = ALLOWED_DIGITAL_METHODS[lookup_key]

    try:
        exp_amt = Decimal(str(expected_amount)).quantize(Decimal('0.01'))
    except Exception:
        raise PaymentVerificationError('Invalid server fare amount.')

    if exp_amt <= Decimal('0.00'):
        raise PaymentVerificationError('Payable amount must be greater than ₹0.00.')

    if paid_amount is not None and str(paid_amount).strip() != '':
        try:
            sub_amt = Decimal(str(paid_amount)).quantize(Decimal('0.01'))
        except Exception:
            raise PaymentVerificationError('Submitted paid_amount is invalid.')
        if sub_amt != exp_amt:
            raise PaymentVerificationError(
                f"Payment amount mismatch: paid ₹{sub_amt} does not match exact payable ₹{exp_amt}."
            )

    utr = normalize_utr(utr_number)
    if not utr:
        raise PaymentVerificationError(
            'UTR / Transaction Reference number is required after completing payment to 6202126937@mbk.'
        )

    if lookup_key in UPI_METHODS:
        if not re.match(r'^\d{12}$', utr) and not (
            re.match(r'^[A-Z0-9]{12,22}$', utr) and sum(c.isdigit() for c in utr) >= 8
        ):
            raise PaymentVerificationError(
                f"Invalid {channel_label} UTR '{utr}'. Enter the valid 12-digit NPCI UTR number."
            )
    else:
        if not re.match(r'^[A-Z0-9]{10,24}$', utr) or sum(c.isdigit() for c in utr) < 6:
            raise PaymentVerificationError(
                f"Invalid Card/NetBanking Transaction ID '{utr}'. Enter 10-24 alphanumeric characters with 6+ digits."
            )

    if len(set(utr)) <= 2:
        raise PaymentVerificationError(
            f"UTR '{utr}' rejected by automated fraud check (repeated characters)."
        )

    if any(seed in utr for seed in DUMMY_SEEDS):
        raise PaymentVerificationError(
            f"UTR '{utr}' rejected by automated check (test/sequential sequence detected)."
        )

    merchant_upi = get_merchant_upi_id()

    with transaction.atomic():
        # Authoritative check against settled database transactions (VerifiedBankTransaction)
        qs = VerifiedBankTransaction.objects.select_for_update() if not dry_run else VerifiedBankTransaction.objects
        bank_tx = qs.filter(utr_number=utr).first()

        if not bank_tx:
            raise PaymentVerificationError(
                f"UTR {utr} not found in payment gateway database for UPI {merchant_upi}. Random or unreceived 12-digit numbers cannot verify a ticket."
            )

        if bank_tx.receiver_upi.strip().lower() != merchant_upi.strip().lower():
            raise PaymentVerificationError(
                f"UTR {utr} was not received on merchant UPI {merchant_upi}."
            )

        if bank_tx.status != 'unclaimed':
            raise PaymentVerificationError(
                "This UTR has already been claimed on a prior transaction."
            )

        if (
            WalletTransaction.objects.filter(utr_number=utr).exists()
            or Payment.objects.filter(provider_payment_id=utr).exists()
        ):
            raise PaymentVerificationError(
                "This UTR has already been claimed on an earlier booking or wallet recharge."
            )

        if bank_tx.amount.quantize(Decimal('0.01')) != exp_amt:
            raise PaymentVerificationError(
                f"Gateway amount mismatch for submitted UTR: expected exact ₹{exp_amt:.2f}."
            )

        verified_at = timezone.now()
        sig_digest = hashlib.sha256(f"{utr}:{exp_amt}:{merchant_upi}:{bank_tx.id}".encode()).hexdigest()[:12].upper()
        verification_id = f"VER-{sig_digest}"

        if not dry_run:
            bank_tx.status = 'claimed'
            bank_tx.claimed_by = user
            bank_tx.claimed_at = verified_at
            bank_tx.claimed_reference = claim_reference or verification_id
            bank_tx.save(update_fields=['status', 'claimed_by', 'claimed_at', 'claimed_reference'])

            PaymentEvent.objects.get_or_create(
                event_id=f"UTRVER-{utr}",
                defaults={
                    'provider': lookup_key,
                    'event_type': 'utr.database_verified',
                    'signature_verified': True,
                    'processing_status': 'processed',
                    'processed_at': verified_at,
                    'payload': {
                        'utr_number': utr,
                        'bank_tx_id': bank_tx.id,
                        'receiver_upi': merchant_upi,
                        'payment_method': method_key,
                        'payment_channel': channel_label,
                        'verified_amount': str(exp_amt),
                        'verification_id': verification_id,
                        'user_id': getattr(user, 'id', None),
                        'source': 'database_utr_verification',
                    },
                },
            )

    return {
        'verified': True,
        'utr_number': utr,
        'receiver_upi': merchant_upi,
        'payment_method': method_key or lookup_key,
        'payment_channel': channel_label,
        'verified_amount': f"{exp_amt:.2f}",
        'verification_id': verification_id,
        'verification_source': bank_tx.verification_source,
        'verified_at': verified_at.isoformat(),
        'message': f"Database UTR Verification passed ({channel_label} · ₹{exp_amt:.2f} -> {merchant_upi} · Ref {utr}).",
    }
