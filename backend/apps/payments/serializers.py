from rest_framework import serializers
from .models import Payment, PaymentEvent, Refund

class RefundSerializer(serializers.ModelSerializer):
    class Meta:
        model = Refund
        fields = ['id', 'amount', 'reason', 'provider_refund_id', 'status', 'created_at', 'processed_at']

class PaymentSerializer(serializers.ModelSerializer):
    refunds = RefundSerializer(many=True, read_only=True)
    booking_reference = serializers.CharField(source='booking.booking_reference', read_only=True)

    class Meta:
        model = Payment
        fields = [
            'id', 'booking', 'booking_reference', 'ride', 'provider',
            'provider_order_id', 'provider_payment_id', 'amount', 'currency',
            'status', 'created_at', 'refunds'
        ]

class PaymentEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = PaymentEvent
        fields = ['id', 'event_id', 'provider', 'event_type', 'signature_verified', 'processing_status', 'received_at']
