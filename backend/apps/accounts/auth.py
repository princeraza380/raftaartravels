import time
from django.core import signing
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import BasePermission
from .models import User

TOKEN_SALT = 'raftaar-travel-auth-token-v1'
TOKEN_MAX_AGE_SECONDS = 60 * 5  # 5 minutes inactivity lifetime across all portals
TOKEN_SLIDE_INTERVAL_SECONDS = 30  # Issue refreshed sliding token after 30s of activity


def create_auth_token(user):
    """Create a signed, tamper-proof auth token containing user ID, role, version, and issue timestamp."""
    payload = {
        'user_id': user.id,
        'role': user.role,
        'tv': int(getattr(user, 'token_version', 1) or 1),
        'iat': int(time.time()),
    }
    return signing.dumps(payload, salt=TOKEN_SALT)


def decode_auth_token(token):
    """Verify and decode a signed auth token, returning (User, issued_at) or raising AuthenticationFailed."""
    try:
        payload = signing.loads(token, salt=TOKEN_SALT, max_age=TOKEN_MAX_AGE_SECONDS)
    except signing.SignatureExpired:
        raise AuthenticationFailed('Session expired after 5 minutes of inactivity. Please sign in again.')
    except signing.BadSignature:
        raise AuthenticationFailed('Invalid authentication token.')

    user_id = payload.get('user_id')
    user = User.objects.filter(id=user_id, is_active=True).first()
    if not user or getattr(user, 'status', 'active') != 'active':
        raise AuthenticationFailed('User account not found or disabled.')
    if int(payload.get('tv') or 0) != int(getattr(user, 'token_version', 1) or 1):
        raise AuthenticationFailed('Session invalidated after security update. Please sign in again.')
    return user, int(payload.get('iat') or 0)


class SlidingSessionMiddleware:
    """Attach a fresh X-Refreshed-Token header whenever an active user makes an API request."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        refreshed = getattr(request, '_refreshed_auth_token', None)
        if refreshed:
            response['X-Refreshed-Token'] = refreshed
        return response


class BearerTokenAuthentication(BaseAuthentication):
    """
    Stateless signed Bearer token authentication for DRF APIs.
    Reads `Authorization: Bearer <token>` and issues a sliding token on active use.
    """

    def authenticate(self, request):
        auth_header = request.META.get('HTTP_AUTHORIZATION', '')
        if not auth_header:
            return None

        parts = auth_header.split()
        if len(parts) != 2 or parts[0].lower() != 'bearer':
            return None

        token = parts[1].strip()
        if not token:
            return None

        user, issued_at = decode_auth_token(token)
        if issued_at == 0 or (time.time() - issued_at) >= TOKEN_SLIDE_INTERVAL_SECONDS:
            raw_req = getattr(request, '_request', request)
            raw_req._refreshed_auth_token = create_auth_token(user)
        return (user, token)

    def authenticate_header(self, request):
        return 'Bearer realm="RaftaarTravel"'


class IsAuthenticatedUser(BasePermission):
    message = 'Authentication required. Please sign in to continue.'

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated)


class IsAdminOrOps(BasePermission):
    message = 'Admin or Operations privileges required to access this route.'

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role in ('admin', 'operations_agent')
        )


class IsStrictAdmin(BasePermission):
    message = 'Administrator role required for this sensitive action.'

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == 'admin'
        )


class IsDriver(BasePermission):
    message = 'Driver account required to access driver routes.'

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == 'driver'
        )


class IsCustomer(BasePermission):
    message = 'Customer account required for this action.'

    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == 'customer'
        )
