import secrets
import hashlib
from django.db import models
from django.conf import settings
from apps.bookings.models import Booking

def generate_ticket_number():
    return f"TKT-RT-2026-{secrets.token_hex(4).upper()}"

def generate_high_entropy_qr_token():
    # Generate 32 bytes high-entropy random token
    token_bytes = secrets.token_bytes(32)
    return hashlib.sha256(token_bytes).hexdigest()

class Ticket(models.Model):
    STATUS_CHOICES = [
        ('valid', 'Valid / Confirmed'),
        ('used', 'Boarded / Used'),
        ('cancelled', 'Cancelled'),
    ]

    booking = models.OneToOneField(Booking, on_delete=models.CASCADE, related_name='ticket')
    ticket_number = models.CharField(max_length=50, unique=True, default=generate_ticket_number)
    # High entropy QR token that resolves through the server; avoids placing PII in the QR code
    qr_token = models.CharField(max_length=64, unique=True, default=generate_high_entropy_qr_token)
    qr_image_url = models.CharField(max_length=255, blank=True, null=True)
    pdf_file_path = models.CharField(max_length=255, blank=True, null=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='valid')
    issued_at = models.DateTimeField(auto_now_add=True)
    
    # Audit trail for boarding/usage
    validated_at = models.DateTimeField(blank=True, null=True)
    validated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='validated_tickets')
    validation_notes = models.TextField(blank=True, null=True)

    def __str__(self):
        return f"{self.ticket_number} ({self.booking.booking_reference}) - [{self.status}]"
