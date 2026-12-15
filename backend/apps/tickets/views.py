import os
from django.db import transaction
from django.http import FileResponse, Http404
from django.conf import settings
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework import status
from django.utils import timezone
from apps.accounts.auth import IsAdminOrOps, IsAuthenticatedUser
from apps.accounts.models import User
from apps.support.models import log_audit
from .models import Ticket
from .serializers import TicketSerializer
from .services import generate_pdf_ticket, generate_qr_code_image

@api_view(['GET'])
@permission_classes([IsAuthenticatedUser])
def get_ticket_view(request, ticket_number):
    try:
        ticket = Ticket.objects.select_related('booking').get(ticket_number=ticket_number)
    except Ticket.DoesNotExist:
        return Response({'error': 'Ticket not found'}, status=status.HTTP_404_NOT_FOUND)

    if request.user.role not in ('admin', 'operations_agent') and ticket.booking.customer_id != request.user.id:
        return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)

    # Ensure QR and PDF exist
    if not ticket.qr_image_url:
        ticket.qr_image_url = generate_qr_code_image(ticket.qr_token)
        ticket.save()
    if not ticket.pdf_file_path:
        ticket.pdf_file_path = generate_pdf_ticket(ticket)
        ticket.save()

    return Response(TicketSerializer(ticket).data)

@api_view(['GET'])
@permission_classes([IsAuthenticatedUser])
def get_ticket_by_token_view(request, qr_token):
    try:
        ticket = Ticket.objects.select_related('booking').get(qr_token=qr_token)
    except Ticket.DoesNotExist:
        return Response({'error': 'Invalid QR Token or Ticket not found'}, status=status.HTTP_404_NOT_FOUND)

    if request.user.role not in ('admin', 'operations_agent') and ticket.booking.customer_id != request.user.id:
        return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)

    return Response(TicketSerializer(ticket).data)

@api_view(['POST'])
@permission_classes([IsAdminOrOps])
def validate_ticket_view(request):
    """
    Step 7 of Travel ticket workflow:
    Staff scans QR code to validate ticket status and mark boarding pass.
    """
    qr_token = request.data.get('qr_token', '').strip()
    ticket_number = request.data.get('ticket_number', '').strip()
    action = request.data.get('action', 'inspect') # 'inspect' or 'board' (mark used)

    if not qr_token and not ticket_number:
        return Response({'error': 'qr_token or ticket_number required'}, status=status.HTTP_400_BAD_REQUEST)

    if '/' in qr_token:
        qr_token = qr_token.split('/')[-1]

    staff_user = request.user
    with transaction.atomic():
        qs = Ticket.objects.select_for_update()
        ticket = qs.filter(qr_token=qr_token).first() if qr_token else None
        if not ticket and ticket_number:
            ticket = qs.filter(ticket_number=ticket_number).first()

        if not ticket:
            return Response({
                'valid': False,
                'status': 'invalid',
                'message': 'No ticket matches this QR token or ticket number. Possible counterfeit or expired booking.'
            }, status=status.HTTP_404_NOT_FOUND)

        if action == 'board':
            if ticket.status == 'used':
                return Response({
                    'valid': False,
                    'status': 'already_used',
                    'message': f"Ticket was ALREADY USED / BOARDED on {ticket.validated_at.strftime('%Y-%m-%d %H:%M')}",
                    'ticket': TicketSerializer(ticket).data
                }, status=status.HTTP_409_CONFLICT)

            if ticket.status == 'cancelled':
                return Response({
                    'valid': False,
                    'status': 'cancelled',
                    'message': 'Ticket is CANCELLED. Boarding cannot be permitted.',
                    'ticket': TicketSerializer(ticket).data
                }, status=status.HTTP_400_BAD_REQUEST)

            ticket.status = 'used'
            ticket.validated_at = timezone.now()
            ticket.validated_by = staff_user
            ticket.validation_notes = request.data.get('notes', 'Verified and Boarded at ISBT Gate')
            ticket.save()

            log_audit(
                actor=staff_user,
                action='TICKET_BOARDED_USED',
                resource_type='Ticket',
                resource_id=ticket.ticket_number,
                details={'qr_token': ticket.qr_token[:10], 'notes': ticket.validation_notes}
            )

            return Response({
                'valid': True,
                'status': 'boarded_successfully',
                'message': 'Ticket verified and Passenger Boarding recorded successfully!',
                'ticket': TicketSerializer(ticket).data
            })

        # Default: Inspection only
        is_valid = (ticket.status == 'valid')
        return Response({
            'valid': is_valid,
            'status': ticket.status,
            'message': 'Ticket is VALID for boarding' if is_valid else f"Ticket status is {ticket.get_status_display()}",
            'ticket': TicketSerializer(ticket).data
        })

@api_view(['GET'])
@permission_classes([IsAuthenticatedUser])
def download_pdf_view(request, ticket_number):
    try:
        ticket = Ticket.objects.select_related('booking').get(ticket_number=ticket_number)
    except Ticket.DoesNotExist:
        raise Http404("Ticket not found")

    if request.user.role not in ('admin', 'operations_agent') and ticket.booking.customer_id != request.user.id:
        return Response({'error': 'Access denied'}, status=status.HTTP_403_FORBIDDEN)

    # Regenerate fresh branded PDF with verified payment & UTR details
    ticket.pdf_file_path = generate_pdf_ticket(ticket)
    ticket.save(update_fields=['pdf_file_path'])

    file_path = settings.MEDIA_ROOT / 'tickets' / f"ticket_{ticket.ticket_number}.pdf"
    if not os.path.exists(file_path):
        raise Http404("PDF file generation failed")

    return FileResponse(open(file_path, 'rb'), content_type='application/pdf', filename=f"{ticket.ticket_number}.pdf")
