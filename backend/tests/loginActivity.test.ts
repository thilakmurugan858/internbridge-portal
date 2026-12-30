import request from 'supertest';
import { createApp } from '../src/app';
import { User } from '../src/models/User';
import { AuthService } from '../src/services/authService';
import { LoginOtpChallenge } from '../src/models/LoginOtpChallenge';
import { LoginActivity } from '../src/models/LoginActivity';
import { TrustedDevice } from '../src/models/TrustedDevice';
import { RecoveryCryptoService } from '../src/services/recoveryCryptoService';
import { EnvironmentAuthService } from '../src/services/environmentAuthService';
import { EmailService } from '../src/services/emailService';

const app = createApp();

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const FIREFOX_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0';
const EDGE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0';
const MOBILE_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';

const completeLoginWithOtp = async (
  email: string,
  password: string,
  userAgent: string,
  ip?: string
) => {
  const req = request(app).post('/api/auth/login').set('User-Agent', userAgent);
  if (ip) req.set('X-Forwarded-For', ip);
  const loginRes = await req.send({ email, password });

  if (loginRes.body?.data?.token) {
    return loginRes;
  }

  expect(loginRes.status).toBe(200);
  expect(loginRes.body.data.requiresOtp).toBe(true);
  const challengeId = loginRes.body.data.challengeId;
  const knownOtp = '246810';
  await LoginOtpChallenge.findByIdAndUpdate(challengeId, {
    otpHash: RecoveryCryptoService.hashOTP(knownOtp),
  });

  return request(app)
    .post('/api/auth/login/verify-otp')
    .send({ challengeId, otp: knownOtp });
};

