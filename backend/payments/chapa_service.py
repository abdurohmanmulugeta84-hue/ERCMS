"""
Chapa payment gateway service.

Docs: https://developer.chapa.co/docs/

Flow for a member contribution:
  1. Frontend calls POST /api/payments/chapa/initiate/
       → backend calls Chapa /v1/transaction/initialize
       → returns {checkout_url, tx_ref}
  2. User is redirected to checkout_url (Chapa-hosted page)
  3. User completes payment on Chapa
  4. Chapa POSTs to our webhook: POST /api/payments/chapa/webhook/
       → we verify with GET /v1/transaction/verify/<tx_ref>
       → mark Payment completed + Contribution verified

For payouts (treasurer disbursing to a member):
  1. Treasurer clicks "Send via Chapa" in PayoutsPage
  2. Frontend calls POST /api/payments/chapa/payout-initiate/
       → backend calls Chapa Transfer API
       → returns {transfer_reference}
"""
import hashlib
import hmac
import logging

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

CHAPA_BASE = "https://api.chapa.co/v1"


def _headers():
    return {
        "Authorization": f"Bearer {settings.CHAPA_SECRET_KEY}",
        "Content-Type": "application/json",
    }


# ---------------------------------------------------------------------------
# Initiate a payment (for member contributions)
# ---------------------------------------------------------------------------
def initiate_payment(*, amount, currency="ETB", email, first_name, last_name,
                     tx_ref, return_url, callback_url, description="Equb Contribution"):
    """
    Call Chapa's initialize endpoint.

    Returns the full Chapa response dict on success.
    Raises requests.HTTPError on failure.
    """
    payload = {
        "amount": str(amount),
        "currency": currency,
        "email": email,
        "first_name": first_name,
        "last_name": last_name,
        "tx_ref": tx_ref,
        "callback_url": callback_url,
        "return_url": return_url,
        "customization[title]": "ERCMS Payment",
        "customization[description]": description,
    }
    resp = requests.post(
        f"{CHAPA_BASE}/transaction/initialize",
        json=payload,
        headers=_headers(),
        timeout=30,
    )
    resp.raise_for_status()
    return resp.json()


# ---------------------------------------------------------------------------
# Verify a transaction (called from webhook handler)
# ---------------------------------------------------------------------------
def verify_transaction(tx_ref):
    """
    Call Chapa's verify endpoint for the given tx_ref.

    Returns the full Chapa response dict.
    Raises requests.HTTPError on failure.
    """
    resp = requests.get(
        f"{CHAPA_BASE}/transaction/verify/{tx_ref}",
        headers=_headers(),
        timeout=30,
    )
    resp.raise_for_status()
    return resp.json()


# ---------------------------------------------------------------------------
# Verify webhook signature
# ---------------------------------------------------------------------------
def verify_webhook_signature(payload_bytes: bytes, signature_header: str) -> bool:
    """
    Chapa signs webhooks with HMAC-SHA256 using the secret key.
    Returns True if the signature matches.
    """
    secret = settings.CHAPA_SECRET_KEY.encode()
    expected = hmac.new(secret, payload_bytes, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_header or "")


# ---------------------------------------------------------------------------
# Initiate a payout / transfer (for treasurer disbursements)
# ---------------------------------------------------------------------------
def initiate_transfer(*, amount, currency="ETB", account_name, account_number,
                      bank_code, reference, description="Equb Payout"):
    """
    Call Chapa's Transfer API to send money directly to a bank account.

    Returns the full Chapa response dict on success.
    Raises requests.HTTPError on failure.

    Note: bank_code must be a valid Chapa bank code (see GET /v1/banks).
    """
    payload = {
        "amount": str(amount),
        "currency": currency,
        "beneficiary_name": account_name,
        "account_number": account_number,
        "bank_code": bank_code,
        "reference": reference,
        "description": description,
    }
    resp = requests.post(
        f"{CHAPA_BASE}/transfers",
        json=payload,
        headers=_headers(),
        timeout=30,
    )
    resp.raise_for_status()
    return resp.json()


# ---------------------------------------------------------------------------
# List available banks
# ---------------------------------------------------------------------------
def list_banks():
    """Return list of banks supported by Chapa."""
    resp = requests.get(f"{CHAPA_BASE}/banks", headers=_headers(), timeout=30)
    resp.raise_for_status()
    return resp.json()
