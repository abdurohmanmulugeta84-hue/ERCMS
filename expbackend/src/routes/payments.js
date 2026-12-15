/**
 * Payment gateway routes — mirrors Django payments/views.py exactly
 *
 * Chapa contributions:
 *   POST /api/payments/chapa/initiate/   — member initiates Chapa checkout
 *   POST /api/payments/chapa/webhook/    — Chapa webhook (public)
 *
 * Chapa payouts:
 *   POST /api/payments/chapa/payout/     — treasurer triggers Chapa transfer
 *   GET  /api/payments/chapa/banks/      — list banks
 *
 * M-Pesa contributions:
 *   POST /api/payments/mpesa/stk-push/   — member initiates STK Push
 *   POST /api/payments/mpesa/callback/   — Daraja callback (public)
 */
const router = require('express').Router();
const prisma  = require('../prisma');
const { requireAuth } = require('../middleware/auth');
const { sendNotification } = require('../utils/notifications');
const { writeAuditLog } = require('../utils/audit');
const { generatePaymentRef } = require('../utils/refs');
const chapaService = require('../services/chapa');
const mpesaService = require('../services/mpesa');
const { v4: uuidv4 } = require('uuid');

function backendBase()  { return process.env.BACKEND_BASE_URL || 'http://localhost:4000'; }
function frontendBase() {
  const b = backendBase();
  return b.replace(':4000', ':5173').replace(':8000', ':5173');
}

async function autoVerifyContribution(prisma, paymentId, contrib, gatewayNote) {
  if (contrib.status === 'verified') return;
  const updated = await prisma.contribution.update({
    where: { id: contrib.id },
    data: {
      status:           'verified',
      verifiedAt:       new Date(),
      verificationNote: gatewayNote,
    },
    include: { membership: { include: { user: true } }, equb: true },
  });
  await sendNotification({
    recipientId:      updated.membership.userId,
    notificationType: 'contribution_verified',
    title:            'Contribution Verified',
    message:          `Your contribution of ETB ${contrib.amount} for ${updated.equb?.name} [${contrib.periodLabel}] has been verified via ${gatewayNote}.`,
    relatedObjectType: 'Contribution',
    relatedObjectId:   contrib.id,
  });
  await writeAuditLog({ actor: null, action: 'payment_verified', modelName: 'Contribution', objectId: contrib.id, details: { note: gatewayNote } });
}

// ════════════════════════════════════════════════════════════════════════════
// CHAPA — CONTRIBUTION
// ════════════════════════════════════════════════════════════════════════════

// POST /chapa/initiate/
router.post('/chapa/initiate/', requireAuth, async (req, res) => {
  const { contribution_id } = req.body;
  if (!contribution_id) return res.status(400).json({ detail: 'contribution_id is required.' });

  const contrib = await prisma.contribution.findUnique({
    where:   { id: Number(contribution_id) },
    include: { membership: { include: { user: true } }, equb: true },
  });
  if (!contrib) return res.status(404).json({ detail: 'Contribution not found.' });

  const user = req.user;
  if (!['admin', 'treasurer'].includes(user.role) && contrib.membership.userId !== user.id) {
    return res.status(403).json({ detail: 'Forbidden.' });
  }
  if (contrib.status === 'verified') return res.status(400).json({ detail: 'This contribution is already verified.' });

  const txRef = `ERCMS-C-${uuidv4().replace(/-/g, '').slice(0, 12).toUpperCase()}`;

  const payment = await prisma.payment.create({
    data: {
      contributionId:  contrib.id,
      amount:          contrib.amount,
      method:          'chapa',
      status:          'pending',
      gatewayReference: txRef,
      paymentReference: generatePaymentRef(),
      recordedById:    user.id,
      notes:           `Chapa checkout initiated by ${user.username}`,
    },
  });

  const callbackUrl = `${backendBase()}/api/payments/chapa/webhook/`;
  const returnUrl   = `${frontendBase()}/my-contributions?chapa_status=success&tx_ref=${txRef}`;

  try {
    const chapaResp = await chapaService.initiatePayment({
      amount:      contrib.amount,
      email:       user.email || 'noreply@ercms.local',
      firstName:   user.firstName || user.username,
      lastName:    user.lastName  || '',
      txRef,
      callbackUrl,
      returnUrl,
      description: `Equb contribution — ${contrib.equb?.name} [${contrib.periodLabel}]`,
    });
    const checkoutUrl = chapaResp?.data?.checkout_url || '';
    res.json({ checkout_url: checkoutUrl, tx_ref: txRef, payment_id: payment.id });
  } catch (err) {
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed', notes: `Error: ${err.message}` } });
    res.status(502).json({ detail: `Payment gateway error: ${err.message}` });
  }
});

