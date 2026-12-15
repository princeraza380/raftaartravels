from django.urls import path
from . import views

urlpatterns = [
    path('', views.list_payments_view, name='payment-list'),
    path('cross-verify-utr/', views.cross_verify_utr_view, name='payment-cross-verify-utr'),
    path('verify/', views.verify_payment_view, name='payment-verify'),
    path('webhook/', views.razorpay_webhook_view, name='payment-webhook'),
]
