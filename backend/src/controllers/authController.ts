import { Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { User } from '../models/User';
import { StudentProfile } from '../models/StudentProfile';
import { EmployerProfile } from '../models/EmployerProfile';
import { Company } from '../models/Company';
import { AuthService } from '../services/authService';
import { config } from '../config/env';
import { sendSuccess, sendError } from '../utils/apiResponse';
import { AuthRequest } from '../types';
import { EnvironmentAuthService } from '../services/environmentAuthService';
import { LoginOtpChallenge } from '../models/LoginOtpChallenge';
import { LoginActivity } from '../models/LoginActivity';
import { RecoveryCryptoService } from '../services/recoveryCryptoService';
import { EmailService } from '../services/emailService';
import { getFirebaseAdmin, shouldCheckFirebaseTokenRevocation } from '../config/firebaseAdmin';

const completeEnvironmentAuthLogin = async (
  req: Request,
  res: Response,
  user: any,
  authMethod: 'password' | 'google',
  successMessage: string
): Promise<void> => {
  const env = EnvironmentAuthService.extractEnvironment(req);
  const risk = await EnvironmentAuthService.assessEnvironment(user._id.toString(), env);

  // 1. Mobile login time restriction: 10:00 AM - 1:00 PM IST
  if (env.deviceType === 'mobile') {
    const windowCheck = EnvironmentAuthService.isWithinMobileLoginWindow();
    if (!windowCheck.allowed) {
      await EnvironmentAuthService.recordLoginActivity({
        userId: user._id.toString(),
        email: user.email,
        authMethod,
        env,
        status: 'blocked',
        failureReason: `Mobile login outside permitted window (${windowCheck.istTimeFormatted})`,
        verificationStatus: 'not_required',
        risk,
      });
      sendError(
        res,
        'Mobile login is only permitted between 10:00 AM and 1:00 PM IST.',
        403
      );
      return;
    }
  }

  // 2. New/untrusted browser or device, or Chrome browser, requires Email OTP verification
  const requiresChromeOtp = EnvironmentAuthService.isChromeBrowser(env.browserName);
  const requiresNewDeviceOtp = risk.isNewDevice || risk.isNewBrowser || risk.isSuspicious;

  if (requiresChromeOtp || requiresNewDeviceOtp) {
    const otpReason =
      requiresChromeOtp && requiresNewDeviceOtp
        ? 'new_device_and_chrome'
        : requiresChromeOtp
        ? 'chrome_policy'
        : 'new_device';

    const otpMessage =
      requiresChromeOtp && requiresNewDeviceOtp
        ? 'New device detected on Chrome. Email OTP verification is required.'
        : requiresChromeOtp
        ? 'Chrome login requires email OTP verification.'
        : 'New or untrusted browser/device detected. Email OTP verification is required.';

    // Prevent duplicate pending challenges for simultaneous/duplicate login requests
    const existingPending = await LoginOtpChallenge.findOne({
      userId: user._id,
      deviceFingerprint: risk.deviceFingerprint,
      status: 'pending',
      expiresAt: { $gt: new Date() },
    });

    if (existingPending) {
      sendSuccess(
        res,
        {
          requiresOtp: true,
          otpReason,
          challengeId: existingPending._id,
          emailMasked: RecoveryCryptoService.maskEmail(user.email),
          expiresInSeconds: Math.max(
            1,
            Math.floor((existingPending.expiresAt.getTime() - Date.now()) / 1000)
          ),
          environment: {
            browserName: env.browserName,
            os: env.os,
            deviceType: env.deviceType,
            isNewDevice: risk.isNewDevice,
            isNewBrowser: risk.isNewBrowser,
            isNewIp: risk.isNewIp,
          },
        },
        otpMessage
      );
      return;
    }

    const rawOtp = RecoveryCryptoService.generateOTP();
    const otpHash = RecoveryCryptoService.hashOTP(rawOtp);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    const activity = await EnvironmentAuthService.recordLoginActivity({
      userId: user._id.toString(),
      email: user.email,
      authMethod,
      env,
      status: 'otp_pending',
      verificationStatus: 'pending',
      risk,
    });

    const challenge = await LoginOtpChallenge.create({
      userId: user._id,
      email: user.email,
      authMethod,
      otpHash,
      expiresAt,
      status: 'pending',
      deviceFingerprint: risk.deviceFingerprint,
      browserName: env.browserName,
      browserVersion: env.browserVersion,
      os: env.os,
      deviceType: env.deviceType,
      deviceModel: env.deviceModel,
      ipAddress: env.ipAddress,
      location: env.location,
      isNewBrowser: risk.isNewBrowser,
      isNewDevice: risk.isNewDevice,
      isNewIp: risk.isNewIp,
      isSuspicious: risk.isSuspicious,
      loginActivityId: activity._id,
    });

    const deliveryResult = await EmailService.sendOTPEmail(user.email, rawOtp, user.name);
    if (!deliveryResult.success) {
      await LoginOtpChallenge.findByIdAndUpdate(challenge._id, { status: 'failed' });
      await LoginActivity.findByIdAndUpdate(activity._id, {
        status: 'failed',
        verificationStatus: 'failed',
        failureReason: 'Login verification email delivery failed',
      });

      const deliveryFailure = EmailService.getDeliveryFailure(deliveryResult);
      sendError(res, deliveryFailure.message, deliveryFailure.statusCode);
      return;
    }

    sendSuccess(
      res,
      {
        requiresOtp: true,
        otpReason,
        challengeId: challenge._id,
        emailMasked: RecoveryCryptoService.maskEmail(user.email),
        expiresInSeconds: 300,
        environment: {
          browserName: env.browserName,
          os: env.os,
          deviceType: env.deviceType,
          isNewDevice: risk.isNewDevice,
          isNewBrowser: risk.isNewBrowser,
          isNewIp: risk.isNewIp,
        },
      },
      otpMessage
    );
    return;
  }

  // 3. Non-Chrome login: mark device trusted, create session, record activity, issue JWT
  await EnvironmentAuthService.markDeviceTrusted(
    user._id.toString(),
    risk.deviceFingerprint,
    env
  );
  const sessionId = await EnvironmentAuthService.createSession(
    user._id.toString(),
    risk.deviceFingerprint,
    env,
    true
  );

  await EnvironmentAuthService.recordLoginActivity({
    userId: user._id.toString(),
    email: user.email,
    authMethod,
    env,
    status: 'success',
    verificationStatus: 'not_required',
    risk: { ...risk, isTrustedDevice: true },
    sessionId,
  });

  const token = AuthService.generateToken({
    userId: user._id.toString(),
    email: user.email,
    role: user.role,
    username: user.username,
    mustChangePassword: user.mustChangePassword || false,
    sessionId,
  });

  res.cookie('token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  sendSuccess(
    res,
    {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        username: user.username,
        role: user.role,
        isVerified: user.isVerified,
        avatarUrl: user.avatarUrl,
        mustChangePassword: user.mustChangePassword || false,
        preferredLanguage: user.preferredLanguage || 'en',
      },
      token,
      sessionId,
    },
    successMessage
  );
};

