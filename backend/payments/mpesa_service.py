"""
M-Pesa (Safaricom Daraja) payment gateway service.

Docs: https://developer.safaricom.co.ke/Documentation

Flow for STK Push (Lipa Na M-Pesa Online):
  1. Frontend calls POST /api/payments/mpesa/stk-push/
       → backend gets OAuth token from Daraja
       → backend calls STK Push API → user gets phone prompt
       → returns {CheckoutRequestID}
  2. User enters M-Pesa PIN on their phone
  3. Daraja POSTs callback to POST /api/payments/mpesa/callback/
       → we match by CheckoutRequestID
       → mark Payment completed + Contribution verified

Sandbox credentials (pre-filled from Daraja docs):
  Shortcode : 174379
  Passkey   : bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919
  Phone     : 254708374149 (test number)
"""
import base64
import logging
from datetime import datetime

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

_SANDBOX_BASE = "https://sandbox.safaricom.co.ke"
_PROD_BASE    = "https://api.safaricom.co.ke"


def _base_url():
    env = getattr(settings, "MPESA_ENVIRONMENT", "sandbox")
    return _SANDBOX_BASE if env == "sandbox" else _PROD_BASE


def _get_access_token():
    """
    Fetch a short-lived OAuth2 access token from Daraja.
    Returns the token string.
    """
    consumer_key    = settings.MPESA_CONSUMER_KEY
    consumer_secret = settings.MPESA_CONSUMER_SECRET

    if not consumer_key or not consumer_secret:
        raise ValueError(
            "MPESA_CONSUMER_KEY and MPESA_CONSUMER_SECRET must be set in .env"
        )

    resp = requests.get(
        f"{_base_url()}/oauth/v1/generate?grant_type=client_credentials",
        auth=(consumer_key, consumer_secret),
        timeout=30,
    )
    resp.raise_for_status()
    return resp.json()["access_token"]


def _stk_password(shortcode: str, passkey: str, timestamp: str) -> str:
    """
    Generate the STK Push password:
        base64(shortcode + passkey + timestamp)
    """
    raw = f"{shortcode}{passkey}{timestamp}"
    return base64.b64encode(raw.encode()).decode()


# ---------------------------------------------------------------------------
# STK Push
# ---------------------------------------------------------------------------
def stk_push(*, phone_number: str, amount: int, account_reference: str,
             transaction_desc: str, callback_url: str):
    """
    Initiate an STK Push request.

    phone_number must be in international format without +: e.g. 254712345678
    amount must be a whole number (M-Pesa does not support decimals).

    Returns the full Daraja response dict on success.
    Raises requests.HTTPError on failure.
    """
    shortcode = settings.MPESA_SHORTCODE
    passkey   = settings.MPESA_PASSKEY
    timestamp = datetime.now().strftime("%Y%m%d%H%M%S")
    password  = _stk_password(shortcode, passkey, timestamp)

    token = _get_access_token()
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }

    # Normalise phone: strip leading 0, prepend 254
    if phone_number.startswith("0"):
        phone_number = "254" + phone_number[1:]
    elif phone_number.startswith("+"):
        phone_number = phone_number[1:]

    payload = {
        "BusinessShortCode": shortcode,
        "Password": password,
        "Timestamp": timestamp,
        "TransactionType": "CustomerPayBillOnline",
        "Amount": int(amount),
        "PartyA": phone_number,
        "PartyB": shortcode,
        "PhoneNumber": phone_number,
        "CallBackURL": callback_url,
        "AccountReference": account_reference[:12],  # max 12 chars
        "TransactionDesc": transaction_desc[:13],    # max 13 chars
    }

    resp = requests.post(
        f"{_base_url()}/mpesa/stkpush/v1/processrequest",
        json=payload,
        headers=headers,
        timeout=30,
    )
    resp.raise_for_status()
    return resp.json()


# ---------------------------------------------------------------------------
# Query STK Push status (optional — useful if callback is missed)
# ---------------------------------------------------------------------------
def query_stk_push(checkout_request_id: str):
    """
    Check the status of an STK Push request by its CheckoutRequestID.
    """
    shortcode = settings.MPESA_SHORTCODE
    passkey   = settings.MPESA_PASSKEY
    timestamp = datetime.now().strftime("%Y%m%d%H%M%S")
    password  = _stk_password(shortcode, passkey, timestamp)

    token = _get_access_token()
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }
    payload = {
        "BusinessShortCode": shortcode,
        "Password": password,
        "Timestamp": timestamp,
        "CheckoutRequestID": checkout_request_id,
    }
    resp = requests.post(
        f"{_base_url()}/mpesa/stkpushquery/v1/query",
        json=payload,
        headers=headers,
        timeout=30,
    )
    resp.raise_for_status()
    return resp.json()
