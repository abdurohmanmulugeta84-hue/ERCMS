/**
 * Configured Axios instance for the ERCMS API.
 *
 * Cross-origin problem:
 *   In production the frontend (Vercel) and backend (Render) are on different
 *   domains. Even with SameSite=None cookies, the browser does NOT expose
 *   cross-origin cookies to JavaScript (document.cookie is always empty for
 *   them). So we cannot read csrftoken from document.cookie.
 *
 * Solution:
 *   The /api/health/ endpoint returns the CSRF token in the JSON body:
 *     { csrfToken: "abc123" }
 *   We fetch this once, cache it in memory, and attach it as X-CSRFToken
 *   on every mutating request. The session cookie is still sent automatically
 *   by the browser because withCredentials=true + SameSite=None + Secure.
 */
import axios from 'axios';

const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

// In-memory CSRF token cache
let _csrfToken = '';
let _fetchingCsrf = false;
let _csrfPromise = null;

/**
 * Fetch and cache the CSRF token from /health/.
 * Only one fetch is in-flight at a time.
 */
async function fetchCsrfToken() {
  if (_csrfToken) return _csrfToken;

  if (_fetchingCsrf && _csrfPromise) return _csrfPromise;

  _fetchingCsrf = true;
  _csrfPromise = axios
    .get((import.meta.env.VITE_API_BASE_URL || '/api') + '/health/', {
      withCredentials: true,
    })
    .then(res => {
      _csrfToken = res.data?.csrfToken || '';
      return _csrfToken;
    })
    .catch(() => {
      _csrfToken = '';
      return '';
    })
    .finally(() => {
      _fetchingCsrf = false;
    });

  return _csrfPromise;
}

/** Call this after login/logout so the token is refreshed. */
export function clearCsrfCache() {
  _csrfToken = '';
}

// Attach the CSRF token before every mutating request.
apiClient.interceptors.request.use(async (config) => {
  const mutatingMethods = ['post', 'put', 'patch', 'delete'];
  if (mutatingMethods.includes(config.method?.toLowerCase())) {
    const token = await fetchCsrfToken();
    if (token) {
      config.headers['X-CSRFToken'] = token;
    }
  }
  return config;
});

// If we get a 403 with CSRF error, clear the cache and let the caller retry
apiClient.interceptors.response.use(
  response => response,
  error => {
    if (error.response?.status === 403) {
      const detail = error.response?.data?.detail || '';
      if (detail.toLowerCase().includes('csrf')) {
        clearCsrfCache(); // force re-fetch on next request
      }
    }
    return Promise.reject(error);
  }
);

export default apiClient;