const googleClient = new OAuth2Client(config.googleClientId);

export const generateUniqueUsername = async (candidate: string): Promise<string> => {
  let base = candidate
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20);
  if (!base || base.length < 2) {
    base = `user_${Date.now().toString().slice(-4)}`;
  }

  let username = base;
  let counter = 1;
  while (await User.findOne({ username })) {
    username = `${base}${counter}`;
    counter++;
  }
  return username;
};

export const register = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email, password, role, companyName, designation, username: requestedUsername } = req.body;

    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      sendError(res, 'An account with this email address already exists.', 400);
      return;
    }

    let finalUsername = requestedUsername ? requestedUsername.toLowerCase().trim() : '';
    if (finalUsername) {
      const usernameTaken = await User.findOne({ username: finalUsername });
      if (usernameTaken) {
        sendError(res, 'This username is already taken. Please choose another.', 400);
        return;
      }
    } else {
      const emailPrefix = email.split('@')[0];
      finalUsername = await generateUniqueUsername(emailPrefix);
    }

    const passwordHash = await AuthService.hashPassword(password);

    const user = await User.create({
      name,
      email: email.toLowerCase(),
      username: finalUsername,
      passwordHash,
      role,
      isVerified: false,
    });

    if (role === 'student') {
      await StudentProfile.create({
        userId: user._id,
        skills: [],
        education: [],
        experience: [],
      });
    } else if (role === 'employer') {
      let company = null;
      if (companyName) {
        const slug = companyName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)+/g, '') || `company-${Date.now()}`;

        company = await Company.findOne({ slug });
        if (!company) {
          company = await Company.create({
            name: companyName,
            slug,
            description: `${companyName} is an employer partner on InternBridge.`,
            industry: 'Technology',
            verified: false,
          });
        }
      }

      await EmployerProfile.create({
        userId: user._id,
        companyId: company?._id,
        designation: designation || 'Hiring Manager',
        isCompanyAdmin: true,
        isVerified: false,
      });
    }

    if (!user.isVerified) {
      sendError(
        res,
        'Email verification is required before signing in. Complete verification with Firebase Authentication, then sign in again.',
        403
      );
      return;
    }

    const env = EnvironmentAuthService.extractEnvironment(req);
    const fp = EnvironmentAuthService.computeDeviceFingerprint(user._id.toString(), env);
    const sessionId = await EnvironmentAuthService.createSession(user._id.toString(), fp, env, true);

    const token = AuthService.generateToken({
      userId: user._id.toString(),
      email: user.email,
      role: user.role,
      username: user.username,
      mustChangePassword: false,
      sessionId,
    });

    // Set secure HttpOnly cookie
    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });

    sendSuccess(
      res,
      {
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          username: user.username,
          role: user.role,
          isVerified: user.isVerified,
          avatarUrl: user.avatarUrl,
          mustChangePassword: false,
        },
        token,
      },
      'Registration successful',
      201
    );
  } catch (error: any) {
    sendError(res, error.message || 'Registration failed', 500);
  }
};

