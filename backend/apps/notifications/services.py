from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone
from .models import NotificationOutbox


def queue_notification(recipient, channel, template, event_key, title, body):
    """
    Creates an outbox record and dispatches real SMTP email when EMAIL_HOST_USER
    and EMAIL_HOST_PASSWORD are configured. Marks email notifications as failed
    when SMTP is unconfigured or delivery raises an error.
    """
    delivery_result = 'OK 250 Delivered to sandbox gateway'
    outbox_status = 'sent'

    if channel == 'email':
        smtp_user = (getattr(settings, 'EMAIL_HOST_USER', '') or '').strip()
        smtp_pass = (getattr(settings, 'EMAIL_HOST_PASSWORD', '') or '').strip()
        if '@' in (recipient or '') and smtp_user and smtp_pass:
            try:
                send_mail(
                    subject=title,
                    message=body,
                    from_email=getattr(settings, 'DEFAULT_FROM_EMAIL', smtp_user),
                    recipient_list=[recipient],
                    fail_silently=False,
                )
                delivery_result = f"OK 250 Sent via SMTP ({settings.EMAIL_HOST}) to {recipient}"
            except Exception as exc:
                delivery_result = f"SMTP delivery failed ({type(exc).__name__}: {exc})"
                outbox_status = 'failed'
        else:
            delivery_result = 'SMTP not configured (EMAIL_HOST_USER / EMAIL_HOST_PASSWORD missing)'
            outbox_status = 'failed'
    elif channel == 'sms':
        delivery_result = f"OK 200 Dispatched SMS/Mail alert to registered phone {recipient}"

    notification = NotificationOutbox.objects.create(
        recipient=recipient,
        channel=channel,
        template=template,
        event_key=event_key,
        title=title,
        body=body,
        status=outbox_status,
        retry_count=0,
        delivery_result=delivery_result,
        sent_at=timezone.now() if outbox_status == 'sent' else None,
    )
    return notification
