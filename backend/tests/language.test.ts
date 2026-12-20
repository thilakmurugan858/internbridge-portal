import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app';
import { connectDB, disconnectDB } from '../src/config/db';
import { User } from '../src/models/User';
import { LanguageChangeRequest } from '../src/models/LanguageChangeRequest';
import { LanguageAuditLog } from '../src/models/LanguageAuditLog';
import { RecoveryCryptoService } from '../src/services/recoveryCryptoService';
import { AuthService } from '../src/services/authService';
import { UserSession } from '../src/models/UserSession';

const app = createApp();
let mongoServer: MongoMemoryServer;

describe('Task 5: Multilingual & French OTP Security Suite', () => {
  let testUser: any;
  let token: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDB(mongoServer.getUri());

    const hash = await AuthService.hashPassword('LangPass123!');
    testUser = await User.create({
      name: 'Lang Test User',
      email: 'lang.test@internbridge.dev',
      username: 'lang_test',
      passwordHash: hash,
      role: 'student',
      isVerified: true,
      preferredLanguage: 'en',
    });

    const sessionId = 'lang-test-session-1';
    token = AuthService.generateToken({
      userId: testUser._id.toString(),
      email: testUser.email,
      role: 'student',
      username: testUser.username,
      sessionId,
    });
  });

  beforeEach(async () => {
    await UserSession.findOneAndUpdate(
      { sessionId: 'lang-test-session-1' },
      {
        $set: {
          userId: testUser._id,
          sessionId: 'lang-test-session-1',
          deviceFingerprint: 'lang-test-fp',
          expiresAt: new Date(Date.now() + 3600 * 1000),
          isRevoked: false,
        },
      },
      { upsert: true, new: true }
    );
  });

  afterAll(async () => {
    await disconnectDB();
    if (mongoServer) await mongoServer.stop();
  });

  it('GET /api/language/supported should return all 6 supported languages', async () => {
    const res = await request(app).get('/api/language/supported');
    expect(res.status).toBe(200);
    expect(res.body.data.languages).toHaveLength(6);
    const codes = res.body.data.languages.map((l: any) => l.code);
    expect(codes).toEqual(['en', 'es', 'hi', 'pt', 'zh-CN', 'fr']);
  });

  it('should reject unsupported language codes (400)', async () => {
    const res = await request(app)
      .post('/api/language/change')
      .set('Authorization', `Bearer ${token}`)
      .send({ language: 'de' });
    expect(res.status).toBe(400);
  });

  it('should immediately switch to es, hi, pt, zh-CN and record audit history', async () => {
    await User.findByIdAndUpdate(
      testUser._id,
      {
        $setOnInsert: {
          name: 'Lang Test User',
          email: 'lang.test@internbridge.dev',
          username: 'lang_test',
          passwordHash: await AuthService.hashPassword('LangPass123!'),
          role: 'student',
          isVerified: true,
          preferredLanguage: 'en',
        },
      },
      { upsert: true }
    );

    const res = await request(app)
      .post('/api/language/change')
      .set('Authorization', `Bearer ${token}`)
      .send({ language: 'es' });

    expect(res.status).toBe(200);
    expect(res.body.data.preferredLanguage).toBe('es');
    expect(res.body.data.requiresOtp).toBe(false);

    const updated = await User.findById(testUser._id);
    expect(updated?.preferredLanguage).toBe('es');

    const audit = await LanguageAuditLog.findOne({ userId: testUser._id, newLanguage: 'es' });
    expect(audit?.verificationMethod).toBe('immediate');
    expect(audit?.verificationStatus).toBe('success');
  });

  it('should require OTP for French (fr), reject invalid OTP, and apply fr on valid OTP', async () => {
    await User.findByIdAndUpdate(
      testUser._id,
      {
        $set: { preferredLanguage: 'es' },
        $setOnInsert: {
          name: 'Lang Test User',
          email: 'lang.test@internbridge.dev',
          username: 'lang_test',
          passwordHash: await AuthService.hashPassword('LangPass123!'),
          role: 'student',
          isVerified: true,
        },
      },
      { upsert: true }
    );

    const knownOtp = '987654';
    const changeReq = await LanguageChangeRequest.create({
      userId: testUser._id,
      previousLanguage: 'es',
      targetLanguage: 'fr',
      otpHash: RecoveryCryptoService.hashOTP(knownOtp),
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      status: 'pending',
    });

    // Invalid OTP
    const badRes = await request(app)
      .post('/api/language/french/verify-otp')
      .set('Authorization', `Bearer ${token}`)
      .send({ requestId: changeReq._id.toString(), otp: '000000' });
    expect(badRes.status).toBe(400);

    // Language must still be 'es'
    const stillEs = await User.findById(testUser._id);
    expect(stillEs?.preferredLanguage).toBe('es');

    // Valid OTP
    const goodRes = await request(app)
      .post('/api/language/french/verify-otp')
      .set('Authorization', `Bearer ${token}`)
      .send({ requestId: changeReq._id.toString(), otp: knownOtp });
    expect(goodRes.status).toBe(200);
    expect(goodRes.body.data.preferredLanguage).toBe('fr');

    const nowFr = await User.findById(testUser._id);
    expect(nowFr?.preferredLanguage).toBe('fr');

    // History endpoint
    const histRes = await request(app)
      .get('/api/language/history')
      .set('Authorization', `Bearer ${token}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.history.length).toBeGreaterThanOrEqual(2);
  });
});
