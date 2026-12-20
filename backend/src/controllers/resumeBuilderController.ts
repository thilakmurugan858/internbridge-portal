import { Response } from 'express';
import { Resume } from '../models/Resume';
import { ResumeGenerationRequest } from '../models/ResumeGenerationRequest';
import { ResumeVersion, ResumeDownloadHistory } from '../models/ResumeVersion';
import { StudentProfile } from '../models/StudentProfile';
import { User } from '../models/User';
import { SubscriptionService } from '../services/subscriptionService';
import { RecoveryCryptoService } from '../services/recoveryCryptoService';
import { EmailService } from '../services/emailService';
import { RazorpayService } from '../services/razorpayService';
import { ResumePdfService } from '../services/resumePdfService';
import { config } from '../config/env';
import { sendSuccess, sendError } from '../utils/apiResponse';
import { AuthRequest } from '../types';

const RESUME_PRICE_INR = 50;
const RESUME_PRICE_PAISE = 5000;
const ELIGIBLE_PLANS = new Set(['BRONZE', 'SILVER', 'GOLD']);

async function checkPremiumEligibility(userId: string) {
  const sub = await SubscriptionService.getOrCreateActiveSubscription(userId);
  const isEligible = sub.status === 'ACTIVE' && ELIGIBLE_PLANS.has(sub.plan);
  return { isEligible, subscription: sub };
}

/**
 * GET /api/resume-builder/eligibility
 */
export const getEligibility = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user || req.user.role !== 'student') {
      sendError(res, 'Only students can access the Premium Resume Builder.', 403);
      return;
    }

    const { isEligible, subscription } = await checkPremiumEligibility(req.user.userId);
    sendSuccess(res, {
      eligible: isEligible,
      currentPlan: subscription.plan,
      pricePerGenerationInr: RESUME_PRICE_INR,
      eligiblePlans: ['BRONZE', 'SILVER', 'GOLD'],
    });
  } catch (error: any) {
    sendError(res, error.message || 'Failed to check eligibility', 500);
  }
};

/**
 * GET /api/resume-builder/draft
 */
export const getResumeDraft = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user || req.user.role !== 'student') {
      sendError(res, 'Only students can access resume drafts.', 403);
      return;
    }

    let resume = await Resume.findOne({ userId: req.user.userId });
    if (!resume) {
      const user = await User.findById(req.user.userId);
      resume = await Resume.create({
        userId: req.user.userId,
        personalInfo: {
          fullName: user?.name || '',
          email: user?.email || '',
          phone: user?.phone || '',
          location: user?.location || '',
        },
      });
    }

    sendSuccess(res, { resume });
  } catch (error: any) {
    sendError(res, error.message || 'Failed to load resume draft', 500);
  }
};

/**
 * PUT /api/resume-builder/draft
 */
export const saveResumeDraft = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user || req.user.role !== 'student') {
      sendError(res, 'Only students can save resume drafts.', 403);
      return;
    }

    const { isEligible } = await checkPremiumEligibility(req.user.userId);
    if (!isEligible) {
      sendError(res, 'Active Bronze, Silver, or Gold subscription required to use Resume Builder.', 403);
      return;
    }

    const allowedFields = [
      'template',
      'accentColor',
      'fontFamily',
      'personalInfo',
      'summary',
      'education',
      'technicalSkills',
      'softSkills',
      'workExperience',
      'internships',
      'projects',
      'certifications',
      'achievements',
      'languages',
      'socialLinks',
      'references',
    ];

    const updateData: Record<string, any> = {};
    for (const key of allowedFields) {
      if (req.body[key] !== undefined) {
        updateData[key] = req.body[key];
      }
    }

    const resume = await Resume.findOneAndUpdate(
      { userId: req.user.userId },
      { $set: updateData },
      { new: true, upsert: true }
    );

    sendSuccess(res, { resume }, 'Resume draft saved.');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to save resume draft', 500);
  }
};

/**
 * POST /api/resume-builder/request-otp
 */
