import uuid
from django.db import models
from apps.bookings.models import Booking

class Payment(models.Model):
    STATUS_CHOICES = [
        ('pending', 'Pending Payment'),
        ('captured', 'Captured / Paid'),
        ('failed', 'Payment Failed'),
        ('refunded', 'Fully Refunded'),
        ('partially_refunded', 'Partially Refunded'),
    ]

    PURPOSE_CHOICES = [
        ('bus_booking', 'Bus Booking'),
        ('rail_booking', 'Rail Booking'),
        ('ride', 'Cab / Auto / Bike Ride'),
        ('wallet_topup', 'Wallet Top-up'),
    ]

    user = models.ForeignKey(
        'accounts.User', on_delete=models.SET_NULL, related_name='gateway_payments', null=True, blank=True
    )
    purpose = models.CharField(max_length=20, choices=PURPOSE_CHOICES, default='bus_booking')
    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name='payments', null=True, blank=True)
    rail_booking = models.ForeignKey(
        'rail.RailBooking', on_delete=models.CASCADE, related_name='payments', null=True, blank=True
    )
    ride = models.ForeignKey('rides.Ride', on_delete=models.CASCADE, related_name='payments', null=True, blank=True)
    provider = models.CharField(max_length=50, default='razorpay')
    provider_order_id = models.CharField(max_length=100, unique=True) # e.g. order_RT_9918237192
    provider_payment_id = models.CharField(max_length=100, blank=True, null=True) # e.g. pay_9812739182
    provider_signature = models.CharField(max_length=255, blank=True, null=True)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=10, default='INR')
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default='pending')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        ref = self.booking.booking_reference if self.booking else f"Ride #{self.ride_id}"
        return f"{self.provider_order_id} ({ref}) - ₹{self.amount} [{self.status}]"

class PaymentEvent(models.Model):
    PROCESSING_CHOICES = [
        ('received', 'Received'),
        ('processed', 'Processed'),
        ('duplicate', 'Duplicate (Ignored)'),
        ('failed', 'Failed Verification'),
    ]

    event_id = models.CharField(max_length=100, unique=True) # Deduplication key
    provider = models.CharField(max_length=50, default='razorpay')
    event_type = models.CharField(max_length=100) # e.g. payment.captured, order.paid
    signature_verified = models.BooleanField(default=True)
    payload = models.JSONField(default=dict)
    processing_status = models.CharField(max_length=20, choices=PROCESSING_CHOICES, default='received')
    error_message = models.TextField(blank=True, null=True)
    received_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(blank=True, null=True)

    def __str__(self):
        return f"Event {self.event_id} ({self.event_type}) - [{self.processing_status}]"

class Refund(models.Model):
    STATUS_CHOICES = [
        ('pending', 'Pending Provider Confirmation'),
        ('processed', 'Refund Processed'),
        ('failed', 'Refund Failed'),
    ]

    payment = models.ForeignKey(Payment, on_delete=models.CASCADE, related_name='refunds')
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    reason = models.TextField()
    provider_refund_id = models.CharField(max_length=100, blank=True, null=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    created_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(blank=True, null=True)

    def __str__(self):
        return f"Refund ₹{self.amount} for {self.payment.provider_order_id} [{self.status}]"


class VerifiedBankTransaction(models.Model):
    """
    Authoritative incoming payment settlement database for Merchant UPI (6202126937@mbk)
    and gateway webhooks. Prevents unverified/random 12-digit UTR claims.
    """
    STATUS_CHOICES = [
        ('unclaimed', 'Unclaimed (Received & Verified)'),
        ('claimed', 'Claimed on Booking/Recharge'),
        ('rejected', 'Rejected / Reversed'),
    ]
    SOURCE_CHOICES = [
        ('razorpay_webhook', 'Razorpay Signed Webhook'),
        ('admin_reconciliation', 'Merchant UPI Bank Settlement'),
        ('upi_gateway_feed', 'UPI PSP / Bank Feed'),
    ]

    utr_number = models.CharField(max_length=40, unique=True, db_index=True)
    receiver_upi = models.CharField(max_length=100, default='6202126937@mbk')
    payer_vpa = models.CharField(max_length=100, blank=True, default='')
    payment_channel = models.CharField(max_length=50, default='Google Pay UPI')
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    order_reference = models.CharField(max_length=100, blank=True, default='')
    verification_source = models.CharField(max_length=30, choices=SOURCE_CHOICES, default='admin_reconciliation')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='unclaimed')
    claimed_by = models.ForeignKey(
        'accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='claimed_bank_transactions'
    )
    claimed_reference = models.CharField(max_length=100, blank=True, default='')
    claimed_at = models.DateTimeField(null=True, blank=True)
    notes = models.CharField(max_length=255, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"UTR {self.utr_number} · INR {self.amount} -> {self.receiver_upi} [{self.status}]"
