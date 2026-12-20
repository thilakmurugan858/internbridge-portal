import { Request, Response } from 'express';
import { User } from '../models/User';
import { LanguageChangeRequest } from '../models/LanguageChangeRequest';
import { LanguageAuditLog } from '../models/LanguageAuditLog';
import { RecoveryCryptoService } from '../services/recoveryCryptoService';
import { EmailService } from '../services/emailService';
import { sendSuccess, sendError } from '../utils/apiResponse';
import { AuthRequest } from '../types';

export const SUPPORTED_LANGUAGES = [
  { code: 'en', name: 'English', nativeName: 'English', requiresOtp: false },
  { code: 'es', name: 'Spanish', nativeName: 'Español', requiresOtp: false },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', requiresOtp: false },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português', requiresOtp: false },
  { code: 'zh-CN', name: 'Chinese (Simplified)', nativeName: '简体中文', requiresOtp: false },
  { code: 'fr', name: 'French', nativeName: 'Français', requiresOtp: true },
] as const;

const VALID_CODES = new Set(SUPPORTED_LANGUAGES.map((l) => l.code));

const recordLanguageAudit = async (params: {
  userId: any;
  previousLanguage: string;
  newLanguage: string;
  verificationMethod: 'immediate' | 'french_otp';
  verificationStatus: 'success' | 'failed' | 'expired';
  req: Request;
}) => {
  try {
    const { browser, os, device } = RecoveryCryptoService.parseUserAgent(
      params.req.headers['user-agent'] as string
    );
    await LanguageAuditLog.create({
      userId: params.userId,
      previousLanguage: params.previousLanguage,
      newLanguage: params.newLanguage,
      verificationMethod: params.verificationMethod,
      verificationStatus: params.verificationStatus,
      ipAddress: params.req.ip,
      userAgent: params.req.headers['user-agent'],
      browser,
      os,
      device,
    });
  } catch (err) {
    console.error('[LanguageAudit] Failed to record audit:', err);
  }
};

/**
 * GET /api/language/supported
 */
export const getSupportedLanguages = (_req: Request, res: Response): void => {
  sendSuccess(res, { languages: SUPPORTED_LANGUAGES });
};

/**
 * GET /api/language/preference
 */
export const getLanguagePreference = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const user = await User.findById(req.user.userId);
    if (!user) {
      sendError(res, 'User not found', 404);
      return;
    }

    sendSuccess(res, { preferredLanguage: user.preferredLanguage || 'en' });
  } catch (error: any) {
    sendError(res, error.message || 'Failed to fetch language preference', 500);
  }
};

/**
 * POST /api/language/change
 * Immediate for en, es, hi, pt, zh-CN.
 * Requires purpose-specific Email OTP for fr (unless already fr).
 */
export const requestLanguageChange = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const { language } = req.body as { language: string };
    if (!language || !VALID_CODES.has(language as any)) {
      sendError(res, 'Unsupported language code.', 400);
      return;
    }

    const user = await User.findById(req.user.userId);
    if (!user) {
      sendError(res, 'User not found', 404);
      return;
    }

    const previousLanguage = user.preferredLanguage || 'en';

    // If already using the requested language, no-op without unnecessary OTP
    if (previousLanguage === language) {
      sendSuccess(res, {
        preferredLanguage: language,
        requiresOtp: false,
      }, 'Language preference is already set.');
      return;
    }

    // Immediate switch for non-French languages
    if (language !== 'fr') {
      user.preferredLanguage = language as any;
      await user.save();

      await recordLanguageAudit({
        userId: user._id,
        previousLanguage,
        newLanguage: language,
        verificationMethod: 'immediate',
        verificationStatus: 'success',
        req,
      });

      sendSuccess(res, {
        preferredLanguage: language,
        requiresOtp: false,
      }, 'Language preference updated.');
      return;
    }

    // French ('fr') requires purpose-specific Email OTP verification
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const recentCount = await LanguageChangeRequest.countDocuments({
      userId: user._id,
      createdAt: { $gte: oneHourAgo },
    });
    if (recentCount >= 3) {
      sendError(res, 'Maximum 3 French verification OTP requests per hour reached. Please try again later.', 429);
      return;
    }

    // Invalidate any previous pending requests
    await LanguageChangeRequest.updateMany(
      { userId: user._id, status: 'pending' },
      { status: 'expired' }
    );

    const rawOtp = RecoveryCryptoService.generateOTP();
    const otpHash = RecoveryCryptoService.hashOTP(rawOtp);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    const changeReq = await LanguageChangeRequest.create({
      userId: user._id,
      previousLanguage,
      targetLanguage: 'fr',
      otpHash,
      expiresAt,
      attemptsCount: 0,
      maxAttempts: 5,
      status: 'pending',
    });

    const emailRes = await EmailService.sendOTPEmail(user.email, rawOtp, user.name);
    if (!emailRes.success) {
      sendError(res, 'Failed to send French verification OTP email. Please check SMTP configuration.', 502);
      return;
    }

    sendSuccess(res, {
      requiresOtp: true,
      requestId: changeReq._id,
      emailMasked: RecoveryCryptoService.maskEmail(user.email),
      expiresInSeconds: 300,
    }, 'Verification OTP sent to your registered email to enable French.');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to process language change', 500);
  }
};