export const requestGenerationOtp = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user || req.user.role !== 'student') {
      sendError(res, 'Only students can generate resumes.', 403);
      return;
    }

    const { isEligible } = await checkPremiumEligibility(req.user.userId);
    if (!isEligible) {
      sendError(res, 'Active Bronze, Silver, or Gold subscription required.', 403);
      return;
    }

    const resume = await Resume.findOne({ userId: req.user.userId });
    if (!resume || !resume.personalInfo?.fullName || !resume.personalInfo?.email) {
      sendError(res, 'Please complete your full name and email in the resume form before generating.', 400);
      return;
    }

    const user = await User.findById(req.user.userId);
    if (!user) {
      sendError(res, 'User not found', 404);
      return;
    }

    // Rate limit: max 3 OTP sends per hour
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const recentCount = await ResumeGenerationRequest.countDocuments({
      userId: req.user.userId,
      createdAt: { $gte: oneHourAgo },
    });
    if (recentCount >= 3) {
      sendError(res, 'Maximum 3 resume OTP requests per hour reached. Please try again later.', 429);
      return;
    }

    const rawOtp = RecoveryCryptoService.generateOTP();
    const otpHash = RecoveryCryptoService.hashOTP(rawOtp);
    const otpExpiresAt = new Date(Date.now() + 5 * 60 * 1000);

    const genReq = await ResumeGenerationRequest.create({
      userId: req.user.userId,
      resumeId: resume._id,
      template: resume.template || 'classic',
      status: 'OTP_PENDING',
      otpHash,
      otpExpiresAt,
      otpAttempts: 0,
      maxOtpAttempts: 5,
      amountInr: RESUME_PRICE_INR,
      amountPaise: RESUME_PRICE_PAISE,
      currency: 'INR',
    });

    const emailRes = await EmailService.sendOTPEmail(user.email, rawOtp, user.name);
    if (!emailRes.success) {
      sendError(res, 'Failed to send verification OTP email. Please check SMTP configuration.', 502);
      return;
    }

    sendSuccess(res, {
      requestId: genReq._id,
      emailMasked: RecoveryCryptoService.maskEmail(user.email),
      expiresInSeconds: 300,
    }, 'Verification OTP sent to your registered email.');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to request OTP', 500);
  }
};

/**
 * POST /api/resume-builder/verify-otp
 */
export const verifyGenerationOtp = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const { requestId, otp } = req.body as { requestId: string; otp: string };
    const genReq = await ResumeGenerationRequest.findOne({
      _id: requestId,
      userId: req.user.userId,
    });

    if (!genReq || genReq.status !== 'OTP_PENDING') {
      sendError(res, 'Invalid or already verified resume generation request.', 400);
      return;
    }

    if (genReq.otpExpiresAt < new Date()) {
      genReq.status = 'FAILED';
      genReq.failureReason = 'OTP expired';
      await genReq.save();
      sendError(res, 'OTP has expired. Please request a new one.', 400);
      return;
    }

    if (genReq.otpAttempts >= genReq.maxOtpAttempts) {
      genReq.status = 'FAILED';
      genReq.failureReason = 'Max OTP attempts exceeded';
      await genReq.save();
      sendError(res, 'Maximum OTP verification attempts exceeded.', 403);
      return;
    }

    const valid = RecoveryCryptoService.verifyOTP(otp, genReq.otpHash);
    if (!valid) {
      genReq.otpAttempts += 1;
      await genReq.save();
      sendError(res, `Invalid OTP. ${genReq.maxOtpAttempts - genReq.otpAttempts} attempt(s) remaining.`, 400);
      return;
    }

    genReq.status = 'OTP_VERIFIED';
    genReq.otpVerifiedAt = new Date();
    await genReq.save();

    sendSuccess(res, {
      requestId: genReq._id,
      status: genReq.status,
      amountInr: RESUME_PRICE_INR,
    }, 'OTP verified. You may now proceed to ₹50 payment.');
  } catch (error: any) {
    sendError(res, error.message || 'OTP verification failed', 500);
  }
};

/**
 * POST /api/resume-builder/create-order
 */
export const createResumePaymentOrder = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const { requestId } = req.body as { requestId: string };
    const genReq = await ResumeGenerationRequest.findOne({
      _id: requestId,
      userId: req.user.userId,
    });

    if (!genReq || genReq.status !== 'OTP_VERIFIED') {
      sendError(res, 'OTP verification is required before creating a payment order.', 400);
      return;
    }

    const order = await RazorpayService.createOrder({
      amountPaise: RESUME_PRICE_PAISE,
      currency: 'INR',
      receipt: `res_${req.user.userId.slice(-6)}_${Date.now()}`,
      notes: {
        userId: req.user.userId,
        requestId: genReq._id.toString(),
        purpose: 'RESUME_GENERATION',
      },
    });

    genReq.razorpayOrderId = order.id;
    genReq.status = 'PAYMENT_PENDING';
    await genReq.save();

    sendSuccess(res, {
      requestId: genReq._id,
      orderId: order.id,
      amountPaise: RESUME_PRICE_PAISE,
      amountInr: RESUME_PRICE_INR,
      currency: 'INR',
      razorpayKeyId: config.razorpay.keyId || 'rzp_test_simulated',
      isSimulated: order.isSimulated,
    });
  } catch (error: any) {
    sendError(res, error.message || 'Failed to create Razorpay order', 500);
  }
};

/**
 * POST /api/resume-builder/verify-payment
 */
