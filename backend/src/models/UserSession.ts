import mongoose, { Document, Schema } from 'mongoose';
import { DeviceType } from './LoginActivity';

export interface IUserSession extends Document {
  userId: mongoose.Types.ObjectId;
  sessionId: string;
  deviceFingerprint: string;
  browserName: string;
  browserVersion: string;
  os: string;
  deviceType: DeviceType;
  deviceModel: string;
  ipAddress: string;
  location: string;
  isTrusted: boolean;
  isRevoked: boolean;
  revokedAt?: Date;
  lastActivityAt: Date;
  expiresAt: Date;
  createdAt: Date;
}

const userSessionSchema = new Schema<IUserSession>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sessionId: { type: String, required: true, unique: true, index: true },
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
    isTrusted: { type: Boolean, default: false },
    isRevoked: { type: Boolean, default: false, index: true },
    revokedAt: { type: Date },
    lastActivityAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true, index: true },
  },
  { timestamps: true }
);

export const UserSession = mongoose.model<IUserSession>('UserSession', userSessionSchema);
