import mongoose, { Document, Schema } from 'mongoose';

export interface IResumeVersion extends Document {
  userId: mongoose.Types.ObjectId;
  resumeId: mongoose.Types.ObjectId;
  generationRequestId: mongoose.Types.ObjectId;
  versionName: string;
  template: 'classic' | 'modern' | 'technical' | 'fresher';
  pdfBase64: string;
  isDefault: boolean;
  snapshot: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
}

const ResumeVersionSchema = new Schema<IResumeVersion>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    resumeId: { type: Schema.Types.ObjectId, ref: 'Resume', required: true },
    generationRequestId: {
      type: Schema.Types.ObjectId,
      ref: 'ResumeGenerationRequest',
      required: true,
      unique: true,
    },
    versionName: { type: String, required: true, trim: true },
    template: {
      type: String,
      enum: ['classic', 'modern', 'technical', 'fresher'],
      required: true,
    },
    pdfBase64: { type: String, required: true },
    isDefault: { type: Boolean, default: false, index: true },
    snapshot: { type: Schema.Types.Mixed },
  },
  { timestamps: true }
);

ResumeVersionSchema.index({ userId: 1, createdAt: -1 });

export const ResumeVersion = mongoose.model<IResumeVersion>('ResumeVersion', ResumeVersionSchema);

export interface IResumeDownloadHistory extends Document {
  userId: mongoose.Types.ObjectId;
  versionId: mongoose.Types.ObjectId;
  downloadedAt: Date;
}

const ResumeDownloadHistorySchema = new Schema<IResumeDownloadHistory>({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  versionId: { type: Schema.Types.ObjectId, ref: 'ResumeVersion', required: true },
  downloadedAt: { type: Date, default: Date.now },
});

export const ResumeDownloadHistory = mongoose.model<IResumeDownloadHistory>(
  'ResumeDownloadHistory',
  ResumeDownloadHistorySchema
);
