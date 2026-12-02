"""
Custom user model for the Equb Rotation & Contribution Management System.

Extends Django's AbstractUser to add a role field and contact information.
All authentication is delegated to Django's built-in facilities.
"""
import uuid
from datetime import timedelta

from django.contrib.auth.models import AbstractUser
from django.db import models
from django.utils import timezone
from django.utils.translation import gettext_lazy as _


class Role(models.TextChoices):
    ADMIN = "admin", _("System Administrator")
    ORGANIZER = "organizer", _("Equb Organizer")
    TREASURER = "treasurer", _("Treasurer")
    MEMBER = "member", _("Equb Member")
    AUDITOR = "auditor", _("Auditor")


class CustomUser(AbstractUser):
    """
    Primary user model.

    Registration rules (enforced in the serializer/view):
      - Members may self-register; their account is active immediately.
      - Organizer, Treasurer, and Auditor accounts require Administrator
        approval before is_active is set to True.
      - Administrator accounts are created only by a superuser or another
        Administrator via the admin interface or the dedicated endpoint.
    """

    # Override email to make it required and unique
    email = models.EmailField(_("email address"), unique=True)

    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.MEMBER,
        db_index=True,
    )

    phone = models.CharField(
        max_length=20,
        blank=True,
        default="",
        help_text=_("Optional contact phone number."),
    )

    # Staff roles start inactive until an Administrator approves them.
    # Members start active.
    is_active = models.BooleanField(
        _("active"),
        default=True,
        help_text=_(
            "Designates whether this user should be treated as active. "
            "Unselect this instead of deleting accounts."
        ),
    )

    # Require email for login in addition to username
    REQUIRED_FIELDS = ["email", "first_name", "last_name"]

    class Meta:
        verbose_name = _("user")
        verbose_name_plural = _("users")
        ordering = ["last_name", "first_name"]

    def __str__(self):
        return f"{self.get_full_name()} ({self.email}) — {self.get_role_display()}"

    @property
    def full_name(self):
        return self.get_full_name()

    # ------------------------------------------------------------------
    # Role helper properties — use these in permission checks so that
    # the string literals "admin", "organizer" etc. are not scattered
    # throughout the codebase.
    # ------------------------------------------------------------------

    @property
    def is_admin(self):
        return self.role == Role.ADMIN

    @property
    def is_organizer(self):
        return self.role == Role.ORGANIZER

    @property
    def is_treasurer(self):
        return self.role == Role.TREASURER

    @property
    def is_member(self):
        return self.role == Role.MEMBER

    @property
    def is_auditor(self):
        return self.role == Role.AUDITOR

    # Staff roles that require Administrator approval before activation
    ROLES_REQUIRING_APPROVAL = {Role.ORGANIZER, Role.TREASURER, Role.AUDITOR}


# ---------------------------------------------------------------------------
# Password Reset OTP
# ---------------------------------------------------------------------------
_OTP_EXPIRY_MINUTES = 10


def _otp_expiry():
    return timezone.now() + timedelta(minutes=_OTP_EXPIRY_MINUTES)


def _generate_otp():
    """Return a 6-digit zero-padded numeric OTP string."""
    import random
    return f"{random.randint(0, 999999):06d}"


class PasswordResetToken(models.Model):
    """
    A single-use, time-limited 6-digit OTP for password reset.

    Flow:
      1. POST /api/auth/forgot-password/ with {username}
           → backend finds user, returns masked email, sends 6-digit OTP.
      2. POST /api/auth/verify-otp/ with {username, otp}
           → validates OTP, returns a one-time session_token (UUID) if correct.
      3. POST /api/auth/reset-password/ with {session_token, new_password}
           → sets the new password, invalidates the token.

    OTPs expire after 10 minutes and can only be used once.
    The `token` UUID field is used as the session_token in step 3.
    """

    user = models.ForeignKey(
        "accounts.CustomUser",
        on_delete=models.CASCADE,
        related_name="password_reset_tokens",
    )
    # The 6-digit OTP the user must enter
    otp = models.CharField(max_length=6, default=_generate_otp)
    # One-time session token returned after OTP is verified (used in step 3)
    token = models.UUIDField(
        default=uuid.uuid4,
        unique=True,
        editable=False,
        db_index=True,
    )
    otp_verified = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(default=_otp_expiry)
    is_used = models.BooleanField(default=False)

    class Meta:
        verbose_name = _("password reset token")
        verbose_name_plural = _("password reset tokens")
        ordering = ["-created_at"]

    def __str__(self):
        status = "used" if self.is_used else ("expired" if self.is_expired else "valid")
        return f"OTP for {self.user.username} [{status}]"

    @property
    def is_expired(self):
        return timezone.now() > self.expires_at

    @property
    def is_valid(self):
        return not self.is_used and not self.is_expired
