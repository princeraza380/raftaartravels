from django.db import models
from django.utils import timezone
from datetime import timedelta

class Operator(models.Model):
    name = models.CharField(max_length=150)
    code = models.CharField(max_length=50, unique=True)
    support_phone = models.CharField(max_length=20, blank=True)
    support_email = models.EmailField(blank=True)
    rating = models.DecimalField(max_digits=3, decimal_places=2, default=4.75)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.name} ({self.code})"

class Route(models.Model):
    origin_city = models.CharField(max_length=100)
    destination_city = models.CharField(max_length=100)
    distance_km = models.DecimalField(max_digits=6, decimal_places=1, default=320.0)
    estimated_duration_hours = models.DecimalField(max_digits=4, decimal_places=1, default=6.5)
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return f"{self.origin_city} -> {self.destination_city} ({self.distance_km} km)"

class Stop(models.Model):
    route = models.ForeignKey(Route, on_delete=models.CASCADE, related_name='stops')
    stop_name = models.CharField(max_length=150)
    stop_order = models.IntegerField(default=1)
    location_ref = models.CharField(max_length=255, blank=True)
    arrival_offset_mins = models.IntegerField(default=0)
    departure_offset_mins = models.IntegerField(default=10)

    class Meta:
        ordering = ['stop_order']

    def __str__(self):
        return f"{self.route}: #{self.stop_order} {self.stop_name}"

class Trip(models.Model):
    BUS_TYPE_CHOICES = [
        ('ac_sleeper', 'BharatBenz AC Sleeper (2+1)'),
        ('ac_semi_sleeper', 'Volvo Multi-Axle AC Semi-Sleeper (2+2)'),
        ('electric_ac', 'Greenline Electric Luxury AC (2+2)'),
    ]

    STATUS_CHOICES = [
        ('scheduled', 'Scheduled'),
        ('boarding', 'Boarding Now'),
        ('departed', 'Departed'),
        ('completed', 'Completed'),
        ('cancelled', 'Cancelled'),
    ]

    route = models.ForeignKey(Route, on_delete=models.CASCADE, related_name='trips')
    operator = models.ForeignKey(Operator, on_delete=models.CASCADE, related_name='trips')
    trip_number = models.CharField(max_length=50, unique=True)
    bus_type = models.CharField(max_length=50, choices=BUS_TYPE_CHOICES, default='ac_sleeper')
    bus_registration = models.CharField(max_length=30, default='DL-01-TC-8899')
    departure_datetime = models.DateTimeField()
    arrival_datetime = models.DateTimeField()
    boarding_point = models.CharField(max_length=200, default='Kashmere Gate ISBT, Gate 3')
    dropping_point = models.CharField(max_length=200, default='Sindhi Camp Central Terminal')
    base_fare = models.DecimalField(max_digits=10, decimal_places=2, default=899.00)
    currency = models.CharField(max_length=10, default='INR')
    amenities = models.JSONField(default=list)
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default='scheduled')
    inventory_source = models.CharField(max_length=50, default='raftaar_direct')
    created_at = models.DateTimeField(auto_now_add=True)

    def available_seats_count(self):
        # Refresh expired holds first
        now = timezone.now()
        Seat.objects.filter(trip=self, status='held', hold_expires_at__lt=now).update(
            status='available', hold_session_id=None, hold_expires_at=None
        )
        return self.seats.filter(status='available').count()

    def __str__(self):
        return f"{self.trip_number} | {self.route} ({self.departure_datetime.strftime('%d %b %H:%M')})"

class Seat(models.Model):
    DECK_CHOICES = [
        ('lower', 'Lower Deck'),
        ('upper', 'Upper Deck'),
    ]
    SEAT_TYPE_CHOICES = [
        ('single_sleeper', 'Single Sleeper'),
        ('double_sleeper', 'Double Sleeper'),
        ('seater', 'Semi-Sleeper Seater'),
    ]
    STATUS_CHOICES = [
        ('available', 'Available'),
        ('held', 'Held (Temporary)'),
        ('booked', 'Booked'),
    ]

    trip = models.ForeignKey(Trip, on_delete=models.CASCADE, related_name='seats')
    seat_label = models.CharField(max_length=10) # e.g. L1, L2, U1
    deck = models.CharField(max_length=10, choices=DECK_CHOICES, default='lower')
    seat_type = models.CharField(max_length=20, choices=SEAT_TYPE_CHOICES, default='single_sleeper')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='available')
    price = models.DecimalField(max_digits=10, decimal_places=2, default=899.00)
    version = models.IntegerField(default=1) # optimistic concurrency control
    hold_session_id = models.CharField(max_length=100, blank=True, null=True)
    hold_expires_at = models.DateTimeField(blank=True, null=True)

    class Meta:
        unique_together = ('trip', 'seat_label')
        ordering = ['deck', 'seat_label']

    def is_currently_available(self):
        if self.status == 'available':
            return True
        if self.status == 'held' and self.hold_expires_at and self.hold_expires_at < timezone.now():
            self.status = 'available'
            self.hold_session_id = None
            self.hold_expires_at = None
            self.save(update_fields=['status', 'hold_session_id', 'hold_expires_at'])
            return True
        return False

    def hold_seat(self, session_id, duration_minutes=5):
        now = timezone.now()
        if not self.is_currently_available() and self.hold_session_id != session_id:
            return False
        self.status = 'held'
        self.hold_session_id = session_id
        self.hold_expires_at = now + timedelta(minutes=duration_minutes)
        self.version += 1
        self.save()
        return True

    def release_hold(self):
        self.status = 'available'
        self.hold_session_id = None
        self.hold_expires_at = None
        self.version += 1
        self.save()

    def __str__(self):
        return f"{self.trip.trip_number} - Seat {self.seat_label} [{self.status}]"
