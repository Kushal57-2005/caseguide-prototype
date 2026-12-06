/**
 * @file otpService.js
 * @description Secure 6-digit Email OTP generation, salted HMAC-SHA256 hashing,
 * cooldown/attempt enforcement, and Mailjet delivery orchestration.
 */

import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { EmailOtp } from '../models/EmailOtp.js';
import { User } from '../models/User.js';
import { config } from '../config/env.js';
import { sendOtpEmail } from './emailService.js';

export const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
export const MAX_OTP_ATTEMPTS = 5;
export const VERIFICATION_WINDOW_MS = 15 * 60 * 1000; // 15 minutes to finish registration

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_REGEX = /^\d{6}$/;

export class OtpError extends Error {
  constructor(message, statusCode = 400, extra = {}) {
    super(message);
    this.name = 'OtpError';
    this.statusCode = statusCode;
    this.extra = extra;
  }
}

export function normalizeAndValidateEmail(email) {
  if (!email || typeof email !== 'string') {
    throw new OtpError('A valid email address is required.', 400);
  }
  const normalized = email.toLowerCase().trim();
  if (!EMAIL_REGEX.test(normalized) || normalized.length > 254) {
    throw new OtpError('Please enter a valid email address.', 400);
  }
  return normalized;
}

export function generateSixDigitOtp() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

export function hashOtp(otp, salt, email) {
  return crypto
    .createHmac('sha256', config.jwtSecret)
    .update(`${salt}:${email}:${otp}`)
    .digest('hex');
}

export function verifyOtpHash(otp, salt, email, expectedHash) {
  const candidate = hashOtp(otp, salt, email);
  const candidateBuf = Buffer.from(candidate, 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (candidateBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidateBuf, expectedBuf);
}

/**
 * Generates a new 6-digit OTP, invalidates prior OTPs, enforces 60s cooldown,
 * stores only the salted hash, and sends via Mailjet.
 */
export async function issueAndSendOtp({ email, name = '' }) {
  const normalizedEmail = normalizeAndValidateEmail(email);

  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser && existingUser.isEmailVerified !== false) {
    throw new OtpError(
      'An account with this email already exists. Please sign in.',
      409
    );
  }

  const now = Date.now();
  const latestOtp = await EmailOtp.findOne({ email: normalizedEmail }).sort({
    createdAt: -1
  });

  if (latestOtp && latestOtp.lastSentAt) {
    const elapsedMs = now - new Date(latestOtp.lastSentAt).getTime();
    if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
      const retryAfterSeconds = Math.ceil(
        (OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000
      );
      throw new OtpError(
        `Please wait ${retryAfterSeconds} second(s) before requesting a new verification code.`,
        429,
        { retryAfterSeconds }
      );
    }
  }

  // Invalidate all previous unverified OTP records for this email
  await EmailOtp.updateMany(
    { email: normalizedEmail, invalidated: false, verifiedAt: null },
    { $set: { invalidated: true } }
  );

  const otp = generateSixDigitOtp();
  const otpSalt = crypto.randomBytes(16).toString('hex');
  const otpHash = hashOtp(otp, otpSalt, normalizedEmail);
  const expiresAt = new Date(now + OTP_EXPIRY_MS);

  const otpRecord = await EmailOtp.create({
    email: normalizedEmail,
    otpHash,
    otpSalt,
    attempts: 0,
    invalidated: false,
    verifiedAt: null,
    lastSentAt: new Date(now),
    expiresAt
  });

  try {
    await sendOtpEmail({
      toEmail: normalizedEmail,
      name: name || existingUser?.name || '',
      otp
    });
  } catch (emailErr) {
    // Roll back OTP record on email delivery failure so user can retry immediately
    await EmailOtp.findByIdAndDelete(otpRecord._id).catch(() => {});
    throw emailErr;
  }

  return {
    email: normalizedEmail,
    cooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
    expiresInSeconds: Math.floor(OTP_EXPIRY_MS / 1000)
  };
}

/**
 * Verifies a 6-digit OTP for the given email address.
 * Enforces expiry (5m), attempt cap (5), and single-use semantics.
 */
