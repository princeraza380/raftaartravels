from django.db import models

class NotificationOutbox(models.Model):
    CHANNEL_CHOICES = [
        ('email', 'Email (SMTP)'),
        ('sms', 'SMS Gateway'),
        ('push', 'Push Notification (FCM)'),
    ]

    STATUS_CHOICES = [
        ('pending', 'Queued in Outbox'),
        ('sent', 'Delivered Successfully'),
        ('failed', 'Delivery Failed (Retrying)'),
    ]

    recipient = models.CharField(max_length=255) # email or phone or fcm device token
    channel = models.CharField(max_length=20, choices=CHANNEL_CHOICES, default='email')
    template = models.CharField(max_length=100) # e.g. ticket_confirmation, booking_cancelled, ride_assigned
    event_key = models.CharField(max_length=100) # idempotency / grouping key
    title = models.CharField(max_length=255)
    body = models.TextField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='sent')
    retry_count = models.IntegerField(default=0)
    delivery_result = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    sent_at = models.DateTimeField(blank=True, null=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"[{self.channel.upper()}] to {self.recipient} ({self.template}) - [{self.status}]"
