/**
 * @file authRoutes.js
 * @description API route definitions for authentication endpoints (/api/auth).
 * @inputs Express Router request dispatches.
 * @outputs Routes mapped to authController handlers with authLimiter & requireAuth.
 */

import { Router } from 'express';
import {
  register,
  login,
  getMe,
  getGoogleAuthStatus,
  initiateGoogleAuth,
  handleGoogleCallback,
  loginWithGoogleToken
} from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimiter.js';

const router = Router();

router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.get('/me', requireAuth, getMe);

// Google OAuth 2.0 endpoints
router.get('/google/status', getGoogleAuthStatus);
router.get('/google', authLimiter, initiateGoogleAuth);
router.get('/google/callback', authLimiter, handleGoogleCallback);
router.post('/google', authLimiter, loginWithGoogleToken);

export default router;
