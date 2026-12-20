import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app';
import { connectDB, disconnectDB } from '../src/config/db';
import { User } from '../src/models/User';
import { PasswordRecoveryChallenge } from '../src/models/PasswordRecoveryChallenge';
import { PasswordResetAudit } from '../src/models/PasswordResetAudit';
import { RecoveryCryptoService } from '../src/services/recoveryCryptoService';
import { AuthService } from '../src/services/authService';
import { EmailService } from '../src/services/emailService';

const app = createApp();
let mongoServer: MongoMemoryServer;

describe('Task 2: Forgot Password & Secure Account Recovery Suite', () => {
  let testUser: any;
  let capturedTempPassword = '';

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDB(mongoServer.getUri());

    const passwordHash = await AuthService.hashPassword('InitialPass123!');
    testUser = await User.create({
      name: 'Recovery Test User',
      email: 'recovery.test@internbridge.dev',
      username: 'recovery_test',
      passwordHash,
      role: 'student',
      isVerified: true,
      phone: '+91 9876543299',
      isPhoneVerified: true,
      mustChangePassword: false,
    });
  });

  beforeEach(() => {
    jest.spyOn(EmailService, 'sendOTPEmail').mockResolvedValue({
      success: true,
      deliveryStatus: 'success',
      messageId: 'mock-otp-msg',
    });
    jest.spyOn(EmailService, 'sendTemporaryPasswordEmail').mockResolvedValue({
      success: true,
      deliveryStatus: 'success',
      messageId: 'mock-temp-msg',
    });
  });

  afterAll(async () => {
    await disconnectDB();
    if (mongoServer) await mongoServer.stop();
  });

  describe('1. Cryptographic & Password Policy Guarantees', () => {
    it('should generate temporary passwords containing ONLY [A-Za-z] letters (22 chars)', () => {
      for (let i = 0; i < 20; i++) {
        const temp = RecoveryCryptoService.generateTemporaryPassword(22);
        expect(temp).toHaveLength(22);
        expect(/^[A-Za-z]+$/.test(temp)).toBe(true);
      }
    });
  });

  describe('2. Account Enumeration & Input Validation', () => {
    it('should return a generic 200 response for unregistered email addresses', async () => {
      const res = await request(app)
        .post('/api/auth/forgot-password/request-otp')
        .send({ method: 'email', identifier: 'nonexistent@internbridge.dev' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.challengeId).toBeNull();
    });

    it('should reject invalid recovery method', async () => {
      const res = await request(app)
        .post('/api/auth/forgot-password/request-otp')
        .send({ method: 'fax', identifier: '123456' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe('3. Full Recovery Flow, 24h Limit, OTP Security & Mandatory Password Change', () => {
    let challengeId = '';
    let resetToken = '';
    let tempLoginToken = '';

    beforeAll(async () => {
      const existing = await User.findOne({ email: 'recovery.test@internbridge.dev' });
      if (!existing) {
        const passwordHash = await AuthService.hashPassword('InitialPass123!');
        testUser = await User.create({
          name: 'Recovery Test User',
          email: 'recovery.test@internbridge.dev',
          username: 'recovery_test',
          passwordHash,
          role: 'student',
          isVerified: true,
          phone: '+91 9876543299',
          isPhoneVerified: true,
          mustChangePassword: false,
        });
      }
    });

    it('should complete full recovery flow, 24h limit, OTP security & mandatory password change', async () => {
      // 1. Initiate recovery via email, store hashed OTP, and record audit log
      const initRes = await request(app)
        .post('/api/auth/forgot-password/request-otp')
        .send({ method: 'email', identifier: testUser.email });

      expect(initRes.status).toBe(200);
      expect(initRes.body.success).toBe(true);
      expect(initRes.body.data.challengeId).toBeTruthy();
      challengeId = initRes.body.data.challengeId;

      const challenge = await PasswordRecoveryChallenge.findById(challengeId);
      expect(challenge).not.toBeNull();
      expect(challenge?.status).toBe('pending');
      expect(challenge?.otpHash).toBeTruthy();

      const audit = await PasswordResetAudit.findOne({ userId: testUser._id, eventType: 'OTP_SENT' });
      expect(audit).not.toBeNull();

      // 2. Enforce once-per-24-hours restriction on subsequent requests
      const limitRes = await request(app)
        .post('/api/auth/forgot-password/request-otp')
        .send({ method: 'email', identifier: testUser.email });

      expect(limitRes.status).toBe(429);
      expect(limitRes.body.success).toBe(false);
      expect(limitRes.body.message).toBe('You can use this option only once per day.');

      // 3. Enforce resend cooldown
      const resendRes = await request(app)
        .post('/api/auth/forgot-password/resend-otp')
        .send({ challengeId });

      expect(resendRes.status).toBe(429);
      expect(resendRes.body.success).toBe(false);

      // 4. Reject an invalid OTP and increment attemptsCount
      const invalidOtpRes = await request(app)
        .post('/api/auth/forgot-password/verify-otp')
        .send({ challengeId, otp: '000000' });

      expect(invalidOtpRes.status).toBe(400);
      expect(invalidOtpRes.body.success).toBe(false);

      const challengeAfterFail = await PasswordRecoveryChallenge.findById(challengeId);
      expect(challengeAfterFail?.attemptsCount).toBe(1);

      // 5. Verify a valid OTP and issue a single-use resetToken
      const knownOtp = '654321';
      await PasswordRecoveryChallenge.findByIdAndUpdate(challengeId, {
        otpHash: RecoveryCryptoService.hashOTP(knownOtp),
      });

      const verifyRes = await request(app)
        .post('/api/auth/forgot-password/verify-otp')
        .send({ challengeId, otp: knownOtp });

      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.success).toBe(true);
      expect(verifyRes.body.data.resetToken).toBeTruthy();
      resetToken = verifyRes.body.data.resetToken;

      // 6. Complete password reset, set mustChangePassword=true, and never expose temp password in API
      const completeRes = await request(app)
        .post('/api/auth/forgot-password/complete-reset')
        .send({ resetToken });

      expect(completeRes.status).toBe(200);
      expect(completeRes.body.success).toBe(true);
      expect(completeRes.body.data.tempPassword).toBeUndefined();

      const updatedUser = await User.findById(testUser._id);
      expect(updatedUser?.mustChangePassword).toBe(true);

      // 7. Reject reuse of an already-consumed resetToken
      const reuseRes = await request(app)
        .post('/api/auth/forgot-password/complete-reset')
        .send({ resetToken });

      expect(reuseRes.status).toBe(400);
      expect(reuseRes.body.success).toBe(false);

      // 8. Block protected routes when mustChangePassword=true and allow after password change
      capturedTempPassword = RecoveryCryptoService.generateTemporaryPassword(22);
      const tempHash = await AuthService.hashPassword(capturedTempPassword);
      await User.findByIdAndUpdate(testUser._id, {
        passwordHash: tempHash,
        mustChangePassword: true,
      });

      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: testUser.email, password: capturedTempPassword });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data.user.mustChangePassword).toBe(true);
      tempLoginToken = loginRes.body.data.token;

      const blockedRes = await request(app)
        .get('/api/public-space/allowance')
        .set('Authorization', `Bearer ${tempLoginToken}`);

      expect(blockedRes.status).toBe(403);
      expect(blockedRes.body.code).toBe('PASSWORD_CHANGE_REQUIRED');

      const changeRes = await request(app)
        .post('/api/auth/change-password')
        .set('Authorization', `Bearer ${tempLoginToken}`)
        .send({
          currentPassword: capturedTempPassword,
          newPassword: 'NewSecurePassword@2026',
          confirmPassword: 'NewSecurePassword@2026',
        });

      expect(changeRes.status).toBe(200);
      expect(changeRes.body.data.user.mustChangePassword).toBe(false);
      const newToken = changeRes.body.data.token;

      const allowedRes = await request(app)
        .get('/api/public-space/allowance')
        .set('Authorization', `Bearer ${newToken}`);

      expect(allowedRes.status).toBe(200);
    });
  });
});
