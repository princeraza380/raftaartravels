from rest_framework import serializers
from .models import (
    RailwayStation,
    Train,
    TrainStop,
    TrainClassAvailability,
    RailBooking,
    RailPassenger,
    RailCateringOrder,
    RetiringRoomBooking,
)
from apps.accounts.serializers import UserSerializer


class RailwayStationSerializer(serializers.ModelSerializer):
    class Meta:
        model = RailwayStation
        fields = ['id', 'code', 'name', 'city', 'state', 'zone', 'priority']


class TrainClassSerializer(serializers.ModelSerializer):
    class Meta:
        model = TrainClassAvailability
        fields = [
            'id', 'class_code', 'class_name', 'coach_prefix',
            'base_fare', 'tatkal_surcharge', 'available_seats', 'rac_count', 'wl_count'
        ]


class TrainStopSerializer(serializers.ModelSerializer):
    code = serializers.CharField(source='station_code')
    name = serializers.CharField(source='station_name')

    class Meta:
        model = TrainStop
        fields = ['sequence', 'code', 'name', 'arrival', 'departure', 'day', 'distance_km', 'halt_min', 'platform']


class TrainSerializer(serializers.ModelSerializer):
    origin_station = RailwayStationSerializer(read_only=True)
    destination_station = RailwayStationSerializer(read_only=True)
    classes = TrainClassSerializer(many=True, read_only=True)
    route_stops = serializers.SerializerMethodField()

    class Meta:
        model = Train
        fields = [
            'id', 'train_number', 'name', 'train_type', 'zone',
            'origin_station', 'destination_station',
            'departure_time', 'arrival_time', 'duration_hours',
            'distance_km', 'running_days', 'route_stops', 'classes'
        ]

    def get_route_stops(self, obj):
        if self.context.get('omit_route_stops'):
            return []
        if obj.route_stops:
            return obj.route_stops
        stops = obj.stops.all().order_by('sequence')
        return TrainStopSerializer(stops, many=True).data


class RailPassengerSerializer(serializers.ModelSerializer):
    class Meta:
        model = RailPassenger
        fields = [
            'id', 'name', 'age', 'gender', 'nationality',
            'berth_preference', 'meal_preference',
            'coach', 'berth_number', 'berth_type',
            'booking_status', 'current_status'
        ]


class RailCateringOrderSerializer(serializers.ModelSerializer):
    pnr_number = serializers.CharField(source='booking.pnr_number', read_only=True)

    class Meta:
        model = RailCateringOrder
        fields = [
            'id', 'order_reference', 'pnr_number', 'station_code',
            'station_name', 'items', 'total_amount', 'payment_method',
            'status', 'created_at'
        ]


class RetiringRoomBookingSerializer(serializers.ModelSerializer):
    pnr_number = serializers.CharField(source='rail_booking.pnr_number', read_only=True)

    class Meta:
        model = RetiringRoomBooking
        fields = [
            'id', 'booking_ref', 'pnr_number', 'station_code', 'station_name',
            'room_type', 'duration_hours', 'check_in_date', 'total_amount',
            'payment_method', 'status', 'created_at'
        ]


class RailBookingSerializer(serializers.ModelSerializer):
    train = TrainSerializer(read_only=True)
    passengers = RailPassengerSerializer(many=True, read_only=True)
    catering_orders = RailCateringOrderSerializer(many=True, read_only=True)
    retiring_rooms = RetiringRoomBookingSerializer(many=True, read_only=True)
    customer = UserSerializer(read_only=True)
    quota_display = serializers.CharField(source='get_quota_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)

    class Meta:
        model = RailBooking
        fields = [
            'id', 'pnr_number', 'customer', 'train', 'travel_date',
            'class_code', 'quota', 'quota_display',
            'from_station_code', 'to_station_code', 'boarding_station_code',
            'total_amount', 'catering_amount', 'convenience_fee',
            'payment_method', 'status', 'status_display',
            'chart_prepared', 'auto_upgrade', 'confirm_berth_only',
            'vikalp_opted', 'vikalp_trains', 'travel_insurance', 'coach_preference',
            'gst_details', 'infants',
            'tdr_filed', 'tdr_reason', 'tdr_status',
            'refund_amount', 'cancelled_at', 'created_at',
            'passengers', 'catering_orders', 'retiring_rooms',
        ]
