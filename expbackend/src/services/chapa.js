/**
 * Chapa payment gateway service.
 * Mirrors backend/payments/chapa_service.py exactly.
 */
const axios = require('axios');
const crypto = require('crypto');

const CHAPA_BASE = 'https://api.chapa.co/v1';

function headers() {
  return {
    Authorization: `Bearer ${process.env.CHAPA_SECRET_KEY}`,
    'Content-Type': 'application/json',
  };
}

async function initiatePayment({ amount, currency = 'ETB', email, firstName, lastName, txRef, returnUrl, callbackUrl, description = 'Equb Contribution' }) {
  const res = await axios.post(`${CHAPA_BASE}/transaction/initialize`, {
    amount: String(amount),
    currency,
    email,
    first_name: firstName,
    last_name:  lastName,
    tx_ref:     txRef,
    callback_url: callbackUrl,
    return_url:   returnUrl,
    'customization[title]':       'ERCMS Payment',
    'customization[description]': description,
  }, { headers: headers(), timeout: 30000 });
  return res.data;
}

async function verifyTransaction(txRef) {
  const res = await axios.get(`${CHAPA_BASE}/transaction/verify/${txRef}`, {
    headers: headers(), timeout: 30000,
  });
  return res.data;
}

function verifyWebhookSignature(payloadBytes, signatureHeader) {
  if (!signatureHeader) return false;
  const secret   = process.env.CHAPA_SECRET_KEY || '';
  const expected = crypto.createHmac('sha256', secret).update(payloadBytes).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader));
}

async function initiateTransfer({ amount, currency = 'ETB', accountName, accountNumber, bankCode, reference, description = 'Equb Payout' }) {
  const res = await axios.post(`${CHAPA_BASE}/transfers`, {
    amount: String(amount),
    currency,
    beneficiary_name: accountName,
    account_number:   accountNumber,
    bank_code:        bankCode,
    reference,
    description,
  }, { headers: headers(), timeout: 30000 });
  return res.data;
}

async function listBanks() {
  const res = await axios.get(`${CHAPA_BASE}/banks`, { headers: headers(), timeout: 30000 });
  return res.data;
}

module.exports = { initiatePayment, verifyTransaction, verifyWebhookSignature, initiateTransfer, listBanks };
