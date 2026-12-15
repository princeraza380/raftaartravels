import uuid
import secrets
from django.db import models
from django.conf import settings

def generate_ride_reference():
    return f"RD-{uuid.uuid4().hex[:8].upper()}"

def generate_start_otp():
    return str(secrets.randbelow(9000) + 1000)

def generate_share_token():
    return secrets.token_urlsafe(12)

class PromoCode(models.Model):
    code = models.CharField(max_length=30, unique=True)
    description = models.CharField(max_length=200)
    discount_percent = models.IntegerField(default=20)
    max_discount = models.DecimalField(max_digits=10, decimal_places=2, default=100.00)
    min_fare = models.DecimalField(max_digits=10, decimal_places=2, default=50.00)
    applicable_mode = models.CharField(max_length=30, blank=True, default='') # blank = all modes
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return f"{self.code} ({self.discount_percent}% up to ₹{self.max_discount})"

class Ride(models.Model):
    TRAVEL_MODE_CHOICES = [
        ('inside_city', 'Inside City'),
        ('outside_city', 'Outside City / Outstation'),
        ('airport_transfer', 'Airport & Railway Transfer'),
        ('hourly_rental', 'Hourly Rental'),
        ('tour_package', 'City Tour & Package'),
    ]

    RIDE_TYPE_CHOICES = [
        ('bike', 'Bike (Quick & Solo)'),
        ('auto', 'Auto Rickshaw'),
        ('cab_economy', 'Cab Economy'),
        ('cab_premium', 'Cab Premium Sedan'),
        ('suv_outstation', 'SUV / Innova (6+1)'),
        ('tempo_traveller', 'Tempo Traveller (12 Seater)'),
    ]

    RIDE_STATE_CHOICES = [
        ('requested', 'Ride Requested'),
        ('matching', 'Matching Nearby Driver'),
        ('assigned', 'Driver Assigned'),
        ('driver_arriving', 'Driver Arriving'),
        ('in_progress', 'Trip In Progress'),
        ('completed', 'Trip Completed'),
        ('cancelled', 'Ride Cancelled'),
    ]

    ride_reference = models.CharField(max_length=30, unique=True, default=generate_ride_reference)
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='rides_as_customer')
    driver = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='rides_as_driver')
    travel_mode = models.CharField(max_length=30, choices=TRAVEL_MODE_CHOICES, default='inside_city')
    trip_sub_option = models.CharField(max_length=80, blank=True, default='')
    ride_type = models.CharField(max_length=30, choices=RIDE_TYPE_CHOICES, default='cab_economy')
    passengers_count = models.IntegerField(default=1)
    scheduled_at = models.DateTimeField(null=True, blank=True)
    
    # Pickup details
    pickup_address = models.CharField(max_length=255)
    pickup_lat = models.FloatField(default=28.6139)
    pickup_lng = models.FloatField(default=77.2090)
    
    # Drop details
    drop_address = models.CharField(max_length=255)
    drop_lat = models.FloatField(default=28.5355)
    drop_lng = models.FloatField(default=77.3910)
    waypoints = models.JSONField(default=list, blank=True)
    
    distance_km = models.DecimalField(max_digits=5, decimal_places=2, default=12.4)
    estimated_duration_mins = models.IntegerField(default=28)

    quoted_fare = models.DecimalField(max_digits=10, decimal_places=2)
    promo_code = models.CharField(max_length=40, blank=True, default='')
    discount_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    final_fare = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    currency = models.CharField(max_length=10, default='INR')
    payment_method = models.CharField(max_length=20, default='upi')
    
    status = models.CharField(max_length=30, choices=RIDE_STATE_CHOICES, default='requested')
    payment_status = models.CharField(max_length=20, default='pending') # pending, paid
    start_otp = models.CharField(max_length=6, default=generate_start_otp)
    share_token = models.CharField(max_length=32, blank=True, default=generate_share_token)
    sos_triggered = models.BooleanField(default=False)
    
    # Rating & Feedback
    rating = models.IntegerField(null=True, blank=True)
    feedback = models.TextField(blank=True, null=True)
    
    # Cancellation info
    cancellation_reason = models.TextField(blank=True, null=True)
    cancelled_by = models.CharField(max_length=20, blank=True, null=True) # customer, driver, system
    
    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    assigned_at = models.DateTimeField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.ride_reference} ({self.get_ride_type_display()}) - [{self.status}]"

class RideLocation(models.Model):
    ride = models.ForeignKey(Ride, on_delete=models.CASCADE, related_name='locations')
    driver = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    latitude = models.FloatField()
    longitude = models.FloatField()
    heading = models.FloatField(default=0.0)
    speed_kmh = models.FloatField(default=35.0)
    accuracy = models.FloatField(default=5.0)
    recorded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['recorded_at']

    def __str__(self):
        return f"Ride #{self.ride.id} Loc: ({self.latitude}, {self.longitude}) at {self.recorded_at}"
