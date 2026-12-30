import crypto from 'crypto';
import { Request, Response } from 'express';
import { AuthRequest } from '../types';
import { sendError, sendSuccess } from '../utils/apiResponse';
import { LoginOtpChallenge } from '../models/LoginOtpChallenge';
import { LoginActivity } from '../models/LoginActivity';
import { UserSession } from '../models/UserSession';
import { User } from '../models/User';
import { RecoveryCryptoService } from '../services/recoveryCryptoService';
import { EmailService } from '../services/emailService';
import { AuthService } from '../services/authService';
import { EnvironmentAuthService } from '../services/environmentAuthService';
import { config } from '../config/env';

const OTP_EXPIRY_MINUTES = 5;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_RESENDS = 3;

export const verifyLoginOtp = async (req: Request, res: Response): Promise<void> => {
  try {
    const { challengeId, otp } = req.body;
    if (!challengeId || !otp) {
      sendError(res, 'Challenge ID and OTP are required.', 400);
      return;
    }

    const challenge = await LoginOtpChallenge.findById(challengeId);
    if (!challenge) {
      sendError(res, 'Invalid or expired verification challenge.', 400);
      return;
    }

    if (challenge.status !== 'pending') {
      sendError(res, 'This verification code has already been used or invalidated.', 400);
      return;
    }

    if (challenge.expiresAt.getTime() < Date.now()) {
      challenge.status = 'expired';
      await challenge.save();
      if (challenge.loginActivityId) {
        await LoginActivity.findByIdAndUpdate(challenge.loginActivityId, {
          status: 'failed',
          verificationStatus: 'failed',
          failureReason: 'OTP expired',
        });
      }
      sendError(res, 'Verification code has expired. Please log in again.', 400);
      return;
    }

    if (challenge.attemptsCount >= challenge.maxAttempts) {
      challenge.status = 'failed';
      await challenge.save();
      if (challenge.loginActivityId) {
        await LoginActivity.findByIdAndUpdate(challenge.loginActivityId, {
          status: 'failed',
          verificationStatus: 'failed',
          failureReason: 'Maximum OTP attempts exceeded',
        });
      }
      sendError(res, 'Maximum verification attempts exceeded. Please log in again.', 429);
      return;
    }

    const incomingHash = RecoveryCryptoService.hashOTP(String(otp).trim());
    const incomingBuf = Buffer.from(incomingHash, 'utf8');
    const storedBuf = Buffer.from(challenge.otpHash, 'utf8');
    const isHashMatch =
      incomingBuf.length === storedBuf.length && crypto.timingSafeEqual(incomingBuf, storedBuf);

    if (!isHashMatch) {
      const updated = await LoginOtpChallenge.findOneAndUpdate(
        { _id: challenge._id, status: 'pending' },
        { $inc: { attemptsCount: 1 } },
        { new: true }
      );
      const remaining = Math.max(0, (updated?.maxAttempts || 5) - (updated?.attemptsCount || 0));
      if (remaining === 0) {
        await LoginOtpChallenge.findByIdAndUpdate(challenge._id, { status: 'failed' });
        if (challenge.loginActivityId) {
          await LoginActivity.findByIdAndUpdate(challenge.loginActivityId, {
            status: 'failed',
            verificationStatus: 'failed',
            failureReason: 'Maximum OTP attempts exceeded',
          });
        }
      }
      sendError(res, `Invalid verification code. ${remaining} attempt(s) remaining.`, 400);
      return;
    }

    // Atomic transition to verified to prevent replay / concurrent verification
    const verifiedChallenge = await LoginOtpChallenge.findOneAndUpdate(
      { _id: challenge._id, status: 'pending' },
      { $set: { status: 'verified' } },
      { new: true }
    );

    if (!verifiedChallenge) {
      sendError(res, 'This verification code has already been used.', 400);
      return;
    }

    const user = await User.findById(verifiedChallenge.userId);
    if (!user) {
      sendError(res, 'User account not found.', 404);
      return;
    }

    const envSnapshot = {
      browserName: verifiedChallenge.browserName,
      browserVersion: verifiedChallenge.browserVersion,
      os: verifiedChallenge.os,
      deviceType: verifiedChallenge.deviceType,
      deviceModel: verifiedChallenge.deviceModel,
      ipAddress: verifiedChallenge.ipAddress,
      location: verifiedChallenge.location,
    };

    await EnvironmentAuthService.markDeviceTrusted(
      user._id.toString(),
      verifiedChallenge.deviceFingerprint,
      envSnapshot
    );

    const sessionId = await EnvironmentAuthService.createSession(
      user._id.toString(),
      verifiedChallenge.deviceFingerprint,
      envSnapshot,
      true
    );

    if (verifiedChallenge.loginActivityId) {
      await LoginActivity.findByIdAndUpdate(verifiedChallenge.loginActivityId, {
        status: 'success',
        verificationStatus: 'verified',
        isTrustedDevice: true,
        sessionId,
      });
    }

    const token = AuthService.generateToken({
      userId: user._id.toString(),
      email: user.email,
      role: user.role,
      username: user.username,
      mustChangePassword: Boolean(user.mustChangePassword),
      sessionId,
    });

    res.cookie('token', token, {
      httpOnly: true,
      secure: config.nodeEnv === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    sendSuccess(
      res,
      {
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          username: user.username,
          avatarUrl: user.avatarUrl,
          mustChangePassword: Boolean(user.mustChangePassword),
          preferredLanguage: user.preferredLanguage || 'en',
        },
        token,
        sessionId,
      },
      'Environment verified. Logged in successfully.'
    );
  } catch (error: any) {
    sendError(res, error.message || 'Failed to verify login OTP.', 500);
  }
};

export const resendLoginOtp = async (req: Request, res: Response): Promise<void> => {
  try {
    const { challengeId } = req.body;
    if (!challengeId) {
      sendError(res, 'Challenge ID is required.', 400);
      return;
    }

    const challenge = await LoginOtpChallenge.findById(challengeId);
    if (!challenge || challenge.status !== 'pending') {
      sendError(res, 'Invalid or expired verification challenge.', 400);
      return;
    }

    if (challenge.expiresAt.getTime() < Date.now()) {
      challenge.status = 'expired';
      await challenge.save();
      if (challenge.loginActivityId) {
        await LoginActivity.findByIdAndUpdate(challenge.loginActivityId, {
          status: 'failed',
          verificationStatus: 'failed',
          failureReason: 'OTP expired',
        });
      }
      sendError(res, 'Verification code has expired. Please log in again.', 400);
      return;
    }

    if (challenge.resendCount >= MAX_RESENDS) {
      sendError(res, 'Maximum OTP resend limit reached. Please log in again.', 429);
      return;
    }

    const elapsedSeconds = Math.floor((Date.now() - challenge.lastResendAt.getTime()) / 1000);
    if (elapsedSeconds < RESEND_COOLDOWN_SECONDS) {
      const remaining = RESEND_COOLDOWN_SECONDS - elapsedSeconds;
      sendError(res, `Please wait ${remaining} second(s) before requesting another code.`, 429);
      return;
    }

    const user = await User.findById(challenge.userId);
    if (!user) {
      sendError(res, 'User not found.', 404);
      return;
    }

    const rawOtp = RecoveryCryptoService.generateOTP();
    const deliveryResult = await EmailService.sendOTPEmail(user.email, rawOtp, user.name);
    if (!deliveryResult.success) {
      const deliveryFailure = EmailService.getDeliveryFailure(deliveryResult);
      sendError(res, deliveryFailure.message, deliveryFailure.statusCode);
      return;
    }

    challenge.otpHash = RecoveryCryptoService.hashOTP(rawOtp);
    challenge.expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);
    challenge.resendCount += 1;
    challenge.lastResendAt = new Date();
    await challenge.save();

    sendSuccess(
      res,
      {
        challengeId: challenge._id,
        expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
        resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
      },
      'A new verification code has been sent to your email.'
    );
  } catch (error: any) {
    sendError(res, error.message || 'Failed to resend login OTP.', 500);
  }
};

