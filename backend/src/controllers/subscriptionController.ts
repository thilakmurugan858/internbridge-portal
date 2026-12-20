import crypto from 'node:crypto';
import { Request, Response } from 'express';
import {
  SUBSCRIPTION_PLANS,
  PlanKey,
  isWithinPaymentWindowIST,
  addCalendarMonthUTC,
} from '../config/subscriptionPlans';
import { config } from '../config/env';
import { User } from '../models/User';
import { Subscription } from '../models/Subscription';
import { PaymentTransaction, PaymentActionType } from '../models/PaymentTransaction';
import { SubscriptionHistory } from '../models/SubscriptionHistory';
import { Invoice } from '../models/Invoice';
import { WebhookEvent } from '../models/WebhookEvent';
import { SubscriptionService } from '../services/subscriptionService';
import { RazorpayService } from '../services/razorpayService';
import { InvoiceService } from '../services/invoiceService';
import { EmailService } from '../services/emailService';
import { sendSuccess, sendError } from '../utils/apiResponse';
import { AuthRequest } from '../types';

/**
 * GET /api/subscriptions/plans
 */
export const getPlans = async (_req: Request, res: Response): Promise<void> => {
  const windowStatus = isWithinPaymentWindowIST();
  sendSuccess(res, {
    plans: Object.values(SUBSCRIPTION_PLANS),
    paymentWindow: {
      startIST: '05:00 AM IST',
      endIST: '11:45 AM IST',
      currentlyOpen: windowStatus.allowed,
      currentTimeIST: windowStatus.currentTimeIST,
    },
  });
};

/**
 * GET /api/subscriptions/current
 */
export const getCurrentSubscription = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const sub = await SubscriptionService.getOrCreateActiveSubscription(req.user.userId);
    const planConfig = SUBSCRIPTION_PLANS[sub.plan];
    const remaining =
      sub.applicationLimit === null ? null : Math.max(0, sub.applicationLimit - sub.applicationsUsed);

    sendSuccess(res, {
      subscription: {
        id: sub._id,
        plan: sub.plan,
        planName: planConfig.name,
        priceInr: planConfig.priceInr,
        status: sub.status,
        cycleStart: sub.cycleStart,
        cycleEnd: sub.cycleEnd,
        renewalDate: sub.cycleEnd,
        applicationLimit: sub.applicationLimit,
        applicationsUsed: sub.applicationsUsed,
        remainingApplications: remaining,
        isUnlimited: sub.applicationLimit === null,
        scheduledDowngradePlan: sub.scheduledDowngradePlan,
        cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      },
    });
  } catch (error: any) {
    sendError(res, error.message || 'Failed to fetch subscription', 500);
  }
};

/**
 * GET /api/subscriptions/quota
 */
export const getQuota = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const sub = await SubscriptionService.getOrCreateActiveSubscription(req.user.userId);
    const remaining =
      sub.applicationLimit === null ? null : Math.max(0, sub.applicationLimit - sub.applicationsUsed);

    sendSuccess(res, {
      plan: sub.plan,
      applicationLimit: sub.applicationLimit,
      applicationsUsed: sub.applicationsUsed,
      remainingApplications: remaining,
      isUnlimited: sub.applicationLimit === null,
      cycleStart: sub.cycleStart,
      cycleEnd: sub.cycleEnd,
    });
  } catch (error: any) {
    sendError(res, error.message || 'Failed to fetch quota', 500);
  }
};

/**
 * GET /api/subscriptions/history
 */
export const getSubscriptionHistory = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const history = await SubscriptionHistory.find({ userId: req.user.userId })
      .sort({ createdAt: -1 })
      .limit(50);

    sendSuccess(res, { history });
  } catch (error: any) {
    sendError(res, error.message || 'Failed to fetch subscription history', 500);
  }
};

/**
 * GET /api/subscriptions/payments
 */
export const getPaymentHistory = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const payments = await PaymentTransaction.find({ userId: req.user.userId })
      .populate('invoiceId', 'invoiceNumber')
      .sort({ createdAt: -1 })
      .limit(50);

    sendSuccess(res, { payments });
  } catch (error: any) {
    sendError(res, error.message || 'Failed to fetch payment history', 500);
  }
};

/**
 * GET /api/subscriptions/invoices
 */
export const getInvoices = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const invoices = await Invoice.find({ userId: req.user.userId })
      .sort({ createdAt: -1 })
      .limit(50);

    sendSuccess(res, { invoices });
  } catch (error: any) {
    sendError(res, error.message || 'Failed to fetch invoices', 500);
  }
};

