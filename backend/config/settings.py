import os
import sys
from pathlib import Path

try:
    from dotenv import load_dotenv
except ImportError:
    load_dotenv = None

BASE_DIR = Path(__file__).resolve().parent.parent

if load_dotenv is not None:
    load_dotenv(BASE_DIR / '.env')

# Add apps directory to sys.path so both 'apps.xxx' and 'xxx' can be imported
sys.path.insert(0, str(BASE_DIR))
sys.path.insert(0, str(BASE_DIR / 'apps'))

from django.core.management.utils import get_random_secret_key

DEBUG = os.environ.get('DJANGO_DEBUG', 'False').lower() in ('1', 'true', 'yes')

_env_secret = os.environ.get('DJANGO_SECRET_KEY', '').strip()
if not _env_secret:
    if not DEBUG:
        raise RuntimeError('DJANGO_SECRET_KEY must be configured when DEBUG is False')
    SECRET_KEY = get_random_secret_key()
else:
    SECRET_KEY = _env_secret

ALLOWED_HOSTS = [
    h.strip()
    for h in os.environ.get('DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1,10.0.2.2,testserver').split(',')
    if h.strip() and h.strip() != '*'
] or ['localhost', '127.0.0.1', '10.0.2.2', 'testserver']

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    
    # Third-party
    'corsheaders',
    'rest_framework',
    
    # Raftaar Travel Apps
    'apps.accounts',
    'apps.operators',
    'apps.bookings',
    'apps.payments',
    'apps.tickets',
    'apps.rides',
    'apps.rail',
    'apps.notifications',
    'apps.support',
]

AUTH_USER_MODEL = 'accounts.User'

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
    'apps.accounts.auth.SlidingSessionMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [BASE_DIR / 'templates'],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'
ASGI_APPLICATION = 'config.asgi.application'

# Database Configuration (supports MySQL when env var DB_ENGINE=mysql, defaults to SQLite)
DB_ENGINE = os.environ.get('DB_ENGINE', 'sqlite').lower()

if DB_ENGINE == 'mysql':
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.mysql',
            'NAME': os.environ.get('DB_NAME', 'raftaar_travel'),
            'USER': os.environ.get('DB_USER', 'root'),
            'PASSWORD': os.environ.get('DB_PASSWORD', ''),
            'HOST': os.environ.get('DB_HOST', '127.0.0.1'),
            'PORT': os.environ.get('DB_PORT', '3306'),
            'OPTIONS': {
                'charset': 'utf8mb4',
            }
        }
    }
else:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': BASE_DIR / 'raftaar_travel.sqlite3',
        }
    }

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
]

LANGUAGE_CODE = 'en-us'
TIME_ZONE = os.environ.get('TIME_ZONE', 'Asia/Kolkata')
USE_I18N = True
USE_TZ = True

STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'

MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# REST Framework settings
REST_FRAMEWORK = {
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.AllowAny',
    ],
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'apps.accounts.auth.BearerTokenAuthentication',
    ],
}

# CORS settings for frontend integration (explicit origins; no wildcard with credentials)
CORS_ALLOW_ALL_ORIGINS = False
CORS_ALLOWED_ORIGINS = [
    o.strip()
    for o in os.environ.get(
        'CORS_ALLOWED_ORIGINS',
        'http://localhost:3000,http://127.0.0.1:3000,http://localhost,https://localhost,capacitor://localhost',
    ).split(',')
    if o.strip()
]
CORS_ALLOW_CREDENTIALS = False
CORS_URLS_REGEX = r'^/api/.*$'
CORS_ALLOW_METHODS = [
    'DELETE',
    'GET',
    'OPTIONS',
    'PATCH',
    'POST',
    'PUT',
]
CORS_ALLOW_HEADERS = [
    'accept',
    'accept-encoding',
    'authorization',
    'content-type',
    'dnt',
    'origin',
    'user-agent',
    'x-csrftoken',
    'x-requested-with',
    'x-user-id',
    'x-user-role',
]
CORS_EXPOSE_HEADERS = [
    'X-Refreshed-Token',
]

# Email / SMTP settings (configured via backend/.env)
EMAIL_HOST = os.environ.get('EMAIL_HOST', 'smtp.gmail.com')
EMAIL_PORT = int(os.environ.get('EMAIL_PORT', 587))
EMAIL_HOST_USER = os.environ.get('EMAIL_HOST_USER', '')
EMAIL_HOST_PASSWORD = os.environ.get('EMAIL_HOST_PASSWORD', '')
EMAIL_USE_TLS = os.environ.get('EMAIL_USE_TLS', 'True').lower() in ('1', 'true', 'yes')
DEFAULT_FROM_EMAIL = os.environ.get('DEFAULT_FROM_EMAIL', EMAIL_HOST_USER or 'noreply@raftaar.travel')

# RailRadar Live Telemetry & Timetable API (https://railradar.in/docs)
RAILRADAR_BASE_URL = os.environ.get('RAILRADAR_BASE_URL', 'https://api.railradar.in').rstrip('/')
RAILRADAR_API_KEY = os.environ.get('RAILRADAR_API_KEY', '').strip()

# Adivaha Bus Booking API (https://docs.adivaha.io/bus/)
ADIVAHA_BUS_BASE_URL = os.environ.get('ADIVAHA_BUS_BASE_URL', 'https://api.adivaha.io/bus').rstrip('/')
ADIVAHA_PID = os.environ.get('ADIVAHA_PID', '').strip()
ADIVAHA_API_KEY = os.environ.get('ADIVAHA_API_KEY', '').strip()
ADIVAHA_MODE = os.environ.get('ADIVAHA_MODE', 'staging').strip().lower()

# Firebase Phone Authentication (server-side ID token verification)
FIREBASE_PROJECT_ID = os.environ.get('FIREBASE_PROJECT_ID', '').strip()
FIREBASE_AUTH_MODE = os.environ.get('FIREBASE_AUTH_MODE', 'production').strip().lower()
FIREBASE_ALLOW_TEST_PHONE_NUMBERS = (
    os.environ.get('FIREBASE_ALLOW_TEST_PHONE_NUMBERS', 'False').lower() in ('1', 'true', 'yes')
    and FIREBASE_AUTH_MODE != 'production'
    and DEBUG
)
FIREBASE_TEST_PHONE_NUMBERS = [
    p.strip()
    for p in os.environ.get('FIREBASE_TEST_PHONE_NUMBERS', '').split(',')
    if p.strip()
]
FIREBASE_REQUIRE_BOOKING_OTP = os.environ.get('FIREBASE_REQUIRE_BOOKING_OTP', 'True').lower() in ('1', 'true', 'yes')
FIREBASE_BOOKING_OTP_MAX_AGE_SECONDS = int(os.environ.get('FIREBASE_BOOKING_OTP_MAX_AGE_SECONDS', 300))

# Ensure media directory exists
os.makedirs(MEDIA_ROOT, exist_ok=True)
os.makedirs(MEDIA_ROOT / 'tickets', exist_ok=True)
os.makedirs(MEDIA_ROOT / 'qr_codes', exist_ok=True)
