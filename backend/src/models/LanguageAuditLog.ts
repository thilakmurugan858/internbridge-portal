import mongoose, { Document, Schema } from 'mongoose';

export interface ILanguageAuditLog extends Document {
  userId: mongoose.Types.ObjectId;
  previousLanguage: string;
  newLanguage: string;
  verificationMethod: 'immediate' | 'french_otp';
  verificationStatus: 'success' | 'failed' | 'expired';
  ipAddress?: string;
  userAgent?: string;
  browser?: string;
  os?: string;
  device?: string;
  createdAt: Date;
}

const LanguageAuditLogSchema = new Schema<ILanguageAuditLog>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    previousLanguage: { type: String, required: true },
    newLanguage: { type: String, required: true },
    verificationMethod: {
      type: String,
      enum: ['immediate', 'french_otp'],
      required: true,
    },
    verificationStatus: {
      type: String,
      enum: ['success', 'failed', 'expired'],
      required: true,
    },
    ipAddress: { type: String },
    userAgent: { type: String },
    browser: { type: String },
    os: { type: String },
    device: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

LanguageAuditLogSchema.index({ userId: 1, createdAt: -1 });

export const LanguageAuditLog = mongoose.model<ILanguageAuditLog>(
  'LanguageAuditLog',
  LanguageAuditLogSchema
);
