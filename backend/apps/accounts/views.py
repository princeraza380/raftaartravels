import base64
import io
import os
import secrets
from decimal import Decimal
from datetime import timedelta
from urllib.parse import quote
import qrcode
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes, authentication_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework import status

from apps.notifications.services import queue_notification
from apps.payments.verifier import verify_external_payment_utr, PaymentVerificationError
from apps.support.models import log_audit
from .models import User, CustomerProfile, Driver, Vehicle, WalletTransaction, AuthOTPCode, generate_otp_code
from .serializers import UserSerializer, DriverSerializer, WalletTransactionSerializer
from .auth import create_auth_token, IsAuthenticatedUser, IsAdminOrOps
from .firebase_auth import (
    FirebaseAuthError,
    is_firebase_configured,
    normalize_e164_phone,
    verify_firebase_phone_id_token,
)


def _mask_email(email):
    if not email or '@' not in email:
        return 'registered email'
    local, domain = email.split('@', 1)
    if len(local) <= 2:
        return f"{local[0]}*@{domain}"
    return f"{local[:2]}{'*' * max(2, len(local) - 2)}@{domain}"


def _mask_phone(phone):
    if not phone:
        return 'registered phone number'
    digits = ''.join(ch for ch in phone if ch.isdigit())
    if len(digits) < 4:
        return phone
    return f"+{digits[:-4].replace(digits[:-4], '*' * len(digits[:-4]))}{digits[-4:]}" if len(digits) > 4 else phone


def _sandbox_otp_extra(code):
    # OTP verification secrets are delivered via configured notification channels and never returned in HTTP responses.
    return {}


MAX_FAILED_LOGIN_ATTEMPTS = 3
LOGIN_LOCK_HOURS = 3


def _clear_expired_lock_if_needed(user):
    if user and user.login_locked_until and not user.is_login_locked():
        user.failed_login_attempts = 0
        user.login_locked_until = None
        user.save(update_fields=['failed_login_attempts', 'login_locked_until'])


def _record_failed_login(user, action='LOGIN_FAILED', details=None):
    user.failed_login_attempts = int(user.failed_login_attempts or 0) + 1
    if user.failed_login_attempts >= MAX_FAILED_LOGIN_ATTEMPTS:
        user.login_locked_until = timezone.now() + timedelta(hours=LOGIN_LOCK_HOURS)
        user.save(update_fields=['failed_login_attempts', 'login_locked_until'])
        log_audit(
            actor=user,
            action='LOGIN_ACCOUNT_LOCKED_3H',
            resource_type='User',
            resource_id=str(user.id),
            details={'attempts': user.failed_login_attempts, 'locked_until': user.login_locked_until.isoformat(), **(details or {})},
        )
        return Response(
            {
                'error': (
                    f"Too many failed login attempts ({MAX_FAILED_LOGIN_ATTEMPTS}/{MAX_FAILED_LOGIN_ATTEMPTS}). "
                    f"Your account is blocked for {LOGIN_LOCK_HOURS} hours. "
                    "After 3 hours, you can use Forgot Password with OTP verification."
                ),
                'code': 'account_locked',
                'locked_until': user.login_locked_until.isoformat(),
            },
            status=status.HTTP_423_LOCKED,
        )

    user.save(update_fields=['failed_login_attempts'])
    if action != 'LOGIN_FAILED':
        log_audit(
            actor=user,
            action=action,
            resource_type='User',
            resource_id=str(user.id),
            details={'attempts': user.failed_login_attempts, **(details or {})},
        )
    remaining = MAX_FAILED_LOGIN_ATTEMPTS - user.failed_login_attempts
    return Response(
        {
            'error': f"Invalid email/username or password. {remaining} attempt(s) remaining before 3-hour block.",
            'attempts_remaining': remaining,
        },
        status=status.HTTP_401_UNAUTHORIZED,
    )


def _build_auth_response(user):
    driver_profile = None
    if user.role == 'driver' and hasattr(user, 'driver_profile'):
        driver_profile = DriverSerializer(user.driver_profile).data

    return {
        'token': create_auth_token(user),
        'user': UserSerializer(user).data,
        'driver_profile': driver_profile,
    }


