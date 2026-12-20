import mongoose, { Document, Schema } from 'mongoose';

export type ResumeGenStatus =
  | 'OTP_PENDING'
  | 'OTP_VERIFIED'
  | 'PAYMENT_PENDING'
  | 'PAID'
  | 'GENERATED'
  | 'FAILED';

export interface IResumeGenerationRequest extends Document {
  userId: mongoose.Types.ObjectId;
  resumeId: mongoose.Types.ObjectId;
  template: 'classic' | 'modern' | 'technical' | 'fresher';
  status: ResumeGenStatus;
  // Purpose-specific OTP fields
  otpHash: string;
  otpExpiresAt: Date;
  otpAttempts: number;
  maxOtpAttempts: number;
  resendCount: number;
  lastResentAt?: Date;
  otpVerifiedAt?: Date;
  // ₹50 Razorpay payment fields
  amountInr: number;
  amountPaise: number;
  currency: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  razorpaySignature?: string;
  paidAt?: Date;
  versionId?: mongoose.Types.ObjectId;
  failureReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ResumeGenerationRequestSchema = new Schema<IResumeGenerationRequest>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    resumeId: { type: Schema.Types.ObjectId, ref: 'Resume', required: true },
    template: {
      type: String,
      enum: ['classic', 'modern', 'technical', 'fresher'],
      default: 'classic',
    },
    status: {
      type: String,
      enum: ['OTP_PENDING', 'OTP_VERIFIED', 'PAYMENT_PENDING', 'PAID', 'GENERATED', 'FAILED'],
      default: 'OTP_PENDING',
      index: true,
    },
    otpHash: { type: String, required: true },
    otpExpiresAt: { type: Date, required: true },
    otpAttempts: { type: Number, default: 0 },
    maxOtpAttempts: { type: Number, default: 5 },
    resendCount: { type: Number, default: 0 },
    lastResentAt: { type: Date },
    otpVerifiedAt: { type: Date },
    amountInr: { type: Number, default: 50 },
    amountPaise: { type: Number, default: 5000 },
    currency: { type: String, default: 'INR' },
    razorpayOrderId: { type: String, index: { sparse: true } },
    razorpayPaymentId: { type: String, index: { sparse: true } },
    razorpaySignature: { type: String },
    paidAt: { type: Date },
    versionId: { type: Schema.Types.ObjectId, ref: 'ResumeVersion' },
    failureReason: { type: String },
  },
  { timestamps: true }
);

ResumeGenerationRequestSchema.index({ userId: 1, createdAt: -1 });

export const ResumeGenerationRequest = mongoose.model<IResumeGenerationRequest>(
  'ResumeGenerationRequest',
  ResumeGenerationRequestSchema
);
