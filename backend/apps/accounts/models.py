import secrets
from django.db import models
from django.contrib.auth.models import AbstractUser
from django.utils import timezone

class User(AbstractUser):
    ROLE_CHOICES = [
        ('customer', 'Customer'),
        ('driver', 'Driver'),
        ('operations_agent', 'Operations Agent'),
        ('admin', 'Administrator'),
    ]
    
    phone = models.CharField(max_length=20, blank=True, null=True, db_index=True)
    firebase_uid = models.CharField(max_length=128, blank=True, default='', db_index=True)
    phone_verified = models.BooleanField(default=False)
    phone_verified_at = models.DateTimeField(null=True, blank=True)
    role = models.CharField(max_length=30, choices=ROLE_CHOICES, default='customer')
    wallet_balance = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    is_verified = models.BooleanField(default=True)
    status = models.CharField(max_length=20, default='active')
    token_version = models.PositiveIntegerField(default=1)
    failed_login_attempts = models.PositiveIntegerField(default=0)
    login_locked_until = models.DateTimeField(null=True, blank=True)
    two_factor_question = models.CharField(max_length=255, blank=True, default='')
    two_factor_answer = models.CharField(max_length=120, blank=True, default='')
    irctc_user_id = models.CharField(max_length=40, blank=True, default='')
    irctc_verified = models.BooleanField(default=False)
    irctc_verified_at = models.DateTimeField(null=True, blank=True)
    preferred_language = models.CharField(max_length=10, default='en')
    profile_photo_url = models.TextField(blank=True, default='')
    saved_addresses = models.JSONField(default=list, blank=True)
    saved_passengers = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def is_login_locked(self):
        return bool(self.login_locked_until and self.login_locked_until > timezone.now())

    def lock_remaining_text(self):
        if not self.is_login_locked():
            return ''
        total_secs = max(60, int((self.login_locked_until - timezone.now()).total_seconds()))
        hours, rem = divmod(total_secs, 3600)
        minutes = max(1, (rem + 59) // 60) if hours == 0 else rem // 60
        if hours > 0:
            return f"{hours}h {minutes}m"
        return f"{minutes}m"
    
    def __str__(self):
        return f"{self.username} ({self.get_role_display()})"


class WalletTransaction(models.Model):
    TX_TYPE_CHOICES = [
        ('credit', 'Credit / Top-up'),
        ('debit', 'Debit / Payment'),
        ('refund', 'Refund Credit'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='wallet_transactions')
    tx_type = models.CharField(max_length=20, choices=TX_TYPE_CHOICES)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    description = models.CharField(max_length=255)
    reference = models.CharField(max_length=100, blank=True, default='')
    payment_app = models.CharField(max_length=40, blank=True, default='')
    utr_number = models.CharField(max_length=80, blank=True, default='')
    receiver_upi = models.CharField(max_length=100, blank=True, default='')
    status = models.CharField(max_length=30, default='completed')
    balance_after = models.DecimalField(max_digits=10, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.user.username} {self.tx_type} ₹{self.amount}"

class CustomerProfile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='customer_profile')
    preferred_language = models.CharField(max_length=10, default='en')
    emergency_contact_name = models.CharField(max_length=100, blank=True, null=True)
    emergency_contact_phone = models.CharField(max_length=20, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Profile for {self.user.username}"

class Driver(models.Model):
    VERIFICATION_CHOICES = [
        ('pending', 'Pending Verification'),
        ('verified', 'Verified'),
        ('rejected', 'Rejected'),
    ]

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='driver_profile')
    license_number = models.CharField(max_length=50)
    verification_status = models.CharField(max_length=20, choices=VERIFICATION_CHOICES, default='verified')
    is_available = models.BooleanField(default=True)
    service_region = models.CharField(max_length=100, default='Delhi NCR')
    rating_summary = models.DecimalField(max_digits=3, decimal_places=2, default=4.85)
    total_trips = models.IntegerField(default=56)
    current_lat = models.FloatField(default=28.6139)
    current_lng = models.FloatField(default=77.2090)
    last_seen = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Driver {self.user.get_full_name() or self.user.username} [{self.verification_status}]"

class Vehicle(models.Model):
    VEHICLE_TYPE_CHOICES = [
        ('bike', 'Bike (Quick & Solo)'),
        ('auto', 'Auto Rickshaw (Pocket-friendly)'),
        ('cab_economy', 'Cab Economy (Comfort AC)'),
        ('cab_premium', 'Cab Premium (Spacious Sedan)'),
    ]

    driver = models.OneToOneField(Driver, on_delete=models.CASCADE, related_name='vehicle')
    vehicle_type = models.CharField(max_length=30, choices=VEHICLE_TYPE_CHOICES, default='cab_economy')
    model_name = models.CharField(max_length=100)
    registration_reference = models.CharField(max_length=30)
    capacity = models.IntegerField(default=4)
    color = models.CharField(max_length=30, default='White')
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return f"{self.model_name} ({self.registration_reference}) - {self.get_vehicle_type_display()}"


def generate_otp_code():
    return f"{secrets.randbelow(900000) + 100000}"


class AuthOTPCode(models.Model):
    PURPOSE_CHOICES = [
        ('admin_2fa', 'Admin Two-Factor Authentication'),
        ('password_reset', 'Forgot Password Verification'),
        ('irctc_verify', 'IRCTC Account ID Verification'),
    ]

    challenge_id = models.CharField(max_length=40, unique=True, db_index=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='otp_codes')
    purpose = models.CharField(max_length=25, choices=PURPOSE_CHOICES)
    code = models.CharField(max_length=10, default=generate_otp_code)
    sent_to = models.CharField(max_length=255)
    target_identifier = models.CharField(max_length=120, blank=True, default='')
    failed_attempts = models.IntegerField(default=0)
    is_used = models.BooleanField(default=False)
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def is_expired(self):
        return timezone.now() > self.expires_at

    def __str__(self):
        return f"{self.user.username} [{self.purpose}] ({self.challenge_id})"


class UsedFirebaseToken(models.Model):
    """Tracks single-use Firebase ID tokens (e.g. booking confirmation OTP) to prevent replay and duplicate bookings."""
    PURPOSE_CHOICES = [
        ('register', 'User Registration'),
        ('login', 'Phone Login'),
        ('booking', 'Ticket Booking Confirmation'),
    ]

    token_hash = models.CharField(max_length=64, unique=True, db_index=True)
    firebase_uid = models.CharField(max_length=128, db_index=True)
    phone_number = models.CharField(max_length=20)
    purpose = models.CharField(max_length=20, choices=PURPOSE_CHOICES)
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name='used_firebase_tokens')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.purpose}:{self.phone_number} ({self.token_hash[:12]})"
