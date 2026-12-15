from rest_framework import serializers
from .models import Ticket
from apps.bookings.serializers import BookingSerializer

class TicketSerializer(serializers.ModelSerializer):
    booking = BookingSerializer(read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)

    class Meta:
        model = Ticket
        fields = [
            'id', 'ticket_number', 'qr_token', 'qr_image_url', 'pdf_file_path',
            'status', 'status_display', 'issued_at', 'validated_at',
            'validation_notes', 'booking'
        ]
