from django.urls import path

from .views import (
    ChangePasswordView,
    ForgotPasswordView,
    LoginView,
    LogoutView,
    MeView,
    RegistrationView,
    ResetPasswordView,
    UserDetailView,
    UserListView,
    VerifyOtpView,
)

app_name = "accounts"

urlpatterns = [
    path("register/",         RegistrationView.as_view(),    name="register"),
    path("login/",            LoginView.as_view(),            name="login"),
    path("logout/",           LogoutView.as_view(),           name="logout"),
    path("me/",               MeView.as_view(),               name="me"),
    path("change-password/",  ChangePasswordView.as_view(),   name="change-password"),
    path("forgot-password/",  ForgotPasswordView.as_view(),   name="forgot-password"),
    path("verify-otp/",       VerifyOtpView.as_view(),        name="verify-otp"),
    path("reset-password/",   ResetPasswordView.as_view(),    name="reset-password"),
    path("users/",            UserListView.as_view(),          name="user-list"),
    path("users/<int:pk>/",   UserDetailView.as_view(),       name="user-detail"),
]