def _find_active_user_by_phone(uid, normalized_phone):
    """Look up an active user by Firebase UID, indexed E.164 phone, or trailing 10 digits."""
    if uid:
        user = User.objects.filter(firebase_uid=uid, is_active=True).first()
        if user:
            return user
    if not normalized_phone:
        return None
    user = User.objects.filter(phone=normalized_phone, is_active=True).first()
    if user:
        return user
    local_10 = normalized_phone[-10:] if len(normalized_phone) >= 10 else normalized_phone
    candidates = User.objects.filter(is_active=True, phone__isnull=False).exclude(phone='')
    for cand in candidates:
        cand_norm = normalize_e164_phone(cand.phone)
        if cand_norm == normalized_phone or (local_10 and cand_norm.endswith(local_10)):
            return cand
    return None


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def register_view(request):
    data = request.data
    email = (data.get('email') or '').strip().lower()
    username = (data.get('username') or (email.split('@')[0] if email else '')).strip()
    password = data.get('password') or ''
    role = (data.get('role') or 'customer').strip()
    phone = (data.get('phone') or '').strip()
    first_name = (data.get('first_name') or '').strip()
    last_name = (data.get('last_name') or '').strip()

    if not email:
        return Response({'error': 'Email is required'}, status=status.HTTP_400_BAD_REQUEST)
    if not password.strip() or len(password) < 6:
        return Response({'error': 'Password must be at least 6 characters'}, status=status.HTTP_400_BAD_REQUEST)

    if role not in ('customer', 'driver'):
        return Response(
            {'error': 'Self-registration is only available for User (Customer) and Driver accounts.'},
            status=status.HTTP_403_FORBIDDEN,
        )

    license_number = (data.get('license_number') or '').strip()
    vehicle_model = (data.get('vehicle_model') or '').strip()
    vehicle_reg = (data.get('vehicle_reg') or '').strip()
    if role == 'driver' and (not license_number or not vehicle_model or not vehicle_reg):
        return Response(
            {'error': 'License number, vehicle model, and registration plate are required for driver signup.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if User.objects.filter(email__iexact=email).exists():
        return Response({'error': 'An account with this email already exists'}, status=status.HTTP_400_BAD_REQUEST)

    normalized_phone = normalize_e164_phone(phone) if phone else ''
    if normalized_phone and _find_active_user_by_phone('', normalized_phone):
        return Response({'error': 'An account with this mobile number already exists'}, status=status.HTTP_400_BAD_REQUEST)

    firebase_id_token = (data.get('firebase_id_token') or '').strip()
    verified_fb = None

    with transaction.atomic():
        if firebase_id_token:
            if not normalized_phone:
                return Response({'error': 'A valid mobile number is required for OTP verification.'}, status=status.HTTP_400_BAD_REQUEST)
            try:
                verified_fb = verify_firebase_phone_id_token(
                    firebase_id_token,
                    purpose='register',
                    expected_phone=normalized_phone,
                    max_auth_age_seconds=600,
                    consume_single_use=True,
                )
                normalized_phone = verified_fb['phone_number']
            except FirebaseAuthError as exc:
                return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

            if _find_active_user_by_phone(verified_fb['uid'], normalized_phone):
                return Response({'error': 'An account with this mobile number already exists'}, status=status.HTTP_400_BAD_REQUEST)

        base_user = username or 'user'
        counter = 1
        while User.objects.filter(username=username).exists():
            username = f"{base_user}{counter}"
            counter += 1

        now = timezone.now()
        user = User.objects.create_user(
            username=username,
            email=email,
            password=password,
            role=role,
            phone=normalized_phone or phone,
            firebase_uid=verified_fb['uid'] if verified_fb else '',
            phone_verified=bool(verified_fb),
            phone_verified_at=now if verified_fb else None,
            first_name=first_name,
            last_name=last_name,
            is_verified=True,
            status='active',
            last_login=now,
        )

        if role == 'customer':
            CustomerProfile.objects.create(user=user)
        elif role == 'driver':
            driver = Driver.objects.create(
                user=user,
                license_number=license_number,
                service_region=(data.get('service_region') or 'Delhi NCR').strip(),
                is_available=True,
            )
            Vehicle.objects.create(
                driver=driver,
                vehicle_type=data.get('vehicle_type', 'cab_economy'),
                model_name=vehicle_model,
                registration_reference=vehicle_reg,
            )

    payload = _build_auth_response(user)
    payload['message'] = 'Account created successfully'
    return Response(payload, status=status.HTTP_201_CREATED)


def _dispatch_admin_2fa_code(user, otp_obj, is_wrong_code_alert=False):
    code = otp_obj.code
    target_phone = user.phone or '+91 98110 00001'
    target_email = user.email or 'royalbike786@gmail.com'

    if is_wrong_code_alert:
        subject = 'Security Alert: Failed Admin 2FA Attempt - New Verification Code'
        body = (
            f"Security Alert for Admin account ({user.email}): An incorrect 2FA code was entered.\n\n"
            f"Use this new 6-digit verification code to sign in: {code}\n"
            f"Registered Phone: {target_phone}\n"
            f"If this was not you, reset your Admin password immediately."
        )
        template = 'admin_2fa_wrong_code_alert'
    else:
        subject = 'Raftaar Admin Portal Two-Factor Verification Code'
        body = (
            f"Hello {user.first_name or user.username},\n\n"
            f"Your Raftaar Admin Portal 2FA verification code is: {code}\n"
            f"Valid for 10 minutes. Never share this code with anyone."
        )
        template = 'admin_2fa_code'

    queue_notification(
        recipient=target_phone,
        channel='sms',
        template=template,
        event_key=f"2fa_sms_{otp_obj.challenge_id}_{secrets.token_hex(2)}",
        title=subject,
        body=body,
    )
    queue_notification(
        recipient=target_email,
        channel='email',
        template=template,
        event_key=f"2fa_mail_{otp_obj.challenge_id}_{secrets.token_hex(2)}",
        title=subject,
        body=body,
    )


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def login_view(request):
    data = request.data
    identifier = (data.get('identifier') or data.get('email') or data.get('username') or '').strip()
    password = data.get('password') or ''
    expected_role = (data.get('portal_role') or data.get('role') or '').strip()

    if not identifier or not password:
        return Response({'error': 'Email/username and password are required'}, status=status.HTTP_400_BAD_REQUEST)

    if '@' in identifier:
        user = User.objects.filter(email__iexact=identifier).first()
    else:
        user = User.objects.filter(username__iexact=identifier).first()

    if user:
        _clear_expired_lock_if_needed(user)
        if user.is_login_locked():
            return Response(
                {
                    'error': (
                        f"Account is temporarily blocked due to 3 failed login attempts. "
                        f"Try again or use Forgot Password OTP verification in {user.lock_remaining_text()}."
                    ),
                    'code': 'account_locked',
                    'locked_until': user.login_locked_until.isoformat(),
                },
                status=status.HTTP_423_LOCKED,
            )

    if not user:
        return Response({'error': 'Invalid email/username or password'}, status=status.HTTP_401_UNAUTHORIZED)

    if not user.check_password(password):
        return _record_failed_login(user)

    if expected_role:
        allowed_roles = (
            ('admin', 'operations_agent') if expected_role == 'admin' else (expected_role,)
        )
        if user.role not in allowed_roles:
            return _record_failed_login(
                user,
                action='LOGIN_PORTAL_MISMATCH',
                details={'attempted_portal': expected_role},
            )

    # Admin & Operations require Two-Factor Authentication
    if user.role in ('admin', 'operations_agent'):
        AuthOTPCode.objects.filter(user=user, purpose='admin_2fa', is_used=False).update(is_used=True)
        otp_obj = AuthOTPCode.objects.create(
            challenge_id=f"2FA-{secrets.token_hex(6).upper()}",
            user=user,
            purpose='admin_2fa',
            code=generate_otp_code(),
            sent_to=user.phone or user.email,
            expires_at=timezone.now() + timedelta(minutes=10),
        )
        has_question = bool(user.two_factor_question and user.two_factor_answer)
        if not has_question:
            _dispatch_admin_2fa_code(user, otp_obj, is_wrong_code_alert=False)
        log_audit(
            actor=user,
            action='ADMIN_2FA_CHALLENGE_ISSUED',
            resource_type='User',
            resource_id=str(user.id),
            details={'challenge_id': otp_obj.challenge_id, 'phone': _mask_phone(user.phone), 'has_question': has_question},
        )
        return Response({
            'requires_2fa': True,
            'challenge_id': otp_obj.challenge_id,
            'two_factor_mode': 'question' if has_question else 'otp',
            'security_question': user.two_factor_question or '',
            'masked_email': _mask_email(user.email),
            'masked_phone': _mask_phone(user.phone),
            'message': (
                f"Answer your security question: {user.two_factor_question}"
                if has_question
                else f"2FA code sent to {_mask_email(user.email)} and {_mask_phone(user.phone)}."
            ),
            **({} if has_question else _sandbox_otp_extra(otp_obj.code)),
        })

    update_fields = ['last_login']
    user.last_login = timezone.now()
    if user.failed_login_attempts or user.login_locked_until:
        user.failed_login_attempts = 0
        user.login_locked_until = None
        update_fields.extend(['failed_login_attempts', 'login_locked_until'])
    user.save(update_fields=update_fields)

    return Response(_build_auth_response(user))


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def phone_login_view(request):
    """Authenticate an existing User or Driver via verified Firebase Phone Auth ID token."""
    data = request.data
    firebase_id_token = (data.get('firebase_id_token') or '').strip()
    expected_role = (data.get('portal_role') or data.get('role') or '').strip()

    try:
        verified = verify_firebase_phone_id_token(
            firebase_id_token,
            purpose='login',
            max_auth_age_seconds=300,
            consume_single_use=True,
        )
    except FirebaseAuthError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_401_UNAUTHORIZED)

    normalized_phone = verified['phone_number']
    uid = verified['uid']
    user = _find_active_user_by_phone(uid, normalized_phone)

    if not user or getattr(user, 'status', 'active') != 'active':
        return Response(
            {'error': 'No active account found for this mobile number. Please create an account first.'},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    _clear_expired_lock_if_needed(user)
    if user.is_login_locked():
        return Response(
            {
                'error': (
                    f"Account is temporarily blocked due to 3 failed login attempts. "
                    f"Try again or use Forgot Password OTP verification in {user.lock_remaining_text()}."
                ),
                'code': 'account_locked',
                'locked_until': user.login_locked_until.isoformat(),
            },
            status=status.HTTP_423_LOCKED,
        )

    if expected_role:
        allowed_roles = (
            ('admin', 'operations_agent') if expected_role == 'admin' else (expected_role,)
        )
        if user.role not in allowed_roles:
            log_audit(
                actor=user,
                action='LOGIN_PORTAL_MISMATCH',
                resource_type='User',
                resource_id=str(user.id),
                details={'attempted_portal': expected_role, 'method': 'phone_otp'},
            )
            return Response(
                {'error': 'Invalid credentials for this portal.'},
                status=status.HTTP_401_UNAUTHORIZED,
            )

    if user.role in ('admin', 'operations_agent'):
        return Response(
            {'error': 'Admin accounts must sign in with staff credentials and Two-Factor Authentication.'},
            status=status.HTTP_403_FORBIDDEN,
        )

    update_fields = ['last_login']
    user.last_login = timezone.now()
    if not user.firebase_uid:
        user.firebase_uid = uid
        update_fields.append('firebase_uid')
    if not user.phone_verified:
        user.phone_verified = True
        user.phone_verified_at = timezone.now()
        update_fields.extend(['phone_verified', 'phone_verified_at'])
    if user.failed_login_attempts or user.login_locked_until:
        user.failed_login_attempts = 0
        user.login_locked_until = None
        update_fields.extend(['failed_login_attempts', 'login_locked_until'])
    user.save(update_fields=update_fields)

    log_audit(
        actor=user,
        action='USER_PHONE_OTP_LOGIN',
        resource_type='User',
        resource_id=str(user.id),
        details={'phone': _mask_phone(normalized_phone)},
    )

    return Response(_build_auth_response(user))


@api_view(['POST'])
@permission_classes([AllowAny])
def verify_admin_2fa_view(request):
    challenge_id = (request.data.get('challenge_id') or '').strip()
    code = (request.data.get('code') or '').strip()

    if not challenge_id or not code:
        return Response({'error': 'challenge_id and verification code are required'}, status=status.HTTP_400_BAD_REQUEST)

    otp_obj = AuthOTPCode.objects.select_related('user').filter(
        challenge_id=challenge_id, purpose='admin_2fa', is_used=False
    ).first()
    if not otp_obj:
        return Response({'error': 'Invalid or expired 2FA session. Please sign in again.'}, status=status.HTTP_401_UNAUTHORIZED)

    if otp_obj.is_expired():
        otp_obj.is_used = True
        otp_obj.save(update_fields=['is_used'])
        return Response({'error': '2FA code expired. Please sign in again.'}, status=status.HTTP_401_UNAUTHORIZED)

    if otp_obj.failed_attempts >= 5:
        otp_obj.is_used = True
        otp_obj.save(update_fields=['is_used'])
        return Response({'error': 'Too many invalid 2FA attempts. Please sign in again.'}, status=status.HTTP_401_UNAUTHORIZED)

    user = otp_obj.user
    expected_answer = (user.two_factor_answer or '').strip().lower()
    answer_matches = bool(expected_answer and code.lower() == expected_answer)
    otp_matches = (code == otp_obj.code)

    if not answer_matches and not otp_matches:
        otp_obj.failed_attempts += 1
        if otp_obj.failed_attempts >= 5:
            otp_obj.is_used = True
            otp_obj.save(update_fields=['failed_attempts', 'is_used'])
            return Response({'error': 'Too many invalid 2FA attempts. Please sign in again.'}, status=status.HTTP_401_UNAUTHORIZED)
        otp_obj.code = generate_otp_code()
        otp_obj.sent_to = user.phone or user.email
        otp_obj.save(update_fields=['failed_attempts', 'code', 'sent_to'])

        _dispatch_admin_2fa_code(user, otp_obj, is_wrong_code_alert=True)
        log_audit(
            actor=user,
            action='ADMIN_2FA_WRONG_CODE_ALERT',
            resource_type='User',
            resource_id=str(user.id),
            details={'attempts': otp_obj.failed_attempts, 'phone_notified': user.phone},
        )
        return Response(
            {
                'error': (
                    f"Incorrect answer/code. A security alert & 6-digit verification code has been dispatched "
                    f"to your registered phone ({_mask_phone(user.phone)}) and email ({_mask_email(user.email)})."
                ),
                'alert_sent_to_phone': True,
                'masked_phone': _mask_phone(user.phone),
                'masked_email': _mask_email(user.email),
            },
            status=status.HTTP_401_UNAUTHORIZED,
        )

    otp_obj.is_used = True
    otp_obj.save(update_fields=['is_used'])
    update_fields = ['last_login']
    user.last_login = timezone.now()
    if user.failed_login_attempts or user.login_locked_until:
        user.failed_login_attempts = 0
        user.login_locked_until = None
        update_fields.extend(['failed_login_attempts', 'login_locked_until'])
    user.save(update_fields=update_fields)
    log_audit(
        actor=user,
        action='ADMIN_2FA_VERIFIED',
        resource_type='User',
        resource_id=str(user.id),
        details={'challenge_id': otp_obj.challenge_id},
    )
    if user.failed_login_attempts or user.login_locked_until:
        user.failed_login_attempts = 0
        user.login_locked_until = None
        user.save(update_fields=['failed_login_attempts', 'login_locked_until'])

    return Response(_build_auth_response(user))


@api_view(['POST'])
@permission_classes([AllowAny])
def resend_admin_2fa_view(request):
    challenge_id = (request.data.get('challenge_id') or '').strip()
    otp_obj = AuthOTPCode.objects.select_related('user').filter(
        challenge_id=challenge_id, purpose='admin_2fa', is_used=False
    ).first()
    if not otp_obj or otp_obj.is_expired() or otp_obj.failed_attempts >= 5:
        return Response({'error': 'Invalid or expired 2FA session'}, status=status.HTTP_404_NOT_FOUND)

    otp_obj.failed_attempts += 1
    otp_obj.code = generate_otp_code()
    otp_obj.save(update_fields=['failed_attempts', 'code'])
    _dispatch_admin_2fa_code(otp_obj.user, otp_obj, is_wrong_code_alert=False)
    return Response({
        'message': f"New 2FA code sent to {_mask_phone(otp_obj.user.phone)} and {_mask_email(otp_obj.user.email)}.",
        'masked_phone': _mask_phone(otp_obj.user.phone),
        'masked_email': _mask_email(otp_obj.user.email),
    })


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def forgot_password_view(request):
    """Send 6-digit verification code to registered email ID for User, Driver, or Admin."""
    identifier = (request.data.get('identifier') or request.data.get('email') or '').strip()
    portal_role = (request.data.get('portal_role') or '').strip()

    if not identifier:
        return Response({'error': 'Enter your registered email ID or username'}, status=status.HTTP_400_BAD_REQUEST)

    if '@' in identifier:
        user = User.objects.filter(email__iexact=identifier).first()
    else:
        user = User.objects.filter(username__iexact=identifier).first()

    if not user or not user.email:
        return Response({'error': 'No account found with this email ID / username'}, status=status.HTTP_404_NOT_FOUND)

    _clear_expired_lock_if_needed(user)
    if user.is_login_locked():
        return Response(
            {
                'error': (
                    f"Account is blocked for {user.lock_remaining_text()} due to 3 failed login attempts. "
                    "You can use Forgot Password OTP verification after the 3-hour block ends."
                ),
                'code': 'account_locked',
                'locked_until': user.login_locked_until.isoformat(),
            },
            status=status.HTTP_423_LOCKED,
        )

    if portal_role:
        allowed_roles = ('admin', 'operations_agent') if portal_role == 'admin' else (portal_role,)
        if user.role not in allowed_roles:
            return Response(
                {'error': f"This email belongs to a {user.role.replace('_', ' ')} account. Switch portal tab and retry."},
                status=status.HTTP_403_FORBIDDEN,
            )

    AuthOTPCode.objects.filter(user=user, purpose='password_reset', is_used=False).update(is_used=True)
    otp_obj = AuthOTPCode.objects.create(
        challenge_id=f"RST-{secrets.token_hex(6).upper()}",
        user=user,
        purpose='password_reset',
        code=generate_otp_code(),
        sent_to=user.email,
        expires_at=timezone.now() + timedelta(minutes=10),
    )

    notif = queue_notification(
        recipient=user.email,
        channel='email',
        template='forgot_password_otp',
        event_key=f"pw_reset_{otp_obj.challenge_id}",
        title='Raftaar Travel Password Reset Verification Code',
        body=(
            f"Hello {user.first_name or user.username},\n\n"
            f"Your password reset code is: {otp_obj.code}\n\n"
            f"Enter this code on the Reset Password screen to create a new password.\n"
            f"Valid for 10 minutes."
        ),
    )
    if notif.status != 'sent':
        otp_obj.is_used = True
        otp_obj.save(update_fields=['is_used'])
        return Response(
            {
                'error': 'Email OTP service is not configured or failed to deliver. Please use Mobile OTP reset or configure SMTP in backend/.env.',
                'code': 'email_unavailable',
            },
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    log_audit(
        actor=user,
        action='PASSWORD_RESET_OTP_SENT',
        resource_type='User',
        resource_id=str(user.id),
        details={'email': _mask_email(user.email), 'role': user.role},
    )

    return Response({
        'challenge_id': otp_obj.challenge_id,
        'masked_email': _mask_email(user.email),
        'role': user.role,
        'message': f"Password reset verification code sent to {_mask_email(user.email)}.",
        **_sandbox_otp_extra(otp_obj.code),
    })


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def reset_password_view(request):
    """Verify emailed OTP code and set a new password for User, Driver, or Admin."""
    challenge_id = (request.data.get('challenge_id') or '').strip()
    code = (request.data.get('code') or '').strip()
    new_password = request.data.get('new_password') or ''
    confirm_password = request.data.get('confirm_password')

    if not challenge_id or not code or not new_password:
        return Response({'error': 'Verification code and new password are required'}, status=status.HTTP_400_BAD_REQUEST)

    if len(new_password) < 6:
        return Response({'error': 'New password must be at least 6 characters'}, status=status.HTTP_400_BAD_REQUEST)

    if confirm_password is not None and new_password != confirm_password:
        return Response({'error': 'Passwords do not match'}, status=status.HTTP_400_BAD_REQUEST)

    otp_obj = AuthOTPCode.objects.select_related('user').filter(
        challenge_id=challenge_id, purpose='password_reset', is_used=False
    ).first()
    if not otp_obj:
        return Response({'error': 'Invalid or expired reset session. Request a new code.'}, status=status.HTTP_400_BAD_REQUEST)

    if otp_obj.is_expired():
        otp_obj.is_used = True
        otp_obj.save(update_fields=['is_used'])
        return Response({'error': 'Verification code expired. Please request a new reset code.'}, status=status.HTTP_400_BAD_REQUEST)

    if otp_obj.failed_attempts >= 5:
        otp_obj.is_used = True
        otp_obj.save(update_fields=['is_used'])
        return Response({'error': 'Too many invalid attempts. Request a new reset code.'}, status=status.HTTP_400_BAD_REQUEST)

    if code != otp_obj.code:
        otp_obj.failed_attempts += 1
        otp_obj.save(update_fields=['failed_attempts'])
        return Response({'error': 'Invalid email verification code. Check your mail and try again.'}, status=status.HTTP_400_BAD_REQUEST)

    user = otp_obj.user
    user.set_password(new_password)
    user.token_version = int(getattr(user, 'token_version', 1) or 1) + 1
    user.failed_login_attempts = 0
    user.login_locked_until = None
    user.save(update_fields=['password', 'token_version', 'failed_login_attempts', 'login_locked_until'])

    otp_obj.is_used = True
    otp_obj.save(update_fields=['is_used'])

    queue_notification(
        recipient=user.email,
        channel='email',
        template='password_reset_success',
        event_key=f"pw_changed_{otp_obj.challenge_id}",
        title='Raftaar Travel Password Updated',
        body=f"Hello {user.first_name or user.username},\n\nYour account password has been changed successfully.",
    )
    log_audit(
        actor=user,
        action='PASSWORD_RESET_COMPLETED',
        resource_type='User',
        resource_id=str(user.id),
        details={'role': user.role},
    )
    return Response({'message': 'Password updated successfully! You can now sign in with your new password.'})


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def reset_password_phone_view(request):
    """Reset password for User or Driver using a verified Firebase Phone Auth ID token."""
    data = request.data
    firebase_id_token = (data.get('firebase_id_token') or '').strip()
    portal_role = (data.get('portal_role') or '').strip()
    new_password = data.get('new_password') or ''
    confirm_password = data.get('confirm_password')

    if len(new_password) < 6:
        return Response({'error': 'New password must be at least 6 characters'}, status=status.HTTP_400_BAD_REQUEST)
    if confirm_password is not None and new_password != confirm_password:
        return Response({'error': 'Passwords do not match'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        verified = verify_firebase_phone_id_token(
            firebase_id_token,
            purpose='password_reset',
            max_auth_age_seconds=300,
            consume_single_use=True,
        )
    except FirebaseAuthError as exc:
        return Response({'error': str(exc)}, status=status.HTTP_401_UNAUTHORIZED)

    normalized_phone = verified['phone_number']
    uid = verified['uid']
    user = _find_active_user_by_phone(uid, normalized_phone)

    if not user or getattr(user, 'status', 'active') != 'active':
        return Response({'error': 'No active account found for this mobile number.'}, status=status.HTTP_404_NOT_FOUND)

    if user.role in ('admin', 'operations_agent'):
        return Response(
            {'error': 'Admin accounts must reset password via registered email verification.'},
            status=status.HTTP_403_FORBIDDEN,
        )

    if portal_role and user.role != portal_role:
        return Response(
            {'error': f"This mobile number belongs to a {user.role.replace('_', ' ')} account. Switch portal tab and retry."},
            status=status.HTTP_403_FORBIDDEN,
        )

    _clear_expired_lock_if_needed(user)
    if user.is_login_locked():
        return Response(
            {
                'error': (
                    f"Account is blocked for {user.lock_remaining_text()} due to 3 failed login attempts. "
                    "You can reset your password after the 3-hour block ends."
                ),
                'code': 'account_locked',
                'locked_until': user.login_locked_until.isoformat(),
            },
            status=status.HTTP_423_LOCKED,
        )

    user.set_password(new_password)
    user.token_version = int(getattr(user, 'token_version', 1) or 1) + 1
    user.failed_login_attempts = 0
    user.login_locked_until = None
    update_fields = ['password', 'token_version', 'failed_login_attempts', 'login_locked_until']
    if not user.firebase_uid:
        user.firebase_uid = uid
        update_fields.append('firebase_uid')
    if not user.phone_verified:
        user.phone_verified = True
        user.phone_verified_at = timezone.now()
        update_fields.extend(['phone_verified', 'phone_verified_at'])
    user.save(update_fields=update_fields)

    log_audit(
        actor=user,
        action='PASSWORD_RESET_PHONE_COMPLETED',
        resource_type='User',
        resource_id=str(user.id),
        details={'role': user.role, 'phone': _mask_phone(normalized_phone)},
    )
    return Response({'message': 'Password updated successfully! You can now sign in with your new password.'})


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def logout_view(request):
    """Invalidate all active Bearer tokens for the current user by bumping token_version."""
    user = request.user
    user.token_version = int(getattr(user, 'token_version', 1) or 1) + 1
    user.save(update_fields=['token_version'])
    log_audit(
        actor=user,
        action='USER_LOGOUT',
        resource_type='User',
        resource_id=str(user.id),
        details={'role': user.role},
    )
    return Response({'message': 'Signed out successfully.'})


@api_view(['GET'])
@permission_classes([IsAuthenticatedUser])
def current_user_view(request):
    user = request.user
    driver_profile = None
    if user.role == 'driver' and hasattr(user, 'driver_profile'):
        driver_profile = DriverSerializer(user.driver_profile).data

    return Response({
        'user': UserSerializer(user).data,
        'driver_profile': driver_profile,
    })


@api_view(['GET'])
@permission_classes([IsAdminOrOps])
def list_demo_users_view(request):
    """Protected endpoint: only Admin/Operations can inspect all platform user accounts."""
    users = User.objects.all().order_by('id')
    return Response({
        'users': UserSerializer(users, many=True).data
    })


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticatedUser])
def wallet_qr_view(request):
    """Generate Admin UPI QR code for wallet recharge via PhonePe, GPay, Paytm, or BHIM."""
    raw_amt = request.data.get('amount') if request.method == 'POST' else request.GET.get('amount')
    payment_app = (
        (request.data.get('payment_app') if request.method == 'POST' else request.GET.get('payment_app'))
        or 'UPI App'
    ).strip()

    try:
        amount = Decimal(str(raw_amt or '500'))
    except Exception:
        return Response({'error': 'Invalid recharge amount'}, status=status.HTTP_400_BAD_REQUEST)

    if amount <= 0 or amount > Decimal('50000'):
        return Response({'error': 'Recharge amount must be between ₹1 and ₹50,000'}, status=status.HTTP_400_BAD_REQUEST)

    admin_upi_id = os.environ.get('ADMIN_UPI_ID', '6202126937@mbk')
    admin_name = os.environ.get('ADMIN_UPI_NAME', 'Raftaar Travel')
    ref = f"RFTW-{request.user.id}-{secrets.token_hex(3).upper()}"
    upi_uri = (
        f"upi://pay?pa={quote(admin_upi_id)}"
        f"&pn={quote(admin_name)}"
        f"&am={amount:.2f}&cu=INR"
        f"&tr={quote(ref)}"
        f"&tn={quote(f'Raftaar Pay {ref}')}"
    )

    qr = qrcode.QRCode(version=1, box_size=8, border=2)
    qr.add_data(upi_uri)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0b0d14", back_color="white")
    buf = io.BytesIO()
    img.save(buf, format='PNG')
    qr_b64 = base64.b64encode(buf.getvalue()).decode('ascii')

    return Response({
        'reference': ref,
        'amount': f"{amount:.2f}",
        'payment_app': payment_app,
        'admin_upi_id': admin_upi_id,
        'admin_name': admin_name,
        'upi_uri': upi_uri,
        'qr_data_url': f"data:image/png;base64,{qr_b64}",
    })


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticatedUser])
def wallet_view(request):
    """GET returns wallet balance + recent transactions. POST adds funds via Admin UPI QR recharge."""
    user = request.user
    if request.method == 'POST':
        try:
            amount = Decimal(str(request.data.get('amount', '0')))
        except Exception:
            return Response({'error': 'Invalid amount'}, status=status.HTTP_400_BAD_REQUEST)

        if not amount.is_finite() or amount <= 0 or amount > Decimal('50000'):
            return Response({'error': 'Top-up amount must be between ₹1 and ₹50,000'}, status=status.HTTP_400_BAD_REQUEST)
        amount = amount.quantize(Decimal('0.01'))

        payment_app = (request.data.get('payment_app') or 'UPI QR').strip()
        utr_number = (request.data.get('utr_number') or '').strip().upper()
        ref = (request.data.get('reference') or '').strip()
        admin_upi_id = os.environ.get('ADMIN_UPI_ID', '6202126937@mbk')

        try:
            with transaction.atomic():
                receipt = verify_external_payment_utr(
                    payment_method=request.data.get('payment_method') or payment_app,
                    payment_app=payment_app,
                    utr_number=utr_number,
                    expected_amount=amount,
                    paid_amount=request.data.get('paid_amount'),
                    user=user,
                    claim_reference=ref or f"WALLET-TOPUP-{user.id}",
                    dry_run=False,
                )
                utr_verified = receipt['utr_number']
                u = User.objects.select_for_update().get(pk=user.pk)
                u.wallet_balance += amount
                u.save(update_fields=['wallet_balance'])
                tx_ref = ref or f"TOPUP-{u.id}-{secrets.token_hex(3).upper()}"
                tx = WalletTransaction.objects.create(
                    user=u,
                    tx_type='credit',
                    amount=amount,
                    description=request.data.get('description') or f"Wallet Recharge via {payment_app}",
                    reference=tx_ref,
                    payment_app=receipt['payment_channel'],
                    utr_number=utr_verified,
                    receiver_upi=admin_upi_id,
                    status='completed',
                    balance_after=u.wallet_balance,
                )
        except PaymentVerificationError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        log_audit(
            actor=u,
            action='WALLET_RECHARGED',
            resource_type='WalletTransaction',
            resource_id=tx.reference,
            details={'amount': str(amount), 'payment_app': payment_app, 'utr': tx.utr_number, 'to_upi': admin_upi_id, 'verification_id': receipt['verification_id']},
        )
        return Response({
            'message': f"Added ₹{amount} via {payment_app} (UTR {utr_verified} verified)",
            'verification_receipt': receipt,
            'wallet_balance': str(u.wallet_balance),
            'transaction': WalletTransactionSerializer(tx).data,
        })

    txs = WalletTransaction.objects.filter(user=user)[:25]
    return Response({
        'wallet_balance': str(user.wallet_balance),
        'transactions': WalletTransactionSerializer(txs, many=True).data,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def irctc_send_otp_view(request):
    """Send 6-digit OTP to registered email/phone to verify the user's IRCTC User ID."""
    import re
    user = request.user
    irctc_id = (request.data.get('irctc_user_id') or user.irctc_user_id or '').strip()
    if not re.match(r'^[A-Za-z0-9_.-]{3,35}$', irctc_id):
        return Response(
            {'error': 'Enter a valid IRCTC User ID (3-35 letters, digits, underscore, or dot).'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    challenge_id = f"irctc_{secrets.token_hex(8)}"
    otp_obj = AuthOTPCode.objects.create(
        challenge_id=challenge_id,
        user=user,
        purpose='irctc_verify',
        sent_to=user.email or user.phone or user.username,
        target_identifier=irctc_id,
        expires_at=timezone.now() + timedelta(minutes=10),
    )

    recipient_email = user.email or 'passenger@raftaar.travel'
    queue_notification(
        recipient=recipient_email,
        channel='email',
        template='irctc_id_verification',
        event_key=f"irctc_otp_{challenge_id}",
        title='Verify Your IRCTC User ID - Raftaar Travel',
        body=(
            f"Hello {user.get_full_name() or user.username},\n\n"
            f"Use this OTP code to link and verify your IRCTC User ID ({irctc_id}):\n"
            f"Verification Code: {otp_obj.code}\n\n"
            f"Expires in 10 minutes."
        ),
    )

    payload = {
        'challenge_id': challenge_id,
        'irctc_user_id': irctc_id,
        'sent_to': _mask_email(recipient_email),
        'message': f'Verification OTP sent to {_mask_email(recipient_email)} for IRCTC ID {irctc_id}.',
    }
    payload.update(_sandbox_otp_extra(otp_obj.code))
    return Response(payload)


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def irctc_confirm_otp_view(request):
    """Confirm OTP to verify user's IRCTC User ID so ticket booking can proceed."""
    import re
    challenge_id = (request.data.get('challenge_id') or '').strip()
    otp_code = (request.data.get('otp_code') or request.data.get('code') or '').strip()
    irctc_id = (request.data.get('irctc_user_id') or '').strip()

    if not challenge_id or not otp_code:
        return Response({'error': 'challenge_id and otp_code are required'}, status=status.HTTP_400_BAD_REQUEST)
    if not re.match(r'^[A-Za-z0-9_.-]{3,35}$', irctc_id):
        return Response({'error': 'Valid irctc_user_id is required'}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        otp_obj = AuthOTPCode.objects.select_for_update().filter(
            challenge_id=challenge_id,
            user=request.user,
            purpose='irctc_verify',
            is_used=False,
        ).first()
        if not otp_obj:
            return Response({'error': 'Invalid or already used verification challenge.'}, status=status.HTTP_400_BAD_REQUEST)
        if otp_obj.is_expired():
            otp_obj.is_used = True
            otp_obj.save(update_fields=['is_used'])
            return Response({'error': 'OTP expired. Request a new IRCTC verification code.'}, status=status.HTTP_400_BAD_REQUEST)
        if otp_obj.failed_attempts >= 5:
            otp_obj.is_used = True
            otp_obj.save(update_fields=['is_used'])
            return Response({'error': 'Too many invalid attempts. Request a new code.'}, status=status.HTTP_400_BAD_REQUEST)
        if otp_obj.target_identifier and otp_obj.target_identifier != irctc_id:
            return Response({'error': 'IRCTC User ID does not match the verification challenge.'}, status=status.HTTP_400_BAD_REQUEST)
        if otp_code != otp_obj.code:
            otp_obj.failed_attempts += 1
            otp_obj.save(update_fields=['failed_attempts'])
            return Response({'error': 'Invalid IRCTC verification OTP. Check your registered email and retry.'}, status=status.HTTP_400_BAD_REQUEST)

        otp_obj.is_used = True
        otp_obj.save(update_fields=['is_used'])

        u = User.objects.select_for_update().get(pk=request.user.pk)
        u.irctc_user_id = irctc_id
        u.irctc_verified = True
        u.irctc_verified_at = timezone.now()
        u.save(update_fields=['irctc_user_id', 'irctc_verified', 'irctc_verified_at'])

    log_audit(
        actor=u,
        action='IRCTC_ID_VERIFIED',
        resource_type='User',
        resource_id=str(u.id),
        details={'irctc_user_id': irctc_id},
    )
    return Response({
        'message': f'IRCTC User ID {irctc_id} verified successfully!',
        'user': UserSerializer(u).data,
    })


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticatedUser])
def master_passengers_view(request):
    """Get or update user's saved IRCTC Master Passenger list in database."""
    user = request.user
    if request.method == 'POST':
        pax_list = request.data.get('passengers')
        if not isinstance(pax_list, list):
            return Response({'error': 'passengers must be a list'}, status=status.HTTP_400_BAD_REQUEST)
        cleaned = []
        for p in pax_list[:12]:
            if isinstance(p, dict) and (p.get('name') or '').strip():
                cleaned.append({
                    'name': str(p.get('name')).strip()[:60],
                    'age': max(1, min(115, int(p.get('age') or 28))),
                    'gender': str(p.get('gender') or 'male').lower(),
                    'berth_preference': str(p.get('berth_preference') or 'No Preference'),
                    'meal_preference': str(p.get('meal_preference') or 'No Food'),
                })
        user.saved_passengers = cleaned
        user.save(update_fields=['saved_passengers'])
    return Response({'passengers': user.saved_passengers or []})


SUPPORTED_LANGUAGES = {'en', 'hi', 'or', 'bn', 'ta', 'te', 'mr', 'gu', 'kn', 'ml', 'pa', 'ur'}


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticatedUser])
def profile_view(request):
    """Get or securely update the currently authenticated user's profile, saved addresses, and language preference."""
    user = request.user

    if request.method == 'PATCH':
        data = request.data
        update_fields = []

        if 'first_name' in data:
            user.first_name = str(data.get('first_name') or '').strip()[:60]
            update_fields.append('first_name')

        if 'last_name' in data:
            user.last_name = str(data.get('last_name') or '').strip()[:60]
            update_fields.append('last_name')

        if 'phone' in data:
            raw_phone = str(data.get('phone') or '').strip()
            if raw_phone:
                norm_phone = normalize_e164_phone(raw_phone)
                if not norm_phone:
                    return Response({'error': 'Enter a valid 10-digit or E.164 mobile number.'}, status=status.HTTP_400_BAD_REQUEST)
                conflict = _find_active_user_by_phone('', norm_phone)
                if conflict and conflict.id != user.id:
                    return Response({'error': 'This mobile number is already linked to another account.'}, status=status.HTTP_400_BAD_REQUEST)
                if norm_phone != (user.phone or ''):
                    user.phone = norm_phone
                    user.phone_verified = False
                    user.phone_verified_at = None
                    update_fields.extend(['phone', 'phone_verified', 'phone_verified_at'])
            else:
                user.phone = ''
                user.phone_verified = False
                user.phone_verified_at = None
                update_fields.extend(['phone', 'phone_verified', 'phone_verified_at'])

        if 'profile_photo_url' in data:
            photo = str(data.get('profile_photo_url') or '').strip()
            if photo and not (
                photo.startswith(('https://', 'http://'))
                or photo.startswith(('data:image/png;base64,', 'data:image/jpeg;base64,', 'data:image/webp;base64,'))
            ):
                return Response({'error': 'Invalid profile photo format.'}, status=status.HTTP_400_BAD_REQUEST)
            if len(photo) > 350000:
                return Response({'error': 'Profile photo is too large (max ~250KB).'}, status=status.HTTP_400_BAD_REQUEST)
            user.profile_photo_url = photo
            update_fields.append('profile_photo_url')

        if 'saved_addresses' in data:
            raw_addrs = data.get('saved_addresses')
            if not isinstance(raw_addrs, list):
                return Response({'error': 'saved_addresses must be a list.'}, status=status.HTTP_400_BAD_REQUEST)
            cleaned_addrs = []
            for addr in raw_addrs[:10]:
                if isinstance(addr, dict) and (addr.get('address') or '').strip():
                    cleaned_addrs.append({
                        'label': str(addr.get('label') or 'Home').strip()[:30],
                        'address': str(addr.get('address') or '').strip()[:240],
                        'city': str(addr.get('city') or '').strip()[:60],
                        'pincode': str(addr.get('pincode') or '').strip()[:12],
                    })
            user.saved_addresses = cleaned_addrs
            update_fields.append('saved_addresses')

        if 'preferred_language' in data:
            lang = str(data.get('preferred_language') or 'en').strip().lower()
            if lang not in SUPPORTED_LANGUAGES:
                return Response({'error': f"Unsupported language '{lang}'."}, status=status.HTTP_400_BAD_REQUEST)
            user.preferred_language = lang
            update_fields.append('preferred_language')
            if hasattr(user, 'customer_profile'):
                user.customer_profile.preferred_language = lang
                user.customer_profile.save(update_fields=['preferred_language'])

        if update_fields:
            user.save(update_fields=list(dict.fromkeys(update_fields)))
            log_audit(
                actor=user,
                action='USER_PROFILE_UPDATED',
                resource_type='User',
                resource_id=str(user.id),
                details={'updated_fields': list(dict.fromkeys(update_fields))},
            )

    driver_profile = None
    if user.role == 'driver' and hasattr(user, 'driver_profile'):
        driver_profile = DriverSerializer(user.driver_profile).data

    return Response({
        'user': UserSerializer(user).data,
        'driver_profile': driver_profile,
        'message': 'Profile updated successfully.' if request.method == 'PATCH' else '',
    })


@api_view(['POST'])
@permission_classes([IsAuthenticatedUser])
def change_password_view(request):
    """Change password for the currently authenticated user after verifying current password."""
    user = request.user
    current_password = request.data.get('current_password') or ''
    new_password = request.data.get('new_password') or ''
    confirm_password = request.data.get('confirm_password')

    if not current_password or not new_password:
        return Response({'error': 'Current password and new password are required.'}, status=status.HTTP_400_BAD_REQUEST)
    if not user.check_password(current_password):
        return Response({'error': 'Current password is incorrect.'}, status=status.HTTP_400_BAD_REQUEST)
    if len(new_password.strip()) < 6:
        return Response({'error': 'New password must be at least 6 characters.'}, status=status.HTTP_400_BAD_REQUEST)
    if confirm_password is not None and new_password != confirm_password:
        return Response({'error': 'New password and confirm password do not match.'}, status=status.HTTP_400_BAD_REQUEST)

    user.set_password(new_password)
    user.token_version = int(getattr(user, 'token_version', 1) or 1) + 1
    user.save(update_fields=['password', 'token_version'])

    log_audit(
        actor=user,
        action='USER_PASSWORD_CHANGED',
        resource_type='User',
        resource_id=str(user.id),
        details={'role': user.role},
    )

    return Response({
        'message': 'Password changed successfully.',
        'token': create_auth_token(user),
        'user': UserSerializer(user).data,
    })


@api_view(['GET'])
@permission_classes([IsAuthenticatedUser])
def user_notifications_view(request):
    """Return real notifications addressed to the currently authenticated user."""
    from django.db.models import Q
    from apps.notifications.models import NotificationOutbox

    user = request.user
    q_filter = Q()
    if user.email:
        q_filter |= Q(recipient__iexact=user.email)
    if user.phone:
        q_filter |= Q(recipient__icontains=user.phone[-10:])

    if not q_filter:
        return Response({'notifications': []})

    items = NotificationOutbox.objects.filter(q_filter).order_by('-created_at')[:30]
    return Response({
        'notifications': [
            {
                'id': n.id,
                'channel': n.channel,
                'template': n.template,
                'title': n.title,
                'body': n.body,
                'status': n.status,
                'created_at': n.created_at.isoformat(),
            }
            for n in items
        ]
    })


@api_view(['GET'])
@permission_classes([IsAuthenticatedUser])
def user_payment_history_view(request):
    """Return combined wallet transactions and gateway/booking payments for the authenticated user."""
    from django.db.models import Q
    from apps.payments.models import Payment

    user = request.user
    wallet_txs = WalletTransaction.objects.filter(user=user).order_by('-created_at')[:30]
    gateway_payments = Payment.objects.filter(
        Q(user=user) | Q(booking__customer=user) | Q(rail_booking__customer=user) | Q(ride__customer=user)
    ).select_related('booking', 'rail_booking', 'ride').order_by('-created_at')[:30]

    return Response({
        'wallet_transactions': WalletTransactionSerializer(wallet_txs, many=True).data,
        'gateway_payments': [
            {
                'id': p.id,
                'purpose': p.purpose,
                'provider': p.provider,
                'provider_order_id': p.provider_order_id,
                'provider_payment_id': p.provider_payment_id or '',
                'amount': str(p.amount),
                'currency': p.currency,
                'status': p.status,
                'reference': (
                    p.booking.booking_reference if p.booking
                    else p.rail_booking.pnr_number if p.rail_booking
                    else p.ride.ride_reference if p.ride
                    else p.provider_order_id
                ),
                'created_at': p.created_at.isoformat(),
            }
            for p in gateway_payments
        ],
    })
