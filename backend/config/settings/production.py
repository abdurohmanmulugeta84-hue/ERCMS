"""
Production settings — used on Render.

Render provides a single DATABASE_URL environment variable.
All other secrets come from Render environment variables.
"""
import dj_database_url
from decouple import config
from .base import *  # noqa: F403

# ---------------------------------------------------------------------------
# Debug — always False in production
# ---------------------------------------------------------------------------
DEBUG = False

# ---------------------------------------------------------------------------
# Database — Render PostgreSQL via DATABASE_URL
# ---------------------------------------------------------------------------
DATABASES = {
    "default": dj_database_url.config(
        default=config("DATABASE_URL"),
        conn_max_age=600,
        ssl_require=True,
    )
}

# ---------------------------------------------------------------------------
# CORS + CSRF — set these in the Render dashboard
# Example: https://ercms.vercel.app
# ---------------------------------------------------------------------------
CORS_ALLOWED_ORIGINS = config(
    "CORS_ALLOWED_ORIGINS",
    default="",
    cast=lambda v: [s.strip() for s in v.split(",") if s.strip()],
)
CORS_ALLOW_CREDENTIALS = True

# Explicitly allow the Authorization header so DRF Token auth works cross-origin.
# django-cors-headers includes these by default, but being explicit avoids
# any version-specific surprises.
CORS_ALLOW_HEADERS = [
    "accept",
    "accept-encoding",
    "authorization",
    "content-type",
    "dnt",
    "origin",
    "user-agent",
    "x-csrftoken",
    "x-requested-with",
]

# Allow all standard HTTP methods for the API
CORS_ALLOW_METHODS = [
    "DELETE",
    "GET",
    "OPTIONS",
    "PATCH",
    "POST",
    "PUT",
]

CSRF_TRUSTED_ORIGINS = config(
    "CSRF_TRUSTED_ORIGINS",
    default="",
    cast=lambda v: [s.strip() for s in v.split(",") if s.strip()],
)

# ---------------------------------------------------------------------------
# Static files — WhiteNoise serves them directly from Gunicorn
# ---------------------------------------------------------------------------
MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",   # ← serves static files
] + MIDDLEWARE[2:]  # noqa: F405

STATICFILES_STORAGE = "whitenoise.storage.CompressedManifestStaticFilesStorage"

# ---------------------------------------------------------------------------
# Email — Gmail SMTP (same as development)
# ---------------------------------------------------------------------------
EMAIL_BACKEND     = "django.core.mail.backends.smtp.EmailBackend"
EMAIL_HOST        = "smtp.gmail.com"
EMAIL_PORT        = 587
EMAIL_USE_TLS     = True
EMAIL_HOST_USER   = config("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = config("EMAIL_HOST_PASSWORD", default="")
DEFAULT_FROM_EMAIL = config("DEFAULT_FROM_EMAIL", default=EMAIL_HOST_USER)

# ---------------------------------------------------------------------------
# Payment gateways
# ---------------------------------------------------------------------------
CHAPA_SECRET_KEY = config("CHAPA_SECRET_KEY", default="")
CHAPA_PUBLIC_KEY = config("CHAPA_PUBLIC_KEY", default="")
BACKEND_BASE_URL = config("BACKEND_BASE_URL", default="")

MPESA_CONSUMER_KEY    = config("MPESA_CONSUMER_KEY",    default="")
MPESA_CONSUMER_SECRET = config("MPESA_CONSUMER_SECRET", default="")
MPESA_SHORTCODE       = config("MPESA_SHORTCODE",       default="174379")
MPESA_PASSKEY         = config("MPESA_PASSKEY",         default="")
MPESA_ENVIRONMENT     = config("MPESA_ENVIRONMENT",     default="sandbox")

# ---------------------------------------------------------------------------
# Session + CSRF — Token auth bypasses CSRF entirely for API requests.
# Keep cookies secure but no need for SameSite=None workarounds.
# ---------------------------------------------------------------------------
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE    = True
CSRF_COOKIE_HTTPONLY  = False

# ---------------------------------------------------------------------------
# Security headers
# ---------------------------------------------------------------------------
SECURE_BROWSER_XSS_FILTER     = True
SECURE_CONTENT_TYPE_NOSNIFF   = True
X_FRAME_OPTIONS               = "DENY"
SECURE_HSTS_SECONDS           = 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD           = True
SECURE_PROXY_SSL_HEADER       = ("HTTP_X_FORWARDED_PROTO", "https")
