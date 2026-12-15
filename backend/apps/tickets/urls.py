from django.urls import path
from . import views

urlpatterns = [
    path('validate/', views.validate_ticket_view, name='ticket-validate'),
    path('token/<str:qr_token>/', views.get_ticket_by_token_view, name='ticket-by-token'),
    path('<str:ticket_number>/', views.get_ticket_view, name='ticket-detail'),
    path('<str:ticket_number>/pdf/', views.download_pdf_view, name='ticket-pdf-download'),
]
