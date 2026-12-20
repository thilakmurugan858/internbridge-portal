import mongoose, { Document, Schema } from 'mongoose';
import { PlanKey } from '../config/subscriptionPlans';

export type PaymentStatus =
  | 'PENDING'
  | 'ACTIVE'
  | 'FAILED'
  | 'CANCELLED'
  | 'PENDING_RECONCILIATION';

export type PaymentActionType = 'PURCHASE' | 'UPGRADE' | 'RENEW';

export interface IPaymentTransaction extends Document {
  userId: mongoose.Types.ObjectId;
  plan: PlanKey;
  actionType: PaymentActionType;
  amountInr: number;
  amountPaise: number;
  currency: string;
  razorpayOrderId: string;
  razorpayPaymentId?: string;
  razorpaySignature?: string;
  paymentMethod?: string;
  status: PaymentStatus;
  failureReason?: string;
  verifiedAt?: Date;
  invoiceId?: mongoose.Types.ObjectId;
  emailSent: boolean;
  emailError?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PaymentTransactionSchema = new Schema<IPaymentTransaction>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    plan: {
      type: String,
      enum: ['FREE', 'BRONZE', 'SILVER', 'GOLD'],
      required: true,
    },
    actionType: {
      type: String,
      enum: ['PURCHASE', 'UPGRADE', 'RENEW'],
      default: 'PURCHASE',
    },
    amountInr: {
      type: Number,
      required: true,
    },
    amountPaise: {
      type: Number,
      required: true,
    },
    currency: {
      type: String,
      default: 'INR',
      required: true,
    },
    razorpayOrderId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    razorpayPaymentId: {
      type: String,
      index: { sparse: true },
    },
    razorpaySignature: {
      type: String,
    },
    paymentMethod: {
      type: String,
    },
    status: {
      type: String,
      enum: ['PENDING', 'ACTIVE', 'FAILED', 'CANCELLED', 'PENDING_RECONCILIATION'],
      default: 'PENDING',
      index: true,
    },
    failureReason: {
      type: String,
    },
    verifiedAt: {
      type: Date,
    },
    invoiceId: {
      type: Schema.Types.ObjectId,
      ref: 'Invoice',
    },
    emailSent: {
      type: Boolean,
      default: false,
    },
    emailError: {
      type: String,
    },
  },
  {
    timestamps: true,
  }
);

PaymentTransactionSchema.index({ userId: 1, createdAt: -1 });

export const PaymentTransaction = mongoose.model<IPaymentTransaction>(
  'PaymentTransaction',
  PaymentTransactionSchema
);
