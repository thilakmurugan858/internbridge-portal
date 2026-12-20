import crypto from 'crypto';
import { Request } from 'express';
import { DeviceType, LoginActivity, LoginStatus, VerificationStatus } from '../models/LoginActivity';
import { TrustedDevice } from '../models/TrustedDevice';
import { UserSession } from '../models/UserSession';

export interface ParsedEnvironment {
  browserName: string;
  browserVersion: string;
  os: string;
  deviceType: DeviceType;
  deviceModel: string;
  ipAddress: string;
  location: string;
}

export interface EnvironmentRiskAssessment {
  deviceFingerprint: string;
  isNewBrowser: boolean;
  isNewDevice: boolean;
  isNewIp: boolean;
  isSuspicious: boolean;
  isTrustedDevice: boolean;
}

export const EnvironmentAuthService = {
  parseUserAgent(uaRaw: string = ''): Omit<ParsedEnvironment, 'ipAddress' | 'location'> {
    const ua = uaRaw || '';

    // Browser detection (order matters: Edge/Opera/Samsung before Chrome)
    let browserName = 'Unknown';
    let browserVersion = '';

    const edgeMatch = ua.match(/Edg(?:A|iOS)?\/([\d.]+)/);
    const oprMatch = ua.match(/(?:OPR|Opera)\/([\d.]+)/);
    const samsungMatch = ua.match(/SamsungBrowser\/([\d.]+)/);
    const firefoxMatch = ua.match(/Firefox\/([\d.]+)/);
    const chromeMatch = ua.match(/(?:Chrome|CriOS)\/([\d.]+)/);
    const safariMatch = ua.match(/Version\/([\d.]+).*Safari/);

    if (edgeMatch) {
      browserName = 'Edge';
      browserVersion = edgeMatch[1];
    } else if (oprMatch) {
      browserName = 'Opera';
      browserVersion = oprMatch[1];
    } else if (samsungMatch) {
      browserName = 'Samsung Internet';
      browserVersion = samsungMatch[1];
    } else if (firefoxMatch) {
      browserName = 'Firefox';
      browserVersion = firefoxMatch[1];
    } else if (chromeMatch) {
      browserName = 'Chrome';
      browserVersion = chromeMatch[1];
    } else if (safariMatch) {
      browserName = 'Safari';
      browserVersion = safariMatch[1];
    }

    // OS detection
    let os = 'Unknown';
    if (/Windows NT/i.test(ua)) os = 'Windows';
    else if (/Android/i.test(ua)) os = 'Android';
    else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
    else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
    else if (/Linux/i.test(ua)) os = 'Linux';

    // Device type & model
    let deviceType: DeviceType = 'desktop';
    let deviceModel = '';

    if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
      deviceType = 'tablet';
      if (/iPad/i.test(ua)) deviceModel = 'iPad';
    } else if (/Mobile|iPhone|iPod|Android.*Mobile|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
      deviceType = 'mobile';
      if (/iPhone/i.test(ua)) deviceModel = 'iPhone';
      else {
        const androidModel = ua.match(/Android [^;]+;\s*([^)]+?)\s*(?:Build|\))/i);
        if (androidModel) deviceModel = androidModel[1].trim();
      }
    } else if (/Macintosh|Windows NT|Linux/i.test(ua)) {
      deviceType = /Macintosh/i.test(ua) ? 'laptop' : 'desktop';
    }

    return { browserName, browserVersion, os, deviceType, deviceModel };
  },

  extractPublicIp(req: Request): string {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',')[0].trim();
    }
    if (Array.isArray(xff) && xff.length > 0) {
      return xff[0].split(',')[0].trim();
    }
    const realIp = req.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim()) {
      return realIp.trim();
    }
    return req.ip || req.socket?.remoteAddress || '127.0.0.1';
  },

  getApproximateLocation(ip: string): string {
    if (
      !ip ||
      ip === '127.0.0.1' ||
      ip === '::1' ||
      ip.startsWith('192.168.') ||
      ip.startsWith('10.') ||
      ip.startsWith('::ffff:127.0.0.1')
    ) {
      return 'Local Network';
    }
    return 'Public Network';
  },

  extractEnvironment(req: Request): ParsedEnvironment {
    const ua = (req.headers['user-agent'] as string) || '';
    const parsed = this.parseUserAgent(ua);
    const ipAddress = this.extractPublicIp(req);
    const location = this.getApproximateLocation(ipAddress);
    return { ...parsed, ipAddress, location };
  },

  computeDeviceFingerprint(userId: string, env: ParsedEnvironment): string {
    // Deliberately excludes IP address so VPN/IP changes do not invalidate device identity
    const raw = `${userId}|${env.browserName}|${env.os}|${env.deviceType}|${env.deviceModel}`;
    return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32);
  },

  isChromeBrowser(browserName: string): boolean {
    return browserName.toLowerCase() === 'chrome';
  },

  /**
   * Mobile login is allowed ONLY between 10:00 AM and 1:00 PM IST (Asia/Kolkata).
   */
  isWithinMobileLoginWindow(now: Date = new Date()): { allowed: boolean; istTimeFormatted: string } {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    const hour = parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10);
    const minute = parseInt(parts.find((p) => p.type === 'minute')?.value || '0', 10);
    const totalMinutes = hour * 60 + minute;

    // 10:00 AM = 600 mins, 1:00 PM (13:00) = 780 mins
    const allowed = totalMinutes >= 600 && totalMinutes <= 780;
    const istTimeFormatted = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} IST`;
    return { allowed, istTimeFormatted };
  },

  async assessEnvironment(userId: string, env: ParsedEnvironment): Promise<EnvironmentRiskAssessment> {
    const deviceFingerprint = this.computeDeviceFingerprint(userId, env);

    const [trusted, seenBrowser, seenIp] = await Promise.all([
      TrustedDevice.findOne({ userId, deviceFingerprint }),
      LoginActivity.findOne({ userId, browserName: env.browserName, status: 'success' }),
      LoginActivity.findOne({ userId, ipAddress: env.ipAddress, status: 'success' }),
    ]);

    const isTrustedDevice = Boolean(trusted);
    const isNewDevice = !trusted;
    const isNewBrowser = !seenBrowser;
    const isNewIp = !seenIp;
    const isSuspicious = isNewDevice || isNewBrowser;

    return {
      deviceFingerprint,
      isNewBrowser,
      isNewDevice,
      isNewIp,
      isSuspicious,
      isTrustedDevice,
    };
  },

  async markDeviceTrusted(
    userId: string,
    deviceFingerprint: string,
    env: ParsedEnvironment
  ): Promise<void> {
    await TrustedDevice.findOneAndUpdate(
      { userId, deviceFingerprint },
      {
        $set: {
          browserName: env.browserName,
          os: env.os,
          deviceType: env.deviceType,
          lastIp: env.ipAddress,
          lastUsedAt: new Date(),
        },
        $setOnInsert: {
          trustedAt: new Date(),
        },
      },
      { upsert: true, new: true }
    );
  },

  async createSession(
    userId: string,
    deviceFingerprint: string,
    env: ParsedEnvironment,
    isTrusted: boolean
  ): Promise<string> {
    const sessionId = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await UserSession.create({
      userId,
      sessionId,
      deviceFingerprint,
      browserName: env.browserName,
      browserVersion: env.browserVersion,
      os: env.os,
      deviceType: env.deviceType,
      deviceModel: env.deviceModel,
      ipAddress: env.ipAddress,
      location: env.location,
      isTrusted,
      isRevoked: false,
      lastActivityAt: new Date(),
      expiresAt,
    });

    return sessionId;
  },

  async recordLoginActivity(params: {
    userId?: string;
    email: string;
    authMethod: 'password' | 'google';
    env: ParsedEnvironment;
    status: LoginStatus;
    failureReason?: string;
    verificationStatus: VerificationStatus;
    risk: EnvironmentRiskAssessment;
    sessionId?: string;
  }) {
    return LoginActivity.create({
      userId: params.userId,
      email: params.email,
      authMethod: params.authMethod,
      browserName: params.env.browserName,
      browserVersion: params.env.browserVersion,
      os: params.env.os,
      deviceType: params.env.deviceType,
      deviceModel: params.env.deviceModel,
      ipAddress: params.env.ipAddress,
      location: params.env.location,
      loginAt: new Date(),
      status: params.status,
      failureReason: params.failureReason,
      verificationStatus: params.verificationStatus,
      deviceFingerprint: params.risk.deviceFingerprint,
      isNewBrowser: params.risk.isNewBrowser,
      isNewDevice: params.risk.isNewDevice,
      isNewIp: params.risk.isNewIp,
      isSuspicious: params.risk.isSuspicious,
      isTrustedDevice: params.risk.isTrustedDevice,
      sessionId: params.sessionId,
    });
  },
};