describe('Task 6: Login Activity & Environment Authentication Suite', () => {
  const createTestUser = async (email = 'env.test@gmail.com') => {
    const passwordHash = await AuthService.hashPassword('SecurePass@123');
    return User.create({
      name: 'Env Test User',
      email,
      username: `env_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      passwordHash,
      role: 'student',
      isVerified: true,
    });
  };

  beforeEach(() => {
    jest.spyOn(EmailService, 'sendOTPEmail').mockResolvedValue({
      success: true,
      deliveryStatus: 'success',
      messageId: 'mock-msg-id',
    });
  });

  it('1-3. Chrome login requires email OTP, denies access before verification, and grants access after valid OTP', async () => {
    const user = await createTestUser('chrome.otp@gmail.com');

    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', CHROME_UA)
      .send({ email: user.email, password: 'SecurePass@123' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.requiresOtp).toBe(true);
    expect(loginRes.body.data.challengeId).toBeTruthy();
    expect(loginRes.body.data.token).toBeUndefined();

    const challengeId = loginRes.body.data.challengeId;

    // Set deterministic OTP
    const knownOtp = '123456';
    await LoginOtpChallenge.findByIdAndUpdate(challengeId, {
      otpHash: RecoveryCryptoService.hashOTP(knownOtp),
    });

    const verifyRes = await request(app)
      .post('/api/auth/login/verify-otp')
      .send({ challengeId, otp: knownOtp });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.token).toBeTruthy();
    expect(verifyRes.body.data.sessionId).toBeTruthy();

    // TrustedDevice & LoginActivity recorded
    const trusted = await TrustedDevice.findOne({ userId: user._id });
    expect(trusted).not.toBeNull();

    const activity = await LoginActivity.findOne({ userId: user._id, status: 'success' });
    expect(activity).not.toBeNull();
    expect(activity?.verificationStatus).toBe('verified');
    expect(activity?.isTrustedDevice).toBe(true);
  });

  it('1a. Fails Chrome login when the verification email cannot be delivered', async () => {
    const user = await createTestUser('chrome.delivery.failure@gmail.com');
    jest.spyOn(EmailService, 'sendOTPEmail').mockResolvedValueOnce({
      success: false,
      deliveryStatus: 'failed',
      error: 'No email provider configured',
    });

    const response = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', CHROME_UA)
      .send({ email: user.email, password: 'SecurePass@123' });

    expect(response.status).toBe(503);
    expect(response.body.message).toMatch(/Email delivery is not configured/);

    const challenge = await LoginOtpChallenge.findOne({ userId: user._id });
    expect(challenge?.status).toBe('failed');
    const activity = await LoginActivity.findOne({ userId: user._id });
    expect(activity?.status).toBe('failed');
    expect(activity?.verificationStatus).toBe('failed');
  });

  it('1b. Keeps the current login code when resend delivery fails', async () => {
    const user = await createTestUser('chrome.resend.failure@gmail.com');
    const loginResponse = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', CHROME_UA)
      .send({ email: user.email, password: 'SecurePass@123' });
    const challengeId = loginResponse.body.data.challengeId;
    await LoginOtpChallenge.findByIdAndUpdate(challengeId, {
      lastResendAt: new Date(Date.now() - 2 * 60 * 1000),
    });
    const originalChallenge = await LoginOtpChallenge.findById(challengeId);

    jest.spyOn(EmailService, 'sendOTPEmail').mockResolvedValueOnce({
      success: false,
      deliveryStatus: 'failed',
      provider: 'brevo',
      error: 'Connection timeout',
    });

    const response = await request(app)
      .post('/api/auth/login/resend-otp')
      .send({ challengeId });

    expect(response.status).toBe(503);
    expect(response.body.message).toMatch(/cannot reach Brevo over HTTPS/i);
    const unchangedChallenge = await LoginOtpChallenge.findById(challengeId);
    expect(unchangedChallenge?.otpHash).toBe(originalChallenge?.otpHash);
    expect(unchangedChallenge?.resendCount).toBe(originalChallenge?.resendCount);
  });

  it('4-5. Expired OTP is rejected and repeated incorrect OTP attempts are restricted', async () => {
    const user = await createTestUser('otp.limits@gmail.com');

    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', CHROME_UA)
      .send({ email: user.email, password: 'SecurePass@123' });

    const challengeId = loginRes.body.data.challengeId;

    // Repeated incorrect attempts (5 max)
    for (let i = 0; i < 5; i++) {
      const badRes = await request(app)
        .post('/api/auth/login/verify-otp')
        .send({ challengeId, otp: '000000' });
      expect(badRes.status).toBe(400);
    }

    const failedChallenge = await LoginOtpChallenge.findById(challengeId);
    expect(failedChallenge?.status).toBe('failed');
    if (failedChallenge?.loginActivityId) {
      const failedActivity = await LoginActivity.findById(failedChallenge.loginActivityId);
      expect(failedActivity?.status).toBe('failed');
      expect(failedActivity?.verificationStatus).toBe('failed');
    }

    const lockedRes = await request(app)
      .post('/api/auth/login/verify-otp')
      .send({ challengeId, otp: '000000' });
    expect(lockedRes.status).toBe(400);

    // Expired OTP
    const expiredChallenge = await LoginOtpChallenge.create({
      userId: user._id,
      email: user.email,
      authMethod: 'password',
      otpHash: RecoveryCryptoService.hashOTP('654321'),
      expiresAt: new Date(Date.now() - 60000),
      status: 'pending',
      deviceFingerprint: 'fp-expired',
    });

    const expRes = await request(app)
      .post('/api/auth/login/verify-otp')
      .send({ challengeId: expiredChallenge._id.toString(), otp: '654321' });
    expect(expRes.status).toBe(400);

    // Resend on expired challenge is also rejected
    const expiredChallenge2 = await LoginOtpChallenge.create({
      userId: user._id,
      email: user.email,
      authMethod: 'password',
      otpHash: RecoveryCryptoService.hashOTP('112233'),
      expiresAt: new Date(Date.now() - 60000),
      lastResendAt: new Date(Date.now() - 120000),
      status: 'pending',
      deviceFingerprint: 'fp-expired-2',
    });
    const expResend = await request(app)
      .post('/api/auth/login/resend-otp')
      .send({ challengeId: expiredChallenge2._id.toString() });
    expect(expResend.status).toBe(400);
  });

  it('5a. Reports incorrect passwords clearly and does not send an OTP', async () => {
    const user = await createTestUser('wrong.password@gmail.com');
    const sendOtpSpy = jest.spyOn(EmailService, 'sendOTPEmail');
    sendOtpSpy.mockClear();

    const res = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', CHROME_UA)
      .send({ email: user.email, password: 'IncorrectPassword!' });

    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Incorrect password. Please try again.');
    expect(await LoginOtpChallenge.countDocuments({ userId: user._id })).toBe(0);
    expect(sendOtpSpy).not.toHaveBeenCalled();
  });

  it('5aa. Reports incorrect passwords for Firebase email/password accounts', async () => {
    const user = await User.create({
      name: 'Firebase Password User',
      email: 'firebase.password@gmail.com',
      username: `firebase_password_${Date.now()}`,
      firebaseUid: `firebase-password-${Date.now()}`,
      authProvider: 'local',
      role: 'student',
      isVerified: true,
    });

    const res = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', FIREFOX_UA)
      .send({ email: user.email, password: 'IncorrectPassword!' });

    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Incorrect password. Please try again.');
  });

  it('5b. Gives unverified accounts a verification-specific error', async () => {
    const user = await createTestUser('unverified.login@gmail.com');
    user.isVerified = false;
    await user.save();

    const res = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', FIREFOX_UA)
      .send({ email: user.email, password: 'SecurePass@123' });

    expect(res.status).toBe(403);
    expect(res.body.message).toContain('verify your email address');
  });

  it('5c. Rate limits repeated authentication attempts with a clear response', async () => {
    const responses = [];
    for (let attempt = 0; attempt < 31; attempt++) {
      responses.push(
        await request(app)
          .post('/api/auth/login')
          .set('X-Forwarded-For', '198.51.100.245')
          .send({ email: 'rate.limit@gmail.com', password: 'wrong-password' })
      );
    }

    expect(responses[29].status).toBe(401);
    expect(responses[30].status).toBe(429);
    expect(responses[30].body.message).toContain('Too many authentication attempts');
  });

  it('6-8. Mobile login allowed 10:00-13:00 IST, blocked outside window, desktop unaffected', async () => {
    const user = await createTestUser('mobile.window@gmail.com');

    // Mock outside window (09:59 IST)
    jest
      .spyOn(EnvironmentAuthService, 'isWithinMobileLoginWindow')
      .mockReturnValueOnce({ allowed: false, istTimeFormatted: '09:59 IST' });

    const blockedRes = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', MOBILE_SAFARI_UA)
      .send({ email: user.email, password: 'SecurePass@123' });

    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.message).toContain('10:00 AM and 1:00 PM IST');

    // Mock inside window (11:30 IST) — first login from new mobile device requires OTP
    jest
      .spyOn(EnvironmentAuthService, 'isWithinMobileLoginWindow')
      .mockReturnValueOnce({ allowed: true, istTimeFormatted: '11:30 IST' });

    const allowedRes = await completeLoginWithOtp(
      user.email,
      'SecurePass@123',
      MOBILE_SAFARI_UA
    );

    expect(allowedRes.status).toBe(200);
    expect(allowedRes.body.data.token).toBeTruthy();

    // Desktop Firefox unaffected by mobile window (first-time requires OTP, then trusted)
    const desktopRes = await completeLoginWithOtp(
      user.email,
      'SecurePass@123',
      FIREFOX_UA
    );

    expect(desktopRes.status).toBe(200);
    expect(desktopRes.body.data.token).toBeTruthy();
  });

  it('9-13. New browser/IP detection, login history, active sessions, and remote logout revocation', async () => {
    const user = await createTestUser('sessions.test@gmail.com');

    // Wrong password attempt recorded
    await request(app)
      .post('/api/auth/login')
      .set('User-Agent', FIREFOX_UA)
      .send({ email: user.email, password: 'WrongPassword!' });

    // Session 1 (first-time Firefox login verifies OTP and trusts the device)
    const s1 = await completeLoginWithOtp(
      user.email,
      'SecurePass@123',
      FIREFOX_UA,
      '203.0.113.10'
    );

    expect(s1.status).toBe(200);
    const token1 = s1.body.data.token;
    const sessionId1 = s1.body.data.sessionId;

    // Session 2 (same trusted device, different IP / VPN -> skips OTP)
    const s2 = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', FIREFOX_UA)
      .set('X-Forwarded-For', '198.51.100.25')
      .send({ email: user.email, password: 'SecurePass@123' });

    expect(s2.status).toBe(200);
    expect(s2.body.data.requiresOtp).toBeUndefined();
    const token2 = s2.body.data.token;

    // Login history includes failed and success
    const histRes = await request(app)
      .get('/api/auth/login-history')
      .set('Authorization', `Bearer ${token2}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.history.length).toBeGreaterThanOrEqual(3);

    // Active sessions lists 2 sessions
    const sessRes = await request(app)
      .get('/api/auth/sessions')
      .set('Authorization', `Bearer ${token2}`);
    expect(sessRes.status).toBe(200);
    expect(sessRes.body.data.sessions.length).toBe(2);

    // Revoke session 1 remotely
    const revokeRes = await request(app)
      .delete(`/api/auth/sessions/${sessionId1}`)
      .set('Authorization', `Bearer ${token2}`);
    expect(revokeRes.status).toBe(200);

    // Token 1 is now rejected (401)
    const deniedRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token1}`);
    expect(deniedRes.status).toBe(401);

    // Token 2 still works
    const okRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token2}`);
    expect(okRes.status).toBe(200);
  });

  it('14. Duplicate Chrome login requests do not create duplicate pending OTP challenges', async () => {
    const user = await createTestUser('dup.chrome@gmail.com');

    const res1 = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', CHROME_UA)
      .send({ email: user.email, password: 'SecurePass@123' });

    const res2 = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', CHROME_UA)
      .send({ email: user.email, password: 'SecurePass@123' });

    expect(res1.body.data.challengeId).toBe(res2.body.data.challengeId);
    const count = await LoginOtpChallenge.countDocuments({ userId: user._id, status: 'pending' });
    expect(count).toBe(1);
  });

  it('15. Rejects tokens without sessionId and tokens using another user sessionId', async () => {
    const userA = await createTestUser('usera.sec@gmail.com');
    const userB = await createTestUser('userb.sec@gmail.com');

    // Legacy token without sessionId
    const legacyToken = AuthService.generateToken({
      userId: userA._id.toString(),
      email: userA.email,
      role: userA.role,
    });
    const legacyRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${legacyToken}`);
    expect(legacyRes.status).toBe(401);

    // Login userA to get a real sessionId (completes OTP on first-time Firefox device)
    const loginA = await completeLoginWithOtp(
      userA.email,
      'SecurePass@123',
      FIREFOX_UA
    );
    const sessionA = loginA.body.data.sessionId;

    // Forge token for userB with userA's sessionId
    const crossUserToken = AuthService.generateToken({
      userId: userB._id.toString(),
      email: userB.email,
      role: userB.role,
      sessionId: sessionA,
    });
    const crossRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${crossUserToken}`);
    expect(crossRes.status).toBe(401);
  });

  it('16. Verifies exact Asia/Kolkata mobile login time boundaries (09:59, 10:00, 12:59, 13:00, 13:01)', () => {
    // 09:59 IST = 04:29 UTC
    expect(EnvironmentAuthService.isWithinMobileLoginWindow(new Date('2026-12-19T04:29:00Z')).allowed).toBe(false);
    // 10:00 IST = 04:30 UTC
    expect(EnvironmentAuthService.isWithinMobileLoginWindow(new Date('2026-12-19T04:30:00Z')).allowed).toBe(true);
    // 12:59 IST = 07:29 UTC
    expect(EnvironmentAuthService.isWithinMobileLoginWindow(new Date('2026-12-19T07:29:00Z')).allowed).toBe(true);
    // 13:00 IST = 07:30 UTC (inclusive boundary)
    expect(EnvironmentAuthService.isWithinMobileLoginWindow(new Date('2026-12-19T07:30:00Z')).allowed).toBe(true);
    // 13:01 IST = 07:31 UTC
    expect(EnvironmentAuthService.isWithinMobileLoginWindow(new Date('2026-12-19T07:31:00Z')).allowed).toBe(false);
  });

  it('17. New non-Chrome browser triggers OTP, does not trust before verify, skips OTP after trust, and new browser triggers OTP again', async () => {
    const user = await createTestUser('new.device.policy@gmail.com');

    // 1. First login from Firefox triggers OTP and returns NO token
    const firstFirefox = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', FIREFOX_UA)
      .set('X-Forwarded-For', '198.51.100.77')
      .send({ email: user.email, password: 'SecurePass@123' });

    expect(firstFirefox.status).toBe(200);
    expect(firstFirefox.body.data.requiresOtp).toBe(true);
    expect(firstFirefox.body.data.otpReason).toBe('new_device');
    expect(firstFirefox.body.data.token).toBeUndefined();

    // Device is NOT trusted before OTP verification
    expect(await TrustedDevice.countDocuments({ userId: user._id })).toBe(0);

    // Protected route cannot be bypassed without OTP completion
    const unauthMe = await request(app).get('/api/auth/me');
    expect(unauthMe.status).toBe(401);

    // Verify OTP -> marks device trusted and grants session
    const challengeId = firstFirefox.body.data.challengeId;
    await LoginOtpChallenge.findByIdAndUpdate(challengeId, {
      otpHash: RecoveryCryptoService.hashOTP('555777'),
    });
    const verifyRes = await request(app)
      .post('/api/auth/login/verify-otp')
      .send({ challengeId, otp: '555777' });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.token).toBeTruthy();
    expect(await TrustedDevice.countDocuments({ userId: user._id })).toBe(1);

    // 2. Subsequent login from the SAME trusted Firefox device skips OTP
    const secondFirefox = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', FIREFOX_UA)
      .set('X-Forwarded-For', '198.51.100.77')
      .send({ email: user.email, password: 'SecurePass@123' });

    expect(secondFirefox.status).toBe(200);
    expect(secondFirefox.body.data.requiresOtp).toBeUndefined();
    expect(secondFirefox.body.data.token).toBeTruthy();

    // 3. Logging in from a DIFFERENT browser (Edge) on the same Windows OS triggers OTP again
    const firstEdge = await request(app)
      .post('/api/auth/login')
      .set('User-Agent', EDGE_UA)
      .set('X-Forwarded-For', '198.51.100.77')
      .send({ email: user.email, password: 'SecurePass@123' });

    expect(firstEdge.status).toBe(200);
    expect(firstEdge.body.data.requiresOtp).toBe(true);
    expect(firstEdge.body.data.otpReason).toBe('new_device');
    expect(firstEdge.body.data.token).toBeUndefined();
  });
});
