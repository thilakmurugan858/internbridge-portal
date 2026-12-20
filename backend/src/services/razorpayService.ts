import crypto from 'node:crypto';
import Razorpay from 'razorpay';
import { config } from '../config/env';

export interface RazorpayOrderResult {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  isSimulated: boolean;
}

export class RazorpayService {
  private static instance: Razorpay | null = null;

  private static getClient(): Razorpay | null {
    if (this.instance) return this.instance;
    if (config.razorpay.keyId && config.razorpay.keySecret) {
      this.instance = new Razorpay({
        key_id: config.razorpay.keyId,
        key_secret: config.razorpay.keySecret,
      });
      return this.instance;
    }
    return null;
  }

  static isConfigured(): boolean {
    return Boolean(config.razorpay.keyId && config.razorpay.keySecret);
  }

  /**
   * Creates a Razorpay order in Test Mode (amount in paise).
   * Falls back to a deterministic simulated order ID in development if keys are not configured.
   */
  static async createOrder(params: {
    amountPaise: number;
    currency?: string;
    receipt: string;
    notes?: Record<string, string>;
  }): Promise<RazorpayOrderResult> {
    const client = this.getClient();
    const currency = params.currency || 'INR';

    if (!client) {
      if (config.nodeEnv === 'production') {
        throw new Error('Razorpay credentials are not configured in production.');
      }
      return {
        id: `order_sim_${crypto.randomBytes(8).toString('hex')}`,
        amount: params.amountPaise,
        currency,
        receipt: params.receipt,
        isSimulated: true,
      };
    }

    const order = await client.orders.create({
      amount: params.amountPaise,
      currency,
      receipt: params.receipt,
      notes: params.notes,
    });

    return {
      id: order.id,
      amount: Number(order.amount),
      currency: order.currency,
      receipt: order.receipt || params.receipt,
      isSimulated: false,
    };
  }

  /**
   * Verifies Razorpay Checkout payment signature using HMAC-SHA256.
   * For simulated dev orders (order_sim_*), validates against the simulated secret.
   */
  static verifyPaymentSignature(params: {
    orderId: string;
    paymentId: string;
    signature: string;
  }): boolean {
    if (params.orderId.startsWith('order_sim_') && !this.isConfigured() && config.nodeEnv !== 'production') {
      const expectedSimSig = crypto
        .createHmac('sha256', config.jwtSecret)
        .update(`${params.orderId}|${params.paymentId}`)
        .digest('hex');
      if (params.signature.length !== expectedSimSig.length) return false;
      return crypto.timingSafeEqual(Buffer.from(params.signature), Buffer.from(expectedSimSig));
    }

    if (!config.razorpay.keySecret) return false;

    const expectedSignature = crypto
      .createHmac('sha256', config.razorpay.keySecret)
      .update(`${params.orderId}|${params.paymentId}`)
      .digest('hex');

    if (params.signature.length !== expectedSignature.length) return false;
    return crypto.timingSafeEqual(Buffer.from(params.signature), Buffer.from(expectedSignature));
  }

  /**
   * Verifies Razorpay Webhook signature using X-Razorpay-Signature header.
   */
  static verifyWebhookSignature(rawBody: Buffer | string, signature: string): boolean {
    if (!config.razorpay.webhookSecret || !signature) return false;
    const expected = crypto
      .createHmac('sha256', config.razorpay.webhookSecret)
      .update(rawBody)
      .digest('hex');
    if (signature.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  }
}
