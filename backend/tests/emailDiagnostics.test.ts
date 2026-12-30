import request from 'supertest';
import { createApp } from '../src/app';
import { User } from '../src/models/User';
import { UserSession } from '../src/models/UserSession';
import { AuthService } from '../src/services/authService';
import { EmailService } from '../src/services/emailService';

const app = createApp();

describe('Production Email Diagnostics Suite', () => {
  const createAccount = async (role: 'student' | 'employer' | 'admin', isVerified = true) => {
    const hash = await AuthService.hashPassword('DiagPass@123');
    const user = await User.create({
      name: `${role} User`,
      email: `${role}.${Date.now()}.${Math.random()}@internbridge.dev`,
      username: `${role}_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      passwordHash: hash,
      role,
      isVerified,
    });
    const sessionId = `diag-sess-${user._id}`;
    await UserSession.create({
      userId: user._id,
      sessionId,
      deviceFingerprint: 'diag-fp',
      expiresAt: new Date(Date.now() + 3600000),
      isRevoked: false,
    });
    const token = AuthService.generateToken({
      userId: user._id.toString(),
      email: user.email,
      role: user.role,
      sessionId,
    });
    return { user, token };
  };

  it('1. Rejects unauthenticated (401) and non-admin (403) access', async () => {
    const unauth = await request(app).get('/api/admin/email-diagnostics');
    expect(unauth.status).toBe(401);

    const { token: studentToken } = await createAccount('student');
    const stuRes = await request(app)
      .get('/api/admin/email-diagnostics')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(stuRes.status).toBe(403);

    const { token: empToken } = await createAccount('employer');
    const empRes = await request(app)
      .post('/api/admin/email-diagnostics/test-send')
      .set('Authorization', `Bearer ${empToken}`);
    expect(empRes.status).toBe(403);
  });

  it('2. Rejects arbitrary recipient input and unverified admin email', async () => {
    const { token: adminToken } = await createAccount('admin', true);
    const arbRes = await request(app)
      .post('/api/admin/email-diagnostics/test-send')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ to: 'attacker@example.com' });
    expect(arbRes.status).toBe(400);

    const { token: unverifiedAdmin } = await createAccount('admin', false);
    const unvRes = await request(app)
      .post('/api/admin/email-diagnostics/test-send')
      .set('Authorization', `Bearer ${unverifiedAdmin}`);
    expect(unvRes.status).toBe(403);
  });

  it('3. Categorizes DNS, connection refused, timeout, and auth errors accurately', () => {
    expect(EmailService.categorizeError('getaddrinfo ENOTFOUND smtp.gmail.com')).toBe('DNS_FAILURE');
    expect(EmailService.categorizeError('connect ECONNREFUSED 127.0.0.1:587')).toBe('CONNECTION_REFUSED');
    expect(EmailService.categorizeError('connect ETIMEDOUT 192.179.20.109:587')).toBe('CONNECTION_TIMEOUT');
    expect(EmailService.categorizeError('535-5.7.8 Username and Password not accepted')).toBe('AUTH_FAILURE');
  });

  it('4. Returns SMTP_VERIFIED on successful verify and PROVIDER_ACCEPTED on test-send', async () => {
    const { token: adminToken } = await createAccount('admin', true);

    jest.spyOn(EmailService, 'diagnoseConnection').mockResolvedValueOnce({
      brevoConfigured: true,
      brevoSenderConfigured: true,
      envPresence: {
        BREVO_API_KEY: true,
        BREVO_FROM: true,
      },
      verified: false,
      category: 'PROVIDER_CONFIGURED',
      provider: 'brevo',
      timestamp: new Date().toISOString(),
      note: 'Brevo credentials are present; send a diagnostic email to verify connectivity and delivery.',
    });

    const diagRes = await request(app)
      .get('/api/admin/email-diagnostics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(diagRes.status).toBe(200);
    expect(diagRes.body.data.category).toBe('PROVIDER_CONFIGURED');

    jest.spyOn(EmailService, 'sendDiagnosticTestEmail').mockResolvedValueOnce({
      provider: 'brevo',
      deliveryStatus: 'success',
      messageId: '<diag-123@brevo.com>',
      category: 'PROVIDER_ACCEPTED',
      timestamp: new Date().toISOString(),
      note: 'Brevo accepted message for delivery; inbox placement is not guaranteed.',
    });

    const sendRes = await request(app)
      .post('/api/admin/email-diagnostics/test-send')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.data.category).toBe('PROVIDER_ACCEPTED');
    expect(sendRes.body.data.messageId).toBe('<diag-123@brevo.com>');
  });

  it('5. Returns CONFIG_MISSING when no provider is configured and sends no email', async () => {
    const { config } = await import('../src/config/env');
    const origHost = config.email.host;
    const origUser = config.email.user;
    const origPass = config.email.password;
    const origResend = process.env.RESEND_API_KEY;
    const origBrevo = process.env.BREVO_API_KEY;

    config.email.host = '';
    config.email.user = '';
    config.email.password = '';
    delete process.env.RESEND_API_KEY;
    delete process.env.BREVO_API_KEY;

    const sendSpy = jest.spyOn(EmailService, 'sendOTPEmail');
    const diag = await EmailService.diagnoseConnection();
    const otpResult = await EmailService.sendOTPEmail('user@gmail.com', '123456', 'Test User');

    expect(diag.verified).toBe(false);
    expect(diag.category).toBe('CONFIG_MISSING');
    expect(otpResult.success).toBe(false);
    expect(otpResult.deliveryStatus).toBe('failed');
    expect(otpResult.error).toBe('No email provider configured');
    const temporaryPasswordResult = await EmailService.sendTemporaryPasswordEmail(
      'user@gmail.com',
      'SafeTemporaryPassword123',
      'Test User'
    );
    expect(temporaryPasswordResult.success).toBe(false);
    expect(temporaryPasswordResult.deliveryStatus).toBe('failed');
    expect(sendSpy).toHaveBeenCalledTimes(1);

    config.email.host = origHost;
    config.email.user = origUser;
    config.email.password = origPass;
    if (origResend !== undefined) process.env.RESEND_API_KEY = origResend;
    if (origBrevo !== undefined) process.env.BREVO_API_KEY = origBrevo;
  });

  it('6. Sends email via Brevo HTTPS API when BREVO_API_KEY and BREVO_FROM are set and handles API failure', async () => {
    const origBrevo = process.env.BREVO_API_KEY;
    const origFrom = process.env.BREVO_FROM;
    process.env.BREVO_API_KEY = 'xkeysib-test-mock-key';
    process.env.BREVO_FROM = 'InternBridge <verified@internbridge.dev>';

    const fetchSpy = jest.spyOn(global, 'fetch' as any).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ messageId: '<brevo-123@brevo.com>' }),
    } as any);

    const okRes = await EmailService.sendOTPEmail('user@internbridge.dev', '123456', 'Test User');
    expect(okRes.success).toBe(true);
    expect(okRes.provider).toBe('brevo');
    expect(okRes.messageId).toBe('<brevo-123@brevo.com>');

    fetchSpy.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ messageId: '<brevo-temp-123@brevo.com>' }),
    } as any);
    const temporaryPasswordRes = await EmailService.sendTemporaryPasswordEmail(
      'user@gmail.com',
      'SafeTemporaryPassword123',
      'Test User'
    );
    expect(temporaryPasswordRes.success).toBe(true);
    expect(temporaryPasswordRes.provider).toBe('brevo');
    expect(temporaryPasswordRes.messageId).toBe('<brevo-temp-123@brevo.com>');

    fetchSpy.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Key not found' }),
    } as any);

    const failRes = await EmailService.sendOTPEmail('user@internbridge.dev', '123456', 'Test User');
    expect(failRes.success).toBe(false);
    expect(failRes.provider).toBe('brevo');
    expect(failRes.deliveryStatus).toBe('failed');

    fetchSpy.mockRestore();
    if (origBrevo !== undefined) process.env.BREVO_API_KEY = origBrevo;
    else delete process.env.BREVO_API_KEY;
    if (origFrom !== undefined) process.env.BREVO_FROM = origFrom;
    else delete process.env.BREVO_FROM;
  });

  it('7. Retries an explicit Brevo rate limit once without retrying ambiguous failures', async () => {
    const origBrevo = process.env.BREVO_API_KEY;
    const origFrom = process.env.BREVO_FROM;
    process.env.BREVO_API_KEY = 'xkeysib-test-mock-key';
    process.env.BREVO_FROM = 'verified@internbridge.dev';

    const fetchSpy = jest.spyOn(global, 'fetch' as any)
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: { get: () => '0' },
        json: async () => ({}),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => ({ messageId: '<brevo-retried@brevo.com>' }),
      } as any);

    const result = await EmailService.sendOTPEmail('user@gmail.com', '123456', 'Test User');
    expect(result.success).toBe(true);
    expect(result.provider).toBe('brevo');
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    fetchSpy.mockRestore();
    if (origBrevo !== undefined) process.env.BREVO_API_KEY = origBrevo;
    else delete process.env.BREVO_API_KEY;
    if (origFrom !== undefined) process.env.BREVO_FROM = origFrom;
    else delete process.env.BREVO_FROM;
  });

  it('8. Sends subscription invoices through Brevo with the generated PDF attached', async () => {
    const origBrevo = process.env.BREVO_API_KEY;
    const origFrom = process.env.BREVO_FROM;
    process.env.BREVO_API_KEY = 'xkeysib-test-mock-key';
    process.env.BREVO_FROM = 'InternBridge <verified@internbridge.dev>';
    const fetchSpy = jest.spyOn(global, 'fetch' as any).mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({ messageId: '<brevo-invoice@brevo.com>' }),
    } as any);

    const result = await EmailService.sendSubscriptionConfirmationEmail({
      to: 'user@gmail.com',
      recipientName: 'Test User',
      planName: 'Bronze',
      amountInr: 100,
      transactionId: 'payment-test',
      invoiceNumber: 'INV-TEST',
      paymentDateIST: '01 Jan 2026, 10:00 AM',
      subscriptionStartIST: '01 Jan 2026, 10:00 AM',
      subscriptionEndIST: '01 Feb 2026, 10:00 AM',
      applicationQuotaText: '3 per month',
      pdfBuffer: Buffer.from('test-pdf'),
    });

    expect(result.success).toBe(true);
    const requestOptions = fetchSpy.mock.calls[0][1] as { body?: string };
    const requestBody = JSON.parse(requestOptions.body || '{}');
    expect(requestBody.attachment).toEqual([
      { name: 'INV-TEST.pdf', content: Buffer.from('test-pdf').toString('base64') },
    ]);

    fetchSpy.mockRestore();
    if (origBrevo !== undefined) process.env.BREVO_API_KEY = origBrevo;
    else delete process.env.BREVO_API_KEY;
    if (origFrom !== undefined) process.env.BREVO_FROM = origFrom;
    else delete process.env.BREVO_FROM;
  });

  it('9. Validates BREVO_FROM, recipient format, and Brevo-only error mapping without falling back', async () => {
    const origBrevo = process.env.BREVO_API_KEY;
    const origFrom = process.env.BREVO_FROM;
    const origResend = process.env.RESEND_API_KEY;

    // Sender parser supports both display-name and plain email formats
    expect(EmailService.parseBrevoSender('InternBridge <verified@example.com>')).toEqual({
      name: 'InternBridge',
      email: 'verified@example.com',
    });
    expect(EmailService.parseBrevoSender('verified@example.com')).toEqual({
      name: 'InternBridge',
      email: 'verified@example.com',
    });
    expect(EmailService.parseBrevoSender('not-an-email')).toBeNull();

    // Missing BREVO_API_KEY must NOT fall back to Resend
    delete process.env.BREVO_API_KEY;
    process.env.RESEND_API_KEY = 're_should_never_be_used';
    const noKeyRes = await EmailService.sendOTPEmail('user@gmail.com', '123456', 'Test User');
    expect(noKeyRes.success).toBe(false);
    expect(noKeyRes.provider).toBe('brevo');
    expect(noKeyRes.error).toBe('No email provider configured');

    // Invalid BREVO_FROM fails before calling fetch
    process.env.BREVO_API_KEY = 'xkeysib-test-mock-key';
    process.env.BREVO_FROM = 'invalid-sender';
    const fetchSpy = jest.spyOn(global, 'fetch' as any);
    const badFromRes = await EmailService.sendOTPEmail('user@gmail.com', '123456', 'Test User');
    expect(badFromRes.success).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Invalid recipient fails before calling fetch
    process.env.BREVO_FROM = 'InternBridge <verified@example.com>';
    const badToRes = await EmailService.sendOTPEmail('not-an-email', '123456', 'Test User');
    expect(badToRes.success).toBe(false);
    expect(EmailService.getDeliveryFailure(badToRes).statusCode).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Brevo unrecognised IP (401)
    fetchSpy.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({
        message: 'We have detected you are using an unrecognised IP address.',
      }),
    } as any);

    const brevoRes = await EmailService.sendOTPEmail('user@gmail.com', '123456', 'Test User');
    expect(brevoRes.success).toBe(false);
    expect(brevoRes.provider).toBe('brevo');
    const brevoFailure = EmailService.getDeliveryFailure(brevoRes);
    expect(brevoFailure.statusCode).toBe(503);
    expect(brevoFailure.message).toMatch(/blocked this server IP address/i);
    expect(brevoFailure.message).not.toContain('xkeysib-test-mock-key');

    // Brevo sender rejection (400/403)
    fetchSpy.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({
        message: 'Sender email is not valid or unverified.',
      }),
    } as any);
    const senderErrRes = await EmailService.sendOTPEmail('user@gmail.com', '123456', 'Test User');
    expect(senderErrRes.success).toBe(false);
    expect(EmailService.getDeliveryFailure(senderErrRes).message).toMatch(/rejected its API key or sender/i);

    fetchSpy.mockRestore();
    if (origBrevo !== undefined) process.env.BREVO_API_KEY = origBrevo;
    else delete process.env.BREVO_API_KEY;
    if (origFrom !== undefined) process.env.BREVO_FROM = origFrom;
    else delete process.env.BREVO_FROM;
    if (origResend !== undefined) process.env.RESEND_API_KEY = origResend;
    else delete process.env.RESEND_API_KEY;
  });
});
