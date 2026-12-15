from rest_framework import serializers
from .models import SupportCase, AuditLog
from apps.accounts.serializers import UserSerializer

class SupportCaseSerializer(serializers.ModelSerializer):
    user = UserSerializer(read_only=True)
    assigned_to = UserSerializer(read_only=True)

    class Meta:
        model = SupportCase
        fields = [
            'id', 'case_number', 'user', 'booking', 'ride', 'subject',
            'description', 'status', 'priority', 'assigned_to',
            'resolution_notes', 'created_at', 'resolved_at'
        ]

class AuditLogSerializer(serializers.ModelSerializer):
    actor_name = serializers.SerializerMethodField()

    class Meta:
        model = AuditLog
        fields = ['id', 'actor', 'actor_name', 'action', 'resource_type', 'resource_id', 'details', 'ip_address', 'created_at']

    def get_actor_name(self, obj):
        return obj.actor.username if obj.actor else 'System'
