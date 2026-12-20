import mongoose, { Document, Schema } from 'mongoose';
import { PlanKey } from '../config/subscriptionPlans';

export type SubscriptionHistoryEvent =
  | 'INITIALIZED_FREE'
  | 'PURCHASE'
  | 'UPGRADE'
  | 'DOWNGRADE_SCHEDULED'
  | 'DOWNGRADE_APPLIED'
  | 'RENEW'
  | 'CANCEL'
  | 'EXPIRED_TO_FREE';

export interface ISubscriptionHistory extends Document {
  userId: mongoose.Types.ObjectId;
  previousPlan: PlanKey | null;
  newPlan: PlanKey;
  eventType: SubscriptionHistoryEvent;
  cycleStart: Date;
  cycleEnd: Date;
  status: 'ACTIVE' | 'EXPIRED' | 'CANCELLED';
  paymentId?: mongoose.Types.ObjectId;
  note?: string;
  createdAt: Date;
}

const SubscriptionHistorySchema = new Schema<ISubscriptionHistory>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    previousPlan: {
      type: String,
      enum: ['FREE', 'BRONZE', 'SILVER', 'GOLD', null],
      default: null,
    },
    newPlan: {
      type: String,
      enum: ['FREE', 'BRONZE', 'SILVER', 'GOLD'],
      required: true,
    },
    eventType: {
      type: String,
      enum: [
        'INITIALIZED_FREE',
        'PURCHASE',
        'UPGRADE',
        'DOWNGRADE_SCHEDULED',
        'DOWNGRADE_APPLIED',
        'RENEW',
        'CANCEL',
        'EXPIRED_TO_FREE',
      ],
      required: true,
    },
    cycleStart: {
      type: Date,
      required: true,
    },
    cycleEnd: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'EXPIRED', 'CANCELLED'],
      default: 'ACTIVE',
    },
    paymentId: {
      type: Schema.Types.ObjectId,
      ref: 'PaymentTransaction',
    },
    note: {
      type: String,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

SubscriptionHistorySchema.index({ userId: 1, createdAt: -1 });

export const SubscriptionHistory = mongoose.model<ISubscriptionHistory>(
  'SubscriptionHistory',
  SubscriptionHistorySchema
);
