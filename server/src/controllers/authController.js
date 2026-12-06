/**
 * @file authController.js
 * @description Controller handling user registration, authentication, Google OAuth, token issuance, and profile fetching.
 * @inputs req.body with credentials, OAuth query params/tokens, or req.user from auth middleware.
 * @outputs JSON payload with JWT token, user object, OAuth redirects, or error feedback.
 */

import crypto from 'crypto';
import axios from 'axios';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User } from '../models/User.js';
import { EmailOtp } from '../models/EmailOtp.js';
import { config } from '../config/env.js';
import {
  issueAndSendOtp,
  verifyEmailOtp,
  assertEmailVerifiedForRegistration,
  normalizeAndValidateEmail,
  OtpError
} from '../services/otpService.js';
import { EmailServiceError } from '../services/emailService.js';

function formatUserResponse(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    avatar: user.avatar || null,
    authProvider: user.authProvider || 'local',
    isEmailVerified: user.isEmailVerified !== false,
    createdAt: user.createdAt
  };
}

export function isGoogleOAuthConfigured() {
  return Boolean(config.googleClientId && config.googleClientSecret);
}

function buildClientRedirect(params = {}) {
  const baseUrl = config.clientOrigin.replace(/\/+$/, '');
  const hash = new URLSearchParams(params).toString();
  return `${baseUrl}/#${hash}`;
}

/**
 * Finds an existing user by Google ID or email, or creates a new Google-backed user.
 * @param {object} profile
 * @returns {Promise<import('mongoose').Document>}
 */
export async function upsertGoogleUser({ googleId, email, name, avatar = null }) {
  const normalizedEmail = email.toLowerCase().trim();
  const displayName = (name || normalizedEmail.split('@')[0] || 'CaseGuide User').trim().slice(0, 100);

  let user = await User.findOne({
    $or: [{ googleId }, { email: normalizedEmail }]
  });

  if (user) {
    let changed = false;
    if (!user.googleId) {
      user.googleId = googleId;
      user.authProvider = user.passwordHash ? 'both' : 'google';
      changed = true;
    }
    if (avatar && user.avatar !== avatar) {
      user.avatar = avatar;
      changed = true;
    }
    if (!user.name && displayName) {
      user.name = displayName;
      changed = true;
    }
    if (user.isEmailVerified === false) {
      user.isEmailVerified = true;
      user.emailVerifiedAt = new Date();
      changed = true;
    }
    if (changed) {
      await user.save();
    }
    return user;
  }

  return User.create({
    name: displayName,
    email: normalizedEmail,
    googleId,
    authProvider: 'google',
    avatar: avatar || null,
    isEmailVerified: true,
    emailVerifiedAt: new Date()
  });
}

// Helper to sign JWT tokens (valid for 7 days)
export function generateToken(user) {
  return jwt.sign(
    {
      id: user._id.toString(),
      email: user.email,
      name: user.name
    },
    config.jwtSecret,
    { expiresIn: '7d' }
  );
}

/**
 * Register a new user (requires OTP-verified email when verification is enforced)
 * POST /api/auth/register
 */
export async function register(req, res, next) {
  try {
    const { name, email, password, verificationToken } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide full name, email, and password.'
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.'
      });
    }

    const normalizedEmail = normalizeAndValidateEmail(email);
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists.'
      });
    }

    if (config.requireEmailVerification) {
      await assertEmailVerifiedForRegistration(normalizedEmail, verificationToken);
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      authProvider: 'local',
      isEmailVerified: true,
      emailVerifiedAt: new Date()
    });

    // Invalidate consumed OTP records for this email
    await EmailOtp.updateMany(
      { email: normalizedEmail, invalidated: false },
      { $set: { invalidated: true } }
    );

    const token = generateToken(user);

    res.status(201).json({
      success: true,
      message: 'Account successfully registered.',
      token,
      user: formatUserResponse(user)
    });
  } catch (error) {
    if (error instanceof OtpError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
        ...error.extra
      });
    }
    next(error);
  }
}

/**
 * Log in an existing user
 * POST /api/auth/login
 */
export async function login(req, res, next) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide both email and password.'
      });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password credentials.'
      });
    }

    if (!user.passwordHash) {
      return res.status(401).json({
        success: false,
        message: 'This account uses Google Sign-In. Please continue with Google.'
      });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password credentials.'
      });
    }

    if (user.isEmailVerified === false) {
      return res.status(403).json({
        success: false,
        requiresVerification: true,
        message: 'Please verify your email address before signing in.'
      });
    }

    const token = generateToken(user);

    res.status(200).json({
      success: true,
      message: 'Login successful.',
      token,
      user: formatUserResponse(user)
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Send a 6-digit email verification OTP via Mailjet
 * POST /api/auth/send-otp
 */
export async function sendOtp(req, res, next) {
  try {
    const { email, name } = req.body || {};
    const result = await issueAndSendOtp({ email, name });

    res.status(200).json({
      success: true,
      message: 'Verification code sent to your email address.',
      email: result.email,
      cooldownSeconds: result.cooldownSeconds,
      expiresInSeconds: result.expiresInSeconds
    });
  } catch (error) {
    if (error instanceof OtpError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
        ...error.extra
      });
    }
    if (error instanceof EmailServiceError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message
      });
    }
    next(error);
  }
}

/**
 * Verify a 6-digit email OTP
 * POST /api/auth/verify-otp
 */
export async function verifyOtp(req, res, next) {
  try {
    const { email, otp } = req.body || {};
    const result = await verifyEmailOtp({ email, otp });

    const payload = {
      success: true,
      verified: true,
      message: 'Email address verified successfully.',
      email: result.email,
      verificationToken: result.verificationToken
    };

    if (result.user) {
      payload.token = generateToken(result.user);
      payload.user = formatUserResponse(result.user);
    }

    res.status(200).json(payload);
  } catch (error) {
    if (error instanceof OtpError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
        ...error.extra
      });
    }
    next(error);
  }
}

