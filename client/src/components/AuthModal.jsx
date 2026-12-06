/**
 * @file AuthModal.jsx
 * @description Authentication modal dialog for signing in, Google OAuth, and registering with Mailjet 6-digit email OTP verification.
 */

import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import logoImg from '../assets/logo.jpg';
import { ArrowRight, ShieldCheck, Mail, ArrowLeft, RefreshCw, CheckCircle2 } from 'lucide-react';

const OTP_LENGTH = 6;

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
  const {
    login,
    register,
    sendOtp,
    verifyOtp,
    resendOtp,
    loginWithGoogle,
    oauthError,
    clearOauthError
  } = useAuth();

  const [isRegister, setIsRegister] = useState(false);
  const [registrationStep, setRegistrationStep] = useState('form'); // 'form' | 'otp'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [otpDigits, setOtpDigits] = useState(Array(OTP_LENGTH).fill(''));
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const otpRefs = useRef([]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  if (!isOpen) return null;

  const activeError = error || oauthError;
  const otpValue = otpDigits.join('');
  const isOtpComplete = otpValue.length === OTP_LENGTH && /^\d{6}$/.test(otpValue);

  const resetMessages = () => {
    setError(null);
    setSuccessMsg(null);
    clearOauthError?.();
  };

  const switchMode = (registerMode) => {
    setIsRegister(registerMode);
    setRegistrationStep('form');
    setOtpDigits(Array(OTP_LENGTH).fill(''));
    setResendCooldown(0);
    resetMessages();
  };

  const focusOtpInput = (idx) => {
    requestAnimationFrame(() => {
      otpRefs.current[idx]?.focus();
    });
  };

  const handleSubmitForm = async (e) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);

    try {
      if (!isRegister) {
        await login(email.trim(), password);
        return;
      }

      if (!name.trim()) throw new Error('Please enter your full name.');
      if (password.length < 6) throw new Error('Password must be at least 6 characters long.');

      const res = await sendOtp(email.trim(), name.trim());
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      setRegistrationStep('otp');
      setResendCooldown(res.cooldownSeconds || 60);
      setSuccessMsg(`A 6-digit verification code has been sent to ${res.email || email.trim()}.`);
      focusOtpInput(0);
    } catch (err) {
      if (err.data?.retryAfterSeconds) {
        setResendCooldown(err.data.retryAfterSeconds);
      }
      setError(err.message || 'Authentication failed. Please verify your details.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtpSubmit = async (e) => {
    e.preventDefault();
    if (!isOtpComplete) {
      setError('Please enter the complete 6-digit verification code.');
      return;
    }

    resetMessages();
    setSubmitting(true);

    try {
      const verifyRes = await verifyOtp(email.trim(), otpValue);
      setSuccessMsg('Email verified! Completing your account setup...');
      await register(name.trim(), email.trim(), password, verifyRes.verificationToken);
    } catch (err) {
      setError(err.message || 'Verification failed. Please check the code and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || resending || submitting) return;
    resetMessages();
    setResending(true);

    try {
      const res = await resendOtp(email.trim(), name.trim());
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      setResendCooldown(res.cooldownSeconds || 60);
      setSuccessMsg(`A new 6-digit verification code was sent to ${res.email || email.trim()}.`);
      focusOtpInput(0);
    } catch (err) {
      if (err.data?.retryAfterSeconds) {
        setResendCooldown(err.data.retryAfterSeconds);
      }
      setError(err.message || 'Could not resend verification code.');
    } finally {
      setResending(false);
    }
  };

  const handleChangeEmail = () => {
    setRegistrationStep('form');
    setOtpDigits(Array(OTP_LENGTH).fill(''));
    resetMessages();
  };

  const handleOtpChange = (index, rawVal) => {
    const digitsOnly = rawVal.replace(/\D/g, '');
    if (!digitsOnly) {
      const next = [...otpDigits];
      next[index] = '';
      setOtpDigits(next);
      return;
    }

    // Handle multi-digit input (e.g., mobile autofill)
    if (digitsOnly.length > 1) {
      const chars = digitsOnly.slice(0, OTP_LENGTH).split('');
      const next = Array(OTP_LENGTH).fill('');
      chars.forEach((c, i) => {
        next[i] = c;
      });
      setOtpDigits(next);
      focusOtpInput(Math.min(chars.length, OTP_LENGTH - 1));
      return;
    }

    const next = [...otpDigits];
    next[index] = digitsOnly;
    setOtpDigits(next);
    if (index < OTP_LENGTH - 1) {
      focusOtpInput(index + 1);
    }
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace') {
      if (otpDigits[index]) {
        const next = [...otpDigits];
        next[index] = '';
        setOtpDigits(next);
      } else if (index > 0) {
        const next = [...otpDigits];
        next[index - 1] = '';
        setOtpDigits(next);
        focusOtpInput(index - 1);
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      focusOtpInput(index - 1);
      e.preventDefault();
    } else if (e.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
      focusOtpInput(index + 1);
      e.preventDefault();
    }
  };

  const handleOtpPaste = (e) => {
    e.preventDefault();
    const pasted = e.clipboardData?.getData('text') || '';
    const digits = pasted.replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (!digits) return;

    const next = Array(OTP_LENGTH).fill('');
    for (let i = 0; i < digits.length; i += 1) {
      next[i] = digits[i];
    }
    setOtpDigits(next);
    focusOtpInput(Math.min(digits.length, OTP_LENGTH - 1));
  };

  const handleGoogleSignIn = async () => {
    resetMessages();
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

  const isBusy = submitting || resending || googleLoading;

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
            onClick={() => switchMode(false)}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`auth-tab-btn ${isRegister ? 'active' : ''}`}
            onClick={() => switchMode(true)}
          >
            Create Account
          </button>
        </div>

        {activeError && (
          <div className="auth-error-alert" role="alert">
            {activeError}
          </div>
        )}

        {successMsg && (
          <div className="auth-success-alert" role="status">
            <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
            <span>{successMsg}</span>
          </div>
        )}

        {isRegister && registrationStep === 'otp' ? (
          <form onSubmit={handleVerifyOtpSubmit} className="otp-verification-panel">
            <div className="otp-info-header">
              <div className="otp-mail-badge">
                <Mail size={18} />
              </div>
              <div>
                <h3 className="otp-heading">Verify your email</h3>
                <p className="otp-subtext">
                  Enter the 6-digit code sent to <strong>{email.trim()}</strong>
                </p>
              </div>
            </div>

            <div className="otp-inputs-grid" onPaste={handleOtpPaste}>
              {otpDigits.map((digit, index) => (
                <input
                  key={index}
                  ref={(el) => {
                    otpRefs.current[index] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete={index === 0 ? 'one-time-code' : 'off'}
                  maxLength={1}
                  value={digit}
                  disabled={isBusy}
                  onChange={(e) => handleOtpChange(index, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(index, e)}
                  className={`otp-digit-input ${digit ? 'filled' : ''}`}
                  aria-label={`Digit ${index + 1} of 6`}
                />
              ))}
            </div>

            <button
              type="submit"
              disabled={isBusy || !isOtpComplete}
              className="btn-gold"
              style={{ width: '100%' }}
            >
              {submitting ? 'Verifying & Creating Account...' : (
                <>
                  Verify OTP & Create Account
                  <ArrowRight size={18} />
                </>
              )}
            </button>

            <div className="otp-actions-row">
              <button
                type="button"
                onClick={handleChangeEmail}
                disabled={isBusy}
                className="otp-link-btn"
              >
                <ArrowLeft size={13} />
                <span>Change email</span>
              </button>

              {resendCooldown > 0 ? (
                <span className="otp-cooldown-text">
                  Resend code in {resendCooldown}s
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={isBusy}
                  className="otp-link-btn primary"
                >
                  <RefreshCw size={13} className={resending ? 'spin-icon' : ''} />
                  <span>{resending ? 'Sending...' : 'Resend OTP'}</span>
                </button>
              )}
            </div>
          </form>
        ) : (
          <>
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

            <form onSubmit={handleSubmitForm}>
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
                {submitting
                  ? isRegister
                    ? 'Sending Verification Code...'
                    : 'Authenticating...'
                  : (
                    <>
                      {isRegister ? 'Send Verification Code' : 'Sign In to caseGuide'}
                      <ArrowRight size={18} />
                    </>
                  )}
              </button>
            </form>

            {!isRegister && (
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
            )}
          </>
        )}
      </div>
    </div>
  );
}
