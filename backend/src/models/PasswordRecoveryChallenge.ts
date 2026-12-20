import mongoose, { Document, Schema } from 'mongoose';

export type RecoveryMethod = 'email' | 'mobile';
export type ChallengeStatus = 'pending' | 'verified' | 'consumed' | 'expired' | 'locked';

export interface IPasswordRecoveryChallenge extends Document {
  userId: mongoose.Types.ObjectId;
  method: RecoveryMethod;
  identifier: string;
  identifierMasked: string;
  otpHash: string;
  expiresAt: Date;
  attemptsCount: number;
  maxAttempts: number;
  resendCount: number;
  maxResends: number;
  lastResentAt?: Date;
  status: ChallengeStatus;
  verifiedAt?: Date;
  consumedAt?: Date;
  resetTokenHash?: string;
  resetTokenExpiresAt?: Date;
  ipAddress?: string;
  userAgent?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PasswordRecoveryChallengeSchema = new Schema<IPasswordRecoveryChallenge>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    method: {
      type: String,
      enum: ['email', 'mobile'],
      required: true,
    },
    identifier: {
      type: String,
      required: true,
      trim: true,
    },
    identifierMasked: {
      type: String,
      required: true,
      trim: true,
    },
    otpHash: {
      type: String,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    attemptsCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxAttempts: {
      type: Number,
      default: 5,
    },
    resendCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxResends: {
      type: Number,
      default: 3,
    },
    lastResentAt: {
      type: Date,
    },
    status: {
      type: String,
      enum: ['pending', 'verified', 'consumed', 'expired', 'locked'],
      default: 'pending',
      index: true,
    },
    verifiedAt: {
      type: Date,
    },
    consumedAt: {
      type: Date,
    },
    resetTokenHash: {
      type: String,
      index: { unique: true, sparse: true },
    },
    resetTokenExpiresAt: {
      type: Date,
    },
    ipAddress: {
      type: String,
      trim: true,
    },
    userAgent: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

PasswordRecoveryChallengeSchema.index({ userId: 1, createdAt: -1 });
PasswordRecoveryChallengeSchema.index({ status: 1, expiresAt: 1 });

export const PasswordRecoveryChallenge = mongoose.model<IPasswordRecoveryChallenge>(
  'PasswordRecoveryChallenge',
  PasswordRecoveryChallengeSchema
);
