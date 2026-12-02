"""
Authentication and user management views.

Endpoints:
  POST   /api/auth/register/         — public registration
  POST   /api/auth/login/            — session login
  POST   /api/auth/logout/           — session logout
  GET    /api/auth/me/               — return authenticated user profile
  PATCH  /api/auth/me/               — update own profile (name, phone)
  POST   /api/auth/change-password/  — change own password
  POST   /api/auth/forgot-password/  — send password-reset email
  POST   /api/auth/reset-password/   — reset password using token
  GET    /api/auth/users/            — list all users (Admin only)
  PATCH  /api/auth/users/<pk>/       — update user role / is_active (Admin only)
"""
from django.contrib.auth import authenticate, login, logout, get_user_model
from django.views.decorators.csrf import ensure_csrf_cookie
from django.utils.decorators import method_decorator
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import IsAdministrator
from .serializers import (
    AdminUserSerializer,
    ChangePasswordSerializer,
    ForgotPasswordSerializer,
    VerifyOtpSerializer,
    ResetPasswordSerializer,
    UserProfileSerializer,
    UserRegistrationSerializer,
)

User = get_user_model()


class RegistrationView(APIView):
    """Public endpoint for creating a new account."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = UserRegistrationSerializer(data=request.data)
        if serializer.is_valid():
            user = serializer.save()
            if user.is_active:
                message = "Account created successfully. You can now log in."
            else:
                message = (
                    "Account created. Your account requires Administrator approval "
                    "before you can log in. You will be notified when it is activated."
                )
            return Response(
                {"detail": message, "username": user.username, "role": user.role},
                status=status.HTTP_201_CREATED,
            )
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@method_decorator(ensure_csrf_cookie, name="dispatch")
class LoginView(APIView):
    """
    Session-based login.
    The @ensure_csrf_cookie decorator guarantees the csrftoken cookie is
    set on the response so the React client can read it for subsequent
    mutating requests.
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        username = request.data.get("username", "").strip()
        password = request.data.get("password", "")

        if not username or not password:
            return Response(
                {"detail": "Username and password are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Check if a user with that username exists but is inactive first,
        # so we can return a helpful message (Django's authenticate() returns
        # None for both wrong password and inactive account).
        try:
            candidate = User.objects.get(username=username)
            if not candidate.is_active:
                return Response(
                    {"detail": "Your account has not been activated yet. Please contact an Administrator."},
                    status=status.HTTP_403_FORBIDDEN,
                )
        except User.DoesNotExist:
            pass

        user = authenticate(request, username=username, password=password)
        if user is None:
            return Response(
                {"detail": "Invalid credentials. Please check your username and password."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        login(request, user)
        serializer = UserProfileSerializer(user)
        # Issue or retrieve an auth token for cross-origin clients
        from rest_framework.authtoken.models import Token
        token, _ = Token.objects.get_or_create(user=user)
        data = serializer.data
        data['token'] = token.key
        return Response(data, status=status.HTTP_200_OK)


class LogoutView(APIView):
    """Flushes the server-side session."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        # Delete the auth token so it cannot be reused
        try:
            from rest_framework.authtoken.models import Token
            Token.objects.filter(user=request.user).delete()
        except Exception:
            pass
        logout(request)
        return Response({"detail": "Logged out successfully."}, status=status.HTTP_200_OK)


class MeView(APIView):
    """
    GET  — return the authenticated user's profile.
    PATCH — update own first_name, last_name, phone.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        serializer = UserProfileSerializer(request.user)
        return Response(serializer.data)

    def patch(self, request):
        serializer = UserProfileSerializer(request.user, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class ChangePasswordView(APIView):
    """Allows an authenticated user to change their own password."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        user = request.user
        if not user.check_password(serializer.validated_data["old_password"]):
            return Response(
                {"old_password": "Incorrect current password."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.set_password(serializer.validated_data["new_password"])
        user.save()
        # Keep the session alive after password change
        from django.contrib.auth import update_session_auth_hash
        update_session_auth_hash(request, user)
        return Response({"detail": "Password changed successfully."})


class UserListView(APIView):
    """List all users. Administrator only."""

    permission_classes = [IsAuthenticated, IsAdministrator]

    def get(self, request):
        users = User.objects.all().order_by("last_name", "first_name")
        serializer = AdminUserSerializer(users, many=True)
        return Response(serializer.data)


class UserDetailView(APIView):
    """Retrieve or update a single user. Administrator only."""

    permission_classes = [IsAuthenticated, IsAdministrator]

    def _get_user(self, pk):
        try:
            return User.objects.get(pk=pk)
        except User.DoesNotExist:
            return None

    def get(self, request, pk):
        user = self._get_user(pk)
        if user is None:
            return Response({"detail": "User not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(AdminUserSerializer(user).data)

    def patch(self, request, pk):
        user = self._get_user(pk)
        if user is None:
            return Response({"detail": "User not found."}, status=status.HTTP_404_NOT_FOUND)
        was_inactive = not user.is_active
        serializer = AdminUserSerializer(user, data=request.data, partial=True)
        if serializer.is_valid():
            updated_user = serializer.save()
            # Notify the user when their account is activated
            if was_inactive and updated_user.is_active:
                from notifications.utils import send_notification
                from notifications.models import NotificationType
                send_notification(
                    recipient=updated_user,
                    notification_type=NotificationType.ACCOUNT_ACTIVATED,
                    title="Your account has been activated",
                    message=(
                        f"Hello {updated_user.get_full_name() or updated_user.username},\n\n"
                        f"Your ERCMS account has been activated by an Administrator. "
                        f"You can now log in with your username and password."
                    ),
                    related_object_type="CustomUser",
                    related_object_id=updated_user.pk,
                )
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

def _mask_email(email: str) -> str:
    """
    Return a masked version of an email address.
    'abduselam@gmail.com'  →  'ab***@gmail.com'
    'a@gmail.com'          →  'a***@gmail.com'
    """
    if "@" not in email:
        return "***"
    local, domain = email.split("@", 1)
    visible = local[:2] if len(local) >= 2 else local[:1]
    return f"{visible}***@{domain}"


# ─────────────────────────────────────────────────────────────────────────────
# Step 1 — request OTP
# ─────────────────────────────────────────────────────────────────────────────

class ForgotPasswordView(APIView):
    """
    POST /api/auth/forgot-password/

    Body: { username }

    If the username exists and is active:
      - Invalidates old pending OTPs for that user
      - Creates a fresh 6-digit OTP (valid 10 minutes)
      - Sends the OTP to the user's email
      - Returns { masked_email } so the UI can say "code sent to ab***@gmail.com"

    Always returns 200 (never reveals whether the username exists).
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        from django.core.mail import send_mail
        from django.conf import settings as django_settings
        from .models import PasswordResetToken

        serializer = ForgotPasswordSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        username = serializer.validated_data["username"].strip()

        # Generic response used when user not found (prevents enumeration)
        generic = {"masked_email": "***@***.***", "detail": "If that username exists, a code has been sent."}

        try:
            user = User.objects.get(username=username, is_active=True)
        except User.DoesNotExist:
            return Response(generic, status=status.HTTP_200_OK)

        if not user.email:
            return Response(generic, status=status.HTTP_200_OK)

        # Invalidate any previous unused OTPs for this user
        PasswordResetToken.objects.filter(user=user, is_used=False).update(is_used=True)

        # Create new OTP
        token_obj = PasswordResetToken.objects.create(user=user)
        otp_code = token_obj.otp
        masked = _mask_email(user.email)

        subject = "ERCMS — Your password reset code"
        message = (
            f"Hello {user.get_full_name() or user.username},\n\n"
            f"Your ERCMS password reset code is:\n\n"
            f"    {otp_code}\n\n"
            f"Enter this code on the password reset screen. "
            f"It expires in 10 minutes.\n\n"
            f"If you did not request a password reset, ignore this email.\n\n"
            f"— The ERCMS Team"
        )

        try:
            send_mail(
                subject=subject,
                message=message,
                from_email=django_settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                fail_silently=False,
            )
        except Exception:
            import logging
            logging.getLogger(__name__).exception(
                "Failed to send OTP email to %s", user.email
            )

        return Response(
            {"masked_email": masked, "detail": f"A 6-digit code has been sent to {masked}."},
            status=status.HTTP_200_OK,
        )


# ─────────────────────────────────────────────────────────────────────────────
# Step 2 — verify OTP
# ─────────────────────────────────────────────────────────────────────────────

class VerifyOtpView(APIView):
    """
    POST /api/auth/verify-otp/

    Body: { username, otp }

    Checks the OTP. On success returns { session_token } which is used in
    step 3 to actually change the password.
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        from .models import PasswordResetToken

        serializer = VerifyOtpSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        username = serializer.validated_data["username"].strip()
        otp_input = serializer.validated_data["otp"].strip()

        try:
            user = User.objects.get(username=username, is_active=True)
        except User.DoesNotExist:
            return Response(
                {"detail": "Invalid code. Please request a new one."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Find the latest valid OTP for this user
        token_obj = (
            PasswordResetToken.objects
            .filter(user=user, is_used=False, otp_verified=False)
            .order_by("-created_at")
            .first()
        )

        if token_obj is None or token_obj.is_expired:
            return Response(
                {"detail": "Your code has expired. Please request a new one."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if token_obj.otp != otp_input:
            return Response(
                {"detail": "Incorrect code. Please try again."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Mark OTP as verified (but not yet used — password step comes next)
        token_obj.otp_verified = True
        token_obj.save(update_fields=["otp_verified"])

        return Response(
            {"session_token": str(token_obj.token)},
            status=status.HTTP_200_OK,
        )


# ─────────────────────────────────────────────────────────────────────────────
# Step 3 — set new password
# ─────────────────────────────────────────────────────────────────────────────

class ResetPasswordView(APIView):
    """
    POST /api/auth/reset-password/

    Body: { session_token, new_password, new_password_confirm }

    session_token is the UUID returned by VerifyOtpView.
    Sets the new password then marks the token used.
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        from .models import PasswordResetToken

        serializer = ResetPasswordSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        session_token = serializer.validated_data["session_token"]
        new_password  = serializer.validated_data["new_password"]

        try:
            token_obj = PasswordResetToken.objects.select_related("user").get(
                token=session_token,
                otp_verified=True,
                is_used=False,
            )
        except PasswordResetToken.DoesNotExist:
            return Response(
                {"detail": "Session expired or invalid. Please start over."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if token_obj.is_expired:
            return Response(
                {"detail": "Session expired. Please request a new code."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = token_obj.user
        user.set_password(new_password)
        user.save()

        token_obj.is_used = True
        token_obj.save(update_fields=["is_used"])

        # Invalidate any other pending tokens for this user
        PasswordResetToken.objects.filter(user=user, is_used=False).update(is_used=True)

        return Response(
            {"detail": "Password reset successfully. You can now log in."},
            status=status.HTTP_200_OK,
        )
