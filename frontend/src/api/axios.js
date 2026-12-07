/**
 * Configured Axios instance for the ERCMS API.
 * v4 — Token Authentication (DRF TokenAuthentication)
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
  timeout: 30000,                  // 30s — handles Render free tier cold starts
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

// Endpoints that must NOT receive an Authorization header.
// Sending a stale/invalid token to these would cause 401 even though
// they are declared AllowAny — DRF raises 401 on a malformed/expired
// token header before it even checks the view's permission_classes.
const NO_AUTH_ENDPOINTS = [
  '/auth/login/',
  '/auth/register/',
  '/auth/forgot-password/',
  '/auth/verify-otp/',
  '/auth/reset-password/',
  '/health/',
];

// ── Request interceptor — attach token on protected requests only ──────────

apiClient.interceptors.request.use(config => {
  const token = getStoredToken();
  const url = config.url || '';
  const isPublicEndpoint = NO_AUTH_ENDPOINTS.some(ep => url.includes(ep));
  if (token && !isPublicEndpoint) {
    config.headers['Authorization'] = `Token ${token}`;
  }
  return config;
});

// ── Response interceptor ───────────────────────────────────────────────────
// Only clear the token on 401. Never auto-redirect here — that is the
// AuthContext's job. Auto-redirecting from an interceptor causes race
// conditions during the mount-time session restore (refresh logout bug).

apiClient.interceptors.response.use(
  response => response,
  error => {
    if (error.response?.status === 401) {
      const url = error.config?.url || '';
      const isPublicEndpoint = NO_AUTH_ENDPOINTS.some(ep => url.includes(ep));
      // Only wipe the token for protected endpoints — a 401 on /auth/login/
      // means wrong credentials, not a stale token.
      if (!isPublicEndpoint) {
        setStoredToken(null);
      }
    }
    return Promise.reject(error);
  }
);

export default apiClient;