// POST /chapa/webhook/ (public — no auth)
router.post('/chapa/webhook/', async (req, res) => {
  const rawBody = JSON.stringify(req.body);
  const sig     = req.headers['chapa-signature'] || req.headers['x-chapa-signature'] || '';

  if (sig && !chapaService.verifyWebhookSignature(Buffer.from(rawBody), sig)) {
    return res.status(400).json({ detail: 'Invalid signature.' });
  }

  const data  = req.body || {};
  const txRef = data.tx_ref || data.trx_ref || data.reference;
  if (!txRef) return res.status(400).json({ detail: 'tx_ref missing.' });

  let verifyResp;
  try {
    verifyResp = await chapaService.verifyTransaction(txRef);
  } catch (err) {
    return res.status(502).json({ detail: 'Verification failed.' });
  }

  const chapaStatus = (verifyResp?.data?.status || '').toLowerCase();

  const payment = await prisma.payment.findFirst({
    where:   { gatewayReference: txRef, method: 'chapa' },
    include: { contribution: { include: { membership: { include: { user: true } }, equb: true } } },
  });
  if (!payment) return res.json({ detail: 'OK' });

  if (chapaStatus === 'success') {
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'completed', notes: `${payment.notes} | Chapa webhook: success` } });
    await autoVerifyContribution(prisma, payment.id, payment.contribution, 'Auto-verified via Chapa payment gateway');
  } else {
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed', notes: `${payment.notes} | Chapa: ${chapaStatus}` } });
  }

  res.json({ detail: 'OK' });
});

// GET /chapa/banks/
router.get('/chapa/banks/', requireAuth, async (req, res) => {
  try {
    const data = await chapaService.listBanks();
    res.json(data);
  } catch (err) {
    res.status(502).json({ detail: err.message });
  }
});

