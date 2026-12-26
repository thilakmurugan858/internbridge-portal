import crypto from 'node:crypto';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app';
import { connectDB, disconnectDB } from '../src/config/db';
import {
  SUBSCRIPTION_PLANS,
  isWithinPaymentWindowIST,
  addCalendarMonthUTC,
} from '../src/config/subscriptionPlans';
import { User } from '../src/models/User';
import { Subscription } from '../src/models/Subscription';
import { PaymentTransaction } from '../src/models/PaymentTransaction';
import { Invoice } from '../src/models/Invoice';
import { SubscriptionService } from '../src/services/subscriptionService';
import { InvoiceService } from '../src/services/invoiceService';
import { AuthService } from '../src/services/authService';
import { UserSession } from '../src/models/UserSession';

const app = createApp();
let mongoServer: MongoMemoryServer;

describe('Task 3: Subscription-Based Internship Application System Suite', () => {
  let studentUser: any;
  let studentToken: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDB(mongoServer.getUri());

    const passwordHash = await AuthService.hashPassword('StudentPass123!');
    studentUser = await User.create({
      name: 'Subscription Test Student',
      email: 'sub.student@internbridge.dev',
      username: 'sub_student',
      passwordHash,
      role: 'student',
      isVerified: true,
    });

    studentToken = AuthService.generateToken({
      userId: studentUser._id.toString(),
      email: studentUser.email,
      role: studentUser.role,
      username: studentUser.username,
      sessionId: 'sub-test-session-1',
    });
  });

  beforeEach(async () => {
    await UserSession.findOneAndUpdate(
      { sessionId: 'sub-test-session-1' },
      {
        $set: {
          userId: studentUser._id,
          sessionId: 'sub-test-session-1',
          deviceFingerprint: 'sub-test-fp',
          expiresAt: new Date(Date.now() + 3600 * 1000),
          isRevoked: false,
        },
      },
      { upsert: true, new: true }
    );
  });

  afterAll(async () => {
    await disconnectDB();
    if (mongoServer) await mongoServer.stop();
  });

  describe('1. Plan Configuration & Calendar Month Billing', () => {
    it('should define exact FREE, BRONZE, SILVER, and GOLD plans', () => {
      expect(SUBSCRIPTION_PLANS.FREE.priceInr).toBe(0);
      expect(SUBSCRIPTION_PLANS.FREE.applicationLimit).toBe(1);

      expect(SUBSCRIPTION_PLANS.BRONZE.priceInr).toBe(100);
      expect(SUBSCRIPTION_PLANS.BRONZE.applicationLimit).toBe(3);

      expect(SUBSCRIPTION_PLANS.SILVER.priceInr).toBe(300);
      expect(SUBSCRIPTION_PLANS.SILVER.applicationLimit).toBe(5);

      expect(SUBSCRIPTION_PLANS.GOLD.priceInr).toBe(1000);
      expect(SUBSCRIPTION_PLANS.GOLD.applicationLimit).toBeNull();
    });

    it('should clamp Jan 31 + 1 calendar month to Feb 28/29', () => {
      const jan31 = new Date(Date.UTC(2026, 0, 31, 10, 0, 0));
      const febEnd = addCalendarMonthUTC(jan31);
      expect(febEnd.getUTCMonth()).toBe(1); // February
      expect(febEnd.getUTCDate()).toBe(28);
    });
  });

  describe('2. Strict Payment Time Window (05:00 AM - 11:45 AM IST)', () => {
    it('should block 04:59 AM IST', () => {
      // 04:59 AM IST = 23:29 UTC previous day
      const date = new Date(Date.UTC(2026, 5, 10, 23, 29, 0));
      const res = isWithinPaymentWindowIST(date);
      expect(res.allowed).toBe(false);
    });

    it('should allow 05:00 AM IST', () => {
      // 05:00 AM IST = 23:30 UTC previous day
      const date = new Date(Date.UTC(2026, 5, 10, 23, 30, 0));
      const res = isWithinPaymentWindowIST(date);
      expect(res.allowed).toBe(true);
    });

    it('should allow 11:45 AM IST', () => {
      // 11:45 AM IST = 06:15 UTC
      const date = new Date(Date.UTC(2026, 5, 11, 6, 15, 0));
      const res = isWithinPaymentWindowIST(date);
      expect(res.allowed).toBe(true);
    });

    it('should block 11:46 AM IST', () => {
      // 11:46 AM IST = 06:16 UTC
      const date = new Date(Date.UTC(2026, 5, 11, 6, 16, 0));
      const res = isWithinPaymentWindowIST(date);
      expect(res.allowed).toBe(false);
    });
  });

  describe('3. Atomic Application Quota Enforcement & Cycle Reset', () => {
    it('should enforce FREE plan 1/month limit and block 2nd application', async () => {
      const first = await SubscriptionService.consumeApplicationQuota(studentUser._id);
      expect(first.allowed).toBe(true);
      expect(first.subscription.applicationsUsed).toBe(1);

      const second = await SubscriptionService.consumeApplicationQuota(studentUser._id);
      expect(second.allowed).toBe(false);
    });

    it('should reset quota automatically when billing cycle expires', async () => {
      // Simulate expired cycle
      await Subscription.findOneAndUpdate(
        { userId: studentUser._id },
        { cycleEnd: new Date(Date.now() - 1000) }
      );

      const sub = await SubscriptionService.getOrCreateActiveSubscription(studentUser._id);
      expect(sub.plan).toBe('FREE');
      expect(sub.applicationsUsed).toBe(0);
    });

    it('should allow unlimited applications on GOLD plan', async () => {
      await Subscription.findOneAndUpdate(
        { userId: studentUser._id },
        {
          $set: {
            plan: 'GOLD',
            status: 'ACTIVE',
            applicationLimit: null,
            applicationsUsed: 10,
            cycleStart: new Date(),
            cycleEnd: addCalendarMonthUTC(new Date()),
          },
        },
        { new: true, upsert: true }
      );

      const res = await SubscriptionService.consumeApplicationQuota(studentUser._id);
      expect(res.allowed).toBe(true);
      expect(res.subscription.plan).toBe('GOLD');
      expect(res.subscription.applicationsUsed).toBe(11);
    });
  });

  describe('4. Subscription APIs, Downgrade, Cancellation & PDF Invoice', () => {
    beforeAll(async () => {
      await SubscriptionService.getOrCreateActiveSubscription(studentUser._id);
      await Subscription.findOneAndUpdate(
        { userId: studentUser._id },
        {
          $set: {
            plan: 'GOLD',
            status: 'ACTIVE',
            applicationLimit: null,
            applicationsUsed: 0,
            cycleStart: new Date(),
            cycleEnd: addCalendarMonthUTC(new Date()),
            scheduledDowngradePlan: null,
            cancelAtPeriodEnd: false,
          },
        },
        { new: true }
      );
    });

    it('GET /api/subscriptions/plans should return all 4 plans', async () => {
      const res = await request(app).get('/api/subscriptions/plans');
      expect(res.status).toBe(200);
      expect(res.body.data.plans).toHaveLength(4);
    });

    it('GET /api/subscriptions/current should require authentication', async () => {
      const res = await request(app).get('/api/subscriptions/current');
      expect(res.status).toBe(401);
    });

    it('POST /api/subscriptions/downgrade should schedule downgrade for next cycle', async () => {
      await SubscriptionService.getOrCreateActiveSubscription(studentUser._id);
      await Subscription.findOneAndUpdate(
        { userId: studentUser._id },
        {
          $set: {
            plan: 'GOLD',
            status: 'ACTIVE',
            applicationLimit: null,
            applicationsUsed: 0,
            cycleStart: new Date(),
            cycleEnd: addCalendarMonthUTC(new Date()),
            scheduledDowngradePlan: null,
            cancelAtPeriodEnd: false,
          },
        },
        { new: true }
      );

      const res = await request(app)
        .post('/api/subscriptions/downgrade')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ plan: 'BRONZE' });

      expect(res.status).toBe(200);
      expect(res.body.data.subscription.scheduledDowngradePlan).toBe('BRONZE');
    });

    it('POST /api/subscriptions/cancel should cancel renewal while keeping access', async () => {
      await SubscriptionService.getOrCreateActiveSubscription(studentUser._id);
      await Subscription.findOneAndUpdate(
        { userId: studentUser._id },
        {
          $set: {
            plan: 'GOLD',
            status: 'ACTIVE',
            applicationLimit: null,
            applicationsUsed: 0,
            cycleStart: new Date(),
            cycleEnd: addCalendarMonthUTC(new Date()),
            scheduledDowngradePlan: null,
            cancelAtPeriodEnd: false,
          },
        },
        { new: true }
      );

      const res = await request(app)
        .post('/api/subscriptions/cancel')
        .set('Authorization', `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.subscription.cancelAtPeriodEnd).toBe(true);
    });

    it('should format IST dates accurately for invoices', () => {
      const formatted = InvoiceService.formatIST(new Date(Date.UTC(2026, 5, 11, 6, 15, 0)));
      expect(formatted).toContain('IST');
    });
  });

  describe('5. Razorpay Webhook Security & Idempotency (POST /api/subscriptions/webhook)', () => {
    const webhookSecret = 'test_webhook_secret_123';

    beforeAll(() => {
      const { config } = require('../src/config/env');
      config.razorpay.webhookSecret = webhookSecret;
    });

    it('should accept a valid Razorpay webhook signature and enforce idempotency on duplicate events', async () => {
      const payload = JSON.stringify({
        id: 'evt_test_unique_001',
        event: 'payment.captured',
        payload: { payment: { entity: { order_id: 'order_webhook_1', method: 'upi' } } },
      });
      const signature = crypto
        .createHmac('sha256', webhookSecret)
        .update(Buffer.from(payload))
        .digest('hex');

      const res1 = await request(app)
        .post('/api/subscriptions/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', signature)
        .set('x-razorpay-event-id', 'evt_test_unique_001')
        .send(payload);

      expect(res1.status).toBe(200);
      expect(res1.body.data.received).toBe(true);
      expect(res1.body.data.duplicate).toBe(false);

      // Send exact same event again -> should be ignored idempotently
      const res2 = await request(app)
        .post('/api/subscriptions/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', signature)
        .set('x-razorpay-event-id', 'evt_test_unique_001')
        .send(payload);

      expect(res2.status).toBe(200);
      expect(res2.body.data.received).toBe(true);
      expect(res2.body.data.duplicate).toBe(true);
    });

    it('should reject webhook with missing event ID', async () => {
      const payload = JSON.stringify({ event: 'payment.captured' });
      const signature = crypto
        .createHmac('sha256', webhookSecret)
        .update(Buffer.from(payload))
        .digest('hex');

      const res = await request(app)
        .post('/api/subscriptions/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', signature)
        .send(payload);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should reject an invalid Razorpay webhook signature', async () => {
      const payload = JSON.stringify({ event: 'payment.captured' });
      const res = await request(app)
        .post('/api/subscriptions/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', 'invalid_signature_hex')
        .send(payload);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should reject a modified payload even with a previously valid signature', async () => {
      const originalPayload = JSON.stringify({ event: 'payment.captured', amount: 10000 });
      const signature = crypto
        .createHmac('sha256', webhookSecret)
        .update(Buffer.from(originalPayload))
        .digest('hex');

      const tamperedPayload = JSON.stringify({ event: 'payment.captured', amount: 999999 });
      const res = await request(app)
        .post('/api/subscriptions/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', signature)
        .send(tamperedPayload);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return 404 for the removed duplicate /api/payments/webhook route', async () => {
      const res = await request(app)
        .post('/api/payments/webhook')
        .send({ event: 'payment.captured' });

      expect(res.status).toBe(404);
    });

    it('should fail closed (500) in production when RAZORPAY_WEBHOOK_SECRET is missing', async () => {
      const { config } = require('../src/config/env');
      const prevEnv = config.nodeEnv;
      const prevSecret = config.razorpay.webhookSecret;
      config.nodeEnv = 'production';
      config.razorpay.webhookSecret = '';

      const res = await request(app)
        .post('/api/subscriptions/webhook')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ id: 'evt_prod_fail', event: 'payment.captured' }));

      config.nodeEnv = prevEnv;
      config.razorpay.webhookSecret = prevSecret;

      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
    });

    it('should transition PENDING transaction to FAILED on payment.failed without activating subscription', async () => {
      const orderId = 'order_failed_test_01';
      await PaymentTransaction.create({
        userId: studentUser._id,
        plan: 'BRONZE',
        actionType: 'PURCHASE',
        amountInr: 100,
        amountPaise: 10000,
        currency: 'INR',
        razorpayOrderId: orderId,
        status: 'PENDING',
      });

      const payload = JSON.stringify({
        id: 'evt_failed_01',
        event: 'payment.failed',
        payload: {
          payment: {
            entity: {
              id: 'pay_failed_01',
              order_id: orderId,
              error_description: 'Card declined',
            },
          },
        },
      });
      const signature = crypto
        .createHmac('sha256', webhookSecret)
        .update(Buffer.from(payload))
        .digest('hex');

      const res = await request(app)
        .post('/api/subscriptions/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', signature)
        .set('x-razorpay-event-id', 'evt_failed_01')
        .send(payload);

      expect(res.status).toBe(200);
      const tx = await PaymentTransaction.findOne({ razorpayOrderId: orderId });
      expect(tx?.status).toBe('FAILED');
      expect(tx?.failureReason).toBe('Card declined');
    });

    it('should not overwrite an ACTIVE payment when a late payment.failed webhook arrives', async () => {
      const orderId = 'order_active_no_overwrite';
      await PaymentTransaction.create({
        userId: studentUser._id,
        plan: 'SILVER',
        actionType: 'PURCHASE',
        amountInr: 300,
        amountPaise: 30000,
        currency: 'INR',
        razorpayOrderId: orderId,
        status: 'ACTIVE',
      });

      const payload = JSON.stringify({
        id: 'evt_late_failed_01',
        event: 'payment.failed',
        payload: { payment: { entity: { id: 'pay_late_fail', order_id: orderId } } },
      });
      const signature = crypto
        .createHmac('sha256', webhookSecret)
        .update(Buffer.from(payload))
        .digest('hex');

      const res = await request(app)
        .post('/api/subscriptions/webhook')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', signature)
        .set('x-razorpay-event-id', 'evt_late_failed_01')
        .send(payload);

      expect(res.status).toBe(200);
      const tx = await PaymentTransaction.findOne({ razorpayOrderId: orderId });
      expect(tx?.status).toBe('ACTIVE');
    });

    it('should reject verify-payment for another user order ID (404) or invalid signature (400)', async () => {
      const otherOrderId = 'order_other_user_01';
      await PaymentTransaction.create({
        userId: new (require('mongoose').Types.ObjectId)(),
        plan: 'BRONZE',
        actionType: 'PURCHASE',
        amountInr: 100,
        amountPaise: 10000,
        currency: 'INR',
        razorpayOrderId: otherOrderId,
        status: 'PENDING',
      });

      const wrongUserRes = await request(app)
        .post('/api/subscriptions/verify-payment')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          razorpayOrderId: otherOrderId,
          razorpayPaymentId: 'pay_123',
          razorpaySignature: 'sig_123',
        });

      expect(wrongUserRes.status).toBe(404);

      const ownOrderId = 'order_own_invalid_sig';
      await PaymentTransaction.create({
        userId: studentUser._id,
        plan: 'BRONZE',
        actionType: 'PURCHASE',
        amountInr: 100,
        amountPaise: 10000,
        currency: 'INR',
        razorpayOrderId: ownOrderId,
        status: 'PENDING',
      });

      const invalidSigRes = await request(app)
        .post('/api/subscriptions/verify-payment')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          razorpayOrderId: ownOrderId,
          razorpayPaymentId: 'pay_123',
          razorpaySignature: 'invalid_sig',
        });

      expect(invalidSigRes.status).toBe(400);
    });
  });
});
