"""
Development settings.
Uses SQLite, prints emails to the console, and opens CORS for the Vite dev server.
"""
from .base import *  # noqa: F403

# ---------------------------------------------------------------------------
# Debug
# ---------------------------------------------------------------------------
DEBUG = True

# ---------------------------------------------------------------------------
# Database — SQLite for local development
# ---------------------------------------------------------------------------
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",  # noqa: F405
    }
}

# ---------------------------------------------------------------------------
# CORS — allow the Vite dev server on port 5173
# ---------------------------------------------------------------------------
CORS_ALLOWED_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
CORS_ALLOW_CREDENTIALS = True  # required for session cookies to be sent cross-origin

# ---------------------------------------------------------------------------
# CSRF — trust the Vite dev server origin
# ---------------------------------------------------------------------------
CSRF_TRUSTED_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]

# ---------------------------------------------------------------------------
# Email — use Gmail SMTP when credentials are set, otherwise fall back to console
# ---------------------------------------------------------------------------
from decouple import config as _config  # noqa: E402

_email_user = _config("EMAIL_HOST_USER", default="")
_email_pass = _config("EMAIL_HOST_PASSWORD", default="")

if _email_user and not _email_user.startswith("your-"):
    EMAIL_BACKEND     = "django.core.mail.backends.smtp.EmailBackend"
    EMAIL_HOST        = "smtp.gmail.com"
    EMAIL_PORT        = 587
    EMAIL_USE_TLS     = True
    EMAIL_HOST_USER   = _email_user
    EMAIL_HOST_PASSWORD = _email_pass
    DEFAULT_FROM_EMAIL = f"ERCMS <{_email_user}>"
else:
    EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"

# ---------------------------------------------------------------------------
# Payment gateways — read from .env (placeholder values used if not set)
# ---------------------------------------------------------------------------
CHAPA_SECRET_KEY  = _config("CHAPA_SECRET_KEY",  default="CHASECK_TEST-placeholder")
CHAPA_PUBLIC_KEY  = _config("CHAPA_PUBLIC_KEY",  default="CHAPUBK_TEST-placeholder")
BACKEND_BASE_URL  = _config("BACKEND_BASE_URL",  default="http://localhost:8000")

MPESA_CONSUMER_KEY    = _config("MPESA_CONSUMER_KEY",    default="")
MPESA_CONSUMER_SECRET = _config("MPESA_CONSUMER_SECRET", default="")
MPESA_SHORTCODE       = _config("MPESA_SHORTCODE",       default="174379")
MPESA_PASSKEY         = _config("MPESA_PASSKEY",         default="")
MPESA_ENVIRONMENT     = _config("MPESA_ENVIRONMENT",     default="sandbox")

# ---------------------------------------------------------------------------
# Security — relaxed for local HTTP development
# ---------------------------------------------------------------------------
SESSION_COOKIE_SECURE = False
CSRF_COOKIE_SECURE = False