// POST /chapa/payout/
router.post('/chapa/payout/', requireAuth, async (req, res) => {
  if (!['admin', 'treasurer'].includes(req.user.role)) return res.status(403).json({ detail: 'Forbidden.' });

  const { payout_id, account_number, bank_code } = req.body;
  if (!payout_id || !account_number || !bank_code) {
    return res.status(400).json({ detail: 'payout_id, account_number and bank_code are required.' });
  }

  const payout = await prisma.payout.findUnique({
    where:   { id: Number(payout_id) },
    include: { recipient: true, equb: true },
  });
  if (!payout) return res.status(404).json({ detail: 'Payout not found.' });
  if (payout.status !== 'processed') return res.status(400).json({ detail: 'Only processed payouts can be disbursed.' });

  const reference = `ERCMS-P-${uuidv4().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
  const recipient = payout.recipient;

  try {
    const transferResp = await chapaService.initiateTransfer({
      amount:        payout.amount,
      accountName:   `${recipient.firstName} ${recipient.lastName}`.trim() || recipient.username,
      accountNumber: account_number,
      bankCode:      bank_code,
      reference,
      description:   `Equb payout — ${payout.equb?.name}`,
    });

    await prisma.payout.update({ where: { id: payout.id }, data: { gatewayReference: reference } });
    await writeAuditLog({ actor: req.user, action: 'chapa_transfer_initiated', modelName: 'Payout', objectId: payout.id, details: { reference } });
    res.json({ detail: 'Transfer initiated.', reference, chapa_response: transferResp });
  } catch (err) {
    res.status(502).json({ detail: `Transfer failed: ${err.message}` });
  }
});

// ════════════════════════════════════════════════════════════════════════════
// M-PESA — STK PUSH
// ════════════════════════════════════════════════════════════════════════════

// POST /mpesa/stk-push/
router.post('/mpesa/stk-push/', requireAuth, async (req, res) => {
  const { contribution_id, phone_number } = req.body;
  if (!contribution_id || !phone_number) return res.status(400).json({ detail: 'contribution_id and phone_number are required.' });

  const contrib = await prisma.contribution.findUnique({
    where:   { id: Number(contribution_id) },
    include: { membership: { include: { user: true } }, equb: true },
  });
  if (!contrib) return res.status(404).json({ detail: 'Contribution not found.' });

  const user = req.user;
  if (!['admin', 'treasurer'].includes(user.role) && contrib.membership.userId !== user.id) {
    return res.status(403).json({ detail: 'Forbidden.' });
  }
  if (contrib.status === 'verified') return res.status(400).json({ detail: 'Already verified.' });

  const callbackUrl = `${backendBase()}/api/payments/mpesa/callback/`;
  const placeholder = `PENDING-${uuidv4().slice(0, 8)}`;

  const payment = await prisma.payment.create({
    data: {
      contributionId:  contrib.id,
      amount:          contrib.amount,
      method:          'mpesa',
      status:          'pending',
      gatewayReference: placeholder,
      paymentReference: generatePaymentRef(),
      recordedById:    user.id,
      notes:           `M-Pesa STK Push initiated by ${user.username} to ${phone_number}`,
    },
  });

  try {
    const mpesaResp = await mpesaService.stkPush({
      phoneNumber:      phone_number,
      amount:           Math.round(parseFloat(contrib.amount)),
      accountReference: contrib.transactionReference,
      transactionDesc:  `Equb-${contrib.periodLabel}`.slice(0, 13),
      callbackUrl,
    });

    const checkoutRequestId = mpesaResp?.CheckoutRequestID || placeholder;
    await prisma.payment.update({ where: { id: payment.id }, data: { gatewayReference: checkoutRequestId } });
    res.json({ detail: 'STK push sent. Ask the user to check their phone.', checkout_request_id: checkoutRequestId, payment_id: payment.id });
  } catch (err) {
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed', notes: `Error: ${err.message}` } });
    res.status(502).json({ detail: `M-Pesa error: ${err.message}` });
  }
});

// POST /mpesa/callback/ (public — no auth)
router.post('/mpesa/callback/', async (req, res) => {
  const body = req.body || {};
  let callback;
  try { callback = body.Body.stkCallback; } catch { return res.json({ ResultCode: 0, ResultDesc: 'Accepted' }); }

  const resultCode         = callback?.ResultCode;
  const checkoutRequestId  = callback?.CheckoutRequestID || '';

  const payment = await prisma.payment.findFirst({
    where:   { gatewayReference: checkoutRequestId, method: 'mpesa' },
    include: { contribution: { include: { membership: { include: { user: true } }, equb: true } } },
  });
  if (!payment) return res.json({ ResultCode: 0, ResultDesc: 'Accepted' });

  if (resultCode === 0) {
    let mpesaReceipt = '';
    try {
      const items = callback.CallbackMetadata?.Item || [];
      const item  = items.find(i => i.Name === 'MpesaReceiptNumber');
      mpesaReceipt = String(item?.Value || '');
    } catch {}

    await prisma.payment.update({
      where: { id: payment.id },
      data: {
        status:           'completed',
        gatewayReference: mpesaReceipt || checkoutRequestId,
        notes:            `${payment.notes} | M-Pesa success, receipt: ${mpesaReceipt}`,
      },
    });

    await autoVerifyContribution(prisma, payment.id, payment.contribution, `Auto-verified via M-Pesa. Receipt: ${mpesaReceipt}`);
  } else {
    const desc = callback?.ResultDesc || 'Failed';
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed', notes: `${payment.notes} | M-Pesa failed: ${desc}` } });
  }

  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
});

module.exports = router;
