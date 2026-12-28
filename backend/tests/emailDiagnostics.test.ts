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
      smtpConfigured: true,
      resendConfigured: false,
      envPresence: {
        EMAIL_HOST: true,
        EMAIL_PORT: true,
        EMAIL_USER: true,
        EMAIL_PASSWORD: true,
        EMAIL_FROM: true,
        RESEND_API_KEY: false,
      },
      verified: true,
      category: 'SMTP_VERIFIED',
      timestamp: new Date().toISOString(),
    });

    const diagRes = await request(app)
      .get('/api/admin/email-diagnostics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(diagRes.status).toBe(200);
    expect(diagRes.body.data.category).toBe('SMTP_VERIFIED');

    jest.spyOn(EmailService, 'sendDiagnosticTestEmail').mockResolvedValueOnce({
      provider: 'smtp',
      deliveryStatus: 'success',
      messageId: '<diag-123@gmail.com>',
      category: 'PROVIDER_ACCEPTED',
      timestamp: new Date().toISOString(),
      note: 'Provider accepted message for delivery; inbox placement is not guaranteed.',
    });

    const sendRes = await request(app)
      .post('/api/admin/email-diagnostics/test-send')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.data.category).toBe('PROVIDER_ACCEPTED');
    expect(sendRes.body.data.messageId).toBe('<diag-123@gmail.com>');
  });

  it('5. Returns CONFIG_MISSING when SMTP and Resend are not configured and sends no email', async () => {
    const { config } = await import('../src/config/env');
    const origHost = config.email.host;
    const origUser = config.email.user;
    const origPass = config.email.password;
    const origResend = process.env.RESEND_API_KEY;

    config.email.host = '';
    config.email.user = '';
    config.email.password = '';
    delete process.env.RESEND_API_KEY;

    const sendSpy = jest.spyOn(EmailService, 'sendOTPEmail');
    const diag = await EmailService.diagnoseConnection();

    expect(diag.verified).toBe(false);
    expect(diag.category).toBe('CONFIG_MISSING');
    expect(sendSpy).not.toHaveBeenCalled();

    config.email.host = origHost;
    config.email.user = origUser;
    config.email.password = origPass;
    if (origResend !== undefined) process.env.RESEND_API_KEY = origResend;
  });

  it('6. Sends email via Brevo HTTPS API when BREVO_API_KEY is set and handles API failure', async () => {
    const origBrevo = process.env.BREVO_API_KEY;
    process.env.BREVO_API_KEY = 'xkeysib-test-mock-key';

    const fetchSpy = jest.spyOn(global, 'fetch' as any).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ messageId: '<brevo-123@brevo.com>' }),
    } as any);

    const okRes = await EmailService.sendOTPEmail('user@internbridge.dev', '123456', 'Test User');
    expect(okRes.success).toBe(true);
    expect(okRes.provider).toBe('brevo');
    expect(okRes.messageId).toBe('<brevo-123@brevo.com>');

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
  });
});
