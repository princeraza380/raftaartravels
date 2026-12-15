import uuid
from django.db import models
from django.conf import settings
from apps.operators.models import Trip, Seat

def generate_booking_reference():
    return f"RT-BK-{uuid.uuid4().hex[:8].upper()}"

class Booking(models.Model):
    STATUS_CHOICES = [
        ('draft', 'Draft'),
        ('pending_payment', 'Pending Payment'),
        ('confirmed', 'Confirmed'),
        ('cancelled', 'Cancelled'),
        ('completed', 'Completed'),
        ('refunded', 'Refunded'),
    ]

    booking_reference = models.CharField(max_length=30, unique=True, default=generate_booking_reference)
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='bookings')
    trip = models.ForeignKey(Trip, on_delete=models.PROTECT, related_name='bookings')
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default='draft')
    total_amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=10, default='INR')
    passenger_summary = models.TextField(blank=True)
    boarding_stop = models.CharField(max_length=200, blank=True, default='')
    dropping_stop = models.CharField(max_length=200, blank=True, default='')
    hold_session_id = models.CharField(max_length=100, blank=True, null=True)
    hold_expires_at = models.DateTimeField(blank=True, null=True)
    
    # Cancellation tracking
    cancellation_reason = models.TextField(blank=True, null=True)
    cancelled_at = models.DateTimeField(blank=True, null=True)
    refund_eligible_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.booking_reference} - {self.customer.username} [{self.status}]"

class BookingPassenger(models.Model):
    GENDER_CHOICES = [
        ('male', 'Male'),
        ('female', 'Female'),
        ('other', 'Other'),
    ]

    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name='passengers')
    seat = models.ForeignKey(Seat, on_delete=models.PROTECT, related_name='passenger_assignments')
    name = models.CharField(max_length=100)
    age = models.IntegerField()
    gender = models.CharField(max_length=10, choices=GENDER_CHOICES, default='male')
    seat_label = models.CharField(max_length=10)

    def __str__(self):
        return f"{self.name} (Seat {self.seat_label}) - {self.booking.booking_reference}"
