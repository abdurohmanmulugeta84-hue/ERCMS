from django.urls import path
from .views import (
    ChapaInitiateView,
    ChapaWebhookView,
    ChapaPayoutView,
    ChapaListBanksView,
    MpesaSTKPushView,
    MpesaCallbackView,
)

app_name = "payments"

urlpatterns = [
    # Chapa — contributions
    path("chapa/initiate/",  ChapaInitiateView.as_view(),  name="chapa-initiate"),
    path("chapa/webhook/",   ChapaWebhookView.as_view(),   name="chapa-webhook"),

    # Chapa — payouts
    path("chapa/payout/",    ChapaPayoutView.as_view(),    name="chapa-payout"),
    path("chapa/banks/",     ChapaListBanksView.as_view(), name="chapa-banks"),

    # M-Pesa — contributions
    path("mpesa/stk-push/",  MpesaSTKPushView.as_view(),   name="mpesa-stk-push"),
    path("mpesa/callback/",  MpesaCallbackView.as_view(),  name="mpesa-callback"),
]
