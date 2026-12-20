import mongoose, { Document, Schema } from 'mongoose';

export interface ILanguageChangeRequest extends Document {
  userId: mongoose.Types.ObjectId;
  previousLanguage: string;
  targetLanguage: 'fr';
  otpHash: string;
  expiresAt: Date;
  attemptsCount: number;
  maxAttempts: number;
  resendCount: number;
  lastResentAt?: Date;
  status: 'pending' | 'verified' | 'expired' | 'locked';
  createdAt: Date;
  updatedAt: Date;
}

const LanguageChangeRequestSchema = new Schema<ILanguageChangeRequest>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    previousLanguage: { type: String, required: true },
    targetLanguage: { type: String, enum: ['fr'], default: 'fr', required: true },
    otpHash: { type: String, required: true },
    expiresAt: { type: Date, required: true, index: true },
    attemptsCount: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    resendCount: { type: Number, default: 0 },
    lastResentAt: { type: Date },
    status: {
      type: String,
      enum: ['pending', 'verified', 'expired', 'locked'],
      default: 'pending',
      index: true,
    },
  },
  { timestamps: true }
);

LanguageChangeRequestSchema.index({ userId: 1, createdAt: -1 });

export const LanguageChangeRequest = mongoose.model<ILanguageChangeRequest>(
  'LanguageChangeRequest',
  LanguageChangeRequestSchema
);
