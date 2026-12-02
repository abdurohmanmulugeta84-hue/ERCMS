/**
 * AuthContext — global authentication state.
 *
 * Uses DRF Token Authentication for cross-origin production deployment.
 * Token is stored in localStorage and sent as Authorization: Token <key>.
 */
import React, { createContext, useState, useEffect, useCallback } from 'react';
import { login as apiLogin, logout as apiLogout, getMe } from '../api/authApi';
import { setStoredToken, getStoredToken } from '../api/axios';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser]       = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  // On mount — if a token exists in localStorage, verify it with /me
  useEffect(() => {
    const token = getStoredToken();
    if (token) {
      getMe()
        .then(userData => setUser(userData))
        .catch(() => {
          setStoredToken(null); // token is invalid or expired — clear it
          setUser(null);
        })
        .finally(() => setIsLoading(false));
    } else {
      setIsLoading(false);
    }
  }, []);

  const login = useCallback(async (username, password) => {
    const userData = await apiLogin(username, password);
    // Login response includes { token, ...userFields }
    if (userData.token) {
      setStoredToken(userData.token);
    }
    setUser(userData);
    return userData;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiLogout();
    } finally {
      setStoredToken(null);
      setUser(null);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const userData = await getMe();
    setUser(userData);
    return userData;
  }, []);

  return (
    <AuthContext.Provider value={{ user, isLoading, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}