export const getLoginHistory = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthorized', 401);
      return;
    }

    const history = await LoginActivity.find({ userId: req.user.userId })
      .sort({ loginAt: -1 })
      .limit(50)
      .lean();

    sendSuccess(res, { history }, 'Login history retrieved successfully.');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to retrieve login history.', 500);
  }
};

export const getActiveSessions = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthorized', 401);
      return;
    }

    const sessions = await UserSession.find({
      userId: req.user.userId,
      isRevoked: false,
      expiresAt: { $gt: new Date() },
    })
      .sort({ lastActivityAt: -1 })
      .lean();

    const formatted = sessions.map((s) => ({
      ...s,
      isCurrent: Boolean(req.user?.sessionId && s.sessionId === req.user.sessionId),
    }));

    sendSuccess(res, { sessions: formatted }, 'Active sessions retrieved successfully.');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to retrieve active sessions.', 500);
  }
};

export const revokeSession = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthorized', 401);
      return;
    }

    const { sessionId } = req.params;
    const session = await UserSession.findOneAndUpdate(
      { sessionId, userId: req.user.userId, isRevoked: false },
      { $set: { isRevoked: true, revokedAt: new Date() } },
      { new: true }
    );

    if (!session) {
      sendError(res, 'Active session not found.', 404);
      return;
    }

    sendSuccess(res, { sessionId }, 'Session revoked successfully.');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to revoke session.', 500);
  }
};

export const revokeOtherSessions = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Unauthorized', 401);
      return;
    }

    const filter: any = {
      userId: req.user.userId,
      isRevoked: false,
    };

    if (req.user.sessionId) {
      filter.sessionId = { $ne: req.user.sessionId };
    }

    const result = await UserSession.updateMany(filter, {
      $set: { isRevoked: true, revokedAt: new Date() },
    });

    sendSuccess(
      res,
      { revokedCount: result.modifiedCount },
      'Signed out from all other devices.'
    );
  } catch (error: any) {
    sendError(res, error.message || 'Failed to sign out from other devices.', 500);
  }
};
