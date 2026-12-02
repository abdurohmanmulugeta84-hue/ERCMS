"""
Payment gateway views.

Endpoints
─────────
Chapa contributions
  POST /api/payments/chapa/initiate/     — member initiates Chapa payment
  POST /api/payments/chapa/webhook/      — Chapa sends result (public, CSRF-exempt)

Chapa payouts
  POST /api/payments/chapa/payout/       — treasurer triggers Chapa transfer
  GET  /api/payments/chapa/banks/        — list banks for Chapa transfer

M-Pesa contributions
  POST /api/payments/mpesa/stk-push/     — member initiates STK Push
  POST /api/payments/mpesa/callback/     — Daraja sends result (public, CSRF-exempt)
"""
import json
import logging
import uuid

from django.conf import settings
from django.db import transaction as db_transaction
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from contributions.models import Contribution, ContributionStatus, Payment, PaymentMethod, PaymentStatus
from payouts.models import Payout, PayoutStatus
from auditing.utils import write_audit_log

logger = logging.getLogger(__name__)


# ── helpers ──────────────────────────────────────────────────────────────────

def _backend_base():
    return getattr(settings, "BACKEND_BASE_URL", "http://localhost:8000")


def _frontend_base():
    base = _backend_base()
    # In development the frontend runs on 5173, backend on 8000
    return base.replace(":8000", ":5173")


# ════════════════════════════════════════════════════════════════════════════
# CHAPA — CONTRIBUTION PAYMENT
# ════════════════════════════════════════════════════════════════════════════

