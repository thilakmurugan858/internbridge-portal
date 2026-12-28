import { Request, Response } from 'express';
import { User } from '../models/User';
import { StudentProfile } from '../models/StudentProfile';
import { EmployerProfile } from '../models/EmployerProfile';
import { PasswordRecoveryChallenge, RecoveryMethod } from '../models/PasswordRecoveryChallenge';
import { PasswordResetAudit } from '../models/PasswordResetAudit';
import { RecoveryCryptoService } from '../services/recoveryCryptoService';
import { EmailService } from '../services/emailService';
import { SMSService } from '../services/smsService';
import { AuthService } from '../services/authService';
import { config } from '../config/env';
import { sendSuccess, sendError } from '../utils/apiResponse';
import { AuthRequest } from '../types';

/**
 * Helper to record audit events without interrupting the request flow.
 */
const recordAudit = async (params: {
  userId?: any;
  eventType: any;
  method: RecoveryMethod;
  identifierMasked: string;
  deliveryStatus?: 'success' | 'failed' | 'skipped' | 'dev_fallback';
  failureReason?: string;
  req: Request;
  details?: Record<string, any>;
}) => {
  try {
    const { browser, os, device } = RecoveryCryptoService.parseUserAgent(params.req.headers['user-agent'] as string);
    await PasswordResetAudit.create({
      userId: params.userId,
      eventType: params.eventType,
      method: params.method,
      identifierMasked: params.identifierMasked,
      deliveryStatus: params.deliveryStatus,
      failureReason: params.failureReason,
      ipAddress: params.req.ip,
      userAgent: params.req.headers['user-agent'],
      browser,
      os,
      device,
      details: params.details,
    });
  } catch (err) {
    console.error('[PasswordResetAudit] Failed to record event:', err);
  }
};

/**
 * API 1: Request OTP for password recovery
 * POST /api/auth/forgot-password/request-otp
 */
