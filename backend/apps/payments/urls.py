from django.urls import path
from . import views

urlpatterns = [
    path('', views.list_payments_view, name='payment-list'),
    path('gateway-status/', views.gateway_status_view, name='payment-gateway-status'),
    path('create-order/', views.create_gateway_order_view, name='payment-create-order'),
    path('verify-gateway/', views.verify_gateway_payment_view, name='payment-verify-gateway'),
    path('cross-verify-utr/', views.cross_verify_utr_view, name='payment-cross-verify-utr'),
    path('verify/', views.verify_payment_view, name='payment-verify'),
    path('webhook/', views.razorpay_webhook_view, name='payment-webhook'),
]
