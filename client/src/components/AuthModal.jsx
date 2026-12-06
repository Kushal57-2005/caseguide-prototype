/**
 * @file AuthModal.jsx
 * @description Authentication modal dialog for signing in or registering with caseGuide.
 * @inputs Props { isOpen, onClose (optional if mandatory) } and useAuth context.
 * @outputs Renders interactive login and registration forms with validation.
 */

import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import logoImg from '../assets/logo.jpg';
import { ArrowRight, ShieldCheck } from 'lucide-react';

function GoogleLogoIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export default function AuthModal({ isOpen = true }) {
  const { login, register, loginWithGoogle, oauthError, clearOauthError } = useAuth();
  const [isRegister, setIsRegister] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  if (!isOpen) return null;

  const activeError = error || oauthError;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    clearOauthError?.();
    setSubmitting(true);

    try {
      if (isRegister) {
        if (!name.trim()) throw new Error('Please enter your full name');
        await register(name.trim(), email.trim(), password);
      } else {
        await login(email.trim(), password);
      }
    } catch (err) {
      setError(err.message || 'Authentication failed. Please verify your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    clearOauthError?.();
    setGoogleLoading(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      setError(err.message || 'Unable to start Google Sign-In.');
      setGoogleLoading(false);
    }
  };

  const handleQuickDemo = () => {
    setName('Demo Citizen');
    setEmail('citizen@caseguide.in');
    setPassword('demo123');
  };

  const isBusy = submitting || googleLoading;

  return (
    <div className="auth-overlay">
      <div className="auth-modal">
        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <div className="brand-logo" style={{ width: '56px', height: '56px', margin: '0 auto 12px auto' }}>
            <img src={logoImg} alt="caseGuide" className="brand-logo-img" />
          </div>
          <h2 style={{ fontSize: '1.6rem', color: 'var(--text-primary)', marginBottom: '4px' }}>
            case<span>Guide</span>
          </h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            AI Legal Information Assistant for Indian Citizens
          </p>
        </div>

        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab-btn ${!isRegister ? 'active' : ''}`}
            onClick={() => { setIsRegister(false); setError(null); clearOauthError?.(); }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`auth-tab-btn ${isRegister ? 'active' : ''}`}
            onClick={() => { setIsRegister(true); setError(null); clearOauthError?.(); }}
          >
            Create Account
          </button>
        </div>

        {activeError && (
          <div className="auth-error-alert">
            {activeError}
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={isBusy}
          className="btn-google"
        >
          <GoogleLogoIcon />
          <span>{googleLoading ? 'Connecting to Google...' : 'Continue with Google'}</span>
        </button>

        <div className="auth-divider">
          <span>or</span>
        </div>

        <form onSubmit={handleSubmit}>
          {isRegister && (
            <div className="form-group">
              <label className="form-label">Full Name</label>
              <div style={{ position: 'relative' }}>
                <input
                  type="text"
                  required
                  className="form-input"
                  placeholder="e.g. Adv. Priya Sharma"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="form-group">
            <label className="form-label">Email Address</label>
            <input
              type="email"
              required
              className="form-input"
              placeholder="e.g. citizen@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Password</label>
            <input
              type="password"
              required
              minLength={6}
              className="form-input"
              placeholder="At least 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <button
            type="submit"
            disabled={isBusy}
            className="btn-gold"
            style={{ width: '100%', marginTop: '8px' }}
          >
            {submitting ? 'Authenticating...' : (
              <>
                {isRegister ? 'Register & Continue' : 'Sign In to caseGuide'}
                <ArrowRight size={18} />
              </>
            )}
          </button>
        </form>

        <div style={{ marginTop: '20px', paddingTop: '16px', borderTop: '1px solid var(--border-subtle)', textAlign: 'center' }}>
          <button
            type="button"
            onClick={handleQuickDemo}
            disabled={isBusy}
            className="btn-secondary"
            style={{ width: '100%', justifyContent: 'center', fontSize: '0.8rem' }}
          >
            <ShieldCheck size={14} color="#f59e0b" /> Fill Quick Demo Credentials
          </button>
        </div>
      </div>
    </div>
  );
}
