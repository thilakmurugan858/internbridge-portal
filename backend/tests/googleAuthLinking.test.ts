import request from 'supertest';
import { createApp } from '../src/app';
import { User } from '../src/models/User';
import { AuthService } from '../src/services/authService';
import { config } from '../src/config/env';
import { OAuth2Client } from 'google-auth-library';
import { EmailService } from '../src/services/emailService';
import { LoginOtpChallenge } from '../src/models/LoginOtpChallenge';
import { RecoveryCryptoService } from '../src/services/recoveryCryptoService';

const app = createApp();
const FIREFOX_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0';

const completeGoogleOtp = async (res: request.Response) => {
  if (res.body?.data?.token) return res;
  expect(res.status).toBe(200);
  expect(res.body.data.requiresOtp).toBe(true);
  const challengeId = res.body.data.challengeId;
  const knownOtp = '975310';
  await LoginOtpChallenge.findByIdAndUpdate(challengeId, {
    otpHash: RecoveryCryptoService.hashOTP(knownOtp),
  });
  return request(app)
    .post('/api/auth/login/verify-otp')
    .send({ challengeId, otp: knownOtp });
};

describe('Unified Google & Email Authentication Suite', () => {
  beforeEach(() => {
    config.googleClientId = 'test-google-client-id.apps.googleusercontent.com';
    jest.spyOn(EmailService, 'sendOTPEmail').mockResolvedValue({
      success: true,
      deliveryStatus: 'success',
      messageId: 'mock-google-otp',
    });
  });

  it('1. Links Google identity to existing email/password account when email_verified is true without overwriting passwordHash', async () => {
    const hash = await AuthService.hashPassword('LocalPass@123');
    const existing = await User.create({
      name: 'Local User',
      email: 'linked.user@internbridge.dev',
      username: 'linked_user',
      passwordHash: hash,
      role: 'student',
      authProvider: 'local',
      isVerified: false,
    });

    jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockImplementation(async () => ({
      getPayload: () => ({
        sub: 'google-sub-123',
        email: 'linked.user@internbridge.dev',
        email_verified: true,
        name: 'Local User',
        picture: '',
      }),
    }) as any);

    const initRes = await request(app)
      .post('/api/auth/google')
      .set('User-Agent', FIREFOX_UA)
      .send({ idToken: 'valid-mock-id-token' });

    const res = await completeGoogleOtp(initRes);
    expect(res.status).toBe(200);
    expect(res.body.data.token).toBeTruthy();

    const updated = await User.findById(existing._id).select('+passwordHash');
    expect(updated?.googleId).toBe('google-sub-123');
    expect(updated?.authProvider).toBe('both');
    expect(updated?.isVerified).toBe(true);
    expect(updated?.passwordHash).toBe(hash);
  });

  it('2. Rejects Google Sign-In when email_verified is false (403) and does not link account', async () => {
    const hash = await AuthService.hashPassword('LocalPass@123');
    const existing = await User.create({
      name: 'Unverified Google User',
      email: 'unverified.g@internbridge.dev',
      username: 'unverified_g',
      passwordHash: hash,
      role: 'student',
      authProvider: 'local',
      isVerified: false,
    });

    jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockImplementation(async () => ({
      getPayload: () => ({
        sub: 'google-sub-999',
        email: 'unverified.g@internbridge.dev',
        email_verified: false,
        name: 'Unverified',
      }),
    }) as any);

    const res = await request(app)
      .post('/api/auth/google')
      .set('User-Agent', FIREFOX_UA)
      .send({ idToken: 'unverified-mock-token' });

    expect(res.status).toBe(403);
    const unchanged = await User.findById(existing._id);
    expect(unchanged?.googleId).toBeUndefined();
  });

  it('3. Google-first user can register and sign in without a password', async () => {
    jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockImplementation(async () => ({
      getPayload: () => ({
        sub: 'google-first-sub-001',
        email: 'google.first@internbridge.dev',
        email_verified: true,
        name: 'Google First User',
      }),
    }) as any);

    const initRes = await request(app)
      .post('/api/auth/google')
      .set('User-Agent', FIREFOX_UA)
      .send({ idToken: 'google-first-token', role: 'student' });

    const res = await completeGoogleOtp(initRes);
    expect(res.status).toBe(200);
    expect(res.body.data.token).toBeTruthy();

    const created = await User.findOne({ email: 'google.first@internbridge.dev' }).select('+passwordHash');
    expect(created?.authProvider).toBe('google');
    expect(created?.isVerified).toBe(true);
    expect(created?.passwordHash).toBeUndefined();
  });
});
