from rest_framework import serializers
from .models import Booking, BookingPassenger
from apps.operators.serializers import TripListSerializer
from apps.accounts.serializers import UserSerializer

class BookingPassengerSerializer(serializers.ModelSerializer):
    class Meta:
        model = BookingPassenger
        fields = ['id', 'name', 'age', 'gender', 'seat_label']

class BookingSerializer(serializers.ModelSerializer):
    trip = TripListSerializer(read_only=True)
    passengers = BookingPassengerSerializer(many=True, read_only=True)
    customer = UserSerializer(read_only=True)
    ticket_id = serializers.SerializerMethodField()
    ticket_number = serializers.SerializerMethodField()
    qr_token = serializers.SerializerMethodField()
    pdf_file_path = serializers.SerializerMethodField()

    class Meta:
        model = Booking
        fields = [
            'id', 'booking_reference', 'customer', 'trip', 'status',
            'total_amount', 'currency', 'passenger_summary',
            'boarding_stop', 'dropping_stop',
            'hold_expires_at', 'cancellation_reason', 'cancelled_at',
            'refund_eligible_amount', 'created_at', 'updated_at',
            'passengers', 'ticket_id', 'ticket_number', 'qr_token', 'pdf_file_path'
        ]

    def get_ticket_id(self, obj):
        return obj.ticket.id if hasattr(obj, 'ticket') else None

    def get_ticket_number(self, obj):
        return obj.ticket.ticket_number if hasattr(obj, 'ticket') else None

    def get_qr_token(self, obj):
        return obj.ticket.qr_token if hasattr(obj, 'ticket') else None

    def get_pdf_file_path(self, obj):
        return obj.ticket.pdf_file_path if hasattr(obj, 'ticket') else None
