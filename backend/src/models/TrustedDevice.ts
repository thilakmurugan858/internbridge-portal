import mongoose, { Document, Schema } from 'mongoose';
import { DeviceType } from './LoginActivity';

export interface ITrustedDevice extends Document {
  userId: mongoose.Types.ObjectId;
  deviceFingerprint: string;
  browserName: string;
  os: string;
  deviceType: DeviceType;
  lastIp: string;
  trustedAt: Date;
  lastUsedAt: Date;
}

const trustedDeviceSchema = new Schema<ITrustedDevice>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    deviceFingerprint: { type: String, required: true },
    browserName: { type: String, default: 'Unknown' },
    os: { type: String, default: 'Unknown' },
    deviceType: {
      type: String,
      enum: ['desktop', 'laptop', 'tablet', 'mobile'],
      default: 'desktop',
    },
    lastIp: { type: String, default: 'Unknown' },
    trustedAt: { type: Date, default: Date.now },
    lastUsedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

trustedDeviceSchema.index({ userId: 1, deviceFingerprint: 1 }, { unique: true });

export const TrustedDevice = mongoose.model<ITrustedDevice>('TrustedDevice', trustedDeviceSchema);
