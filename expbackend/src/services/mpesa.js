/**
 * M-Pesa (Safaricom Daraja) STK Push service.
 * Mirrors backend/payments/mpesa_service.py exactly.
 */
const axios  = require('axios');
const crypto = require('crypto');

const SANDBOX_BASE = 'https://sandbox.safaricom.co.ke';
const PROD_BASE    = 'https://api.safaricom.co.ke';

function baseUrl() {
  return process.env.MPESA_ENVIRONMENT === 'production' ? PROD_BASE : SANDBOX_BASE;
}

async function getAccessToken() {
  const key    = process.env.MPESA_CONSUMER_KEY    || '';
  const secret = process.env.MPESA_CONSUMER_SECRET || '';
  if (!key || !secret) throw new Error('MPESA_CONSUMER_KEY and MPESA_CONSUMER_SECRET must be set.');

  const credentials = Buffer.from(`${key}:${secret}`).toString('base64');
  const res = await axios.get(`${baseUrl()}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${credentials}` },
    timeout: 30000,
  });
  return res.data.access_token;
}

function stkPassword(shortcode, passkey, timestamp) {
  return Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');
}

function normalisePhone(phone) {
  phone = String(phone).trim();
  if (phone.startsWith('0'))  return '254' + phone.slice(1);
  if (phone.startsWith('+'))  return phone.slice(1);
  return phone;
}

async function stkPush({ phoneNumber, amount, accountReference, transactionDesc, callbackUrl }) {
  const shortcode = process.env.MPESA_SHORTCODE || '174379';
  const passkey   = process.env.MPESA_PASSKEY   || '';
  const timestamp = new Date().toISOString().replace(/[-T:.Z]/g, '').slice(0, 14);
  const password  = stkPassword(shortcode, passkey, timestamp);
  const token     = await getAccessToken();

  const res = await axios.post(
    `${baseUrl()}/mpesa/stkpush/v1/processrequest`,
    {
      BusinessShortCode: shortcode,
      Password:         password,
      Timestamp:        timestamp,
      TransactionType:  'CustomerPayBillOnline',
      Amount:           Math.round(amount),
      PartyA:           normalisePhone(phoneNumber),
      PartyB:           shortcode,
      PhoneNumber:      normalisePhone(phoneNumber),
      CallBackURL:      callbackUrl,
      AccountReference: String(accountReference).slice(0, 12),
      TransactionDesc:  String(transactionDesc).slice(0, 13),
    },
    { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, timeout: 30000 }
  );
  return res.data;
}

module.exports = { stkPush };
