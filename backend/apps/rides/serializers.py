from rest_framework import serializers
from .models import Ride, RideLocation
from apps.accounts.serializers import UserSerializer

class RideLocationSerializer(serializers.ModelSerializer):
    class Meta:
        model = RideLocation
        fields = ['id', 'latitude', 'longitude', 'heading', 'speed_kmh', 'accuracy', 'recorded_at']

class RideSerializer(serializers.ModelSerializer):
    customer = UserSerializer(read_only=True)
    driver = UserSerializer(read_only=True)
    driver_vehicle = serializers.SerializerMethodField()
    latest_location = serializers.SerializerMethodField()
    travel_mode_display = serializers.CharField(source='get_travel_mode_display', read_only=True)
    ride_type_display = serializers.CharField(source='get_ride_type_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)

    class Meta:
        model = Ride
        fields = [
            'id', 'ride_reference', 'customer', 'driver', 'driver_vehicle',
            'travel_mode', 'travel_mode_display', 'trip_sub_option',
            'passengers_count', 'scheduled_at',
            'ride_type', 'ride_type_display', 'pickup_address', 'pickup_lat',
            'pickup_lng', 'drop_address', 'drop_lat', 'drop_lng', 'waypoints',
            'distance_km', 'estimated_duration_mins', 'quoted_fare',
            'promo_code', 'discount_amount', 'final_fare', 'currency',
            'payment_method', 'status', 'status_display',
            'payment_status', 'start_otp', 'share_token', 'sos_triggered',
            'rating', 'feedback', 'created_at',
            'assigned_at', 'started_at', 'completed_at', 'latest_location'
        ]

    def get_driver_vehicle(self, obj):
        if obj.driver and hasattr(obj.driver, 'driver_profile') and hasattr(obj.driver.driver_profile, 'vehicle'):
            v = obj.driver.driver_profile.vehicle
            return {
                'model_name': v.model_name,
                'registration': v.registration_reference,
                'type': v.get_vehicle_type_display(),
                'color': v.color
            }
        return None

    def get_latest_location(self, obj):
        loc = obj.locations.last()
        if loc:
            return RideLocationSerializer(loc).data
        if obj.driver and hasattr(obj.driver, 'driver_profile'):
            dp = obj.driver.driver_profile
            return {
                'latitude': dp.current_lat,
                'longitude': dp.current_lng,
                'heading': 0,
                'speed_kmh': 0
            }
        return None
