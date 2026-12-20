import mongoose, { Document, Schema } from 'mongoose';
import { PlanKey } from '../config/subscriptionPlans';

export type SubscriptionStatus = 'ACTIVE' | 'EXPIRED' | 'CANCELLED';

export interface ISubscription extends Document {
  userId: mongoose.Types.ObjectId;
  plan: PlanKey;
  status: SubscriptionStatus;
  cycleStart: Date;
  cycleEnd: Date;
  applicationLimit: number | null; // null = unlimited
  applicationsUsed: number;
  scheduledDowngradePlan?: PlanKey | null;
  cancelAtPeriodEnd: boolean;
  lastPaymentId?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const SubscriptionSchema = new Schema<ISubscription>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    plan: {
      type: String,
      enum: ['FREE', 'BRONZE', 'SILVER', 'GOLD'],
      default: 'FREE',
      required: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'EXPIRED', 'CANCELLED'],
      default: 'ACTIVE',
      required: true,
    },
    cycleStart: {
      type: Date,
      required: true,
    },
    cycleEnd: {
      type: Date,
      required: true,
      index: true,
    },
    applicationLimit: {
      type: Number,
      default: 1, // null = unlimited
    },
    applicationsUsed: {
      type: Number,
      default: 0,
      min: 0,
    },
    scheduledDowngradePlan: {
      type: String,
      enum: ['FREE', 'BRONZE', 'SILVER', 'GOLD', null],
      default: null,
    },
    cancelAtPeriodEnd: {
      type: Boolean,
      default: false,
    },
    lastPaymentId: {
      type: Schema.Types.ObjectId,
      ref: 'PaymentTransaction',
    },
  },
  {
    timestamps: true,
  }
);

SubscriptionSchema.index({ userId: 1, status: 1 });

export const Subscription = mongoose.model<ISubscription>('Subscription', SubscriptionSchema);
