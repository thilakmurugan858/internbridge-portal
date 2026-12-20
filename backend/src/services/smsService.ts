import { config } from '../config/env';

export interface SMSSendResult {
  success: boolean;
  deliveryStatus: 'success' | 'failed' | 'dev_fallback';
  messageId?: string;
  error?: string;
}

export class SMSService {
  /**
   * Dispatches an SMS containing the 6-digit recovery OTP.
   */
  static async sendOTPSMS(to: string, otp: string): Promise<SMSSendResult> {
    const message = `InternBridge: Your account recovery code is ${otp}. Valid for ${config.recovery.otpExpiryMinutes} minutes. Do not share this code.`;

    // If real provider (Twilio, AWS SNS, etc.) credentials exist:
    if (config.sms.provider === 'twilio' && config.sms.apiKey && config.sms.apiSecret) {
      try {
        const accountSid = config.sms.apiKey;
        const authToken = config.sms.apiSecret;
        const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;

        const authHeader = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
        const formData = new URLSearchParams({
          To: to,
          From: config.sms.fromNumber,
          Body: message,
        });

        const response = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: formData.toString(),
        });

        const data: any = await response.json();
        if (!response.ok) {
          throw new Error(data.message || `Twilio request failed with status ${response.status}`);
        }

        return {
          success: true,
          deliveryStatus: 'success',
          messageId: data.sid,
        };
      } catch (err: any) {
        console.error('[SMSService] Provider error:', err.message);
        return {
          success: false,
          deliveryStatus: 'failed',
          error: err.message,
        };
      }
    }

    // Development / Mock fallback
    if (config.nodeEnv !== 'production') {
      console.log(`\n[SMSService: DEV FALLBACK] SMS dispatched to ${to}`);
      console.log(`[SMSService: DEV FALLBACK] Message: "${message}"\n`);
    }

    return {
      success: true,
      deliveryStatus: 'dev_fallback',
      messageId: `dev-sms-${Date.now()}`,
    };
  }

  /**
   * Dispatches an SMS containing the temporary password.
   */
  static async sendTemporaryPasswordSMS(to: string, tempPassword: string): Promise<SMSSendResult> {
    const message = `InternBridge: Your temporary recovery password is: ${tempPassword}. Log in at ${config.clientUrl}/login. You must change this password immediately upon login.`;

    if (config.sms.provider === 'twilio' && config.sms.apiKey && config.sms.apiSecret) {
      try {
        const accountSid = config.sms.apiKey;
        const authToken = config.sms.apiSecret;
        const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;

        const authHeader = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
        const formData = new URLSearchParams({
          To: to,
          From: config.sms.fromNumber,
          Body: message,
        });

        const response = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: formData.toString(),
        });

        const data: any = await response.json();
        if (!response.ok) {
          throw new Error(data.message || `Twilio SMS dispatch failed: ${response.status}`);
        }

        return {
          success: true,
          deliveryStatus: 'success',
          messageId: data.sid,
        };
      } catch (err: any) {
        console.error('[SMSService] Provider error:', err.message);
        return {
          success: false,
          deliveryStatus: 'failed',
          error: err.message,
        };
      }
    }

    if (config.nodeEnv !== 'production') {
      console.log(`\n[SMSService: DEV FALLBACK] Temporary password SMS dispatched to ${to}`);
      console.log(`[SMSService: DEV FALLBACK] Temp Password: [${tempPassword}]\n`);
    }

    return {
      success: true,
      deliveryStatus: 'dev_fallback',
      messageId: `dev-sms-pwd-${Date.now()}`,
    };
  }
}
