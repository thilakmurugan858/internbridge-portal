
import dotenv from 'dotenv';

dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || '5000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  mongoUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/internbridge',
  jwtSecret: process.env.JWT_SECRET || 'internbridge_super_secret_jwt_key_2026_secure',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:3000',
  postEditWindowHours: parseInt(process.env.POST_EDIT_WINDOW_HOURS || '24', 10),
  postDeleteWindowHours: parseInt(process.env.POST_DELETE_WINDOW_HOURS || '72', 10),

  allowInMemoryDb: process.env.ALLOW_IN_MEMORY_DB === 'true',

  mongoDnsServers: process.env.MONGODB_DNS_SERVERS
    ?.split(',')
    .map((server) => server.trim())
    .filter(Boolean) || [],

  // Email Notification Configuration
  email: {
    host: process.env.EMAIL_HOST || '',
    port: parseInt(process.env.EMAIL_PORT || '587', 10),
    user: process.env.EMAIL_USER || '',
    password: process.env.EMAIL_PASSWORD || '',
    from: process.env.EMAIL_FROM || 'InternBridge Security <no-reply@internbridge.dev>',
    secure: process.env.EMAIL_SECURE === 'true',
  },

  // SMS Notification Configuration
  sms: {
    provider: process.env.SMS_PROVIDER || 'mock',
    apiKey: process.env.SMS_API_KEY || '',
    apiSecret: process.env.SMS_API_SECRET || '',
    fromNumber: process.env.SMS_SENDER_ID || '+1234567890',
  },

  // Forgot Password & OTP Settings
  recovery: {
    otpExpiryMinutes: parseInt(process.env.RECOVERY_OTP_EXPIRY_MINUTES || '5', 10),
    maxOtpAttempts: parseInt(process.env.RECOVERY_MAX_OTP_ATTEMPTS || '5', 10),
    resendCooldownSeconds: parseInt(process.env.RECOVERY_RESEND_COOLDOWN_SECONDS || '60', 10),
    maxResends: parseInt(process.env.RECOVERY_MAX_RESENDS || '3', 10),
    resetTokenExpiryMinutes: parseInt(process.env.RECOVERY_TOKEN_EXPIRY_MINUTES || '10', 10),
    oncePerDayWindowHours: parseInt(process.env.RECOVERY_WINDOW_HOURS || '24', 10),
  },

  // Razorpay Payment Gateway (Task 3)
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID || '',
    keySecret: process.env.RAZORPAY_KEY_SECRET || '',
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
    isTestMode: !process.env.RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID.startsWith('rzp_test_'),
  },

  // Google OAuth (Google Identity Services)
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
};