export const requestRecoveryOtp = async (req: Request, res: Response): Promise<void> => {
  try {
    const { method, identifier } = req.body as { method: RecoveryMethod; identifier: string };

    let normalizedIdentifier = identifier.trim();
    if (method === 'email') {
      normalizedIdentifier = normalizedIdentifier.toLowerCase();
    }

    const maskedIdentifier =
      method === 'email'
        ? RecoveryCryptoService.maskEmail(normalizedIdentifier)
        : RecoveryCryptoService.maskPhone(normalizedIdentifier);

    // Locate matching account
    let user = null;
    if (method === 'email') {
      user = await User.findOne({ email: normalizedIdentifier });
    } else {
      user = await User.findOne({ phone: normalizedIdentifier });
      if (!user) {
        // Fallback: check student profile or employer profile
        const student = await StudentProfile.findOne({ phone: normalizedIdentifier });
        if (student) {
          user = await User.findById(student.userId);
        } else {
          const employer = await EmployerProfile.findOne({ phone: normalizedIdentifier });
          if (employer) {
            user = await User.findById(employer.userId);
          }
        }
      }
    }

    // Account enumeration protection: return generic response if not found
    if (!user) {
      await recordAudit({
        eventType: 'RESET_REQUESTED',
        method,
        identifierMasked: maskedIdentifier,
        deliveryStatus: 'skipped',
        details: { reason: 'Account not found' },
        req,
      });

      sendSuccess(
        res,
        {
          challengeId: null,
          method,
          identifierMasked: maskedIdentifier,
          expiresInSeconds: config.recovery.otpExpiryMinutes * 60,
          resendCooldownSeconds: config.recovery.resendCooldownSeconds,
        },
        'If an active verified account is associated with this contact information, a verification code has been dispatched.'
      );
      return;
    }

    // Check contact verification status

    if (method === 'mobile' && !user.isPhoneVerified) {
      if (config.nodeEnv === 'production') {
        await recordAudit({
          userId: user._id,
          eventType: 'RESET_BLOCKED',
          method,
          identifierMasked: maskedIdentifier,
          failureReason: 'Unverified mobile number',
          req,
        });

        sendError(res, 'This mobile number is not verified for account recovery.', 400);
        return;
      }
    }

    // -------------------------------------------------------------
    // ONCE-PER-24-HOURS RESTRICTION ENFORCEMENT
    // -------------------------------------------------------------
    const windowHours = config.recovery.oncePerDayWindowHours;
    const windowCutoff = new Date(Date.now() - windowHours * 60 * 60 * 1000);

    // Atomic update check: ensure user hasn't requested within last 24 hours
    const updatedUser = await User.findOneAndUpdate(
      {
        _id: user._id,
        $or: [
          { lastPasswordRecoveryRequestAt: { $exists: false } },
          { lastPasswordRecoveryRequestAt: null },
          { lastPasswordRecoveryRequestAt: { $lt: windowCutoff } },
        ],
      },
      {
        $set: { lastPasswordRecoveryRequestAt: new Date() },
      },
      { new: true }
    );

    if (!updatedUser) {
      await recordAudit({
        userId: user._id,
        eventType: 'RESET_BLOCKED',
        method,
        identifierMasked: maskedIdentifier,
        failureReason: 'Daily recovery frequency exceeded (24-hour limit)',
        req,
      });

      sendError(res, 'You can use this option only once per day.', 429);
      return;
    }

    // Invalidate any existing active challenges for this user
    await PasswordRecoveryChallenge.updateMany(
      { userId: user._id, status: 'pending' },
      { status: 'expired' }
    );

    // Generate cryptographic 6-digit OTP
    const rawOtp = RecoveryCryptoService.generateOTP();
    const otpHash = RecoveryCryptoService.hashOTP(rawOtp);
    const expiresAt = new Date(Date.now() + config.recovery.otpExpiryMinutes * 60 * 1000);

    // Create challenge record in MongoDB
    const challenge = await PasswordRecoveryChallenge.create({
      userId: user._id,
      method,
      identifier: normalizedIdentifier,
      identifierMasked: maskedIdentifier,
      otpHash,
      expiresAt,
      attemptsCount: 0,
      maxAttempts: config.recovery.maxOtpAttempts,
      resendCount: 0,
      maxResends: config.recovery.maxResends,
      status: 'pending',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    // Dispatch verification code
    let deliveryResult: { success: boolean; deliveryStatus: any; messageId?: string; error?: string } = {
      success: false,
      deliveryStatus: 'failed',
    };
    if (method === 'email') {
      deliveryResult = await EmailService.sendOTPEmail(normalizedIdentifier, rawOtp, user.name);
      console.log(
        '[ForgotPassword:EmailDiag]',
        JSON.stringify({
          emailServiceCalled: true,
          provider: (deliveryResult as any).provider || 'unknown',
          deliveryStatus: deliveryResult.deliveryStatus,
          messageId: deliveryResult.messageId || null,
          errorCategory: deliveryResult.error ? EmailService.categorizeError(deliveryResult.error) : null,
        })
      );
    } else {
      deliveryResult = await SMSService.sendOTPSMS(normalizedIdentifier, rawOtp);
    }

    if (!deliveryResult.success) {
      await recordAudit({
        userId: user._id,
        eventType: 'DELIVERY_FAILED',
        method,
        identifierMasked: maskedIdentifier,
        deliveryStatus: 'failed',
        failureReason: deliveryResult.error || 'Provider rejected delivery',
        details: { challengeId: challenge._id },
        req,
      });

      sendError(
        res,
        'Failed to deliver verification code. Please check email/SMS provider configuration or try again later.',
        502
      );
      return;
    }

    await recordAudit({
      userId: user._id,
      eventType: 'OTP_SENT',
      method,
      identifierMasked: maskedIdentifier,
      deliveryStatus: deliveryResult.deliveryStatus,
      details: { challengeId: challenge._id, messageId: deliveryResult.messageId },
      req,
    });

    sendSuccess(
      res,
      {
        challengeId: challenge._id,
        method,
        identifierMasked: maskedIdentifier,
        expiresInSeconds: config.recovery.otpExpiryMinutes * 60,
        resendCooldownSeconds: config.recovery.resendCooldownSeconds,
      },
      'A verification code has been dispatched to your verified contact method.'
    );
  } catch (error: any) {
    sendError(res, error.message || 'Failed to process account recovery request', 500);
  }
};

/**
 * API 2: Verify OTP
 * POST /api/auth/forgot-password/verify-otp
 */
export const verifyRecoveryOtp = async (req: Request, res: Response): Promise<void> => {
  try {
    const { challengeId, otp } = req.body as { challengeId: string; otp: string };

    const challenge = await PasswordRecoveryChallenge.findById(challengeId);
    if (!challenge || challenge.status !== 'pending') {
      sendError(res, 'Invalid or expired recovery session. Please request a new code.', 400);
      return;
    }

    // Check expiration
    if (challenge.expiresAt < new Date()) {
      challenge.status = 'expired';
      await challenge.save();

      await recordAudit({
        userId: challenge.userId,
        eventType: 'OTP_EXPIRED',
        method: challenge.method,
        identifierMasked: challenge.identifierMasked,
        req,
      });

      sendError(res, 'Verification code has expired. Please request a new code.', 400);
      return;
    }

    // Check maximum attempts
    if (challenge.attemptsCount >= challenge.maxAttempts) {
      challenge.status = 'locked';
      await challenge.save();

      await recordAudit({
        userId: challenge.userId,
        eventType: 'OTP_FAILED',
        method: challenge.method,
        identifierMasked: challenge.identifierMasked,
        failureReason: 'Max attempts exceeded',
        req,
      });

      sendError(res, 'Too many incorrect attempts. This recovery session has been locked for security.', 403);
      return;
    }

    // Verify OTP securely using constant-time comparison
    const isMatch = RecoveryCryptoService.verifyOTP(otp, challenge.otpHash);
    if (!isMatch) {
      challenge.attemptsCount += 1;
      const isNowLocked = challenge.attemptsCount >= challenge.maxAttempts;
      if (isNowLocked) {
        challenge.status = 'locked';
      }
      await challenge.save();

      await recordAudit({
        userId: challenge.userId,
        eventType: 'OTP_FAILED',
        method: challenge.method,
        identifierMasked: challenge.identifierMasked,
        details: { attemptsCount: challenge.attemptsCount },
        req,
      });

      const remainingAttempts = Math.max(0, challenge.maxAttempts - challenge.attemptsCount);
      if (isNowLocked) {
        sendError(res, 'Too many incorrect attempts. This recovery session is now locked.', 403);
      } else {
        sendError(res, `Invalid verification code. ${remainingAttempts} attempt(s) remaining.`, 400);
      }
      return;
    }

    // Successfully verified: issue single-use reset authorization token
    const { token, tokenHash } = RecoveryCryptoService.generateResetToken();
    const tokenExpiry = new Date(Date.now() + config.recovery.resetTokenExpiryMinutes * 60 * 1000);

    const updatedChallenge = await PasswordRecoveryChallenge.findOneAndUpdate(
      { _id: challenge._id, status: 'pending' },
      {
        $set: {
          status: 'verified',
          verifiedAt: new Date(),
          resetTokenHash: tokenHash,
          resetTokenExpiresAt: tokenExpiry,
        },
      },
      { new: true }
    );

    if (!updatedChallenge) {
      sendError(res, 'This verification code has already been used or invalidated.', 400);
      return;
    }

    if (challenge.method === 'email') {
      const verifiedUser = await User.findByIdAndUpdate(
        challenge.userId,
        { $set: { isVerified: true } },
        { new: true }
      );
      if (!verifiedUser) {
        sendError(res, 'Failed to update account verification status.', 500);
        return;
      }
    }

    await recordAudit({
      userId: challenge.userId,
      eventType: 'OTP_VERIFIED',
      method: challenge.method,
      identifierMasked: challenge.identifierMasked,
      req,
    });

    sendSuccess(
      res,
      {
        resetToken: token,
        expiresInSeconds: config.recovery.resetTokenExpiryMinutes * 60,
      },
      'Identity verified successfully. You may now complete account recovery.'
    );
  } catch (error: any) {
    sendError(res, error.message || 'OTP verification failed', 500);
  }
};

/**
 * API 3: Resend OTP
 * POST /api/auth/forgot-password/resend-otp
 */
export const resendRecoveryOtp = async (req: Request, res: Response): Promise<void> => {
  try {
    const { challengeId } = req.body as { challengeId: string };

    const challenge = await PasswordRecoveryChallenge.findById(challengeId);
    if (!challenge || challenge.status !== 'pending') {
      sendError(res, 'Invalid or expired recovery session. Please start a new request.', 400);
      return;
    }

    // Check resend cooldown
    const lastAttempt = challenge.lastResentAt || challenge.createdAt;
    const elapsedSeconds = (Date.now() - new Date(lastAttempt).getTime()) / 1000;
    if (elapsedSeconds < config.recovery.resendCooldownSeconds) {
      const remainingCooldown = Math.ceil(config.recovery.resendCooldownSeconds - elapsedSeconds);
      sendError(res, `Please wait ${remainingCooldown} second(s) before requesting another code.`, 429);
      return;
    }

    // Check max resends
    if (challenge.resendCount >= challenge.maxResends) {
      sendError(res, 'Maximum resend limit reached for this session. Please wait or try again later.', 403);
      return;
    }

    // Generate new OTP and reset expiration
    const rawOtp = RecoveryCryptoService.generateOTP();
    const otpHash = RecoveryCryptoService.hashOTP(rawOtp);
    const expiresAt = new Date(Date.now() + config.recovery.otpExpiryMinutes * 60 * 1000);

    challenge.otpHash = otpHash;
    challenge.expiresAt = expiresAt;
    challenge.resendCount += 1;
    challenge.lastResentAt = new Date();
    await challenge.save();

    // Dispatch OTP
    let deliveryResult = { success: false, deliveryStatus: 'failed' as any };
    if (challenge.method === 'email') {
      const user = await User.findById(challenge.userId);
      deliveryResult = await EmailService.sendOTPEmail(challenge.identifier, rawOtp, user?.name);
    } else {
      deliveryResult = await SMSService.sendOTPSMS(challenge.identifier, rawOtp);
    }

    await recordAudit({
      userId: challenge.userId,
      eventType: 'OTP_RESENT',
      method: challenge.method,
      identifierMasked: challenge.identifierMasked,
      deliveryStatus: deliveryResult.deliveryStatus,
      details: { resendCount: challenge.resendCount },
      req,
    });

    sendSuccess(
      res,
      {
        message: 'A new verification code has been dispatched.',
        resendCount: challenge.resendCount,
        maxResends: challenge.maxResends,
        resendCooldownSeconds: config.recovery.resendCooldownSeconds,
      },
      'Verification code resent successfully.'
    );
  } catch (error: any) {
    sendError(res, error.message || 'Failed to resend verification code', 500);
  }
};

/**
 * API 4: Complete Password Reset
 * POST /api/auth/forgot-password/complete-reset
 */
export const completePasswordReset = async (req: Request, res: Response): Promise<void> => {
  try {
    const { resetToken } = req.body as { resetToken: string };

    const tokenHash = RecoveryCryptoService.hashResetToken(resetToken);

    // Locate active verified challenge
    const challenge = await PasswordRecoveryChallenge.findOne({
      resetTokenHash: tokenHash,
      status: 'verified',
      resetTokenExpiresAt: { $gt: new Date() },
    });

    if (!challenge) {
      sendError(res, 'Invalid, already consumed, or expired reset authorization token.', 400);
      return;
    }

    const user = await User.findById(challenge.userId);
    if (!user) {
      sendError(res, 'User account associated with this challenge could not be located.', 404);
      return;
    }

    // -------------------------------------------------------------
    // TEMPORARY PASSWORD GENERATION
    // STRICT RULE: Contains ONLY [A-Za-z] uppercase and lowercase letters.
    // Length: 22 characters.
    // -------------------------------------------------------------
    const tempPassword = RecoveryCryptoService.generateTemporaryPassword(22);

    // Cryptographically hash before storing in MongoDB
    const passwordHash = await AuthService.hashPassword(tempPassword);

    // Update User model with mandatory change flag
    user.passwordHash = passwordHash;
    user.mustChangePassword = true;
    await user.save();

    // Consume challenge atomically so token cannot be reused
    challenge.status = 'consumed';
    challenge.consumedAt = new Date();
    challenge.resetTokenHash = undefined;
    await challenge.save();

    // Deliver temporary password through the verified channel
    let deliveryResult = { success: false, deliveryStatus: 'failed' as any };
    if (challenge.method === 'email') {
      deliveryResult = await EmailService.sendTemporaryPasswordEmail(challenge.identifier, tempPassword, user.name);
    } else {
      deliveryResult = await SMSService.sendTemporaryPasswordSMS(challenge.identifier, tempPassword);
    }

    await recordAudit({
      userId: user._id,
      eventType: 'RESET_COMPLETED',
      method: challenge.method,
      identifierMasked: challenge.identifierMasked,
      deliveryStatus: deliveryResult.deliveryStatus,
      req,
    });

    // NEVER return the temporary password in the API response!
    sendSuccess(
      res,
      {
        deliveryStatus: deliveryResult.deliveryStatus,
        identifierMasked: challenge.identifierMasked,
        method: challenge.method,
      },
      'Temporary password has been generated and dispatched to your verified contact method. Please check your inbox and log in to set a new password.'
    );
  } catch (error: any) {
    sendError(res, error.message || 'Failed to complete password reset', 500);
  }
};

/**
 * API 5: Change Password (Mandatory or User-Initiated)
 * POST /api/auth/change-password
 */
export const changePassword = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required.', 401);
      return;
    }

    const { currentPassword, newPassword } = req.body;

    const user = await User.findById(req.user.userId).select('+passwordHash');
    if (!user || !user.passwordHash) {
      sendError(res, 'User account not found or does not have a local password.', 404);
      return;
    }

    // Verify current / temporary password
    const isCurrentValid = await AuthService.comparePassword(currentPassword, user.passwordHash);
    if (!isCurrentValid) {
      sendError(res, 'Current password is incorrect.', 400);
      return;
    }

    // Ensure new password is not identical to current password
    const isSamePassword = await AuthService.comparePassword(newPassword, user.passwordHash);
    if (isSamePassword) {
      sendError(res, 'New password cannot be identical to your current or temporary password.', 400);
      return;
    }

    // Hash and store new permanent password
    const newPasswordHash = await AuthService.hashPassword(newPassword);
    user.passwordHash = newPasswordHash;
    user.mustChangePassword = false;
    await user.save();

    // Issue updated token with mustChangePassword = false, preserving active sessionId
    const token = AuthService.generateToken({
      userId: user._id.toString(),
      email: user.email,
      role: user.role,
      username: user.username,
      mustChangePassword: false,
      sessionId: req.user.sessionId,
    });

    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    sendSuccess(
      res,
      {
        token,
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          username: user.username,
          role: user.role,
          mustChangePassword: false,
        },
      },
      'Password changed successfully. You now have full access to the platform.'
    );
  } catch (error: any) {
    sendError(res, error.message || 'Failed to change password', 500);
  }
};
