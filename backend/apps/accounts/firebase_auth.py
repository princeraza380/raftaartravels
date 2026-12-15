import hashlib
import re
import time
from django.conf import settings
from django.db import IntegrityError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token

from .models import UsedFirebaseToken

_GOOGLE_REQUEST = google_requests.Request()


class FirebaseAuthError(Exception):
    """Raised when Firebase Phone Auth token verification fails."""


def normalize_e164_phone(phone: str) -> str:
    """Normalize a phone string to E.164 format (defaults 10-digit Indian numbers to +91)."""
    raw = (phone or '').strip()
    if not raw:
        return ''
    digits = re.sub(r'\D', '', raw)
    if raw.startswith('+') and 10 <= len(digits) <= 15:
        return f"+{digits}"
    if len(digits) == 10:
        return f"+91{digits}"
    if len(digits) == 12 and digits.startswith('91'):
        return f"+{digits}"
    if 10 <= len(digits) <= 15:
        return f"+{digits}"
    return ''


def phones_match(phone_a: str, phone_b: str) -> bool:
    norm_a = normalize_e164_phone(phone_a)
    norm_b = normalize_e164_phone(phone_b)
    if not norm_a or not norm_b:
        return False
    return norm_a == norm_b


def is_firebase_configured() -> bool:
    return bool(getattr(settings, 'FIREBASE_PROJECT_ID', '').strip())


def verify_firebase_phone_id_token(
    raw_token: str,
    *,
    purpose: str,
    expected_phone: str = '',
    max_auth_age_seconds: int | None = None,
    consume_single_use: bool = False,
    user=None,
) -> dict:
    """
    Verify a Firebase Auth ID token issued after Phone OTP verification.
    - Works with both real SMS OTPs and Firebase Console fictional test phone numbers
      (both produce genuine Firebase-signed ID tokens).
    - Rejects non-phone sign-in providers, expired tokens, project mismatches, and replayed tokens.
    """
    token = (raw_token or '').strip()
    if not token:
        raise FirebaseAuthError('Mobile OTP verification is required.')

    project_id = getattr(settings, 'FIREBASE_PROJECT_ID', '').strip()
    if not project_id:
        raise FirebaseAuthError(
            'Firebase Authentication is not configured on the server (FIREBASE_PROJECT_ID missing).'
        )

    try:
        claims = google_id_token.verify_firebase_token(
            token,
            _GOOGLE_REQUEST,
            audience=project_id,
        )
    except Exception as exc:
        raise FirebaseAuthError('Invalid or expired Firebase OTP verification token. Please verify OTP again.') from exc

    firebase_info = claims.get('firebase') or {}
    sign_in_provider = firebase_info.get('sign_in_provider')
    if sign_in_provider != 'phone':
        raise FirebaseAuthError('Token was not issued via Firebase Phone OTP verification.')

    uid = (claims.get('user_id') or claims.get('sub') or '').strip()
    phone_number = normalize_e164_phone(claims.get('phone_number') or '')
    if not uid or not phone_number:
        raise FirebaseAuthError('Verified Firebase token does not contain a valid phone number.')

    if expected_phone and not phones_match(phone_number, expected_phone):
        raise FirebaseAuthError('Verified mobile number does not match the submitted mobile number.')

    # Keep development test numbers strictly separated from production
    test_numbers = [normalize_e164_phone(p) for p in getattr(settings, 'FIREBASE_TEST_PHONE_NUMBERS', [])]
    test_numbers = [p for p in test_numbers if p]
    if test_numbers and phone_number in test_numbers and not getattr(settings, 'FIREBASE_ALLOW_TEST_PHONE_NUMBERS', False):
        raise FirebaseAuthError('Development test phone numbers are disabled in production mode.')

    if max_auth_age_seconds is not None:
        auth_time = int(claims.get('auth_time') or 0)
        if not auth_time or (time.time() - auth_time) > max_auth_age_seconds:
            raise FirebaseAuthError('OTP verification expired. Please request a fresh OTP to confirm.')

    token_hash = hashlib.sha256(token.encode('utf-8')).hexdigest()
    if consume_single_use:
        try:
            UsedFirebaseToken.objects.create(
                token_hash=token_hash,
                firebase_uid=uid,
                phone_number=phone_number,
                purpose=purpose,
                user=user,
            )
        except IntegrityError as exc:
            raise FirebaseAuthError('This OTP verification has already been used. Please verify a fresh OTP.') from exc

    return {
        'uid': uid,
        'phone_number': phone_number,
        'auth_time': claims.get('auth_time'),
        'token_hash': token_hash,
    }