export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');
    if (!user) {
      sendError(res, 'Invalid email or password.', 401);
      return;
    }

    if (!user.passwordHash) {
      if (user.firebaseUid && user.authProvider === 'local') {
        sendError(res, 'Incorrect password. Please try again.', 401);
        return;
      }

      sendError(res, 'This account uses Google Sign-In. Please click "Continue with Google" to log in.', 400);
      return;
    }

    const isMatch = await AuthService.comparePassword(password, user.passwordHash);
    if (!isMatch) {
      const env = EnvironmentAuthService.extractEnvironment(req);
      const risk = await EnvironmentAuthService.assessEnvironment(user._id.toString(), env);
      await EnvironmentAuthService.recordLoginActivity({
        userId: user._id.toString(),
        email: user.email,
        authMethod: 'password',
        env,
        status: 'failed',
        failureReason: 'Invalid password',
        verificationStatus: 'not_required',
        risk,
      });
      sendError(res, 'Incorrect password. Please try again.', 401);
      return;
    }

    if (!user.isVerified) {
      sendError(
        res,
        'Please verify your email address before signing in. Check your inbox for the verification link.',
        403
      );
      return;
    }

    // Ensure user has a username if created previously without one
    if (!user.username) {
      user.username = await generateUniqueUsername(user.email.split('@')[0]);
      await user.save();
    }

    await completeEnvironmentAuthLogin(req, res, user, 'password', 'Login successful');
  } catch (error: any) {
    sendError(res, error.message || 'Login failed', 500);
  }
};

export const logout = async (_req: Request, res: Response): Promise<void> => {
  res.clearCookie('token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
  });
  sendSuccess(res, null, 'Logged out successfully');
};

export const getMe = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      sendError(res, 'Not authenticated', 401);
      return;
    }

    const user = await User.findById(req.user.userId);
    if (!user) {
      sendError(res, 'User not found', 404);
      return;
    }

    // Ensure username is present
    if (!user.username) {
      user.username = await generateUniqueUsername(user.email.split('@')[0]);
      await user.save();
    }

    let profileData = null;
    if (user.role === 'student') {
      profileData = await StudentProfile.findOne({ userId: user._id });
    } else if (user.role === 'employer') {
      profileData = await EmployerProfile.findOne({ userId: user._id }).populate('companyId');
    }

    sendSuccess(res, {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        username: user.username,
        role: user.role,
        isVerified: user.isVerified,
        avatarUrl: user.avatarUrl,
        bio: user.bio,
        location: user.location,
        mustChangePassword: user.mustChangePassword || false,
      },
      profile: profileData,
    });
  } catch (error: any) {
    sendError(res, error.message || 'Failed to fetch user profile', 500);
  }
};

