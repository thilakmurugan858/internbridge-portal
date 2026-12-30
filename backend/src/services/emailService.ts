import { config } from '../config/env';

export interface EmailSendResult {
  success: boolean;
  deliveryStatus: 'success' | 'failed' | 'dev_fallback';
  provider?: 'brevo';
  messageId?: string;
  error?: string;
}

interface EmailAttachment {
  filename: string;
  content: Buffer;
}

interface BrevoSender {
  name: string;
  email: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character];
  });

export class EmailService {
  private static readonly httpsRequestTimeoutMs = 10000;
  private static readonly brevoEndpoint = 'https://api.brevo.com/v3/smtp/email';

  static parseBrevoSender(raw?: string): BrevoSender | null {
    const trimmed = (raw || '').trim();
    if (!trimmed) return null;

    const bracketMatch = trimmed.match(/^(.+?)\s*<([^<>]+)>$/);
    if (bracketMatch) {
      const name = bracketMatch[1].trim().replace(/^["']|["']$/g, '') || 'InternBridge';
      const email = bracketMatch[2].trim();
      return EMAIL_PATTERN.test(email) ? { name, email } : null;
    }

    if (EMAIL_PATTERN.test(trimmed)) {
      return { name: 'InternBridge', email: trimmed };
    }

    return null;
  }

  static getDeliveryFailure(result: EmailSendResult): { message: string; statusCode: number } {
    const error = result.error || '';

    if (error === 'No email provider configured' || /BREVO_API_KEY not configured/i.test(error)) {
      return {
        message: 'Email delivery is not configured. Configure Brevo (BREVO_API_KEY and BREVO_FROM) on the backend, then try again.',
        statusCode: 503,
      };
    }

    if (/BREVO_FROM.*(missing|invalid)/i.test(error)) {
      return {
        message: 'The Brevo sender email (BREVO_FROM) is missing or invalid. Configure a verified Brevo sender and try again.',
        statusCode: 503,
      };
    }

    if (/invalid recipient/i.test(error)) {
      return {
        message: 'The recipient email address is invalid.',
        statusCode: 400,
      };
    }

    if (/429|rate.?limit/i.test(error)) {
      return {
        message: 'Brevo is rate limiting requests. Please wait a moment and try again.',
        statusCode: 503,
      };
    }

    if (/unrecogni[sz]ed ip|authorised_ips|authorized ip/i.test(error)) {
      return {
        message: 'Brevo blocked this server IP address. Authorise this IP in your Brevo security settings and try again.',
        statusCode: 503,
      };
    }

    if (/401|403|authentication failed|credentials|sender/i.test(error)) {
      return {
        message: 'Brevo rejected its API key or sender email. Check BREVO_API_KEY and verified BREVO_FROM in the backend configuration.',
        statusCode: 503,
      };
    }

    if (/timeout|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ESOCKET|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|network/i.test(error)) {
      return {
        message: 'The server cannot reach Brevo over HTTPS. Check outbound network access and try again.',
        statusCode: 503,
      };
    }

    return {
      message: 'Could not deliver the email via Brevo. Please try again later.',
      statusCode: 502,
    };
  }

  private static getRetryDelayMs(retryAfter: string | null): number | null {
    if (!retryAfter) return 250;

    const seconds = Number(retryAfter);
    const delayMs = Number.isFinite(seconds)
      ? seconds * 1000
      : Date.parse(retryAfter) - Date.now();

    return Number.isFinite(delayMs) && delayMs >= 0 && delayMs <= 2000
      ? delayMs
      : null;
  }

  private static async sendViaBrevo(params: {
    to: string;
    subject: string;
    html: string;
    attachments?: EmailAttachment[];
  }): Promise<EmailSendResult> {
    const apiKey = (process.env.BREVO_API_KEY || '').trim();
    if (!apiKey) {
      return {
        success: false,
        deliveryStatus: 'failed',
        provider: 'brevo',
        error: 'No email provider configured',
      };
    }

    const sender = this.parseBrevoSender(process.env.BREVO_FROM);
    if (!sender) {
      return {
        success: false,
        deliveryStatus: 'failed',
        provider: 'brevo',
        error: 'BREVO_FROM sender email is missing or invalid',
      };
    }

    const recipient = (params.to || '').trim();
    if (!EMAIL_PATTERN.test(recipient)) {
      return {
        success: false,
        deliveryStatus: 'failed',
        provider: 'brevo',
        error: 'Invalid recipient email address',
      };
    }

    const body: Record<string, unknown> = {
      sender,
      to: [{ email: recipient }],
      subject: params.subject,
      htmlContent: params.html,
      ...(params.attachments?.length
        ? {
            attachment: params.attachments.map(({ filename, content }) => ({
              name: filename,
              content: content.toString('base64'),
            })),
          }
        : {}),
    };

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.httpsRequestTimeoutMs);
      let response: Response;

      try {
        response = await fetch(this.brevoEndpoint, {
          method: 'POST',
          headers: {
            'api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } catch (error: any) {
        return {
          success: false,
          deliveryStatus: 'failed',
          provider: 'brevo',
          error:
            controller.signal.aborted || error?.name === 'AbortError'
              ? 'Email provider request timed out'
              : 'Email provider network request failed',
        };
      } finally {
        clearTimeout(timeout);
      }

      if (response.status === 429 && attempt === 0) {
        const delayMs = this.getRetryDelayMs(response.headers?.get('retry-after') || null);
        if (delayMs !== null) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }
      }

      if (!response.ok) {
        const errBody: any = await response.json().catch(() => ({}));
        const providerMsg = typeof errBody?.message === 'string' ? errBody.message : '';
        const isIpRestriction =
          response.status === 401 && /unrecogni[sz]ed ip|authorised_ips/i.test(providerMsg);
        const isSenderError =
          /sender|not valid|unverified|domain/i.test(providerMsg) && !isIpRestriction;

        const safeCategory = isIpRestriction
          ? 'IP_NOT_AUTHORIZED'
          : isSenderError
            ? 'SENDER_REJECTED'
            : response.status === 401 || response.status === 403
              ? 'AUTH_OR_SENDER_REJECTED'
              : response.status === 429
                ? 'RATE_LIMITED'
                : 'PROVIDER_ERROR';

        console.error(`[EmailService] brevo request failed: HTTP ${response.status} (${safeCategory})`);

        const error = isIpRestriction
          ? `Brevo unrecognised IP address (HTTP ${response.status})`
          : isSenderError
            ? `Brevo rejected sender email (HTTP ${response.status})`
            : response.status === 401 || response.status === 403
              ? `Email provider authentication failed (HTTP ${response.status})`
              : response.status === 429
                ? 'Email provider rate limit reached (HTTP 429)'
                : `Email provider request failed (HTTP ${response.status})`;

        return { success: false, deliveryStatus: 'failed', provider: 'brevo', error };
      }

      const data: any = await response.json().catch(() => ({}));
      return {
        success: true,
        deliveryStatus: 'success',
        provider: 'brevo',
        messageId: data?.messageId,
      };
    }

    return {
      success: false,
      deliveryStatus: 'failed',
      provider: 'brevo',
      error: 'Email provider rate limit reached (HTTP 429)',
    };
  }

  private static async dispatchMail(params: {
    to: string;
    subject: string;
    html: string;
    attachments?: EmailAttachment[];
  }): Promise<EmailSendResult> {
    // Brevo is the sole email delivery provider — no SMTP or Resend fallback.
    return this.sendViaBrevo(params);
  }

  /**
   * Dispatches a 6-digit OTP email for login, recovery, language-change, or resume verification.
   */
  static async sendOTPEmail(
    to: string,
    otp: string,
    recipientName = 'InternBridge User'
  ): Promise<EmailSendResult> {
    const subject = 'Your InternBridge Verification Code';
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; rounded: 16px;">
        <h2 style="color: #1e293b; margin-bottom: 8px;">Account Verification</h2>
        <p style="color: #475569; font-size: 14px;">Hello ${escapeHtml(recipientName)},</p>
        <p style="color: #475569; font-size: 14px;">
          Use the one-time verification code below to confirm your identity with InternBridge:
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
    const subject = 'Your InternBridge Temporary Password';
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; rounded: 16px;">
        <h2 style="color: #1e293b; margin-bottom: 8px;">Identity Verified &bull; Temporary Password</h2>
        <p style="color: #475569; font-size: 14px;">Hello ${escapeHtml(recipientName)},</p>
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

    return this.dispatchMail({ to, subject, html });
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
    const subject = `InternBridge Subscription Confirmed — ${params.planName} Plan (${params.invoiceNumber})`;

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px;">
        <h2 style="color: #1e293b; margin-bottom: 8px;">Subscription Activated!</h2>
        <p style="color: #475569; font-size: 14px;">Hello ${escapeHtml(params.recipientName)},</p>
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

    return this.dispatchMail({
      to: params.to,
      subject,
      html,
      attachments: params.pdfBuffer
        ? [{ filename: `${params.invoiceNumber}.pdf`, content: params.pdfBuffer }]
        : undefined,
    });
  }

  static getSafeDiagnosticMessage(
    category:
      | 'CONFIG_MISSING'
      | 'DNS_FAILURE'
      | 'CONNECTION_REFUSED'
      | 'CONNECTION_TIMEOUT'
      | 'AUTH_FAILURE'
      | 'RATE_LIMITED'
      | 'SUBMISSION_FAILURE'
  ): string {
    switch (category) {
      case 'CONFIG_MISSING':
        return 'Brevo credentials (BREVO_API_KEY and BREVO_FROM) are not configured on the server.';
      case 'DNS_FAILURE':
        return 'Could not resolve the Brevo API hostname.';
      case 'CONNECTION_REFUSED':
        return 'The Brevo API refused the connection.';
      case 'CONNECTION_TIMEOUT':
        return 'Connection to the Brevo API timed out.';
      case 'AUTH_FAILURE':
        return 'Brevo authentication failed. Check BREVO_API_KEY, authorised IPs, and verified BREVO_FROM.';
      case 'RATE_LIMITED':
        return 'Brevo is rate-limiting requests. Wait before trying again.';
      default:
        return 'Email message submission failed.';
    }
  }

  static categorizeError(
    errorMessage: string = ''
  ): 'DNS_FAILURE' | 'CONNECTION_REFUSED' | 'CONNECTION_TIMEOUT' | 'AUTH_FAILURE' | 'RATE_LIMITED' | 'SUBMISSION_FAILURE' {
    if (/ENOTFOUND|EAI_AGAIN/i.test(errorMessage)) return 'DNS_FAILURE';
    if (/ECONNREFUSED/i.test(errorMessage)) return 'CONNECTION_REFUSED';
    if (/ETIMEDOUT|ESOCKET|timed out/i.test(errorMessage)) return 'CONNECTION_TIMEOUT';
    if (/429|rate.?limit/i.test(errorMessage)) return 'RATE_LIMITED';
    if (/401|403|535|Invalid login|EAUTH|Authentication failed|unrecogni[sz]ed ip|sender/i.test(errorMessage)) return 'AUTH_FAILURE';
    return 'SUBMISSION_FAILURE';
  }

  static async diagnoseConnection() {
    const brevoConfigured = Boolean((process.env.BREVO_API_KEY || '').trim());
    const brevoSenderConfigured = Boolean(this.parseBrevoSender(process.env.BREVO_FROM));
    const envPresence = {
      BREVO_API_KEY: brevoConfigured,
      BREVO_FROM: brevoSenderConfigured,
    };
    const timestamp = new Date().toISOString();

    if (!brevoConfigured || !brevoSenderConfigured) {
      return {
        brevoConfigured,
        brevoSenderConfigured,
        envPresence,
        verified: false,
        category: 'CONFIG_MISSING' as const,
        provider: 'brevo' as const,
        timestamp,
        error: 'BREVO_API_KEY and a valid BREVO_FROM sender must be configured.',
      };
    }

    return {
      brevoConfigured,
      brevoSenderConfigured,
      envPresence,
      verified: false,
      category: 'PROVIDER_CONFIGURED' as const,
      provider: 'brevo' as const,
      timestamp,
      note: 'Brevo credentials are present; send a diagnostic email to verify connectivity and delivery.',
    };
  }

  static async sendDiagnosticTestEmail(verifiedAdminEmail: string, adminName = 'Admin') {
    const timestamp = new Date().toISOString();
    const subject = 'InternBridge Email Delivery Test';
    const html = `
      <div style="font-family: Arial, sans-serif; padding: 20px;">
        <h2>InternBridge Email Delivery Test</h2>
        <p>Hello ${escapeHtml(adminName)},</p>
        <p>This is a local email delivery test submitted via Brevo at ${timestamp}.</p>
      </div>
    `;

    const result = await this.dispatchMail({
      to: verifiedAdminEmail,
      subject,
      html,
    });

    if (result.success) {
      return {
        provider: 'brevo' as const,
        deliveryStatus: result.deliveryStatus,
        messageId: result.messageId || null,
        category: 'PROVIDER_ACCEPTED' as const,
        timestamp,
        note: 'Brevo accepted message for delivery; inbox placement is not guaranteed.',
      };
    }

    const category = this.categorizeError(result.error || '');
    return {
      provider: 'brevo' as const,
      deliveryStatus: result.deliveryStatus,
      messageId: null,
      category,
      timestamp,
      error: this.getSafeDiagnosticMessage(category),
    };
  }
}
