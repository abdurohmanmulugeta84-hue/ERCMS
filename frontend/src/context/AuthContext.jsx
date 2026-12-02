/**
 * AuthContext — global authentication state.
 * v3 — Token Authentication (DRF TokenAuthentication)
 *
 * Login returns { token, id, username, role, ... }
 * Token stored in localStorage → sent as Authorization: Token <key>
 */
import React, { createContext, useState, useEffect, useCallback } from 'react';
import { login as apiLogin, logout as apiLogout, getMe } from '../api/authApi';
import { setStoredToken, getStoredToken } from '../api/axios';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser]       = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  // On mount — restore session from localStorage token
  useEffect(() => {
    const token = getStoredToken();
    if (token) {
      getMe()
        .then(userData => {
          if (userData) {
            setUser(userData);
          } else {
            setStoredToken(null);
          }
        })
        .catch(() => {
          setStoredToken(null);
          setUser(null);
        })
        .finally(() => setIsLoading(false));
    } else {
      setIsLoading(false);
    }
  }, []);

  const login = useCallback(async (username, password) => {
    const data = await apiLogin(username, password);
    // Backend returns { token, id, username, role, email, ... }
    if (data?.token) {
      setStoredToken(data.token);
    }
    // Strip token from user object before storing in state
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
