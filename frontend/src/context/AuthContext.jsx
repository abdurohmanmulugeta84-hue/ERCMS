/**
 * AuthContext — global authentication state.
 * v4 — Token Authentication (DRF TokenAuthentication)
 *
 * Login returns { token, id, username, role, ... }
 * Token stored in localStorage → sent as Authorization: Token <key>
 *
 * Refresh-safe design:
 *   - On mount, tries to restore the session by calling /auth/me/ with
 *     the stored token.
 *   - If /auth/me/ returns 401/403 → token is invalid → clear and redirect.
 *   - If /auth/me/ fails due to network error or 5xx (Render cold start) →
 *     keep the token, keep isLoading=true temporarily, then retry once.
 *     This prevents a cold-start from logging the user out.
 */
import React, { createContext, useState, useEffect, useCallback, useRef } from 'react';
import { login as apiLogin, logout as apiLogout, getMe } from '../api/authApi';
import { setStoredToken, getStoredToken } from '../api/axios';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser]           = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const retried = useRef(false);

  const restoreSession = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setIsLoading(false);
      return;
    }

    try {
      const userData = await getMe();
      if (userData) {
        // Valid token — restore user
        setUser(userData);
        setIsLoading(false);
      } else {
        // getMe() returns null only on 401/403 — token genuinely invalid
        setStoredToken(null);
        setUser(null);
        setIsLoading(false);
      }
    } catch (err) {
      const status = err?.response?.status;

      if (status === 401 || status === 403) {
        // Definitive rejection — token is bad, clear it
        setStoredToken(null);
        setUser(null);
        setIsLoading(false);
        return;
      }

      // Network error / timeout / 5xx (Render free tier cold start takes ~30s)
      // Retry once after 5 seconds before giving up
      if (!retried.current) {
        retried.current = true;
        setTimeout(async () => {
          try {
            const userData = await getMe();
            if (userData) {
              setUser(userData);
            } else {
              setStoredToken(null);
              setUser(null);
            }
          } catch {
            // Second attempt also failed — give up but keep token for next page load
            setUser(null);
          } finally {
            setIsLoading(false);
          }
        }, 5000);
      } else {
        // Already retried — give up
        setUser(null);
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  const login = useCallback(async (username, password) => {
    const data = await apiLogin(username, password);
    if (data?.token) {
      setStoredToken(data.token);
    }
    const { token: _t, ...userData } = data;
    setUser(userData);
    return userData;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiLogout();
    } catch {
      // ignore logout errors
    } finally {
      setStoredToken(null);
      setUser(null);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const userData = await getMe();
    if (userData) setUser(userData);
    return userData;
  }, []);

  return (
    <AuthContext.Provider value={{ user, isLoading, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}
