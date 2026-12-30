import request from 'supertest';
const mockVerifyIdToken = jest.fn();
const mockGetFirebaseAdmin = jest.fn();
const mockShouldCheckFirebaseTokenRevocation = jest.fn();
jest.mock('../src/config/firebaseAdmin', () => ({
  getFirebaseAdmin: mockGetFirebaseAdmin,
  shouldCheckFirebaseTokenRevocation: mockShouldCheckFirebaseTokenRevocation,
}));

import { createApp } from '../src/app';
import { User } from '../src/models/User';
import { UserSession } from '../src/models/UserSession';
import { Subscription } from '../src/models/Subscription';
import { LoginActivity } from '../src/models/LoginActivity';
import { LoginOtpChallenge } from '../src/models/LoginOtpChallenge';
import { AuthService } from '../src/services/authService';
import { EnvironmentAuthService } from '../src/services/environmentAuthService';
import { EmailService } from '../src/services/emailService';
import { RecoveryCryptoService } from '../src/services/recoveryCryptoService';
import { addCalendarMonthUTC } from '../src/config/subscriptionPlans';

const app = createApp();
const FIREFOX_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0';

const completeFirebaseOtp = async (res: request.Response) => {
  if (res.body?.data?.token) return res;
  expect(res.status).toBe(200);
  expect(res.body.data.requiresOtp).toBe(true);
  const challengeId = res.body.data.challengeId;
  const knownOtp = '135790';
  await LoginOtpChallenge.findByIdAndUpdate(challengeId, {
    otpHash: RecoveryCryptoService.hashOTP(knownOtp),
  });
  return request(app)
    .post('/api/auth/login/verify-otp')
    .send({ challengeId, otp: knownOtp });
};

