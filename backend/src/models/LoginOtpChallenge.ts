import mongoose, { Document, Schema } from 'mongoose';
import { DeviceType } from './LoginActivity';

export interface ILoginOtpChallenge extends Document {
  userId: mongoose.Types.ObjectId;
  email: string;
  authMethod: 'password' | 'google';
  otpHash: string;
  expiresAt: Date;
  attemptsCount: number;
  maxAttempts: number;
  resendCount: number;
  lastResendAt: Date;
  status: 'pending' | 'verified' | 'expired' | 'failed';
  deviceFingerprint: string;
  browserName: string;
  browserVersion: string;
  os: string;
  deviceType: DeviceType;
  deviceModel: string;
  ipAddress: string;
  location: string;
  isNewBrowser: boolean;
  isNewDevice: boolean;
  isNewIp: boolean;
  isSuspicious: boolean;
  loginActivityId?: mongoose.Types.ObjectId;
}

const loginOtpChallengeSchema = new Schema<ILoginOtpChallenge>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    authMethod: { type: String, enum: ['password', 'google'], required: true },
    otpHash: { type: String, required: true },
    expiresAt: { type: Date, required: true, index: true },
    attemptsCount: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    resendCount: { type: Number, default: 0 },
    lastResendAt: { type: Date, default: Date.now },
    status: {
      type: String,
      enum: ['pending', 'verified', 'expired', 'failed'],
      default: 'pending',
      index: true,
    },
    deviceFingerprint: { type: String, required: true },
    browserName: { type: String, default: 'Unknown' },
    browserVersion: { type: String, default: '' },
    os: { type: String, default: 'Unknown' },
    deviceType: {
      type: String,
      enum: ['desktop', 'laptop', 'tablet', 'mobile'],
      default: 'desktop',
    },
    deviceModel: { type: String, default: '' },
    ipAddress: { type: String, default: 'Unknown' },
    location: { type: String, default: 'Unknown Location' },
    isNewBrowser: { type: Boolean, default: false },
    isNewDevice: { type: Boolean, default: false },
    isNewIp: { type: Boolean, default: false },
    isSuspicious: { type: Boolean, default: false },
    loginActivityId: { type: Schema.Types.ObjectId, ref: 'LoginActivity' },
  },
  { timestamps: true }
);

export const LoginOtpChallenge = mongoose.model<ILoginOtpChallenge>(
  'LoginOtpChallenge',
  loginOtpChallengeSchema
);