/**
 * GET /api/subscriptions/invoices/:id/download
 */
export const downloadInvoicePdf = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) {
      sendError(res, 'Invoice not found', 404);
      return;
    }

    if (invoice.userId.toString() !== req.user.userId && req.user.role !== 'admin') {
      sendError(res, 'Access denied: you do not own this invoice.', 403);
      return;
    }

    const pdfBuffer = await InvoiceService.generateInvoicePDFBuffer(invoice);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${invoice.invoiceNumber}.pdf"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    res.send(pdfBuffer);
  } catch (error: any) {
    sendError(res, error.message || 'Failed to generate invoice PDF', 500);
  }
};

/**
 * POST /api/subscriptions/checkout (also handles /upgrade and /renew)
 * Enforces 05:00 AM - 11:45 AM IST payment window.
 */
export const initiateCheckout = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const { plan, actionType = 'PURCHASE' } = req.body as {
      plan: PlanKey;
      actionType?: PaymentActionType;
    };

    const planConfig = SUBSCRIPTION_PLANS[plan];
    if (!planConfig || plan === 'FREE') {
      sendError(res, 'Please select a valid paid subscription plan (BRONZE, SILVER, or GOLD).', 400);
      return;
    }

    // STRICT PAYMENT TIME WINDOW CHECK (05:00 AM - 11:45 AM IST)
    const windowCheck = isWithinPaymentWindowIST();
    if (!windowCheck.allowed) {
      sendError(res, windowCheck.message, 403);
      return;
    }

    const currentSub = await SubscriptionService.getOrCreateActiveSubscription(req.user.userId);
    const currentPlanConfig = SUBSCRIPTION_PLANS[currentSub.plan];

    if (actionType === 'UPGRADE' && planConfig.tierRank <= currentPlanConfig.tierRank) {
      sendError(res, `Cannot upgrade from ${currentSub.plan} to ${plan}. Select a higher tier.`, 400);
      return;
    }

    const receipt = `rcpt_${req.user.userId.slice(-6)}_${Date.now()}`;
    const order = await RazorpayService.createOrder({
      amountPaise: planConfig.pricePaise,
      currency: 'INR',
      receipt,
      notes: {
        userId: req.user.userId,
        plan,
        actionType,
      },
    });

    await PaymentTransaction.create({
      userId: req.user.userId,
      plan,
      actionType,
      amountInr: planConfig.priceInr,
      amountPaise: planConfig.pricePaise,
      currency: 'INR',
      razorpayOrderId: order.id,
      status: 'PENDING',
    });

    sendSuccess(res, {
      orderId: order.id,
      amountPaise: order.amount,
      amountInr: planConfig.priceInr,
      currency: order.currency,
      plan,
      planName: planConfig.name,
      razorpayKeyId: config.razorpay.keyId || 'rzp_test_simulated',
      isSimulated: order.isSimulated,
    });
  } catch (error: any) {
    sendError(res, error.message || 'Failed to initiate checkout', 500);
  }
};

/**
 * POST /api/subscriptions/verify-payment
 * Verifies Razorpay signature, checks time window, activates subscription,
 * generates PDF invoice, and sends confirmation email.
 */
