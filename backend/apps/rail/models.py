import secrets
from django.db import models
from django.conf import settings


def generate_pnr_number():
    prefix = str(secrets.choice([4, 6, 8]))
    rest = ''.join(str(secrets.randbelow(10)) for _ in range(9))
    return prefix + rest


def generate_catering_ref():
    return f"IRCAT-{secrets.token_hex(3).upper()}"


def generate_retiring_ref():
    return f"RROOM-{secrets.token_hex(3).upper()}"


class RailwayStation(models.Model):
    code = models.CharField(max_length=12, unique=True, db_index=True)
    name = models.CharField(max_length=150, db_index=True)
    city = models.CharField(max_length=100, db_index=True)
    state = models.CharField(max_length=100, default='India')
    zone = models.CharField(max_length=15, blank=True, default='')
    address = models.CharField(max_length=200, blank=True, default='')
    latitude = models.FloatField(null=True, blank=True)
    longitude = models.FloatField(null=True, blank=True)
    priority = models.IntegerField(default=3, db_index=True)

    class Meta:
        ordering = ['priority', 'code']

    def __str__(self):
        return f"{self.name} ({self.code})"


class Train(models.Model):
    TRAIN_TYPE_CHOICES = [
        ('Vande Bharat', 'Vande Bharat Express'),
        ('Rajdhani', 'Rajdhani Express'),
        ('Shatabdi', 'Shatabdi Express'),
        ('Duronto', 'Duronto Express'),
        ('Tejas', 'Tejas Express'),
        ('Garib Rath', 'Garib Rath Express'),
        ('Jan Shatabdi', 'Jan Shatabdi Express'),
        ('Superfast', 'Superfast Express'),
        ('Express', 'Mail / Express'),
        ('Passenger', 'Passenger / DEMU / MEMU'),
    ]

    train_number = models.CharField(max_length=10, unique=True, db_index=True)
    name = models.CharField(max_length=150, db_index=True)
    train_type = models.CharField(max_length=40, choices=TRAIN_TYPE_CHOICES, default='Express')
    zone = models.CharField(max_length=15, blank=True, default='')
    origin_station = models.ForeignKey(RailwayStation, on_delete=models.CASCADE, related_name='departing_trains')
    destination_station = models.ForeignKey(RailwayStation, on_delete=models.CASCADE, related_name='arriving_trains')
    departure_time = models.CharField(max_length=10)
    arrival_time = models.CharField(max_length=10)
    duration_hours = models.DecimalField(max_digits=5, decimal_places=1)
    distance_km = models.IntegerField(default=300)
    running_days = models.JSONField(default=list)
    route_stops = models.JSONField(default=list)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['departure_time']

    def __str__(self):
        return f"{self.train_number} {self.name}"


class TrainStop(models.Model):
    train = models.ForeignKey(Train, on_delete=models.CASCADE, related_name='stops')
    sequence = models.IntegerField(default=0)
    station_code = models.CharField(max_length=12, db_index=True)
    station_name = models.CharField(max_length=150, db_index=True)
    arrival = models.CharField(max_length=15, default='Source')
    departure = models.CharField(max_length=15, default='Dest')
    day = models.IntegerField(default=1)
    distance_km = models.IntegerField(default=0)
    halt_min = models.IntegerField(default=2)
    platform = models.IntegerField(default=1)

    class Meta:
        ordering = ['sequence']
        indexes = [
            models.Index(fields=['station_code', 'train', 'sequence']),
        ]

    def __str__(self):
        return f"{self.train.train_number} #{self.sequence} {self.station_code}"


class TrainClassAvailability(models.Model):
    CLASS_CHOICES = [
        ('1A', 'AC First Class (1A)'),
        ('EC', 'Executive Chair Car (EC)'),
        ('2A', 'AC 2 Tier (2A)'),
        ('3A', 'AC 3 Tier (3A)'),
        ('3E', 'AC 3 Economy (3E)'),
        ('CC', 'AC Chair Car (CC)'),
        ('FC', 'First Class (FC)'),
        ('SL', 'Sleeper (SL)'),
        ('2S', 'Second Sitting (2S)'),
    ]

    train = models.ForeignKey(Train, on_delete=models.CASCADE, related_name='classes')
    class_code = models.CharField(max_length=5, choices=CLASS_CHOICES)
    class_name = models.CharField(max_length=60)
    coach_prefix = models.CharField(max_length=5, default='B')
    base_fare = models.DecimalField(max_digits=10, decimal_places=2)
    tatkal_surcharge = models.DecimalField(max_digits=10, decimal_places=2, default=200.00)
    available_seats = models.IntegerField(default=42)
    rac_count = models.IntegerField(default=0)
    wl_count = models.IntegerField(default=0)

    class Meta:
        unique_together = ('train', 'class_code')
        ordering = ['-base_fare']

    def __str__(self):
        return f"{self.train.train_number} [{self.class_code}] - AVL {self.available_seats}"


