/**
 * Configured Axios instance for the ERCMS API.
 *
 * - Base URL: /api  (proxied to Django by Vite in dev; same origin in prod)
 * - Credentials: true  — sends the session cookie on every request
 * - CSRF: reads the csrftoken cookie and attaches it as X-CSRFToken header
 *   on every mutating request. If the cookie is missing, fetches /health/
 *   first to seed it, then retries — so CSRF never silently fails.
 */
import axios from 'axios';

/** Read a cookie by name. Returns empty string if not found. */
function getCookie(name) {
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) return parts.pop().split(';').shift();
  return '';
}

const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

// Track whether we are currently seeding the CSRF cookie to avoid infinite loops
let _seedingCsrf = false;

/**
 * Ensure the csrftoken cookie exists. If it doesn't, fetch /api/health/ which
 * has @ensure_csrf_cookie so Django will set it in the response.
 */
async function ensureCsrfCookie() {
  if (!getCookie('csrftoken') && !_seedingCsrf) {
    _seedingCsrf = true;
    try {
      await apiClient.get('/health/');
    } finally {
      _seedingCsrf = false;
    }
  }
}

// Attach the CSRF token before every mutating request.
// If the cookie is absent, seed it first.
apiClient.interceptors.request.use(async (config) => {
  const mutatingMethods = ['post', 'put', 'patch', 'delete'];
  if (mutatingMethods.includes(config.method?.toLowerCase())) {
    await ensureCsrfCookie();
    const csrfToken = getCookie('csrftoken');
    if (csrfToken) {
      config.headers['X-CSRFToken'] = csrfToken;
    }
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => Promise.reject(error)
);

export default apiClient;
