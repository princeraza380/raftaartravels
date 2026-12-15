from rest_framework import serializers
from .models import Operator, Route, Stop, Trip, Seat

class OperatorSerializer(serializers.ModelSerializer):
    class Meta:
        model = Operator
        fields = ['id', 'name', 'code', 'support_phone', 'support_email', 'rating', 'is_active']

class StopSerializer(serializers.ModelSerializer):
    class Meta:
        model = Stop
        fields = ['id', 'stop_name', 'stop_order', 'location_ref', 'arrival_offset_mins', 'departure_offset_mins']

class RouteSerializer(serializers.ModelSerializer):
    stops = StopSerializer(many=True, read_only=True)

    class Meta:
        model = Route
        fields = ['id', 'origin_city', 'destination_city', 'distance_km', 'estimated_duration_hours', 'stops']

class SeatSerializer(serializers.ModelSerializer):
    is_available = serializers.SerializerMethodField()

    class Meta:
        model = Seat
        fields = ['id', 'seat_label', 'deck', 'seat_type', 'status', 'is_available', 'price', 'hold_expires_at']

    def get_is_available(self, obj):
        return obj.is_currently_available()

class TripListSerializer(serializers.ModelSerializer):
    operator = OperatorSerializer(read_only=True)
    route = RouteSerializer(read_only=True)
    available_seats = serializers.SerializerMethodField()
    bus_type_display = serializers.CharField(source='get_bus_type_display', read_only=True)
    redbus_meta = serializers.SerializerMethodField()

    class Meta:
        model = Trip
        fields = [
            'id', 'trip_number', 'operator', 'route', 'bus_type', 'bus_type_display',
            'bus_registration', 'departure_datetime', 'arrival_datetime',
            'boarding_point', 'dropping_point', 'base_fare', 'currency',
            'amenities', 'status', 'available_seats', 'redbus_meta'
        ]

    def get_available_seats(self, obj):
        return obj.available_seats_count()

    def get_redbus_meta(self, obj):
        rating_val = float(obj.operator.rating or 4.7)
        return {
            'primo_partner': rating_val >= 4.8,
            'live_tracking': True,
            'm_ticket': True,
            'reschedulable': True,
            'reviews_count': (obj.id * 97 + 214) % 1650 + 180,
            'lower_available': obj.seats.filter(deck='lower', status='available').count(),
            'upper_available': obj.seats.filter(deck='upper', status='available').count(),
            'ladies_seats': ['L1', 'L4'],
            'cancellation_policy': [
                '> 24 hrs before departure: 90% refund',
                '12 – 24 hrs before departure: 75% refund',
                '4 – 12 hrs before departure: 50% refund',
                '< 4 hrs before departure: Non-refundable',
            ],
        }

class TripDetailSerializer(serializers.ModelSerializer):
    operator = OperatorSerializer(read_only=True)
    route = RouteSerializer(read_only=True)
    seats = SeatSerializer(many=True, read_only=True)
    available_seats = serializers.SerializerMethodField()
    bus_type_display = serializers.CharField(source='get_bus_type_display', read_only=True)
    redbus_meta = serializers.SerializerMethodField()

    class Meta:
        model = Trip
        fields = [
            'id', 'trip_number', 'operator', 'route', 'bus_type', 'bus_type_display',
            'bus_registration', 'departure_datetime', 'arrival_datetime',
            'boarding_point', 'dropping_point', 'base_fare', 'currency',
            'amenities', 'status', 'available_seats', 'seats', 'redbus_meta'
        ]

    def get_available_seats(self, obj):
        return obj.available_seats_count()

    def get_redbus_meta(self, obj):
        return TripListSerializer().get_redbus_meta(obj)