/**
 * Resend a new 6-digit email verification OTP (invalidating prior OTPs, enforcing 60s cooldown)
 * POST /api/auth/resend-otp
 */
export async function resendOtp(req, res, next) {
  return sendOtp(req, res, next);
}

/**
 * Get current authenticated user profile
 * GET /api/auth/me
 */
export async function getMe(req, res, next) {
  try {
    res.status(200).json({
      success: true,
      user: formatUserResponse(req.user)
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Check whether Google OAuth is configured on the server
 * GET /api/auth/google/status
 */
export function getGoogleAuthStatus(req, res) {
  res.status(200).json({
    success: true,
    enabled: isGoogleOAuthConfigured()
  });
}

/**
 * Initiate Google OAuth 2.0 Authorization Code flow
 * GET /api/auth/google
 */
export function initiateGoogleAuth(req, res) {
  if (!isGoogleOAuthConfigured()) {
    return res.redirect(
      buildClientRedirect({
        auth_error:
          'Google OAuth is not configured on the server yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.'
      })
    );
  }

  const state = jwt.sign(
    {
      purpose: 'google_oauth',
      nonce: crypto.randomUUID()
    },
    config.jwtSecret,
    { expiresIn: '10m' }
  );

  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: config.googleCallbackUrl,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'online',
    prompt: 'select_account',
    state
  });

  return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
}

/**
 * Handle Google OAuth 2.0 callback, exchange code, upsert user, and redirect with JWT
 * GET /api/auth/google/callback
 */
export async function handleGoogleCallback(req, res) {
  try {
    if (!isGoogleOAuthConfigured()) {
      return res.redirect(
        buildClientRedirect({
          auth_error: 'Google OAuth is not configured on the server.'
        })
      );
    }

    const { code, state, error: oauthError } = req.query;

    if (oauthError) {
      return res.redirect(
        buildClientRedirect({
          auth_error: `Google sign-in cancelled or failed (${oauthError}).`
        })
      );
    }

    if (!code || !state) {
      return res.redirect(
        buildClientRedirect({
          auth_error: 'Missing authorization code or state from Google.'
        })
      );
    }

    let decodedState;
    try {
      decodedState = jwt.verify(String(state), config.jwtSecret);
    } catch {
      return res.redirect(
        buildClientRedirect({
          auth_error: 'Google sign-in session expired or invalid state. Please try again.'
        })
      );
    }

    if (decodedState?.purpose !== 'google_oauth') {
      return res.redirect(
        buildClientRedirect({
          auth_error: 'Invalid OAuth state.'
        })
      );
    }

    // Exchange authorization code for Google tokens
    const tokenPayload = new URLSearchParams({
      code: String(code),
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: config.googleCallbackUrl,
      grant_type: 'authorization_code'
    });

    const tokenRes = await axios.post(
      'https://oauth2.googleapis.com/token',
      tokenPayload.toString(),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: 15000
      }
    );

    const accessToken = tokenRes.data?.access_token;
    if (!accessToken) {
      return res.redirect(
        buildClientRedirect({
          auth_error: 'Failed to retrieve access token from Google.'
        })
      );
    }

    // Fetch verified OpenID profile from Google
    const profileRes = await axios.get('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 15000
    });

    const profile = profileRes.data || {};
    if (!profile.sub || !profile.email || !profile.email_verified) {
      return res.redirect(
        buildClientRedirect({
          auth_error: 'Google account email must be verified to sign in.'
        })
      );
    }

    const user = await upsertGoogleUser({
      googleId: profile.sub,
      email: profile.email,
      name: profile.name,
      avatar: profile.picture || null
    });

    const token = generateToken(user);
    return res.redirect(buildClientRedirect({ token }));
  } catch (error) {
    console.error('[caseGuide-Auth] Google OAuth callback error:', error.message);
    return res.redirect(
      buildClientRedirect({
        auth_error: 'Unable to complete Google sign-in. Please try again.'
      })
    );
  }
}

/**
 * Verify a Google ID token directly (for GIS/client-side credential flows)
 * POST /api/auth/google
 */
export async function loginWithGoogleToken(req, res, next) {
  try {
    if (!isGoogleOAuthConfigured()) {
      return res.status(503).json({
        success: false,
        message: 'Google OAuth is not configured on the server.'
      });
    }

    const idToken = req.body?.idToken || req.body?.credential;
    if (!idToken || typeof idToken !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'A valid Google credential / idToken is required.'
      });
    }

    const tokenInfoRes = await axios.get('https://oauth2.googleapis.com/tokeninfo', {
      params: { id_token: idToken },
      timeout: 15000
    });

    const payload = tokenInfoRes.data || {};
    if (payload.aud !== config.googleClientId) {
      return res.status(401).json({
        success: false,
        message: 'Google token audience does not match this application.'
      });
    }

    const isVerified = payload.email_verified === true || payload.email_verified === 'true';
    if (!payload.sub || !payload.email || !isVerified) {
      return res.status(401).json({
        success: false,
        message: 'Google account email is not verified.'
      });
    }

    const user = await upsertGoogleUser({
      googleId: payload.sub,
      email: payload.email,
      name: payload.name,
      avatar: payload.picture || null
    });

    const token = generateToken(user);

    res.status(200).json({
      success: true,
      message: 'Google sign-in successful.',
      token,
      user: formatUserResponse(user)
    });
  } catch (error) {
    if (error.response?.status === 400 || error.response?.status === 401) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired Google credential.'
      });
    }
    next(error);
  }
}
