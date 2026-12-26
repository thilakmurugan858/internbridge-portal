import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app';
import { connectDB, disconnectDB } from '../src/config/db';
import { User } from '../src/models/User';
import { Subscription } from '../src/models/Subscription';
import { ResumeGenerationRequest } from '../src/models/ResumeGenerationRequest';
import { RecoveryCryptoService } from '../src/services/recoveryCryptoService';
import { RazorpayService } from '../src/services/razorpayService';
import { AuthService } from '../src/services/authService';
import { UserSession } from '../src/models/UserSession';
import { addCalendarMonthUTC } from '../src/config/subscriptionPlans';

const app = createApp();
let mongoServer: MongoMemoryServer;

describe('Task 4: Premium Resume Builder Suite', () => {
  let freeStudent: any;
  let freeToken: string;
  let paidStudent: any;
  let paidToken: string;

  beforeAll(async () => {
    jest.spyOn(RazorpayService, 'createOrder').mockResolvedValue({
      id: 'order_mock_resume_001',
      amount: 5000,
      currency: 'INR',
      receipt: 'res_mock_001',
      isSimulated: false,
    });

    mongoServer = await MongoMemoryServer.create();
    await connectDB(mongoServer.getUri());

    const hash = await AuthService.hashPassword('Pass1234!');

    freeStudent = await User.create({
      name: 'Free Student',
      email: 'free.resume@internbridge.dev',
      username: 'free_resume',
      passwordHash: hash,
      role: 'student',
      isVerified: true,
    });
    freeToken = AuthService.generateToken({
      userId: freeStudent._id.toString(),
      email: freeStudent.email,
      role: 'student',
      username: freeStudent.username,
      sessionId: 'rb-free-sess-1',
    });

    paidStudent = await User.create({
      name: 'Paid Student',
      email: 'paid.resume@internbridge.dev',
      username: 'paid_resume',
      passwordHash: hash,
      role: 'student',
      isVerified: true,
    });
    paidToken = AuthService.generateToken({
      userId: paidStudent._id.toString(),
      email: paidStudent.email,
      role: 'student',
      username: paidStudent.username,
      sessionId: 'rb-paid-sess-1',
    });

    await Subscription.create({
      userId: paidStudent._id,
      plan: 'BRONZE',
      status: 'ACTIVE',
      cycleStart: new Date(),
      cycleEnd: addCalendarMonthUTC(new Date()),
      applicationLimit: 3,
      applicationsUsed: 0,
    });
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await disconnectDB();
    if (mongoServer) await mongoServer.stop();
  });

  beforeEach(async () => {
    await UserSession.findOneAndUpdate(
      { sessionId: 'rb-free-sess-1' },
      { $set: { userId: freeStudent._id, sessionId: 'rb-free-sess-1', deviceFingerprint: 'rb-fp-1', expiresAt: new Date(Date.now() + 3600000), isRevoked: false } },
      { upsert: true, new: true }
    );
    await UserSession.findOneAndUpdate(
      { sessionId: 'rb-paid-sess-1' },
      { $set: { userId: paidStudent._id, sessionId: 'rb-paid-sess-1', deviceFingerprint: 'rb-fp-2', expiresAt: new Date(Date.now() + 3600000), isRevoked: false } },
      { upsert: true, new: true }
    );
  });

  it('should reject unauthenticated requests (401)', async () => {
    const res = await request(app).get('/api/resume-builder/eligibility');
    expect(res.status).toBe(401);
  });

  it('should deny FREE user access to save draft (403)', async () => {
    const elig = await request(app)
      .get('/api/resume-builder/eligibility')
      .set('Authorization', `Bearer ${freeToken}`);
    expect(elig.status).toBe(200);
    expect(elig.body.data.eligible).toBe(false);

    const saveRes = await request(app)
      .put('/api/resume-builder/draft')
      .set('Authorization', `Bearer ${freeToken}`)
      .send({ summary: 'Test' });
    expect(saveRes.status).toBe(403);
  });

  it('should allow paid BRONZE user to save draft, verify OTP, create ₹50 order, and reject invalid signature', async () => {
    await Subscription.findOneAndUpdate(
      { userId: paidStudent._id },
      {
        $set: {
          plan: 'BRONZE',
          status: 'ACTIVE',
          cycleStart: new Date(),
          cycleEnd: addCalendarMonthUTC(new Date()),
          applicationLimit: 3,
          applicationsUsed: 0,
        },
      },
      { upsert: true, new: true }
    );

    const saveRes = await request(app)
      .put('/api/resume-builder/draft')
      .set('Authorization', `Bearer ${paidToken}`)
      .send({
        template: 'technical',
        personalInfo: { fullName: 'Paid Student', email: paidStudent.email, phone: '9876543210', location: 'Bengaluru' },
        summary: 'Full Stack Developer',
        technicalSkills: ['TypeScript', 'Next.js'],
      });
    expect(saveRes.status).toBe(200);

    // Request OTP (create generation request directly if SMTP is blocked on local Wi-Fi)
    const knownOtp = '123456';
    const genReq = await ResumeGenerationRequest.create({
      userId: paidStudent._id,
      resumeId: saveRes.body.data.resume._id,
      template: 'technical',
      status: 'OTP_PENDING',
      otpHash: RecoveryCryptoService.hashOTP(knownOtp),
      otpExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
      amountInr: 50,
      amountPaise: 5000,
      currency: 'INR',
    });

    // Cannot create order before OTP verification
    const preOrderRes = await request(app)
      .post('/api/resume-builder/create-order')
      .set('Authorization', `Bearer ${paidToken}`)
      .send({ requestId: genReq._id.toString() });
    expect(preOrderRes.status).toBe(400);

    // Invalid OTP rejected
    const badOtpRes = await request(app)
      .post('/api/resume-builder/verify-otp')
      .set('Authorization', `Bearer ${paidToken}`)
      .send({ requestId: genReq._id.toString(), otp: '000000' });
    expect(badOtpRes.status).toBe(400);

    // Valid OTP accepted
    const goodOtpRes = await request(app)
      .post('/api/resume-builder/verify-otp')
      .set('Authorization', `Bearer ${paidToken}`)
      .send({ requestId: genReq._id.toString(), otp: knownOtp });
    expect(goodOtpRes.status).toBe(200);
    expect(goodOtpRes.body.data.amountInr).toBe(50);

    // Create ₹50 order
    const orderRes = await request(app)
      .post('/api/resume-builder/create-order')
      .set('Authorization', `Bearer ${paidToken}`)
      .send({ requestId: genReq._id.toString() });
    expect(orderRes.status).toBe(200);
    expect(orderRes.body.data.amountInr).toBe(50);
    expect(orderRes.body.data.amountPaise).toBe(5000);

    // Invalid Razorpay signature rejected
    const badPayRes = await request(app)
      .post('/api/resume-builder/verify-payment')
      .set('Authorization', `Bearer ${paidToken}`)
      .send({
        requestId: genReq._id.toString(),
        razorpayOrderId: orderRes.body.data.orderId,
        razorpayPaymentId: 'pay_test_123',
        razorpaySignature: 'invalid_signature',
      });
    expect(badPayRes.status).toBe(400);
  });
});
