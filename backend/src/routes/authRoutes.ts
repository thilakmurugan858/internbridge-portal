import { Router } from 'express';
import { register, login, logout, getMe, googleAuth, firebaseAuth } from '../controllers/authController';
import {
  verifyLoginOtp,
  resendLoginOtp,
  getLoginHistory,
  getActiveSessions,
  revokeSession,
  revokeOtherSessions,
} from '../controllers/loginActivityController';
import {
  requestRecoveryOtp,
  verifyRecoveryOtp,
  resendRecoveryOtp,
  completePasswordReset,
  changePassword,
} from '../controllers/forgotPasswordController';
import { validateRequest } from '../middleware/validate';
import {
  registerSchema,
  loginSchema,
  googleAuthSchema,
  forgotPasswordRequestOtpSchema,
  forgotPasswordVerifyOtpSchema,
  forgotPasswordResendOtpSchema,
  forgotPasswordCompleteResetSchema,
  changePasswordSchema,
} from '../validators/schemas';
import { authenticate } from '../middleware/auth';
import { authLimiter } from '../middleware/rateLimiter';

const router = Router();

// Standard Authentication
router.post('/register', authLimiter, validateRequest(registerSchema), register);
router.post('/login', authLimiter, validateRequest(loginSchema), login);
router.post('/google', authLimiter, validateRequest(googleAuthSchema), googleAuth);
router.post('/firebase', authLimiter, firebaseAuth);
router.post('/logout', logout);
router.get('/me', authenticate, getMe);

// Task 2: Account Recovery & Forgot Password Endpoints
router.post(
  '/forgot-password/request-otp',
  authLimiter,
  validateRequest(forgotPasswordRequestOtpSchema),
  requestRecoveryOtp
);

router.post(
  '/forgot-password/verify-otp',
  authLimiter,
  validateRequest(forgotPasswordVerifyOtpSchema),
  verifyRecoveryOtp
);

router.post(
  '/forgot-password/resend-otp',
  authLimiter,
  validateRequest(forgotPasswordResendOtpSchema),
  resendRecoveryOtp
);

router.post(
  '/forgot-password/complete-reset',
  authLimiter,
  validateRequest(forgotPasswordCompleteResetSchema),
  completePasswordReset
);

router.post(
  '/change-password',
  authenticate,
  validateRequest(changePasswordSchema),
  changePassword
);

// Task 6: Login Activity, Chrome OTP Verification & Active Session Management
router.post('/login/verify-otp', authLimiter, verifyLoginOtp);
router.post('/login/resend-otp', authLimiter, resendLoginOtp);
router.get('/login-history', authenticate, getLoginHistory);
router.get('/sessions', authenticate, getActiveSessions);
router.delete('/sessions/:sessionId', authenticate, revokeSession);
router.post('/sessions/revoke-others', authenticate, revokeOtherSessions);

export default router;