/**
 * POST /api/auth/google
 * Verifies Google Identity Services ID token, links or creates account, and issues JWT.
 */
export const googleAuth = async (req: Request, res: Response): Promise<void> => {
  try {
    const { idToken, role, companyName, designation } = req.body as {
      idToken: string;
      role?: 'student' | 'employer';
      companyName?: string;
      designation?: string;
    };

    if (!config.googleClientId) {
      sendError(res, 'Google Sign-In is not configured on the server (missing GOOGLE_CLIENT_ID).', 503);
      return;
    }

    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({
        idToken,
        audience: config.googleClientId.trim(),
      });
      payload = ticket.getPayload();
    } catch (verifyErr: any) {
      console.error('[GoogleAuth] Token verification failed:', verifyErr?.message || 'Unknown verification error');
      sendError(res, 'Invalid or expired Google ID token.', 401);
      return;
    }

    if (!payload || !payload.sub || !payload.email) {
      sendError(res, 'Google token is missing required profile claims.', 401);
      return;
    }

    if (!payload.email_verified) {
      sendError(res, 'Your Google email address must be verified before signing in.', 403);
      return;
    }

    const email = payload.email.toLowerCase();
    const googleId = payload.sub;
    const name = payload.name || email.split('@')[0];
    const avatarUrl = payload.picture || '';

    // Find existing user by googleId or email
    let user = await User.findOne({ $or: [{ googleId }, { email }] }).select('+passwordHash');

    if (user) {
      // Prevent role mismatch / privilege escalation
      if (role && user.role !== role && user.role !== 'admin') {
        sendError(
          res,
          `An account with this email already exists as a ${user.role}. Please sign in with that role.`,
          403
        );
        return;
      }

      // Safely link Google provider without overwriting existing passwordHash
      let needsSave = false;
      if (!user.googleId) {
        user.googleId = googleId;
        needsSave = true;
      }
      if (user.authProvider === 'local') {
        user.authProvider = user.passwordHash ? 'both' : 'google';
        needsSave = true;
      }
      if (!user.isVerified) {
        user.isVerified = true;
        needsSave = true;
      }
      if (!user.avatarUrl && avatarUrl) {
        user.avatarUrl = avatarUrl;
        needsSave = true;
      }
      if (!user.username) {
        user.username = await generateUniqueUsername(email.split('@')[0]);
        needsSave = true;
      }
      if (needsSave) {
        await user.save();
      }
    } else {
      // Create new account via Google
      const assignedRole = role === 'employer' ? 'employer' : 'student';
      const username = await generateUniqueUsername(email.split('@')[0]);

      user = await User.create({
        name,
        email,
        username,
        authProvider: 'google',
        googleId,
        role: assignedRole,
        isVerified: true,
        avatarUrl,
      });

      if (assignedRole === 'student') {
        await StudentProfile.create({
          userId: user._id,
          skills: [],
          education: [],
          experience: [],
        });
      } else {
        let company = null;
        if (companyName) {
          const slug =
            companyName
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/(^-|-$)+/g, '') || `company-${Date.now()}`;
          company = await Company.findOne({ slug });
          if (!company) {
            company = await Company.create({
              name: companyName,
              slug,
              description: `${companyName} is an employer partner on InternBridge.`,
              industry: 'Technology',
              verified: false,
            });
          }
        }

        await EmployerProfile.create({
          userId: user._id,
          companyId: company?._id,
          designation: designation || 'Hiring Manager',
          isCompanyAdmin: true,
          isVerified: false,
        });
      }
    }

    await completeEnvironmentAuthLogin(req, res, user, 'google', 'Google authentication successful');
  } catch (error: any) {
    sendError(res, error.message || 'Google authentication failed', 500);
  }
};

