import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiClient, setAuthToken, setUnauthorizedHandler } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // Keep JWT token strictly in React memory (never persisted to localStorage or sessionStorage).
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [sessionMessage, setSessionMessage] = useState(null);

  const clearSession = useCallback((message = null) => {
    setAuthToken(null);
    setToken(null);
    setUser(null);
    setSessionMessage(message);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler((msg) => {
      clearSession(msg);
    });
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  const login = useCallback(async ({ email, password }) => {
    const { data } = await apiClient.post('/auth/login', { email, password });
    setAuthToken(data.token);
    setToken(data.token);
    setUser(data.user);
    setSessionMessage(null);
    return data.user;
  }, []);

  const register = useCallback(async ({ name, email, password }) => {
    const { data } = await apiClient.post('/auth/register', { name, email, password });
    setAuthToken(data.token);
    setToken(data.token);
    setUser(data.user);
    setSessionMessage(null);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      if (token) {
        await apiClient.post('/auth/logout');
      }
    } catch {
      // Clear local session regardless of server logout response
    } finally {
      clearSession(null);
    }
  }, [token, clearSession]);

  const refreshUser = useCallback(async () => {
    if (!token) return null;
    const { data } = await apiClient.get('/auth/me');
    setUser(data.user);
    return data.user;
  }, [token]);

  const value = useMemo(
    () => ({
      user,
      token,
      isAuthenticated: Boolean(token && user),
      sessionMessage,
      clearSessionMessage: () => setSessionMessage(null),
      login,
      register,
      logout,
      refreshUser,
    }),
    [user, token, sessionMessage, login, register, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