export const verifyPayment = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body as {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    };

    const paymentTx = await PaymentTransaction.findOne({
      razorpayOrderId,
      userId: req.user.userId,
    });

    if (!paymentTx) {
      sendError(res, 'Payment order not found for this account.', 404);
      return;
    }

    if (paymentTx.status === 'ACTIVE') {
      sendSuccess(res, { payment: paymentTx }, 'Payment already verified and subscription active.');
      return;
    }

    // Verify signature
    const isSignatureValid = RazorpayService.verifyPaymentSignature({
      orderId: razorpayOrderId,
      paymentId: razorpayPaymentId,
      signature: razorpaySignature,
    });

    if (!isSignatureValid) {
      paymentTx.status = 'FAILED';
      paymentTx.failureReason = 'Invalid Razorpay payment signature';
      await paymentTx.save();
      sendError(res, 'Payment verification failed: invalid signature.', 400);
      return;
    }

    // Re-check IST payment window before activating
    const windowCheck = isWithinPaymentWindowIST();
    if (!windowCheck.allowed) {
      paymentTx.razorpayPaymentId = razorpayPaymentId;
      paymentTx.razorpaySignature = razorpaySignature;
      paymentTx.status = 'PENDING_RECONCILIATION';
      paymentTx.failureReason = 'Payment captured outside 05:00-11:45 IST activation window';
      await paymentTx.save();

      sendError(
        res,
        'Payment was received outside the permitted 5:00 AM - 11:45 AM IST window and has been marked for reconciliation.',
        403
      );
      return;
    }

    // Activate subscription
    const now = new Date();
    const cycleStart = now;
    const cycleEnd = addCalendarMonthUTC(cycleStart);
    const planConfig = SUBSCRIPTION_PLANS[paymentTx.plan];

    const sub = await SubscriptionService.getOrCreateActiveSubscription(req.user.userId);
    const previousPlan = sub.plan;

    sub.plan = paymentTx.plan;
    sub.status = 'ACTIVE';
    sub.cycleStart = cycleStart;
    sub.cycleEnd = cycleEnd;
    sub.applicationLimit = planConfig.applicationLimit;
    sub.applicationsUsed = 0;
    sub.scheduledDowngradePlan = null;
    sub.cancelAtPeriodEnd = false;
    sub.lastPaymentId = paymentTx._id as any;
    await sub.save();

    // Generate Invoice
    const user = await User.findById(req.user.userId);
    const invoiceNumber = `INV-${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}-${crypto
      .randomBytes(3)
      .toString('hex')
      .toUpperCase()}`;

    const invoice = await Invoice.create({
      invoiceNumber,
      userId: req.user.userId,
      paymentId: paymentTx._id,
      plan: paymentTx.plan,
      amountInr: paymentTx.amountInr,
      taxAmountInr: 0,
      currency: 'INR',
      transactionId: razorpayPaymentId,
      razorpayOrderId,
      billingName: user?.name || 'InternBridge User',
      billingEmail: user?.email || req.user.email,
      paymentDate: now,
      subscriptionStart: cycleStart,
      subscriptionEnd: cycleEnd,
      status: 'PAID',
    });

    paymentTx.razorpayPaymentId = razorpayPaymentId;
    paymentTx.razorpaySignature = razorpaySignature;
    paymentTx.status = 'ACTIVE';
    paymentTx.verifiedAt = now;
    paymentTx.invoiceId = invoice._id as any;

    // Record Subscription History
    await SubscriptionHistory.create({
      userId: req.user.userId,
      previousPlan,
      newPlan: paymentTx.plan,
      eventType: paymentTx.actionType,
      cycleStart,
      cycleEnd,
      status: 'ACTIVE',
      paymentId: paymentTx._id,
      note: `${paymentTx.actionType} to ${planConfig.name} plan`,
    });

    // Generate PDF & Send Confirmation Email (non-blocking if email fails)
    try {
      const pdfBuffer = await InvoiceService.generateInvoicePDFBuffer(invoice);
      const emailResult = await EmailService.sendSubscriptionConfirmationEmail({
        to: invoice.billingEmail,
        recipientName: invoice.billingName,
        planName: planConfig.name,
        amountInr: invoice.amountInr,
        transactionId: razorpayPaymentId,
        invoiceNumber,
        paymentDateIST: InvoiceService.formatIST(now),
        subscriptionStartIST: InvoiceService.formatIST(cycleStart),
        subscriptionEndIST: InvoiceService.formatIST(cycleEnd),
        applicationQuotaText:
          planConfig.applicationLimit === null ? 'Unlimited' : `${planConfig.applicationLimit} per month`,
        pdfBuffer,
      });

      paymentTx.emailSent = emailResult.success;
      if (!emailResult.success) {
        paymentTx.emailError = emailResult.error;
      }
    } catch (emailErr: any) {
      paymentTx.emailSent = false;
      paymentTx.emailError = emailErr.message;
    }

    await paymentTx.save();

    sendSuccess(res, {
      subscription: sub,
      payment: paymentTx,
      invoice,
    }, `${planConfig.name} plan activated successfully!`);
  } catch (error: any) {
    sendError(res, error.message || 'Payment verification failed', 500);
  }
};

/**
 * POST /api/subscriptions/downgrade
 * Schedules a downgrade for the next billing cycle.
 */
