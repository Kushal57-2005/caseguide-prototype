/**
 * @file emailOtp.test.js
 * @description Comprehensive unit & controller integration tests covering all 12 Email OTP
 * verification scenarios with Mailjet API, cooldowns, attempt caps, expiry, and auth compatibility.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import axios from 'axios';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { EmailOtp } from '../models/EmailOtp.js';
import { User } from '../models/User.js';
import {
  sendOtp,
  verifyOtp,
  resendOtp,
  register,
  login
} from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';
import { hashOtp } from '../services/otpService.js';

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    }
  };
}

describe('Mailjet Email OTP Verification System Tests', () => {
  let otpStore = [];
  let userStore = [];
  let idCounter = 1;
  let capturedOtps = [];

  const origMailjetKey = config.mailjetApiKey;
  const origMailjetSecret = config.mailjetApiSecret;
  const origMailjetSender = config.mailjetSenderEmail;
  const origMailjetName = config.mailjetSenderName;
  const origRequireVerification = config.requireEmailVerification;

  function makeOtpDoc(raw) {
    const doc = {
      ...raw,
      async save() {
        const idx = otpStore.findIndex((d) => d._id === doc._id);
        if (idx >= 0) otpStore[idx] = doc;
        return doc;
      }
    };
    return doc;
  }

  function makeUserDoc(raw) {
    const doc = {
      isEmailVerified: true,
      authProvider: 'local',
      avatar: null,
      createdAt: new Date(),
      ...raw,
      async save() {
        const idx = userStore.findIndex((u) => u._id === doc._id);
        if (idx >= 0) userStore[idx] = doc;
        return doc;
      }
    };
    return doc;
  }

  function matchQuery(doc, query = {}) {
    return Object.entries(query).every(([key, val]) => {
      if (val && typeof val === 'object' && !Array.isArray(val) && !(val instanceof Date)) {
        if ('$ne' in val) return doc[key] !== val.$ne;
        if ('$gte' in val) return doc[key] && new Date(doc[key]) >= new Date(val.$gte);
      }
      return doc[key] === val;
    });
  }

  beforeEach(() => {
    otpStore = [];
    userStore = [];
    capturedOtps = [];
    idCounter = 1;

    config.mailjetApiKey = 'mj-test-key';
    config.mailjetApiSecret = 'mj-test-secret';
    config.mailjetSenderEmail = 'no-reply@caseguide.in';
    config.mailjetSenderName = 'CaseGuide';
    config.requireEmailVerification = true;

    // Mock Mailjet Send API v3.1 and capture the rendered OTP from HTMLPart for test verification
    vi.spyOn(axios, 'post').mockImplementation(async (url, payload) => {
      if (url.includes('api.mailjet.com')) {
        const html = payload?.Messages?.[0]?.HTMLPart || '';
        const text = payload?.Messages?.[0]?.TextPart || '';
        const match = text.match(/verification code is:\s*(\d{6})/);
        if (match) {
          capturedOtps.push({
            otp: match[1],
            subject: payload?.Messages?.[0]?.Subject,
            from: payload?.Messages?.[0]?.From,
            to: payload?.Messages?.[0]?.To?.[0]?.Email,
            html,
            text
          });
        }
        return {
          data: {
            Messages: [{ Status: 'success', To: [{ MessageID: 123456 }] }]
          }
        };
      }
      throw new Error(`Unexpected axios.post to ${url}`);
    });

    vi.spyOn(EmailOtp, 'findOne').mockImplementation((query = {}) => {
      const matches = otpStore.filter((d) => matchQuery(d, query));
      return {
        sort: async (sortSpec = {}) => {
          const sorted = [...matches].sort((a, b) => {
            if (sortSpec.createdAt === -1) {
              return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
            }
            if (sortSpec.verifiedAt === -1) {
              return new Date(b.verifiedAt || 0).getTime() - new Date(a.verifiedAt || 0).getTime();
            }
            return 0;
          });
          return sorted[0] || null;
        },
        then: (resolve) => resolve(matches[0] || null)
      };
    });

    vi.spyOn(EmailOtp, 'create').mockImplementation(async (data) => {
      const doc = makeOtpDoc({
        _id: `otp-${idCounter++}`,
        attempts: 0,
        invalidated: false,
        verifiedAt: null,
        createdAt: new Date(),
        ...data
      });
      otpStore.push(doc);
      return doc;
    });

    vi.spyOn(EmailOtp, 'updateMany').mockImplementation(async (query, update) => {
      let modifiedCount = 0;
      otpStore.forEach((doc) => {
        if (matchQuery(doc, query)) {
          Object.assign(doc, update.$set || {});
          modifiedCount += 1;
        }
      });
      return { modifiedCount };
    });

    vi.spyOn(EmailOtp, 'findByIdAndDelete').mockImplementation(async (id) => {
      otpStore = otpStore.filter((d) => d._id !== id);
      return null;
    });

    vi.spyOn(User, 'findOne').mockImplementation(async (query = {}) => {
      return userStore.find((u) => matchQuery(u, query)) || null;
    });

    vi.spyOn(User, 'create').mockImplementation(async (data) => {
      const doc = makeUserDoc({
        _id: `user-${idCounter++}`,
        ...data
      });
      userStore.push(doc);
      return doc;
    });

    vi.spyOn(User, 'findById').mockImplementation((id) => ({
      select: async () => userStore.find((u) => u._id === id) || null
    }));
  });

  afterEach(() => {
    config.mailjetApiKey = origMailjetKey;
    config.mailjetApiSecret = origMailjetSecret;
    config.mailjetSenderEmail = origMailjetSender;
    config.mailjetSenderName = origMailjetName;
    config.requireEmailVerification = origRequireVerification;
    vi.restoreAllMocks();
  });

  it('1. Successful OTP delivery via Mailjet stores only hashed OTP and branded email template', async () => {
    const res = createMockRes();
    await sendOtp({ body: { email: 'Priya.Sharma@Example.com', name: 'Priya Sharma' } }, res, () => {});

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.email).toBe('priya.sharma@example.com');
    expect(res.body.cooldownSeconds).toBe(60);
    expect(res.body.expiresInSeconds).toBe(300);
    expect(res.body.otp).toBeUndefined();

    expect(capturedOtps).toHaveLength(1);
    const sent = capturedOtps[0];
    expect(sent.subject).toBe('Verify your email address – CaseGuide');
    expect(sent.from.Name).toBe('CaseGuide');
    expect(sent.from.Email).toBe('no-reply@caseguide.in');
    expect(sent.html).toContain('Case<span style="color:#f59e0b;">Guide</span>');
    expect(sent.html).toContain(sent.otp);
    expect(sent.html).toContain('5 minutes');
    expect(sent.html).toContain('Never share this verification code');

    expect(otpStore).toHaveLength(1);
    expect(otpStore[0].otpHash).not.toBe(sent.otp);
    expect(otpStore[0].otpHash).toBe(
      hashOtp(sent.otp, otpStore[0].otpSalt, 'priya.sharma@example.com')
    );
  });

  it('2. OTP verification succeeds with correct 6-digit code and returns verificationToken', async () => {
    await sendOtp({ body: { email: 'verify@example.com', name: 'Aarav' } }, createMockRes(), () => {});
    const otp = capturedOtps[0].otp;

    const verifyRes = createMockRes();
    await verifyOtp({ body: { email: 'verify@example.com', otp } }, verifyRes, () => {});

    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.body.success).toBe(true);
    expect(verifyRes.body.verified).toBe(true);
    expect(verifyRes.body.verificationToken).toBeTruthy();
    expect(otpStore[0].verifiedAt).toBeInstanceOf(Date);
  });

  it('3. Incorrect OTP increments attempts and returns remaining count', async () => {
    await sendOtp({ body: { email: 'wrong@example.com' } }, createMockRes(), () => {});
    const correctOtp = capturedOtps[0].otp;
    const wrongOtp = correctOtp === '000000' ? '111111' : '000000';

    const verifyRes = createMockRes();
    await verifyOtp({ body: { email: 'wrong@example.com', otp: wrongOtp } }, verifyRes, () => {});

    expect(verifyRes.statusCode).toBe(400);
    expect(verifyRes.body.success).toBe(false);
    expect(verifyRes.body.attemptsRemaining).toBe(4);
    expect(otpStore[0].attempts).toBe(1);
  });

  it('4. Expired OTP is rejected and invalidated', async () => {
    await sendOtp({ body: { email: 'expired@example.com' } }, createMockRes(), () => {});
    const otp = capturedOtps[0].otp;
    otpStore[0].expiresAt = new Date(Date.now() - 1000);

    const verifyRes = createMockRes();
    await verifyOtp({ body: { email: 'expired@example.com', otp } }, verifyRes, () => {});

    expect(verifyRes.statusCode).toBe(400);
    expect(verifyRes.body.message).toContain('expired');
    expect(otpStore[0].invalidated).toBe(true);
  });

  it('5 & 6. Resend OTP after cooldown invalidates previous OTP and issues a working new OTP', async () => {
    await sendOtp({ body: { email: 'resend@example.com' } }, createMockRes(), () => {});
    const firstOtp = capturedOtps[0].otp;

    // Simulate 61 seconds elapsed since first send
    otpStore[0].lastSentAt = new Date(Date.now() - 61 * 1000);

    const resendRes = createMockRes();
    await resendOtp({ body: { email: 'resend@example.com' } }, resendRes, () => {});

    expect(resendRes.statusCode).toBe(200);
    expect(otpStore).toHaveLength(2);
    expect(otpStore[0].invalidated).toBe(true);
    expect(otpStore[1].invalidated).toBe(false);

    const secondOtp = capturedOtps[1].otp;
    if (firstOtp !== secondOtp) {
      const oldVerifyRes = createMockRes();
      await verifyOtp({ body: { email: 'resend@example.com', otp: firstOtp } }, oldVerifyRes, () => {});
      expect(oldVerifyRes.statusCode).toBe(400);
    }

    const newVerifyRes = createMockRes();
    await verifyOtp({ body: { email: 'resend@example.com', otp: secondOtp } }, newVerifyRes, () => {});
    expect(newVerifyRes.statusCode).toBe(200);
    expect(newVerifyRes.body.verified).toBe(true);
  });

  it('7. Maximum 5 failed verification attempts locks and invalidates the OTP', async () => {
    await sendOtp({ body: { email: 'bruteforce@example.com' } }, createMockRes(), () => {});
    const realOtp = capturedOtps[0].otp;
    const wrongOtp = realOtp === '999999' ? '888888' : '999999';

    for (let i = 1; i <= 4; i += 1) {
      const res = createMockRes();
      await verifyOtp({ body: { email: 'bruteforce@example.com', otp: wrongOtp } }, res, () => {});
      expect(res.statusCode).toBe(400);
      expect(res.body.attemptsRemaining).toBe(5 - i);
    }

    const fifthRes = createMockRes();
    await verifyOtp({ body: { email: 'bruteforce@example.com', otp: wrongOtp } }, fifthRes, () => {});
    expect(fifthRes.statusCode).toBe(429);
    expect(fifthRes.body.attemptsRemaining).toBe(0);
    expect(otpStore[0].invalidated).toBe(true);

    // Even the real OTP can no longer be used after lockout
    const afterLockRes = createMockRes();
    await verifyOtp({ body: { email: 'bruteforce@example.com', otp: realOtp } }, afterLockRes, () => {});
    expect(afterLockRes.statusCode).toBe(400);
  });

  it('8. Resend cooldown enforces 60-second wait between OTP dispatches', async () => {
    await sendOtp({ body: { email: 'cooldown@example.com' } }, createMockRes(), () => {});

    const secondRes = createMockRes();
    await resendOtp({ body: { email: 'cooldown@example.com' } }, secondRes, () => {});

    expect(secondRes.statusCode).toBe(429);
    expect(secondRes.body.retryAfterSeconds).toBeGreaterThan(0);
    expect(secondRes.body.retryAfterSeconds).toBeLessThanOrEqual(60);
    expect(capturedOtps).toHaveLength(1);
  });

  it('9. Invalid email address is rejected with 400 on send, verify, and resend', async () => {
    const sendRes = createMockRes();
    await sendOtp({ body: { email: 'not-an-email' } }, sendRes, () => {});
    expect(sendRes.statusCode).toBe(400);

    const verifyRes = createMockRes();
    await verifyOtp({ body: { email: 'bad@', otp: '123456' } }, verifyRes, () => {});
    expect(verifyRes.statusCode).toBe(400);

    const resendRes = createMockRes();
    await resendOtp({ body: { email: '' } }, resendRes, () => {});
    expect(resendRes.statusCode).toBe(400);
  });

  it('10. Mailjet API failure rolls back OTP record and returns friendly error without leaking secrets', async () => {
    axios.post.mockRejectedValueOnce({
      response: { status: 401, data: { ErrorMessage: 'Unauthorized' } }
    });

    const res = createMockRes();
    await sendOtp({ body: { email: 'mjfail@example.com' } }, res, () => {});

    expect(res.statusCode).toBe(502);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toContain('Mailjet');
    expect(res.body.message).not.toContain('mj-test-secret');
    // Rolled back so user isn't stuck in cooldown
    expect(otpStore).toHaveLength(0);
  });

  it('11. Duplicate verification requests with the same OTP are rejected', async () => {
    await sendOtp({ body: { email: 'reuse@example.com' } }, createMockRes(), () => {});
    const otp = capturedOtps[0].otp;

    const firstVerify = createMockRes();
    await verifyOtp({ body: { email: 'reuse@example.com', otp } }, firstVerify, () => {});
    expect(firstVerify.statusCode).toBe(200);

    const duplicateVerify = createMockRes();
    await verifyOtp({ body: { email: 'reuse@example.com', otp } }, duplicateVerify, () => {});
    expect(duplicateVerify.statusCode).toBe(409);
    expect(duplicateVerify.body.message).toContain('already been used');
  });

  it('12. Registration and login compatibility enforces verification while preserving verified login', async () => {
    // A. Registration without OTP verification is blocked when mandatory
    const unverifiedRegRes = createMockRes();
    await register(
      {
        body: {
          name: 'Unverified Citizen',
          email: 'unverified@example.com',
          password: 'Password123!'
        }
      },
      unverifiedRegRes,
      () => {}
    );
    expect(unverifiedRegRes.statusCode).toBe(403);
    expect(unverifiedRegRes.body.requiresVerification).toBe(true);

    // B. Full OTP -> Register -> Login flow succeeds
    await sendOtp(
      { body: { email: 'citizen.verified@example.com', name: 'Verified Citizen' } },
      createMockRes(),
      () => {}
    );
    const otp = capturedOtps[0].otp;

    const verifyRes = createMockRes();
    await verifyOtp({ body: { email: 'citizen.verified@example.com', otp } }, verifyRes, () => {});
    expect(verifyRes.statusCode).toBe(200);

    const regRes = createMockRes();
    await register(
      {
        body: {
          name: 'Verified Citizen',
          email: 'citizen.verified@example.com',
          password: 'Password123!',
          verificationToken: verifyRes.body.verificationToken
        }
      },
      regRes,
      () => {}
    );
    expect(regRes.statusCode).toBe(201);
    expect(regRes.body.token).toBeTruthy();
    expect(regRes.body.user.isEmailVerified).toBe(true);

    const loginRes = createMockRes();
    await login(
      {
        body: {
          email: 'citizen.verified@example.com',
          password: 'Password123!'
        }
      },
      loginRes,
      () => {}
    );
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.body.token).toBeTruthy();

    // C. Unverified existing user is blocked on login and requireAuth middleware
    const passwordHash = await bcrypt.hash('Secret123!', 10);
    const pendingUser = await User.create({
      name: 'Pending User',
      email: 'pending@example.com',
      passwordHash,
      isEmailVerified: false
    });

    const pendingLoginRes = createMockRes();
    await login(
      { body: { email: 'pending@example.com', password: 'Secret123!' } },
      pendingLoginRes,
      () => {}
    );
    expect(pendingLoginRes.statusCode).toBe(403);
    expect(pendingLoginRes.body.requiresVerification).toBe(true);

    const pendingJwt = jwt.sign(
      { id: pendingUser._id, email: pendingUser.email, name: pendingUser.name },
      config.jwtSecret
    );
    const authRes = createMockRes();
    const nextMock = vi.fn();
    await requireAuth(
      { headers: { authorization: `Bearer ${pendingJwt}` } },
      authRes,
      nextMock
    );
    expect(authRes.statusCode).toBe(403);
    expect(nextMock).not.toHaveBeenCalled();
  });
});