/**
 * POST /api/language/french/verify-otp
 */
export const verifyFrenchOtp = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const { requestId, otp } = req.body as { requestId: string; otp: string };
    const changeReq = await LanguageChangeRequest.findOne({
      _id: requestId,
      userId: req.user.userId,
      status: 'pending',
    });

    if (!changeReq) {
      sendError(res, 'Invalid or expired French verification request.', 400);
      return;
    }

    if (changeReq.expiresAt < new Date()) {
      changeReq.status = 'expired';
      await changeReq.save();

      await recordLanguageAudit({
        userId: req.user.userId,
        previousLanguage: changeReq.previousLanguage,
        newLanguage: 'fr',
        verificationMethod: 'french_otp',
        verificationStatus: 'expired',
        req,
      });

      sendError(res, 'OTP has expired. Please request a new code.', 400);
      return;
    }

    if (changeReq.attemptsCount >= changeReq.maxAttempts) {
      changeReq.status = 'locked';
      await changeReq.save();
      sendError(res, 'Maximum OTP verification attempts exceeded.', 403);
      return;
    }

    const valid = RecoveryCryptoService.verifyOTP(otp, changeReq.otpHash);
    if (!valid) {
      changeReq.attemptsCount += 1;
      if (changeReq.attemptsCount >= changeReq.maxAttempts) {
        changeReq.status = 'locked';
      }
      await changeReq.save();

      await recordLanguageAudit({
        userId: req.user.userId,
        previousLanguage: changeReq.previousLanguage,
        newLanguage: 'fr',
        verificationMethod: 'french_otp',
        verificationStatus: 'failed',
        req,
      });

      sendError(res, `Invalid OTP. ${Math.max(0, changeReq.maxAttempts - changeReq.attemptsCount)} attempt(s) remaining.`, 400);
      return;
    }

    // Verified: atomically update user's preferredLanguage to 'fr'
    changeReq.status = 'verified';
    await changeReq.save();

    await User.findByIdAndUpdate(req.user.userId, { $set: { preferredLanguage: 'fr' } });

    await recordLanguageAudit({
      userId: req.user.userId,
      previousLanguage: changeReq.previousLanguage,
      newLanguage: 'fr',
      verificationMethod: 'french_otp',
      verificationStatus: 'success',
      req,
    });

    sendSuccess(res, { preferredLanguage: 'fr' }, 'French language enabled successfully.');
  } catch (error: any) {
    sendError(res, error.message || 'French OTP verification failed', 500);
  }
};

/**
 * GET /api/language/history
 */
export const getLanguageHistory = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const history = await LanguageAuditLog.find({ userId: req.user.userId })
      .sort({ createdAt: -1 })
      .limit(50);

    sendSuccess(res, { history });
  } catch (error: any) {
    sendError(res, error.message || 'Failed to fetch language history', 500);
  }
};