export const scheduleDowngrade = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const { plan } = req.body as { plan: PlanKey };
    const targetConfig = SUBSCRIPTION_PLANS[plan];
    if (!targetConfig) {
      sendError(res, 'Invalid target plan', 400);
      return;
    }

    const sub = await SubscriptionService.getOrCreateActiveSubscription(req.user.userId);
    const currentConfig = SUBSCRIPTION_PLANS[sub.plan];

    if (targetConfig.tierRank >= currentConfig.tierRank) {
      sendError(res, `Cannot downgrade from ${sub.plan} to ${plan}.`, 400);
      return;
    }

    sub.scheduledDowngradePlan = plan;
    await sub.save();

    await SubscriptionHistory.create({
      userId: req.user.userId,
      previousPlan: sub.plan,
      newPlan: plan,
      eventType: 'DOWNGRADE_SCHEDULED',
      cycleStart: sub.cycleStart,
      cycleEnd: sub.cycleEnd,
      status: 'ACTIVE',
      note: `Downgrade to ${targetConfig.name} scheduled for ${sub.cycleEnd.toISOString()}`,
    });

    sendSuccess(res, {
      subscription: sub,
    }, `Downgrade to ${targetConfig.name} scheduled for your next billing cycle.`);
  } catch (error: any) {
    sendError(res, error.message || 'Failed to schedule downgrade', 500);
  }
};

/**
 * POST /api/subscriptions/cancel
 * Cancels scheduled renewal/downgrade while keeping paid access until cycleEnd.
 */
export const cancelSubscription = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Authentication required', 401);
      return;
    }

    const sub = await SubscriptionService.getOrCreateActiveSubscription(req.user.userId);
    if (sub.plan === 'FREE') {
      sendError(res, 'You are currently on the Free plan.', 400);
      return;
    }

    sub.cancelAtPeriodEnd = true;
    sub.scheduledDowngradePlan = 'FREE';
    await sub.save();

    await SubscriptionHistory.create({
      userId: req.user.userId,
      previousPlan: sub.plan,
      newPlan: 'FREE',
      eventType: 'CANCEL',
      cycleStart: sub.cycleStart,
      cycleEnd: sub.cycleEnd,
      status: 'CANCELLED',
      note: `Subscription cancelled; paid access remains active until ${sub.cycleEnd.toISOString()}`,
    });

    sendSuccess(res, {
      subscription: sub,
    }, 'Subscription renewal cancelled. Your paid benefits remain active until the end of the current billing cycle.');
  } catch (error: any) {
    sendError(res, error.message || 'Failed to cancel subscription', 500);
  }
};

/**
 * POST /api/subscriptions/webhook
 * Fail-closed, idempotent Razorpay webhook handler using raw Buffer signature verification.
 */
export const handleRazorpayWebhook = async (req: Request, res: Response): Promise<void> => {
  try {
    const signature = req.headers['x-razorpay-signature'] as string;
    const rawBody = (req as any).rawBody;

    if (!Buffer.isBuffer(rawBody)) {
      sendError(res, 'Raw request body Buffer is required for webhook verification', 400);
      return;
    }

    if (!config.razorpay.webhookSecret) {
      if (config.nodeEnv === 'production') {
        sendError(res, 'Webhook secret is not configured on the server', 500);
        return;
      }
    } else if (!signature || !RazorpayService.verifyWebhookSignature(rawBody, signature)) {
      sendError(res, 'Invalid webhook signature', 400);
      return;
    }

    const event = req.body;
    const eventId = (req.headers['x-razorpay-event-id'] as string) || event?.id;
    if (!eventId || typeof eventId !== 'string') {
      sendError(res, 'Missing webhook event ID', 400);
      return;
    }

    // Persistent database-level idempotency check
    try {
      await WebhookEvent.create({
        eventId,
        eventType: event?.event || 'unknown',
      });
    } catch (err: any) {
      if (err?.code === 11000) {
        sendSuccess(res, { received: true, duplicate: true }, 'Duplicate webhook event ignored');
        return;
      }
      throw err;
    }

    const paymentEntity = event?.payload?.payment?.entity;

    if (event?.event === 'payment.captured' && paymentEntity?.order_id) {
      const tx = await PaymentTransaction.findOne({ razorpayOrderId: paymentEntity.order_id });
      if (tx && tx.status === 'PENDING') {
        tx.paymentMethod = paymentEntity.method;
        await tx.save();
      }
    } else if (event?.event === 'payment.failed' && paymentEntity?.order_id) {
      // Only transition PENDING transactions to FAILED; never overwrite ACTIVE/captured payments
      await PaymentTransaction.findOneAndUpdate(
        { razorpayOrderId: paymentEntity.order_id, status: 'PENDING' },
        {
          $set: {
            status: 'FAILED',
            razorpayPaymentId: paymentEntity.id,
            failureReason:
              paymentEntity.error_description || paymentEntity.error_reason || 'Payment failed at gateway',
          },
        }
      );
    }

    sendSuccess(res, { received: true, duplicate: false }, 'Webhook processed');
  } catch (error: any) {
    sendError(res, error.message || 'Webhook processing failed', 500);
  }
};
