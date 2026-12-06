/**
 * @file EmailOtp.js
 * @description Mongoose EmailOtp model storing hashed 6-digit verification codes, expiry,
 * attempt counters, cooldown tracking, and automatic TTL expiration.
 */

import mongoose from 'mongoose';

const emailOtpSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: [true, 'Email is required'],
      lowercase: true,
      trim: true,
      index: true
    },
    otpHash: {
      type: String,
      required: true
    },
    otpSalt: {
      type: String,
      required: true
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0
    },
    invalidated: {
      type: Boolean,
      default: false
    },
    verifiedAt: {
      type: Date,
      default: null
    },
    lastSentAt: {
      type: Date,
      default: Date.now
    },
    expiresAt: {
      type: Date,
      required: true
    },
    createdAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: false
  }
);

// Automatically remove expired OTP records via MongoDB TTL index
emailOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
emailOtpSchema.index({ email: 1, createdAt: -1 });

export const EmailOtp = mongoose.model('EmailOtp', emailOtpSchema);
