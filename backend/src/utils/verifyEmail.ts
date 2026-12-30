import { config } from '../config/env';
import { EmailService } from '../services/emailService';

const verifyEmailSetup = async (): Promise<void> => {
  console.log('='.repeat(70));
  console.log('INTERNBRIDGE EMAIL PROVIDER DIAGNOSTIC');
  console.log('='.repeat(70));

  const testRecipient = process.env.TEST_EMAIL_RECIPIENT || config.email.user;
  if (!testRecipient) {
    console.error('BLOCKED: Set TEST_EMAIL_RECIPIENT or configure EMAIL_USER in backend/.env.');
    process.exitCode = 1;
    return;
  }

  try {
    console.log('Submitting a delivery test to the configured recipient.');
    const result = await EmailService.sendDiagnosticTestEmail(testRecipient);
    console.log('Result:', JSON.stringify({
      provider: result.provider,
      deliveryStatus: result.deliveryStatus,
      messageId: result.messageId || null,
      category: result.category,
      note: result.note || null,
      error: result.error || null,
    }));
    process.exitCode = result.deliveryStatus === 'success' ? 0 : 1;
  } catch (error: any) {
    const category = EmailService.categorizeError(error?.message || '');
    console.error(EmailService.getSafeDiagnosticMessage(category));
    process.exitCode = 1;
  }
};

verifyEmailSetup();
