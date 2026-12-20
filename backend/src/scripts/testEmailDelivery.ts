import dotenv from 'dotenv';
dotenv.config();

import { EmailService } from '../services/emailService';
import { config } from '../config/env';

async function runDiagnostic() {
  const recipient = process.env.TEST_EMAIL_RECIPIENT || config.email.user;
  if (!recipient) {
    console.log('BLOCKED: No TEST_EMAIL_RECIPIENT or SMTP_USER configured.');
    process.exit(1);
  }

  console.log(`Testing email delivery to configured recipient (${recipient.replace(/(.{2}).+(@.+)/, '$1***$2')})...`);
  const result = await EmailService.sendOTPEmail(recipient, '000000', 'Diagnostic Check');
  console.log('Result:', JSON.stringify({
    success: result.success,
    deliveryStatus: result.deliveryStatus,
    messageId: result.messageId || null,
    error: result.error || null,
  }));
  process.exit(result.success ? 0 : 1);
}

runDiagnostic();
