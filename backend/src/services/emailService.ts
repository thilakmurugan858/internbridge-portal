import nodemailer, { Transporter } from 'nodemailer';
import { config } from '../config/env';

export interface EmailSendResult {
  success: boolean;
  deliveryStatus: 'success' | 'failed' | 'dev_fallback';
  messageId?: string;
  error?: string;
}

export class EmailService {
  private static transporter: Transporter | null = null;

  private static getTransporter(): Transporter | null {
    if (this.transporter) return this.transporter;

    if (config.email.host && config.email.user && config.email.password) {
      try {
        this.transporter = nodemailer.createTransport({
          host: config.email.host,
          port: config.email.port,
          secure: config.email.secure, // true for 465, false for 587/STARTTLS
          connectionTimeout: 10000,
          greetingTimeout: 10000,
          socketTimeout: 15000,
          auth: {
            user: config.email.user,
            pass: config.email.password,
          },
        });
        return this.transporter;
      } catch (err: any) {
        console.error('[EmailService] Failed to initialize SMTP transporter:', err.message);
        return null;
      }
    }

    return null;
  }

  private static async sendViaResend(params: {
    to: string;
    subject: string;
    html: string;
  }): Promise<EmailSendResult> {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      return { success: false, deliveryStatus: 'failed', error: 'RESEND_API_KEY not configured' };
    }
    const from = process.env.RESEND_FROM || config.email.from || 'InternBridge <onboarding@resend.dev>';
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from, to: [params.to], subject: params.subject, html: params.html }),
      });
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok) {
        return {
          success: false,
          deliveryStatus: 'failed',
          error: data?.message || `Resend HTTP ${response.status}`,
        };
      }
      return { success: true, deliveryStatus: 'success', messageId: data?.id };
    } catch (err: any) {
      return { success: false, deliveryStatus: 'failed', error: err.message };
    }
  }

  private static async dispatchMail(params: {
    to: string;
    subject: string;
    html: string;
    attachments?: any[];
  }): Promise<EmailSendResult> {
    const transporter = this.getTransporter();
    if (transporter) {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const info = await transporter.sendMail({
            from: config.email.from,
            to: params.to,
            subject: params.subject,
            html: params.html,
            attachments: params.attachments,
          });
          return { success: true, deliveryStatus: 'success', messageId: info.messageId };
        } catch (error: any) {
          const isTransient = /ETIMEDOUT|ECONNRESET|ESOCKET/i.test(error?.message || '');
          console.error(`[EmailService] SMTP send error (attempt ${attempt}):`, error.message);
          if (!isTransient || attempt === 2) {
            if (process.env.RESEND_API_KEY) {
              return this.sendViaResend(params);
            }
            return { success: false, deliveryStatus: 'failed', error: error.message };
          }
        }
      }
    }

    if (process.env.RESEND_API_KEY) {
      return this.sendViaResend(params);
    }

    return { success: false, deliveryStatus: 'failed', error: 'No email provider configured' };
  }

  /**
   * Dispatches a 6-digit OTP email for account recovery.
   */
  static async sendOTPEmail(
    to: string,
    otp: string,
    recipientName = 'InternBridge User'
  ): Promise<EmailSendResult> {
    const transporter = this.getTransporter();

    const subject = 'Your InternBridge Account Recovery Verification Code';
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; rounded: 16px;">
        <h2 style="color: #1e293b; margin-bottom: 8px;">Account Recovery Request</h2>
        <p style="color: #475569; font-size: 14px;">Hello ${recipientName},</p>
        <p style="color: #475569; font-size: 14px;">
          We received a request to recover your InternBridge account. Use the one-time verification code below to confirm your identity:
        </p>
        <div style="background-color: #f1f5f9; border-radius: 12px; padding: 20px; text-align: center; margin: 24px 0;">
          <span style="font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #4338ca;">${otp}</span>
        </div>
        <p style="color: #64748b; font-size: 12px;">
          This code is valid for <strong>${config.recovery.otpExpiryMinutes} minutes</strong>. If you did not initiate this request, you can safely ignore this email; your password remains unchanged.
        </p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
        <p style="color: #94a3b8; font-size: 11px; text-align: center;">
          InternBridge Platform &bull; Security &amp; Trust Operations
        </p>
      </div>
    `;

    if (!transporter && !process.env.RESEND_API_KEY) {
      if (config.nodeEnv !== 'production') {
        console.log(`[EmailService: DEV FALLBACK] OTP generated for ${to} (valid for ${config.recovery.otpExpiryMinutes}m)`);
      }
      return {
        success: true,
        deliveryStatus: 'dev_fallback',
        messageId: `dev-otp-${Date.now()}`,
      };
    }

    return this.dispatchMail({ to, subject, html });
  }

  /**
   * Dispatches a temporary password email after successful OTP identity verification.
   */
  static async sendTemporaryPasswordEmail(
    to: string,
    tempPassword: string,
    recipientName = 'InternBridge User'
  ): Promise<EmailSendResult> {
    const transporter = this.getTransporter();

    const subject = 'Your InternBridge Temporary Password';
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; rounded: 16px;">
        <h2 style="color: #1e293b; margin-bottom: 8px;">Identity Verified &bull; Temporary Password</h2>
        <p style="color: #475569; font-size: 14px;">Hello ${recipientName},</p>
        <p style="color: #475569; font-size: 14px;">
          Your identity has been successfully verified. Here is your temporary login password:
        </p>
        <div style="background-color: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 12px; padding: 18px; text-align: center; margin: 20px 0;">
          <code style="font-family: monospace; font-size: 18px; font-weight: bold; color: #0f172a; word-break: break-all;">${tempPassword}</code>
        </div>
        <div style="background-color: #fef2f2; border-left: 4px solid #ef4444; padding: 12px 16px; border-radius: 6px; margin-bottom: 16px;">
          <p style="color: #991b1b; font-size: 13px; margin: 0; font-weight: 600;">
            Mandatory Action: For security reasons, you will be required to choose a new permanent password immediately upon logging in. Protected platform actions will remain restricted until changed.
          </p>
        </div>
        <p style="color: #64748b; font-size: 12px;">
          Login URL: <a href="${config.clientUrl}/login" style="color: #4338ca;">${config.clientUrl}/login</a>
        </p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
        <p style="color: #94a3b8; font-size: 11px; text-align: center;">
          InternBridge Platform &bull; Security &amp; Trust Operations
        </p>
      </div>
    `;

    if (!transporter) {
      if (config.nodeEnv !== 'production') {
        console.log(`\n[EmailService: DEV FALLBACK] Temporary password issued for ${to}`);
        console.log(`[EmailService: DEV FALLBACK] Temp Password: [${tempPassword}] (Alphabetic only)\n`);
      }
      return {
        success: true,
        deliveryStatus: 'dev_fallback',
        messageId: `dev-temp-pwd-${Date.now()}`,
      };
    }

    try {
      const info = await transporter.sendMail({
        from: config.email.from,
        to,
        subject,
        html,
      });

      return {
        success: true,
        deliveryStatus: 'success',
        messageId: info.messageId,
      };
    } catch (error: any) {
      console.error('[EmailService] SMTP send error:', error.message);
      return {
        success: false,
        deliveryStatus: 'failed',
        error: error.message,
      };
    }
  }

  /**
   * Dispatches a subscription payment confirmation email with invoice details & PDF attachment.
   */
  static async sendSubscriptionConfirmationEmail(params: {
    to: string;
    recipientName: string;
    planName: string;
    amountInr: number;
    transactionId: string;
    invoiceNumber: string;
    paymentDateIST: string;
    subscriptionStartIST: string;
    subscriptionEndIST: string;
    applicationQuotaText: string;
    pdfBuffer?: Buffer;
  }): Promise<EmailSendResult> {
    const transporter = this.getTransporter();
    const subject = `InternBridge Subscription Confirmed — ${params.planName} Plan (${params.invoiceNumber})`;

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px;">
        <h2 style="color: #1e293b; margin-bottom: 8px;">Subscription Activated!</h2>
        <p style="color: #475569; font-size: 14px;">Hello ${params.recipientName},</p>
        <p style="color: #475569; font-size: 14px;">
          Thank you for subscribing to <strong>InternBridge ${params.planName} Plan</strong>. Your payment has been verified and your internship application quota is now active.
        </p>
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 20px 0; font-size: 13px; color: #334155;">
          <p style="margin: 4px 0;"><strong>Invoice Number:</strong> ${params.invoiceNumber}</p>
          <p style="margin: 4px 0;"><strong>Transaction ID:</strong> ${params.transactionId}</p>
          <p style="margin: 4px 0;"><strong>Plan:</strong> ${params.planName}</p>
          <p style="margin: 4px 0;"><strong>Amount Paid:</strong> INR ${params.amountInr.toFixed(2)}</p>
          <p style="margin: 4px 0;"><strong>Payment Date:</strong> ${params.paymentDateIST}</p>
          <p style="margin: 4px 0;"><strong>Validity:</strong> ${params.subscriptionStartIST} to ${params.subscriptionEndIST}</p>
          <p style="margin: 4px 0;"><strong>Monthly Application Quota:</strong> ${params.applicationQuotaText}</p>
        </div>
        <p style="color: #64748b; font-size: 12px;">
          You can also view your subscription and download invoices anytime from your InternBridge profile.
        </p>
      </div>
    `;

    if (!transporter) {
      if (config.nodeEnv !== 'production') {
        console.log(`\n[EmailService: DEV FALLBACK] Subscription confirmation email for ${params.to}`);
        console.log(`[EmailService: DEV FALLBACK] Plan: ${params.planName} | Invoice: ${params.invoiceNumber} | Txn: ${params.transactionId}\n`);
      }
      return {
        success: true,
        deliveryStatus: 'dev_fallback',
        messageId: `dev-sub-${Date.now()}`,
      };
    }

    try {
      const info = await transporter.sendMail({
        from: config.email.from,
        to: params.to,
        subject,
        html,
        attachments: params.pdfBuffer
          ? [
              {
                filename: `${params.invoiceNumber}.pdf`,
                content: params.pdfBuffer,
                contentType: 'application/pdf',
              },
            ]
          : undefined,
      });

      return {
        success: true,
        deliveryStatus: 'success',
        messageId: info.messageId,
      };
    } catch (error: any) {
      console.error('[EmailService] Subscription email error:', error.message);
      return {
        success: false,
        deliveryStatus: 'failed',
        error: error.message,
      };
    }
  }
}