export const firebaseAuth = async (req: Request, res: Response): Promise<void> => {
  try {
    const { idToken, role, companyName, designation } = req.body as {
      idToken?: string;
      role?: 'student' | 'employer';
      companyName?: string;
      designation?: string;
    };

    if (!idToken || typeof idToken !== 'string') {
      sendError(res, 'Firebase ID token is required.', 400);
      return;
    }

    const firebaseAdmin = getFirebaseAdmin();
    if (!firebaseAdmin) {
      sendError(res, 'Firebase Authentication is not configured on the server.', 503);
      return;
    }

    let decoded: any;
    try {
      decoded = await firebaseAdmin.verifyIdToken(idToken, shouldCheckFirebaseTokenRevocation());
    } catch (verifyErr: any) {
      console.error('[FirebaseAuth] Token verification failed:', verifyErr?.code || verifyErr?.message);
      sendError(res, 'Invalid, expired, or revoked Firebase ID token.', 401);
      return;
    }

    const uid: string | undefined = decoded?.uid;
    const email: string | undefined = decoded?.email?.toLowerCase();
    const emailVerified = Boolean(decoded?.email_verified);
    const signInProvider: string = decoded?.firebase?.sign_in_provider || 'password';
    const name: string = decoded?.name || (email ? email.split('@')[0] : 'InternBridge User');
    const avatarUrl: string = decoded?.picture || '';

    if (!uid || !email) {
      sendError(res, 'Firebase token is missing required uid or email claims.', 401);
      return;
    }

    if (!emailVerified) {
      sendError(res, 'Email verification is required before signing in.', 403);
      return;
    }

    // Look up UID and email independently to prevent silent account merging
    const [userByUid, userByEmail] = await Promise.all([
      User.findOne({ firebaseUid: uid }).select('+passwordHash'),
      User.findOne({ email }).select('+passwordHash'),
    ]);

    if (userByUid && userByEmail && userByUid._id.toString() !== userByEmail._id.toString()) {
      console.error(
        `[Security] Conflicting Firebase UID and email resolution for uid=${uid}`
      );
      sendError(res, 'Account conflict detected. Please contact support.', 409);
      return;
    }

    let user = userByUid || userByEmail;

    if (user) {
      if (!user.firebaseUid) {
        try {
          const linked = await User.findOneAndUpdate(
            {
              _id: user._id,
              $or: [{ firebaseUid: { $exists: false } }, { firebaseUid: null }],
            },
            {
              $set: {
                firebaseUid: uid,
                isVerified: true,
                ...(avatarUrl && !user.avatarUrl ? { avatarUrl } : {}),
              },
            },
            { new: true }
          ).select('+passwordHash');
          if (linked) {
            user = linked;
          }
        } catch (linkErr: any) {
          if (linkErr?.code === 11000) {
            sendError(res, 'This Firebase account is already linked to another user.', 409);
            return;
          }
          throw linkErr;
        }
      } else if (!user.isVerified) {
        user.isVerified = true;
        await user.save();
      }
    } else {
      const assignedRole = role === 'employer' ? 'employer' : 'student';
      const username = await generateUniqueUsername(email.split('@')[0]);
      const authProvider = signInProvider === 'google.com' ? 'google' : 'local';

      try {
        user = await User.create({
          name,
          email,
          username,
          firebaseUid: uid,
          role: assignedRole,
          authProvider,
          isVerified: true,
          avatarUrl,
        });
      } catch (createErr: any) {
        if (createErr?.code === 11000) {
          sendError(res, 'An account with this email or Firebase UID already exists.', 409);
          return;
        }
        throw createErr;
      }

      if (assignedRole === 'student') {
        await StudentProfile.create({ userId: user._id });
      } else {
        let company = null;
        if (companyName) {
          company = await Company.create({
            name: companyName,
            slug: `${companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`,
            industry: 'Technology',
            location: 'Remote',
          });
        }
        await EmployerProfile.create({
          userId: user._id,
          companyId: company?._id,
          designation: designation || 'Hiring Manager',
          isCompanyAdmin: true,
          isVerified: false,
        });
      }
    }

    const authMethod: 'google' | 'password' = signInProvider === 'google.com' ? 'google' : 'password';
    await completeEnvironmentAuthLogin(req, res, user, authMethod, 'Firebase authentication successful');
  } catch (error: any) {
    sendError(res, error.message || 'Firebase authentication failed', 500);
  }
};
