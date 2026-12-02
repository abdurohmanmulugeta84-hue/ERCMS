/**
 * Configured Axios instance for the ERCMS API.
 * v3 — Token Authentication (DRF TokenAuthentication)
 *
 * Token stored in localStorage, sent as: Authorization: Token <key>
 * Works cross-origin (Vercel ↔ Render) — no cookies, no CSRF.
 */
import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

// Fail loudly in development if the env var is missing in production context
if (import.meta.env.PROD && !import.meta.env.VITE_API_BASE_URL) {
  console.error('ERCMS: VITE_API_BASE_URL is not set! API calls will fail.');
}

const apiClient = axios.create({
  baseURL: BASE_URL,
  withCredentials: false,          // token auth — no cookies needed
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

// ── Token helpers ──────────────────────────────────────────────────────────

export function getStoredToken() {
  try {
    return localStorage.getItem('ercms_auth_token') || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      localStorage.setItem('ercms_auth_token', token);
    } else {
      localStorage.removeItem('ercms_auth_token');
    }
  } catch {
    // localStorage blocked (private mode edge case) — ignore
  }
}

// ── Request interceptor — attach token on every request ───────────────────

apiClient.interceptors.request.use(config => {
  const token = getStoredToken();
  if (token) {
    config.headers['Authorization'] = `Token ${token}`;
  }
  return config;
});

// ── Response interceptor — clear stale token on 401 ──────────────────────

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

// build: 2026-12-02-v4-force-hash-change
