import mongoose, { Document, Schema } from 'mongoose';

export type PasswordResetEventType =
  | 'RESET_REQUESTED'
  | 'OTP_SENT'
  | 'OTP_VERIFIED'
  | 'OTP_FAILED'
  | 'OTP_EXPIRED'
  | 'OTP_RESENT'
  | 'RESET_COMPLETED'
  | 'DELIVERY_FAILED'
  | 'RESET_BLOCKED';

export interface IPasswordResetAudit extends Document {
  userId?: mongoose.Types.ObjectId;
  eventType: PasswordResetEventType;
  method: 'email' | 'mobile';
  identifierMasked: string;
  deliveryStatus?: 'success' | 'failed' | 'skipped' | 'dev_fallback';
  failureReason?: string;
  ipAddress?: string;
  userAgent?: string;
  browser?: string;
  os?: string;
  device?: string;
  details?: Record<string, any>;
  createdAt: Date;
}

const PasswordResetAuditSchema = new Schema<IPasswordResetAudit>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    eventType: {
      type: String,
      required: true,
      index: true,
    },
    method: {
      type: String,
      enum: ['email', 'mobile'],
      required: true,
    },
    identifierMasked: {
      type: String,
      required: true,
      trim: true,
    },
    deliveryStatus: {
      type: String,
      enum: ['success', 'failed', 'skipped', 'dev_fallback'],
    },
    failureReason: {
      type: String,
      trim: true,
    },
    ipAddress: {
      type: String,
      trim: true,
    },
    userAgent: {
      type: String,
      trim: true,
    },
    browser: {
      type: String,
      trim: true,
    },
    os: {
      type: String,
      trim: true,
    },
    device: {
      type: String,
      trim: true,
    },
    details: {
      type: Schema.Types.Mixed,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

PasswordResetAuditSchema.index({ userId: 1, createdAt: -1 });
PasswordResetAuditSchema.index({ eventType: 1, createdAt: -1 });
PasswordResetAuditSchema.index({ createdAt: -1 });

export const PasswordResetAudit = mongoose.model<IPasswordResetAudit>(
  'PasswordResetAudit',
  PasswordResetAuditSchema
);