class ChapaInitiateView(APIView):
    """
    POST /api/payments/chapa/initiate/

    Body: { contribution_id }

    Creates a pending Payment record and returns Chapa's checkout_url.
    The member's browser is then redirected to that URL.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        from .chapa_service import initiate_payment

        contribution_id = request.data.get("contribution_id")
        if not contribution_id:
            return Response(
                {"detail": "contribution_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Fetch the contribution — member may only pay their own
        try:
            contribution = Contribution.objects.select_related(
                "membership__user", "equb"
            ).get(pk=contribution_id)
        except Contribution.DoesNotExist:
            return Response({"detail": "Contribution not found."}, status=status.HTTP_404_NOT_FOUND)

        user = request.user
        if not (user.is_admin or user.is_treasurer or
                contribution.membership.user == user):
            return Response({"detail": "Forbidden."}, status=status.HTTP_403_FORBIDDEN)

        if contribution.status == ContributionStatus.VERIFIED:
            return Response(
                {"detail": "This contribution is already verified."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Unique tx_ref for this payment attempt
        tx_ref = f"ERCMS-C-{uuid.uuid4().hex[:12].upper()}"

        # Create a pending Payment record
        with db_transaction.atomic():
            payment = Payment.objects.create(
                contribution=contribution,
                amount=contribution.amount,
                method=PaymentMethod.CHAPA,
                status=PaymentStatus.PENDING,
                gateway_reference=tx_ref,
                recorded_by=user,
                notes=f"Chapa checkout initiated by {user.username}",
            )

        callback_url = f"{_backend_base()}/api/payments/chapa/webhook/"
        return_url   = f"{_frontend_base()}/my-contributions?chapa_status=success&tx_ref={tx_ref}"

        try:
            chapa_resp = initiate_payment(
                amount=contribution.amount,
                email=user.email or "noreply@ercms.local",
                first_name=user.first_name or user.username,
                last_name=user.last_name or "",
                tx_ref=tx_ref,
                callback_url=callback_url,
                return_url=return_url,
                description=f"Equb contribution — {contribution.equb.name} [{contribution.period_label}]",
            )
        except Exception as exc:
            logger.exception("Chapa initiate failed for contribution %s", contribution_id)
            # Mark the pending payment as failed
            payment.status = PaymentStatus.FAILED
            payment.notes += f" | Error: {exc}"
            payment.save(update_fields=["status", "notes"])
            return Response(
                {"detail": f"Payment gateway error: {exc}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        checkout_url = chapa_resp.get("data", {}).get("checkout_url", "")
        return Response(
            {
                "checkout_url": checkout_url,
                "tx_ref": tx_ref,
                "payment_id": payment.id,
            },
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_exempt, name="dispatch")
class ChapaWebhookView(APIView):
    """
    POST /api/payments/chapa/webhook/

    Chapa POSTs here when a payment completes (or fails).
    We verify the transaction with Chapa's verify endpoint, then:
      - Mark Payment.status = completed
      - Mark Contribution.status = verified  (auto-verify on payment success)
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        from .chapa_service import verify_transaction, verify_webhook_signature

        # Verify signature if present
        raw_body    = request.body
        sig_header  = request.META.get("HTTP_CHAPA_SIGNATURE", "")
        if sig_header and not verify_webhook_signature(raw_body, sig_header):
            logger.warning("Chapa webhook signature mismatch")
            return Response({"detail": "Invalid signature."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            data = json.loads(raw_body)
        except json.JSONDecodeError:
            return Response({"detail": "Invalid JSON."}, status=status.HTTP_400_BAD_REQUEST)

        tx_ref = data.get("tx_ref") or data.get("trx_ref") or data.get("reference")
        if not tx_ref:
            return Response({"detail": "tx_ref missing."}, status=status.HTTP_400_BAD_REQUEST)

        # Verify with Chapa
        try:
            verify_resp = verify_transaction(tx_ref)
        except Exception as exc:
            logger.exception("Chapa verify failed for tx_ref %s", tx_ref)
            return Response({"detail": "Verification failed."}, status=status.HTTP_502_BAD_GATEWAY)

        chapa_status = verify_resp.get("data", {}).get("status", "").lower()

        try:
            payment = Payment.objects.select_related(
                "contribution__membership__user", "contribution__equb"
            ).get(gateway_reference=tx_ref, method=PaymentMethod.CHAPA)
        except Payment.DoesNotExist:
            logger.error("No Payment found for Chapa tx_ref %s", tx_ref)
            # Return 200 so Chapa doesn't retry indefinitely
            return Response({"detail": "OK"}, status=status.HTTP_200_OK)

        with db_transaction.atomic():
            if chapa_status == "success":
                payment.status = PaymentStatus.COMPLETED
                payment.notes += " | Chapa webhook: success"
                payment.save(update_fields=["status", "notes", "updated_at"])

                # Auto-verify the contribution
                contrib = payment.contribution
                if contrib.status not in (ContributionStatus.VERIFIED,):
                    from django.utils import timezone
                    contrib.status      = ContributionStatus.VERIFIED
                    contrib.verified_at = timezone.now()
                    contrib.verification_note = "Auto-verified via Chapa payment gateway"
                    contrib.save(update_fields=["status", "verified_at", "verification_note", "updated_at"])

                    # Notify member
                    try:
                        from notifications.utils import send_notification
                        from notifications.models import NotificationType
                        send_notification(
                            recipient=contrib.membership.user,
                            notification_type=NotificationType.CONTRIBUTION_VERIFIED,
                            title="Contribution Verified",
                            message=(
                                f"Your contribution of ETB {contrib.amount} for "
                                f"{contrib.equb.name} [{contrib.period_label}] has been "
                                f"verified via Chapa payment."
                            ),
                            related_object_type="Contribution",
                            related_object_id=contrib.pk,
                        )
                    except Exception:
                        pass  # notification failure must not break the webhook response

                    write_audit_log(
                        actor=None,
                        action="payment_verified",
                        model_name="Contribution",
                        object_id=contrib.pk,
                        details=f"Chapa auto-verified contribution {contrib.transaction_reference}",
                    )
            else:
                payment.status = PaymentStatus.FAILED
                payment.notes += f" | Chapa webhook: {chapa_status}"
                payment.save(update_fields=["status", "notes", "updated_at"])

        return Response({"detail": "OK"}, status=status.HTTP_200_OK)


# ════════════════════════════════════════════════════════════════════════════
# CHAPA — PAYOUT TRANSFER
# ════════════════════════════════════════════════════════════════════════════

class ChapaPayoutView(APIView):
    """
    POST /api/payments/chapa/payout/

    Treasurer initiates a Chapa bank transfer for a processed payout.

    Body: { payout_id, account_number, bank_code }
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        from .chapa_service import initiate_transfer

        user = request.user
        if not (user.is_admin or user.is_treasurer):
            return Response({"detail": "Forbidden."}, status=status.HTTP_403_FORBIDDEN)

        payout_id      = request.data.get("payout_id")
        account_number = request.data.get("account_number", "").strip()
        bank_code      = request.data.get("bank_code", "").strip()

        if not all([payout_id, account_number, bank_code]):
            return Response(
                {"detail": "payout_id, account_number and bank_code are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            payout = Payout.objects.select_related(
                "rotation_entry__member__user", "equb"
            ).get(pk=payout_id)
        except Payout.DoesNotExist:
            return Response({"detail": "Payout not found."}, status=status.HTTP_404_NOT_FOUND)

        if payout.status != PayoutStatus.PROCESSED:
            return Response(
                {"detail": "Only processed payouts can be disbursed."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        reference = f"ERCMS-P-{uuid.uuid4().hex[:12].upper()}"
        recipient = payout.rotation_entry.member.user

        try:
            transfer_resp = initiate_transfer(
                amount=payout.amount,
                account_name=recipient.get_full_name() or recipient.username,
                account_number=account_number,
                bank_code=bank_code,
                reference=reference,
                description=f"Equb payout — {payout.equb.name}",
            )
        except Exception as exc:
            logger.exception("Chapa transfer failed for payout %s", payout_id)
            return Response(
                {"detail": f"Transfer failed: {exc}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        # Record the gateway reference on the payout
        payout.gateway_reference = reference
        payout.save(update_fields=["gateway_reference", "updated_at"])

        write_audit_log(
            actor=user,
            action="chapa_transfer_initiated",
            model_name="Payout",
            object_id=payout.pk,
            details=f"Chapa transfer {reference} initiated for payout {payout.payout_reference}",
        )

        return Response(
            {"detail": "Transfer initiated.", "reference": reference,
             "chapa_response": transfer_resp},
            status=status.HTTP_200_OK,
        )


class ChapaListBanksView(APIView):
    """GET /api/payments/chapa/banks/ — list banks for the transfer form."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .chapa_service import list_banks
        try:
            data = list_banks()
            return Response(data, status=status.HTTP_200_OK)
        except Exception as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)


# ════════════════════════════════════════════════════════════════════════════
# M-PESA — STK PUSH
# ════════════════════════════════════════════════════════════════════════════

class MpesaSTKPushView(APIView):
    """
    POST /api/payments/mpesa/stk-push/

    Body: { contribution_id, phone_number }

    Sends an STK push to the member's phone, creating a pending Payment record.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        from .mpesa_service import stk_push

        contribution_id = request.data.get("contribution_id")
        phone_number    = str(request.data.get("phone_number", "")).strip()

        if not contribution_id or not phone_number:
            return Response(
                {"detail": "contribution_id and phone_number are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            contribution = Contribution.objects.select_related(
                "membership__user", "equb"
            ).get(pk=contribution_id)
        except Contribution.DoesNotExist:
            return Response({"detail": "Contribution not found."}, status=status.HTTP_404_NOT_FOUND)

        user = request.user
        if not (user.is_admin or user.is_treasurer or
                contribution.membership.user == user):
            return Response({"detail": "Forbidden."}, status=status.HTTP_403_FORBIDDEN)

        if contribution.status == ContributionStatus.VERIFIED:
            return Response(
                {"detail": "This contribution is already verified."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        callback_url = f"{_backend_base()}/api/payments/mpesa/callback/"

        # Pending Payment record
        checkout_request_id_placeholder = f"PENDING-{uuid.uuid4().hex[:8]}"
        with db_transaction.atomic():
            payment = Payment.objects.create(
                contribution=contribution,
                amount=contribution.amount,
                method=PaymentMethod.MPESA,
                status=PaymentStatus.PENDING,
                gateway_reference=checkout_request_id_placeholder,
                recorded_by=user,
                notes=f"M-Pesa STK push initiated by {user.username} to {phone_number}",
            )

        try:
            mpesa_resp = stk_push(
                phone_number=phone_number,
                amount=int(contribution.amount),  # M-Pesa requires whole numbers
                account_reference=contribution.transaction_reference,
                transaction_desc=f"Equb-{contribution.period_label}"[:13],
                callback_url=callback_url,
            )
        except Exception as exc:
            logger.exception("M-Pesa STK push failed for contribution %s", contribution_id)
            payment.status = PaymentStatus.FAILED
            payment.notes += f" | Error: {exc}"
            payment.save(update_fields=["status", "notes"])
            return Response(
                {"detail": f"M-Pesa error: {exc}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        # Update gateway_reference with the real CheckoutRequestID
        checkout_request_id = mpesa_resp.get("CheckoutRequestID", checkout_request_id_placeholder)
        payment.gateway_reference = checkout_request_id
        payment.save(update_fields=["gateway_reference"])

        return Response(
            {
                "detail": "STK push sent. Ask the user to check their phone and enter their M-Pesa PIN.",
                "checkout_request_id": checkout_request_id,
                "payment_id": payment.id,
            },
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_exempt, name="dispatch")
class MpesaCallbackView(APIView):
    """
    POST /api/payments/mpesa/callback/

    Daraja POSTs the STK Push result here.
    ResultCode 0 = success; anything else = failure.
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        try:
            body = json.loads(request.body)
        except json.JSONDecodeError:
            return Response({"ResultCode": 1, "ResultDesc": "Invalid JSON"})

        logger.info("M-Pesa callback received: %s", body)

        try:
            callback = body["Body"]["stkCallback"]
        except (KeyError, TypeError):
            return Response({"ResultCode": 1, "ResultDesc": "Unexpected format"})

        result_code         = callback.get("ResultCode")
        checkout_request_id = callback.get("CheckoutRequestID", "")
        result_desc         = callback.get("ResultDesc", "")

        try:
            payment = Payment.objects.select_related(
                "contribution__membership__user", "contribution__equb"
            ).get(gateway_reference=checkout_request_id, method=PaymentMethod.MPESA)
        except Payment.DoesNotExist:
            logger.error("No Payment found for M-Pesa CheckoutRequestID %s", checkout_request_id)
            return Response({"ResultCode": 0, "ResultDesc": "Accepted"})

        with db_transaction.atomic():
            if result_code == 0:
                # Extract M-Pesa receipt number from CallbackMetadata
                mpesa_receipt = ""
                try:
                    items = callback["CallbackMetadata"]["Item"]
                    for item in items:
                        if item.get("Name") == "MpesaReceiptNumber":
                            mpesa_receipt = str(item.get("Value", ""))
                except (KeyError, TypeError):
                    pass

                payment.status = PaymentStatus.COMPLETED
                payment.notes += f" | M-Pesa success, receipt: {mpesa_receipt}"
                if mpesa_receipt:
                    payment.gateway_reference = mpesa_receipt
                payment.save(update_fields=["status", "notes", "gateway_reference", "updated_at"])

                contrib = payment.contribution
                if contrib.status != ContributionStatus.VERIFIED:
                    from django.utils import timezone
                    contrib.status      = ContributionStatus.VERIFIED
                    contrib.verified_at = timezone.now()
                    contrib.verification_note = f"Auto-verified via M-Pesa. Receipt: {mpesa_receipt}"
                    contrib.save(update_fields=["status", "verified_at", "verification_note", "updated_at"])

                    try:
                        from notifications.utils import send_notification
                        from notifications.models import NotificationType
                        send_notification(
                            recipient=contrib.membership.user,
                            notification_type=NotificationType.CONTRIBUTION_VERIFIED,
                            title="Contribution Verified",
                            message=(
                                f"Your contribution of ETB {contrib.amount} for "
                                f"{contrib.equb.name} [{contrib.period_label}] has been "
                                f"verified via M-Pesa. Receipt: {mpesa_receipt}"
                            ),
                            related_object_type="Contribution",
                            related_object_id=contrib.pk,
                        )
                    except Exception:
                        pass

                    write_audit_log(
                        actor=None,
                        action="payment_verified",
                        model_name="Contribution",
                        object_id=contrib.pk,
                        details=f"M-Pesa auto-verified contribution {contrib.transaction_reference}",
                    )
            else:
                payment.status = PaymentStatus.FAILED
                payment.notes += f" | M-Pesa failed: {result_desc}"
                payment.save(update_fields=["status", "notes", "updated_at"])

        # Daraja expects this exact response format
        return Response({"ResultCode": 0, "ResultDesc": "Accepted"})
