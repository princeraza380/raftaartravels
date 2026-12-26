from rest_framework import serializers
from .models import User, CustomerProfile, Driver, Vehicle, WalletTransaction

class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = [
            'id', 'username', 'email', 'first_name', 'last_name',
            'phone', 'phone_verified', 'firebase_uid', 'role', 'wallet_balance', 'is_verified', 'status',
            'preferred_language', 'profile_photo_url', 'saved_addresses',
            'irctc_user_id', 'irctc_verified', 'irctc_verified_at',
            'saved_passengers', 'created_at', 'last_login',
        ]

class WalletTransactionSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()
    user_email = serializers.EmailField(source='user.email', read_only=True)

    class Meta:
        model = WalletTransaction
        fields = [
            'id', 'tx_type', 'amount', 'description', 'reference',
            'payment_app', 'utr_number', 'receiver_upi', 'status',
            'balance_after', 'created_at', 'user_name', 'user_email',
        ]

    def get_user_name(self, obj):
        return obj.user.get_full_name() or obj.user.username

class VehicleSerializer(serializers.ModelSerializer):
    vehicle_type_display = serializers.CharField(source='get_vehicle_type_display', read_only=True)

    class Meta:
        model = Vehicle
        fields = ['id', 'vehicle_type', 'vehicle_type_display', 'model_name', 'registration_reference', 'capacity', 'color', 'is_active']

class DriverSerializer(serializers.ModelSerializer):
    user = UserSerializer(read_only=True)
    vehicle = VehicleSerializer(read_only=True)

    class Meta:
        model = Driver
        fields = ['id', 'user', 'license_number', 'verification_status', 'is_available', 'service_region', 'rating_summary', 'total_trips', 'current_lat', 'current_lng', 'last_seen', 'vehicle']