export async function verifyEmailOtp({ email, otp }) {
  const normalizedEmail = normalizeAndValidateEmail(email);

  const cleanOtp = typeof otp === 'string' ? otp.trim() : String(otp || '').trim();
  if (!OTP_REGEX.test(cleanOtp)) {
    throw new OtpError('Please enter a valid 6-digit numeric verification code.', 400);
  }

  const otpRecord = await EmailOtp.findOne({
    email: normalizedEmail,
    invalidated: false
  }).sort({ createdAt: -1 });

  if (!otpRecord) {
    throw new OtpError(
      'No active verification code found. Please request a new OTP.',
      400
    );
  }

  if (otpRecord.verifiedAt) {
    throw new OtpError(
      'This verification code has already been used. Please request a new OTP.',
      409
    );
  }

  if (new Date(otpRecord.expiresAt).getTime() <= Date.now()) {
    otpRecord.invalidated = true;
    await otpRecord.save();
    throw new OtpError(
      'Verification code has expired. Please request a new OTP.',
      400
    );
  }

  if (otpRecord.attempts >= MAX_OTP_ATTEMPTS) {
    otpRecord.invalidated = true;
    await otpRecord.save();
    throw new OtpError(
      'Maximum verification attempts exceeded. Please request a new OTP.',
      429
    );
  }

  const isValid = verifyOtpHash(
    cleanOtp,
    otpRecord.otpSalt,
    normalizedEmail,
    otpRecord.otpHash
  );

  if (!isValid) {
    otpRecord.attempts += 1;
    const attemptsRemaining = Math.max(0, MAX_OTP_ATTEMPTS - otpRecord.attempts);
    if (otpRecord.attempts >= MAX_OTP_ATTEMPTS) {
      otpRecord.invalidated = true;
    }
    await otpRecord.save();

    if (attemptsRemaining === 0) {
      throw new OtpError(
        'Maximum verification attempts exceeded. Please request a new OTP.',
        429,
        { attemptsRemaining: 0 }
      );
    }

    throw new OtpError(
      `Invalid verification code. ${attemptsRemaining} attempt(s) remaining.`,
      400,
      { attemptsRemaining }
    );
  }

  // Mark as verified and prevent reuse
  otpRecord.verifiedAt = new Date();
  await otpRecord.save();

  // If an unverified user document already exists, mark it verified
  let user = await User.findOne({ email: normalizedEmail });
  if (user && user.isEmailVerified === false) {
    user.isEmailVerified = true;
    user.emailVerifiedAt = new Date();
    await user.save();
  }

  const verificationToken = jwt.sign(
    {
      purpose: 'email_verified',
      email: normalizedEmail,
      otpId: otpRecord._id.toString()
    },
    config.jwtSecret,
    { expiresIn: '15m' }
  );

  return {
    email: normalizedEmail,
    verified: true,
    verificationToken,
    user
  };
}

/**
 * Validates that an email has completed OTP verification before registration completes.
 */
export async function assertEmailVerifiedForRegistration(email, verificationToken) {
  const normalizedEmail = normalizeAndValidateEmail(email);

  if (verificationToken && typeof verificationToken === 'string') {
    try {
      const decoded = jwt.verify(verificationToken, config.jwtSecret);
      if (
        decoded?.purpose === 'email_verified' &&
        decoded?.email === normalizedEmail
      ) {
        const otpDoc = await EmailOtp.findOne({
          _id: decoded.otpId,
          email: normalizedEmail,
          invalidated: false,
          verifiedAt: { $ne: null }
        });
        if (otpDoc) {
          return true;
        }
      }
    } catch {
      // Fall through to DB check / error
    }
  }

  const recentVerifiedOtp = await EmailOtp.findOne({
    email: normalizedEmail,
    invalidated: false,
    verifiedAt: { $gte: new Date(Date.now() - VERIFICATION_WINDOW_MS) }
  }).sort({ verifiedAt: -1 });

  if (recentVerifiedOtp) {
    return true;
  }

  throw new OtpError(
    'Please verify your email address with the 6-digit OTP before completing registration.',
    403,
    { requiresVerification: true }
  );
}
