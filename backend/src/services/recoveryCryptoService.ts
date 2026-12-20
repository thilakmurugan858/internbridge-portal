import crypto from 'node:crypto';
import { config } from '../config/env';

export class RecoveryCryptoService {
  private static readonly ALPHA_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

  /**
   * Generates a cryptographically secure 6-digit numeric OTP.
   */
  static generateOTP(): string {
    const otpInt = crypto.randomInt(100000, 1000000);
    return otpInt.toString();
  }

  /**
   * Produces a secure HMAC / salted SHA-256 hash of the OTP for storage.
   */
  static hashOTP(otp: string): string {
    return crypto
      .createHmac('sha256', config.jwtSecret)
      .update(otp.trim())
      .digest('hex');
  }

  /**
   * Verifies candidate OTP against the stored hash in constant time.
   */
  static verifyOTP(candidateOtp: string, storedHash: string): boolean {
    const candidateHash = this.hashOTP(candidateOtp);
    if (candidateHash.length !== storedHash.length) return false;
    return crypto.timingSafeEqual(Buffer.from(candidateHash), Buffer.from(storedHash));
  }

  /**
   * Generates a cryptographically secure temporary password.
   * STRICT REQUIREMENT: Contains ONLY uppercase and lowercase English letters ([A-Za-z]).
   * No digits, no symbols. Length: 22 characters.
   */
  static generateTemporaryPassword(length = 22): string {
    const chars = this.ALPHA_CHARS;
    const charCount = chars.length;
    let result = '';

    // Generate random bytes and map each to the alphabet to prevent bias
    const randomBytes = crypto.randomBytes(length * 2);
    let byteIndex = 0;

    while (result.length < length && byteIndex < randomBytes.length) {
      const byte = randomBytes[byteIndex++];
      // Rejection sampling for uniform distribution
      if (byte < 256 - (256 % charCount)) {
        result += chars[byte % charCount];
      }
    }

    // Fallback if needed
    while (result.length < length) {
      result += chars[crypto.randomInt(0, charCount)];
    }

    return result;
  }

  /**
   * Generates a cryptographically secure single-use reset authorization token.
   */
  static generateResetToken(): { token: string; tokenHash: string } {
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto
      .createHmac('sha256', config.jwtSecret)
      .update(token)
      .digest('hex');
    return { token, tokenHash };
  }

  /**
   * Hashes a reset authorization token for database lookup.
   */
  static hashResetToken(token: string): string {
    return crypto
      .createHmac('sha256', config.jwtSecret)
      .update(token)
      .digest('hex');
  }

  /**
   * Safely masks an email address for privacy.
   * e.g., "aarav.sharma@internbridge.dev" -> "aa***a@internbridge.dev"
   */
  static maskEmail(email: string): string {
    const [local, domain] = email.split('@');
    if (!domain) return '***';
    if (local.length <= 2) {
      return `${local[0]}***@${domain}`;
    }
    const firstTwo = local.slice(0, 2);
    const lastOne = local.slice(-1);
    return `${firstTwo}***${lastOne}@${domain}`;
  }

  /**
   * Safely masks a phone number for privacy.
   * e.g., "+91 9876543210" -> "+91 ******3210"
   */
  static maskPhone(phone: string): string {
    const cleaned = phone.trim();
    if (cleaned.length <= 4) return '******';
    const lastFour = cleaned.slice(-4);
    const prefix = cleaned.startsWith('+') ? cleaned.slice(0, cleaned.indexOf(' ') + 1 || 3) : '';
    return `${prefix ? prefix + ' ' : ''}******${lastFour}`;
  }

  /**
   * Extracts basic device, browser, and OS info from User-Agent string.
   */
  static parseUserAgent(uaString = ''): { browser: string; os: string; device: string } {
    const ua = uaString.toLowerCase();
    let browser = 'Unknown Browser';
    if (ua.includes('firefox')) browser = 'Firefox';
    else if (ua.includes('edg')) browser = 'Edge';
    else if (ua.includes('chrome')) browser = 'Chrome';
    else if (ua.includes('safari')) browser = 'Safari';

    let os = 'Unknown OS';
    if (ua.includes('windows')) os = 'Windows';
    else if (ua.includes('macintosh') || ua.includes('mac os')) os = 'macOS';
    else if (ua.includes('linux')) os = 'Linux';
    else if (ua.includes('android')) os = 'Android';
    else if (ua.includes('iphone') || ua.includes('ipad')) os = 'iOS';

    let device = 'Desktop';
    if (ua.includes('mobile') || ua.includes('android') || ua.includes('iphone')) device = 'Mobile';
    else if (ua.includes('tablet') || ua.includes('ipad')) device = 'Tablet';

    return { browser, os, device };
  }
}
