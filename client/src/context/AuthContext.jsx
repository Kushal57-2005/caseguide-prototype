/**
 * @file AuthContext.jsx
 * @description Authentication context provider handling login, register, logout, and token persistence.
 * @inputs User credentials, JWT stored in localStorage.
 * @outputs AuthContext containing user object, session state, and auth dispatch functions.
 */

import React, { createContext, useContext, useState, useEffect } from 'react';
import { api } from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('caseguide_token') || null);
  const [loading, setLoading] = useState(true);
  const [oauthError, setOauthError] = useState(null);

  // Load existing session or OAuth callback result on initial mount
  useEffect(() => {
    async function loadSession() {
      let storedToken = localStorage.getItem('caseguide_token');

      if (typeof window !== 'undefined') {
        const hashParams = new URLSearchParams(
          window.location.hash.startsWith('#') ? window.location.hash.slice(1) : ''
        );
        const searchParams = new URLSearchParams(window.location.search);

        const callbackToken = hashParams.get('token') || searchParams.get('token');
        const callbackError = hashParams.get('auth_error') || searchParams.get('auth_error');

        if (callbackError) {
          setOauthError(callbackError);
          window.history.replaceState(null, '', window.location.pathname);
        } else if (callbackToken) {
          localStorage.setItem('caseguide_token', callbackToken);
          storedToken = callbackToken;
          setToken(callbackToken);
          window.history.replaceState(null, '', window.location.pathname);
        }
      }

      if (!storedToken) {
        setLoading(false);
        return;
      }

      try {
        const res = await api.auth.getMe();
        if (res.success && res.user) {
          setUser(res.user);
          setToken(storedToken);
        } else {
          logout();
        }
      } catch (err) {
        console.warn('Session verification failed, clearing auth:', err.message);
        logout();
      } finally {
        setLoading(false);
      }
    }

    loadSession();
  }, []);

  const login = async (email, password) => {
    setOauthError(null);
    const res = await api.auth.login({ email, password });
    if (res.success && res.token) {
      localStorage.setItem('caseguide_token', res.token);
      setToken(res.token);
      setUser(res.user);
      return res.user;
    }
  };

  const register = async (name, email, password, verificationToken = null) => {
    setOauthError(null);
    const payload = { name, email, password };
    if (verificationToken) {
      payload.verificationToken = verificationToken;
    }
    const res = await api.auth.register(payload);
    if (res.success && res.token) {
      localStorage.setItem('caseguide_token', res.token);
      setToken(res.token);
      setUser(res.user);
      return res.user;
    }
  };

  const sendOtp = async (email, name = '') => {
    setOauthError(null);
    return api.auth.sendOtp({ email, name });
  };

  const verifyOtp = async (email, otp) => {
    setOauthError(null);
    return api.auth.verifyOtp({ email, otp });
  };

  const resendOtp = async (email, name = '') => {
    setOauthError(null);
    return api.auth.resendOtp({ email, name });
  };

  const loginWithGoogle = async () => {
    setOauthError(null);
    const status = await api.auth.googleStatus();
    if (!status.enabled) {
      throw new Error(
        'Google OAuth is not configured on the server yet. Please set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.'
      );
    }
    window.location.assign(api.auth.getGoogleAuthUrl());
  };

  const logout = () => {
    localStorage.removeItem('caseguide_token');
    setToken(null);
    setUser(null);
  };

  const clearOauthError = () => setOauthError(null);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        oauthError,
        clearOauthError,
        login,
        register,
        sendOtp,
        verifyOtp,
        resendOtp,
        loginWithGoogle,
        logout,
        isAuthenticated: !!user
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
