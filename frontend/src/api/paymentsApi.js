/**
 * Payment gateway API functions — Chapa and M-Pesa.
 */
import apiClient from './axios';

// ── Chapa ──────────────────────────────────────────────────────────────────

/**
 * Initiate a Chapa payment for a contribution.
 * Returns { checkout_url, tx_ref, payment_id }
 * @param {number} contributionId
 */
export async function initiateChapa(contributionId) {
  const response = await apiClient.post('/payments/chapa/initiate/', {
    contribution_id: contributionId,
  });
  return response.data;
}

/**
 * Initiate a Chapa bank transfer for a payout (Treasurer action).
 * @param {object} data  { payout_id, account_number, bank_code }
 */
export async function initiateChapaTransfer(data) {
  const response = await apiClient.post('/payments/chapa/payout/', data);
  return response.data;
}

/**
 * List Ethiopian banks supported by Chapa (for the transfer form).
 */
export async function listChapaBanks() {
  const response = await apiClient.get('/payments/chapa/banks/');
  return response.data;
}

// ── M-Pesa ─────────────────────────────────────────────────────────────────

/**
 * Trigger an M-Pesa STK Push for a contribution.
 * Returns { checkout_request_id, payment_id, detail }
 * @param {number} contributionId
 * @param {string} phoneNumber  International format without +, e.g. 254712345678
 */
export async function initiateMpesa(contributionId, phoneNumber) {
  const response = await apiClient.post('/payments/mpesa/stk-push/', {
    contribution_id: contributionId,
    phone_number: phoneNumber,
  });
  return response.data;
}
