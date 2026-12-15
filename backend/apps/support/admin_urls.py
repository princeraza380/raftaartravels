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
    path('notifications/', admin_views.list_admin_notifications_view, name='admin-notifications'),
    path('transactions/', admin_views.list_admin_transactions_view, name='admin-transactions'),
    path('upi-settlements/', admin_views.admin_upi_settlements_view, name='admin-upi-settlements'),
]