class RailBooking(models.Model):
    QUOTA_CHOICES = [
        ('GN', 'General (GN)'),
        ('TQ', 'Tatkal (TQ)'),
        ('PT', 'Premium Tatkal (PT)'),
        ('LD', 'Ladies (LD)'),
        ('SS', 'Lower Berth / Sr. Citizen (SS)'),
        ('DP', 'Duty Pass / Defence (DP)'),
        ('HP', 'Divyaangjan (HP)'),
        ('FT', 'Foreign Tourist (FT)'),
    ]
    STATUS_CHOICES = [
        ('confirmed', 'Confirmed (CNF)'),
        ('rac', 'RAC'),
        ('waitlisted', 'Waitlisted (WL)'),
        ('cancelled', 'Cancelled'),
    ]

    pnr_number = models.CharField(max_length=12, unique=True, default=generate_pnr_number)
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='rail_bookings')
    train = models.ForeignKey(Train, on_delete=models.PROTECT, related_name='bookings')
    travel_date = models.DateField()
    class_code = models.CharField(max_length=5)
    quota = models.CharField(max_length=5, choices=QUOTA_CHOICES, default='GN')
    from_station_code = models.CharField(max_length=12, blank=True, default='')
    to_station_code = models.CharField(max_length=12, blank=True, default='')
    boarding_station_code = models.CharField(max_length=12)
    total_amount = models.DecimalField(max_digits=10, decimal_places=2)
    catering_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    convenience_fee = models.DecimalField(max_digits=10, decimal_places=2, default=35.40)
    payment_method = models.CharField(max_length=20, default='upi')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='confirmed')
    chart_prepared = models.BooleanField(default=False)
    auto_upgrade = models.BooleanField(default=True)
    confirm_berth_only = models.BooleanField(default=False)
    vikalp_opted = models.BooleanField(default=False)
    vikalp_trains = models.JSONField(default=list, blank=True)
    travel_insurance = models.BooleanField(default=True)
    coach_preference = models.CharField(max_length=10, blank=True, default='')
    gst_details = models.JSONField(default=dict, blank=True)
    infants = models.JSONField(default=list, blank=True)
    tdr_filed = models.BooleanField(default=False)
    tdr_reason = models.CharField(max_length=120, blank=True, default='')
    tdr_status = models.CharField(max_length=30, blank=True, default='')
    refund_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"PNR {self.pnr_number} - {self.train.train_number} [{self.status}]"


class RailPassenger(models.Model):
    booking = models.ForeignKey(RailBooking, on_delete=models.CASCADE, related_name='passengers')
    name = models.CharField(max_length=100)
    age = models.IntegerField()
    gender = models.CharField(max_length=15, default='male')
    nationality = models.CharField(max_length=30, default='India')
    berth_preference = models.CharField(max_length=30, default='No Preference')
    meal_preference = models.CharField(max_length=30, default='No Food')
    coach = models.CharField(max_length=10, default='B3')
    berth_number = models.IntegerField(default=12)
    berth_type = models.CharField(max_length=10, default='LB')
    booking_status = models.CharField(max_length=20, default='CNF')
    current_status = models.CharField(max_length=20, default='CNF')

    def __str__(self):
        return f"{self.name} ({self.coach}/{self.berth_number}/{self.berth_type})"


class RailCateringOrder(models.Model):
    order_reference = models.CharField(max_length=20, unique=True, default=generate_catering_ref)
    booking = models.ForeignKey(RailBooking, on_delete=models.CASCADE, related_name='catering_orders')
    station_code = models.CharField(max_length=12)
    station_name = models.CharField(max_length=120)
    items = models.JSONField(default=list)
    total_amount = models.DecimalField(max_digits=10, decimal_places=2)
    payment_method = models.CharField(max_length=20, default='wallet')
    status = models.CharField(max_length=20, default='confirmed')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.order_reference} ({self.booking.pnr_number} @ {self.station_code})"


class RetiringRoomBooking(models.Model):
    booking_ref = models.CharField(max_length=20, unique=True, default=generate_retiring_ref)
    rail_booking = models.ForeignKey(RailBooking, on_delete=models.CASCADE, related_name='retiring_rooms')
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='retiring_rooms')
    station_code = models.CharField(max_length=12)
    station_name = models.CharField(max_length=150)
    room_type = models.CharField(max_length=60, default='AC Double Bed Suite')
    duration_hours = models.IntegerField(default=12)
    check_in_date = models.DateField()
    total_amount = models.DecimalField(max_digits=10, decimal_places=2)
    payment_method = models.CharField(max_length=20, default='wallet')
    status = models.CharField(max_length=20, default='confirmed')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.booking_ref} ({self.station_code} · {self.room_type})"
