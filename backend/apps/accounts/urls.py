from django.urls import path
from . import views

urlpatterns = [
    path('register/', views.register_view, name='auth-register'),
    path('login/', views.login_view, name='auth-login'),
    path('logout/', views.logout_view, name='auth-logout'),
    path('phone-login/', views.phone_login_view, name='auth-phone-login'),
    path('admin-2fa/verify/', views.verify_admin_2fa_view, name='auth-admin-2fa-verify'),
    path('admin-2fa/resend/', views.resend_admin_2fa_view, name='auth-admin-2fa-resend'),
    path('forgot-password/', views.forgot_password_view, name='auth-forgot-password'),
    path('reset-password/', views.reset_password_view, name='auth-reset-password'),
    path('reset-password-phone/', views.reset_password_phone_view, name='auth-reset-password-phone'),
    path('me/', views.current_user_view, name='auth-me'),
    path('profile/', views.profile_view, name='auth-profile'),
    path('change-password/', views.change_password_view, name='auth-change-password'),
    path('notifications/', views.user_notifications_view, name='auth-notifications'),
    path('payments/', views.user_payment_history_view, name='auth-payments'),
    path('wallet/', views.wallet_view, name='auth-wallet'),
    path('wallet/qr/', views.wallet_qr_view, name='auth-wallet-qr'),
    path('irctc/send-otp/', views.irctc_send_otp_view, name='auth-irctc-send-otp'),
    path('irctc/verify-otp/', views.irctc_confirm_otp_view, name='auth-irctc-verify-otp'),
    path('master-passengers/', views.master_passengers_view, name='auth-master-passengers'),
    path('demo-users/', views.list_demo_users_view, name='auth-demo-users'),
]
