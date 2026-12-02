/**
 * Configured Axios instance for the ERCMS API.
 *
 * Authentication strategy:
 *   - Token auth (DRF TokenAuthentication) for cross-origin production.
 *   - Token is stored in localStorage, sent as "Authorization: Token <key>".
 *   - No cookies, no CSRF issues across Vercel ↔ Render.
 *   - Session auth still works in development (same-origin proxy).
 */
import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

const apiClient = axios.create({
  baseURL: BASE_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

// ── Token helpers ─────────────────────────────────────────────────────────

export function getStoredToken() {
  return localStorage.getItem('ercms_auth_token') || '';
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem('ercms_auth_token', token);
  } else {
    localStorage.removeItem('ercms_auth_token');
  }
}

// ── Request interceptor — attach token if present ────────────────────────

apiClient.interceptors.request.use(config => {
  const token = getStoredToken();
  if (token) {
    config.headers['Authorization'] = `Token ${token}`;
  }
  return config;
});

// ── Response interceptor — clear token on 401 ────────────────────────────

apiClient.interceptors.response.use(
  response => response,
  error => {
    if (error.response?.status === 401) {
      setStoredToken(null);
    }
    return Promise.reject(error);
  }
);

export default apiClient;