export const verifyResumePaymentAndGenerate = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const { requestId, razorpayOrderId, razorpayPaymentId, razorpaySignature, versionName } = req.body;

    const genReq = await ResumeGenerationRequest.findOne({
      _id: requestId,
      userId: req.user.userId,
      razorpayOrderId,
    });

    if (!genReq) {
      sendError(res, 'Resume payment order not found for this account.', 404);
      return;
    }

    if (genReq.status === 'GENERATED' && genReq.versionId) {
      const existingVersion = await ResumeVersion.findById(genReq.versionId);
      sendSuccess(res, { version: existingVersion }, 'Resume already generated for this payment.');
      return;
    }

    const isSigValid = RazorpayService.verifyPaymentSignature({
      orderId: razorpayOrderId,
      paymentId: razorpayPaymentId,
      signature: razorpaySignature,
    });

    if (!isSigValid) {
      genReq.status = 'FAILED';
      genReq.failureReason = 'Invalid Razorpay signature';
      await genReq.save();
      sendError(res, 'Payment verification failed: invalid signature.', 400);
      return;
    }

    // Atomic transition PAYMENT_PENDING -> PAID
    const paidReq = await ResumeGenerationRequest.findOneAndUpdate(
      { _id: genReq._id, status: { $in: ['PAYMENT_PENDING', 'PAID'] } },
      {
        $set: {
          status: 'PAID',
          razorpayPaymentId,
          razorpaySignature,
          paidAt: new Date(),
        },
      },
      { new: true }
    );

    if (!paidReq) {
      sendError(res, 'Concurrent or invalid payment state.', 409);
      return;
    }

    const resume = await Resume.findById(paidReq.resumeId);
    if (!resume) {
      sendError(res, 'Resume data not found.', 404);
      return;
    }

    const pdfBuffer = await ResumePdfService.generateResumePDFBuffer(resume);
    const pdfBase64 = pdfBuffer.toString('base64');

    // Unset previous default
    await ResumeVersion.updateMany({ userId: req.user.userId, isDefault: true }, { isDefault: false });

    const count = await ResumeVersion.countDocuments({ userId: req.user.userId });
    const version = await ResumeVersion.create({
      userId: req.user.userId,
      resumeId: resume._id,
      generationRequestId: paidReq._id,
      versionName: versionName || `Resume v${count + 1} (${resume.template})`,
      template: resume.template,
      pdfBase64,
      isDefault: true,
      snapshot: resume.toObject(),
    });

    paidReq.status = 'GENERATED';
    paidReq.versionId = version._id as any;
    await paidReq.save();

    await StudentProfile.findOneAndUpdate(
      { userId: req.user.userId },
      { $set: { resumeUrl: `/api/resume-builder/versions/${version._id}/download` } }
    );

    sendSuccess(res, { version }, 'Payment verified and resume PDF generated!');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to verify payment and generate resume', 500);
  }
};

/**
 * GET /api/resume-builder/history
 */
export const getResumeHistory = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const [versions, requests, downloads] = await Promise.all([
      ResumeVersion.find({ userId: req.user.userId }).select('-pdfBase64').sort({ createdAt: -1 }),
      ResumeGenerationRequest.find({ userId: req.user.userId }).select('-otpHash').sort({ createdAt: -1 }),
      ResumeDownloadHistory.find({ userId: req.user.userId }).sort({ downloadedAt: -1 }).limit(50),
    ]);

    sendSuccess(res, { versions, requests, downloads });
  } catch (error: any) {
    sendError(res, error.message || 'Failed to load resume history', 500);
  }
};

/**
 * GET /api/resume-builder/versions/:id/download
 */
export const downloadResumeVersion = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const version = await ResumeVersion.findById(req.params.id);
    if (!version) {
      sendError(res, 'Resume version not found', 404);
      return;
    }

    if (version.userId.toString() !== req.user.userId && req.user.role !== 'admin') {
      sendError(res, 'Access denied: you do not own this resume.', 403);
      return;
    }

    await ResumeDownloadHistory.create({
      userId: req.user.userId,
      versionId: version._id,
    });

    const pdfBuffer = Buffer.from(version.pdfBase64, 'base64');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${version.versionName.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf"`);
    res.send(pdfBuffer);
  } catch (error: any) {
    sendError(res, error.message || 'Failed to download resume', 500);
  }
};

/**
 * PATCH /api/resume-builder/versions/:id/default
 */
export const setDefaultResumeVersion = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const version = await ResumeVersion.findOne({ _id: req.params.id, userId: req.user.userId });
    if (!version) {
      sendError(res, 'Resume version not found', 404);
      return;
    }

    await ResumeVersion.updateMany({ userId: req.user.userId }, { isDefault: false });
    version.isDefault = true;
    await version.save();

    await StudentProfile.findOneAndUpdate(
      { userId: req.user.userId },
      { $set: { resumeUrl: `/api/resume-builder/versions/${version._id}/download` } }
    );

    sendSuccess(res, { version }, 'Default resume updated.');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to update default resume', 500);
  }
};

/**
 * DELETE /api/resume-builder/versions/:id
 */
export const deleteResumeVersion = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const deleted = await ResumeVersion.findOneAndDelete({ _id: req.params.id, userId: req.user.userId });
    if (!deleted) {
      sendError(res, 'Resume version not found', 404);
      return;
    }

    sendSuccess(res, null, 'Resume version deleted.');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to delete resume version', 500);
  }
};
