import mongoose, { Document, Schema } from 'mongoose';
import { PlanKey } from '../config/subscriptionPlans';

export interface IInvoice extends Document {
  invoiceNumber: string;
  userId: mongoose.Types.ObjectId;
  paymentId: mongoose.Types.ObjectId;
  plan: PlanKey;
  amountInr: number;
  taxAmountInr: number;
  currency: string;
  transactionId: string;
  razorpayOrderId: string;
  billingName: string;
  billingEmail: string;
  paymentDate: Date;
  subscriptionStart: Date;
  subscriptionEnd: Date;
  status: 'PAID' | 'REFUNDED';
  createdAt: Date;
}

const InvoiceSchema = new Schema<IInvoice>(
  {
    invoiceNumber: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    paymentId: {
      type: Schema.Types.ObjectId,
      ref: 'PaymentTransaction',
      required: true,
      unique: true,
    },
    plan: {
      type: String,
      enum: ['FREE', 'BRONZE', 'SILVER', 'GOLD'],
      required: true,
    },
    amountInr: {
      type: Number,
      required: true,
    },
    taxAmountInr: {
      type: Number,
      default: 0,
    },
    currency: {
      type: String,
      default: 'INR',
      required: true,
    },
    transactionId: {
      type: String,
      required: true,
    },
    razorpayOrderId: {
      type: String,
      required: true,
    },
    billingName: {
      type: String,
      required: true,
    },
    billingEmail: {
      type: String,
      required: true,
    },
    paymentDate: {
      type: Date,
      required: true,
    },
    subscriptionStart: {
      type: Date,
      required: true,
    },
    subscriptionEnd: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ['PAID', 'REFUNDED'],
      default: 'PAID',
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

InvoiceSchema.index({ userId: 1, createdAt: -1 });

export const Invoice = mongoose.model<IInvoice>('Invoice', InvoiceSchema);
