from django.urls import path
from . import admin_views

urlpatterns = [
    path('stats/', admin_views.admin_overview_stats_view, name='admin-stats'),
    path('cases/', admin_views.list_support_cases_view, name='admin-cases'),
    path('cases/create/', admin_views.create_support_case_view, name='admin-cases-create'),
    path('cases/<str:case_number>/resolve/', admin_views.resolve_support_case_view, name='admin-case-resolve'),
    path('audit-logs/', admin_views.list_audit_logs_view, name='admin-audit-logs'),
    path('rides/', admin_views.list_admin_rides_view, name='admin-rides'),
    path('rail/', admin_views.list_admin_rail_bookings_view, name='admin-rail'),
    path('drivers/', admin_views.list_admin_drivers_view, name='admin-drivers'),
    path('users/', admin_views.list_admin_users_view, name='admin-users'),
    path('users/<int:user_id>/', admin_views.admin_manage_user_view, name='admin-user-manage'),
    path('users/<int:user_id>/bookings/', admin_views.admin_user_bookings_view, name='admin-user-bookings'),
    path('bookings/<str:kind>/<str:ref>/status/', admin_views.admin_booking_status_view, name='admin-booking-status'),
    path('refunds/', admin_views.admin_refunds_view, name='admin-refunds'),
    path('payments/<int:payment_id>/refund/', admin_views.admin_process_refund_view, name='admin-payment-refund'),
    path('rail/inventory/', admin_views.admin_rail_inventory_view, name='admin-rail-inventory'),
    path('bus/inventory/', admin_views.admin_bus_inventory_view, name='admin-bus-inventory'),
    path('notifications/', admin_views.list_admin_notifications_view, name='admin-notifications'),
    path('transactions/', admin_views.list_admin_transactions_view, name='admin-transactions'),
    path('upi-settlements/', admin_views.admin_upi_settlements_view, name='admin-upi-settlements'),
]
