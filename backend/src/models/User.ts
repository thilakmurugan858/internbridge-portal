import mongoose, { Document, Schema } from 'mongoose';
import { UserRole } from '../types';

export interface IUser extends Document {
  name: string;
  email: string;
  username: string;
  passwordHash?: string;
  authProvider: 'local' | 'google' | 'both';
  googleId?: string;
  firebaseUid?: string;
  phone?: string;
  isPhoneVerified: boolean;
  mustChangePassword: boolean;
  lastPasswordRecoveryRequestAt?: Date;
  preferredLanguage: 'en' | 'es' | 'hi' | 'pt' | 'zh-CN' | 'fr';
  role: UserRole;
  isVerified: boolean;
  avatarUrl?: string;
  bio?: string;
  location?: string;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Invalid email address'],
    },
    username: {
      type: String,
      lowercase: true,
      trim: true,
      minlength: 2,
      maxlength: 35,
    },
    passwordHash: {
      type: String,
      required: false,
      select: false, // Do not return by default in queries
    },
    authProvider: {
      type: String,
      enum: ['local', 'google', 'both'],
      default: 'local',
    },
    googleId: {
      type: String,
      trim: true,
    },
    firebaseUid: {
      type: String,
      trim: true,
    },
    role: {
      type: String,
      enum: ['student', 'employer', 'admin'],
      default: 'student',
      required: true,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    phone: {
      type: String,
      trim: true,
    },
    isPhoneVerified: {
      type: Boolean,
      default: false,
    },
    mustChangePassword: {
      type: Boolean,
      default: false,
    },
    lastPasswordRecoveryRequestAt: {
      type: Date,
    },
    preferredLanguage: {
      type: String,
      enum: ['en', 'es', 'hi', 'pt', 'zh-CN', 'fr'],
      default: 'en',
    },
    avatarUrl: {
      type: String,
      default: '',
    },
    bio: {
      type: String,
      default: '',
      maxlength: 500,
    },
    location: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
UserSchema.index({ username: 1 }, { unique: true, sparse: true });
UserSchema.index({ googleId: 1 }, { unique: true, sparse: true });
UserSchema.index({ firebaseUid: 1 }, { unique: true, sparse: true });
UserSchema.index({ phone: 1 }, { sparse: true });
UserSchema.index({ role: 1 });

export const User = mongoose.model<IUser>('User', UserSchema);
