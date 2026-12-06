/**
 * @file googleAuth.test.js
 * @description Unit tests for Google OAuth 2.0 endpoints, state validation, token verification, and account linking.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import axios from 'axios';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { User } from '../models/User.js';
import {
  getGoogleAuthStatus,
  initiateGoogleAuth,
  handleGoogleCallback,
  loginWithGoogleToken,
  upsertGoogleUser,
  login
} from '../controllers/authController.js';

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    redirectUrl: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
    redirect(url) {
      this.redirectUrl = url;
      return this;
    }
  };
  return res;
}

describe('Google OAuth Controller Unit Tests', () => {
  const originalGoogleClientId = config.googleClientId;
  const originalGoogleClientSecret = config.googleClientSecret;
  const originalGoogleCallbackUrl = config.googleCallbackUrl;
  const originalClientOrigin = config.clientOrigin;

  beforeEach(() => {
    config.googleClientId = 'test-google-client-id.apps.googleusercontent.com';
    config.googleClientSecret = 'test-google-client-secret';
    config.googleCallbackUrl = 'http://localhost:5000/api/auth/google/callback';
    config.clientOrigin = 'http://localhost:5173';
  });

  afterEach(() => {
    config.googleClientId = originalGoogleClientId;
    config.googleClientSecret = originalGoogleClientSecret;
    config.googleCallbackUrl = originalGoogleCallbackUrl;
    config.clientOrigin = originalClientOrigin;
    vi.restoreAllMocks();
  });

  it('reports Google OAuth status based on configured credentials', () => {
    const resEnabled = createMockRes();
    getGoogleAuthStatus({}, resEnabled);
    expect(resEnabled.statusCode).toBe(200);
    expect(resEnabled.body).toEqual({ success: true, enabled: true });

    config.googleClientSecret = '';
    const resDisabled = createMockRes();
    getGoogleAuthStatus({}, resDisabled);
    expect(resDisabled.body).toEqual({ success: true, enabled: false });
  });

  it('redirects back to client with auth_error when Google OAuth is unconfigured', () => {
    config.googleClientId = '';
    const res = createMockRes();
    initiateGoogleAuth({}, res);
    expect(res.redirectUrl).toContain('http://localhost:5173/#auth_error=');
  });

  it('redirects to Google OAuth consent screen with signed state when configured', () => {
    const res = createMockRes();
    initiateGoogleAuth({}, res);
    expect(res.redirectUrl).toContain('https://accounts.google.com/o/oauth2/v2/auth?');
    const parsed = new URL(res.redirectUrl);
    expect(parsed.searchParams.get('client_id')).toBe(config.googleClientId);
    expect(parsed.searchParams.get('redirect_uri')).toBe(config.googleCallbackUrl);
    expect(parsed.searchParams.get('response_type')).toBe('code');
    expect(parsed.searchParams.get('scope')).toBe('openid email profile');

    const state = parsed.searchParams.get('state');
    const decodedState = jwt.verify(state, config.jwtSecret);
    expect(decodedState.purpose).toBe('google_oauth');
  });

  it('rejects callback with tampered state', async () => {
    const res = createMockRes();
    await handleGoogleCallback(
      { query: { code: 'auth-code-123', state: 'invalid.jwt.state' } },
      res
    );
    expect(res.redirectUrl).toContain('http://localhost:5173/#auth_error=');
  });

  it('exchanges Google code, upserts user, and redirects with CaseGuide JWT', async () => {
    const state = jwt.sign({ purpose: 'google_oauth', nonce: 'n1' }, config.jwtSecret, {
      expiresIn: '5m'
    });

    vi.spyOn(axios, 'post').mockResolvedValue({
      data: { access_token: 'google-access-token' }
    });
    vi.spyOn(axios, 'get').mockResolvedValue({
      data: {
        sub: 'google-sub-999',
        email: 'driver@example.com',
        email_verified: true,
        name: 'Aarav Mehta',
        picture: 'https://lh3.googleusercontent.com/avatar.png'
      }
    });

    vi.spyOn(User, 'findOne').mockResolvedValue(null);
    const createdUser = {
      _id: '507f1f77bcf86cd799439011',
      name: 'Aarav Mehta',
      email: 'driver@example.com',
      googleId: 'google-sub-999',
      authProvider: 'google',
      avatar: 'https://lh3.googleusercontent.com/avatar.png',
      createdAt: new Date()
    };
    const createSpy = vi.spyOn(User, 'create').mockResolvedValue(createdUser);

    const res = createMockRes();
    await handleGoogleCallback({ query: { code: 'valid-code', state } }, res);

    expect(createSpy).toHaveBeenCalledWith({
      name: 'Aarav Mehta',
      email: 'driver@example.com',
      googleId: 'google-sub-999',
      authProvider: 'google',
      avatar: 'https://lh3.googleusercontent.com/avatar.png',
      isEmailVerified: true,
      emailVerifiedAt: expect.any(Date)
    });

    expect(res.redirectUrl).toMatch(/^http:\/\/localhost:5173\/#token=/);
    const hashParams = new URLSearchParams(res.redirectUrl.split('#')[1]);
    const issuedJwt = hashParams.get('token');
    const decoded = jwt.verify(issuedJwt, config.jwtSecret);
    expect(decoded.id).toBe(createdUser._id);
    expect(decoded.email).toBe('driver@example.com');
  });

  it('links googleId to existing local account on upsertGoogleUser', async () => {
    const saveMock = vi.fn().mockResolvedValue(true);
    const existingLocalUser = {
      _id: '507f1f77bcf86cd799439012',
      name: 'Priya Verma',
      email: 'priya@example.com',
      passwordHash: 'hashed-pw',
      googleId: undefined,
      authProvider: 'local',
      avatar: null,
      save: saveMock
    };

    vi.spyOn(User, 'findOne').mockResolvedValue(existingLocalUser);

    const result = await upsertGoogleUser({
      googleId: 'google-sub-555',
      email: 'PRIYA@example.com',
      name: 'Priya Verma',
      avatar: 'https://lh3.googleusercontent.com/priya.png'
    });

    expect(result.googleId).toBe('google-sub-555');
    expect(result.authProvider).toBe('both');
    expect(result.avatar).toBe('https://lh3.googleusercontent.com/priya.png');
    expect(saveMock).toHaveBeenCalledTimes(1);
  });

  it('verifies Google ID token in POST /api/auth/google and rejects mismatched audience', async () => {
    vi.spyOn(axios, 'get').mockResolvedValueOnce({
      data: {
        aud: 'wrong-client-id',
        sub: 'g-1',
        email: 'test@example.com',
        email_verified: 'true'
      }
    });

    const resMismatch = createMockRes();
    await loginWithGoogleToken({ body: { credential: 'fake-id-token' } }, resMismatch, () => {});
    expect(resMismatch.statusCode).toBe(401);

    vi.spyOn(axios, 'get').mockResolvedValueOnce({
      data: {
        aud: config.googleClientId,
        sub: 'g-2',
        email: 'citizen@example.com',
        email_verified: 'true',
        name: 'Citizen User',
        picture: 'https://lh3.googleusercontent.com/citizen.png'
      }
    });
    vi.spyOn(User, 'findOne').mockResolvedValue({
      _id: '507f1f77bcf86cd799439013',
      name: 'Citizen User',
      email: 'citizen@example.com',
      googleId: 'g-2',
      authProvider: 'google',
      avatar: 'https://lh3.googleusercontent.com/citizen.png',
      createdAt: new Date()
    });

    const resSuccess = createMockRes();
    await loginWithGoogleToken({ body: { credential: 'valid-id-token' } }, resSuccess, () => {});
    expect(resSuccess.statusCode).toBe(200);
    expect(resSuccess.body.success).toBe(true);
    expect(resSuccess.body.token).toBeTruthy();
    expect(resSuccess.body.user.authProvider).toBe('google');
  });

  it('returns helpful 401 when password login is attempted on a Google-only account', async () => {
    vi.spyOn(User, 'findOne').mockResolvedValue({
      _id: '507f1f77bcf86cd799439014',
      email: 'googleonly@example.com',
      passwordHash: null,
      googleId: 'g-only'
    });

    const res = createMockRes();
    await login(
      { body: { email: 'googleonly@example.com', password: 'somepassword' } },
      res,
      () => {}
    );

    expect(res.statusCode).toBe(401);
    expect(res.body.message).toContain('Google Sign-In');
  });
});