describe('Firebase Authentication & Safe MongoDB Linking Suite', () => {
  beforeEach(() => {
    mockVerifyIdToken.mockReset();
    mockGetFirebaseAdmin.mockReset();
    mockGetFirebaseAdmin.mockReturnValue({
      verifyIdToken: mockVerifyIdToken,
    });
    mockShouldCheckFirebaseTokenRevocation.mockReset().mockReturnValue(true);
    jest.spyOn(EmailService, 'sendOTPEmail').mockResolvedValue({
      success: true,
      deliveryStatus: 'success',
      messageId: 'mock-fb-otp',
    });
  });

  it('1. Registers a new Google user via Firebase and creates UserSession', async () => {
    mockVerifyIdToken.mockResolvedValueOnce({
      uid: 'fb-google-uid-1',
      email: 'fb.google@internbridge.dev',
      email_verified: true,
      name: 'Firebase Google User',
      firebase: { sign_in_provider: 'google.com' },
    });

    const initRes = await request(app)
      .post('/api/auth/firebase')
      .set('User-Agent', FIREFOX_UA)
      .send({ idToken: 'valid-fb-token', role: 'student' });

    expect(initRes.status).toBe(200);
    expect(initRes.body.data.requiresOtp).toBe(true);
    const res = await completeFirebaseOtp(initRes);

    expect(res.status).toBe(200);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.sessionId).toBeTruthy();

    const user = await User.findOne({ firebaseUid: 'fb-google-uid-1' });
    expect(user).not.toBeNull();
    expect(user?.role).toBe('student');
    expect(user?.isVerified).toBe(true);

    const session = await UserSession.findOne({ sessionId: res.body.data.sessionId });
    expect(session).not.toBeNull();
  });

  it('2. Registers a new email/password user via Firebase and rejects unverified email (403)', async () => {
    mockVerifyIdToken.mockResolvedValueOnce({
      uid: 'fb-unverified-uid',
      email: 'fb.unverified@internbridge.dev',
      email_verified: false,
      firebase: { sign_in_provider: 'password' },
    });

    const unvRes = await request(app)
      .post('/api/auth/firebase')
      .set('User-Agent', FIREFOX_UA)
      .send({ idToken: 'unverified-token' });
    expect(unvRes.status).toBe(403);

    mockVerifyIdToken.mockResolvedValueOnce({
      uid: 'fb-email-uid-1',
      email: 'fb.email@internbridge.dev',
      email_verified: true,
      name: 'Firebase Email User',
      firebase: { sign_in_provider: 'password' },
    });

    const okInitRes = await request(app)
      .post('/api/auth/firebase')
      .set('User-Agent', FIREFOX_UA)
      .send({ idToken: 'verified-email-token' });
    const okRes = await completeFirebaseOtp(okInitRes);
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.token).toBeTruthy();
  });

  it('3. Links existing MongoDB account by verified email while preserving _id, role, and passwordHash', async () => {
    const hash = await AuthService.hashPassword('LegacyPass@123');
    const existing = await User.create({
      name: 'Existing Employer',
      email: 'existing.emp@internbridge.dev',
      username: 'existing_emp',
      passwordHash: hash,
      role: 'employer',
      isVerified: false,
    });

    mockVerifyIdToken.mockResolvedValueOnce({
      uid: 'fb-link-uid-1',
      email: 'existing.emp@internbridge.dev',
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    });

    // Attempt to escalate role via body -> must be ignored
    const res = await request(app)
      .post('/api/auth/firebase')
      .set('User-Agent', FIREFOX_UA)
      .send({ idToken: 'link-token', role: 'student' });

    expect(res.status).toBe(200);
    const updated = await User.findById(existing._id).select('+passwordHash');
    expect(updated?._id.toString()).toBe(existing._id.toString());
    expect(updated?.role).toBe('employer');
    expect(updated?.passwordHash).toBe(hash);
    expect(updated?.firebaseUid).toBe('fb-link-uid-1');
    expect(updated?.isVerified).toBe(true);
  });

  it('4. Rejects conflicting UID and email resolving to different MongoDB users (409)', async () => {
    const hash = await AuthService.hashPassword('Pass@123');
    await User.create({
      name: 'User A',
      email: 'usera.conflict@internbridge.dev',
      username: 'usera_conflict',
      passwordHash: hash,
      role: 'student',
      firebaseUid: 'uid-belongs-to-a',
      isVerified: true,
    });
    await User.create({
      name: 'User B',
      email: 'userb.conflict@internbridge.dev',
      username: 'userb_conflict',
      passwordHash: hash,
      role: 'student',
      isVerified: true,
    });

    mockVerifyIdToken.mockResolvedValueOnce({
      uid: 'uid-belongs-to-a',
      email: 'userb.conflict@internbridge.dev',
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    });

    const res = await request(app)
      .post('/api/auth/firebase')
      .set('User-Agent', FIREFOX_UA)
      .send({ idToken: 'conflict-token' });

    expect(res.status).toBe(409);
  });

  it('5. Rejects invalid or revoked Firebase ID tokens (401)', async () => {
    mockVerifyIdToken.mockRejectedValueOnce({ code: 'auth/id-token-revoked', message: 'Revoked' });

    const res = await request(app)
      .post('/api/auth/firebase')
      .set('User-Agent', FIREFOX_UA)
      .send({ idToken: 'revoked-token' });

    expect(res.status).toBe(401);
  });

  it('5a. Reports missing Firebase Admin configuration without verifying a token (503)', async () => {
    mockGetFirebaseAdmin.mockReturnValueOnce(null);

    const res = await request(app)
      .post('/api/auth/firebase')
      .send({ idToken: 'valid-shaped-token' });

    expect(res.status).toBe(503);
    expect(res.body.message).toBe('Firebase Authentication is not configured on the server.');
    expect(mockVerifyIdToken).not.toHaveBeenCalled();
  });

  it('6. Preserves existing MongoDB Subscription, _id, role, and passwordHash when linking Firebase', async () => {
    const hash = await AuthService.hashPassword('SubPass@123');
    const existing = await User.create({
      name: 'Subscribed Student',
      email: 'sub.fb@internbridge.dev',
      username: 'sub_fb',
      passwordHash: hash,
      role: 'student',
      isVerified: true,
    });
    const sub = await Subscription.create({
      userId: existing._id,
      plan: 'GOLD',
      status: 'ACTIVE',
      cycleStart: new Date(),
      cycleEnd: addCalendarMonthUTC(new Date()),
      applicationLimit: null,
      applicationsUsed: 2,
    });

    mockVerifyIdToken.mockResolvedValueOnce({
      uid: 'fb-sub-uid-1',
      email: 'sub.fb@internbridge.dev',
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    });

    const res = await request(app)
      .post('/api/auth/firebase')
      .set('User-Agent', FIREFOX_UA)
      .send({ idToken: 'sub-link-token' });

    expect(res.status).toBe(200);
    const afterSub = await Subscription.findById(sub._id);
    expect(afterSub?.plan).toBe('GOLD');
    expect(afterSub?.userId.toString()).toBe(existing._id.toString());
    expect(afterSub?.applicationsUsed).toBe(2);
  });

  it('7. Enforces Chrome OTP on Firebase login and creates no session before verification', async () => {
    jest.spyOn(EmailService, 'sendOTPEmail').mockResolvedValue({
      success: true,
      deliveryStatus: 'success',
      messageId: 'mock-fb-otp',
    });

    mockVerifyIdToken.mockResolvedValueOnce({
      uid: 'fb-chrome-uid-1',
      email: 'fb.chrome@internbridge.dev',
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    });

    const chromeUA =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
    const res = await request(app)
      .post('/api/auth/firebase')
      .set('User-Agent', chromeUA)
      .send({ idToken: 'chrome-fb-token' });

    expect(res.status).toBe(200);
    expect(res.body.data.requiresOtp).toBe(true);
    expect(res.body.data.token).toBeUndefined();

    const user = await User.findOne({ firebaseUid: 'fb-chrome-uid-1' });
    const sessionCount = await UserSession.countDocuments({ userId: user?._id });
    expect(sessionCount).toBe(0);
  });

  it('8. Enforces Mobile IST time restriction on Firebase login and records blocked LoginActivity', async () => {
    jest
      .spyOn(EnvironmentAuthService, 'isWithinMobileLoginWindow')
      .mockReturnValueOnce({ allowed: false, istTimeFormatted: '09:59 IST' });

    mockVerifyIdToken.mockResolvedValueOnce({
      uid: 'fb-mobile-uid-1',
      email: 'fb.mobile@internbridge.dev',
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    });

    const mobileUA =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
    const res = await request(app)
      .post('/api/auth/firebase')
      .set('User-Agent', mobileUA)
      .send({ idToken: 'mobile-fb-token' });

    expect(res.status).toBe(403);
    const user = await User.findOne({ firebaseUid: 'fb-mobile-uid-1' });
    const sessionCount = await UserSession.countDocuments({ userId: user?._id });
    expect(sessionCount).toBe(0);

    const activity = await LoginActivity.findOne({ userId: user?._id, status: 'blocked' });
    expect(activity).not.toBeNull();
  });

  it('9. Handles MongoDB 11000 duplicate-key race safely during firebaseUid linking', async () => {
    const hash = await AuthService.hashPassword('RacePass@123');
    await User.create({
      name: 'Race User',
      email: 'race.fb@internbridge.dev',
      username: 'race_fb',
      passwordHash: hash,
      role: 'student',
      isVerified: true,
    });

    jest.spyOn(User, 'findOneAndUpdate').mockReturnValueOnce({
      select: jest.fn().mockRejectedValueOnce({ code: 11000 }),
    } as any);

    mockVerifyIdToken.mockResolvedValueOnce({
      uid: 'fb-race-uid-1',
      email: 'race.fb@internbridge.dev',
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    });

    const res = await request(app)
      .post('/api/auth/firebase')
      .set('User-Agent', FIREFOX_UA)
      .send({ idToken: 'race-fb-token' });

    expect(res.status).toBe(409);
    const count = await User.countDocuments({ email: 'race.fb@internbridge.dev' });
    expect(count).toBe(1);
  });
});
