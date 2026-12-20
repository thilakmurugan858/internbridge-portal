import mongoose, { Document, Schema } from 'mongoose';

export type DeviceType = 'desktop' | 'laptop' | 'tablet' | 'mobile';
export type LoginStatus = 'success' | 'failed' | 'blocked' | 'otp_pending';
export type VerificationStatus = 'not_required' | 'pending' | 'verified' | 'failed';

export interface ILoginActivity extends Document {
  userId?: mongoose.Types.ObjectId;
  email: string;
  authMethod: 'password' | 'google';
  browserName: string;
  browserVersion: string;
  os: string;
  deviceType: DeviceType;
  deviceModel: string;
  ipAddress: string;
  location: string;
  loginAt: Date;
  status: LoginStatus;
  failureReason?: string;
  verificationStatus: VerificationStatus;
  deviceFingerprint: string;
  isNewBrowser: boolean;
  isNewDevice: boolean;
  isNewIp: boolean;
  isSuspicious: boolean;
  isTrustedDevice: boolean;
  sessionId?: string;
}

const loginActivitySchema = new Schema<ILoginActivity>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    authMethod: { type: String, enum: ['password', 'google'], required: true },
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
    loginAt: { type: Date, default: Date.now, index: true },
    status: {
      type: String,
      enum: ['success', 'failed', 'blocked', 'otp_pending'],
      required: true,
    },
    failureReason: { type: String },
    verificationStatus: {
      type: String,
      enum: ['not_required', 'pending', 'verified', 'failed'],
      default: 'not_required',
    },
    deviceFingerprint: { type: String, required: true, index: true },
    isNewBrowser: { type: Boolean, default: false },
    isNewDevice: { type: Boolean, default: false },
    isNewIp: { type: Boolean, default: false },
    isSuspicious: { type: Boolean, default: false },
    isTrustedDevice: { type: Boolean, default: false },
    sessionId: { type: String, index: true },
  },
  { timestamps: true }
);

export const LoginActivity = mongoose.model<ILoginActivity>('LoginActivity', loginActivitySchema);
