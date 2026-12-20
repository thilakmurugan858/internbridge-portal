import { Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config/env';
import { AuthRequest, AuthUser, UserRole } from '../types';
import { sendError } from '../utils/apiResponse';
import { UserSession } from '../models/UserSession';

export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    let token = req.cookies?.token;

    if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      sendError(res, 'Authentication required. Please log in.', 401);
      return;
    }

    const decoded = jwt.verify(token, config.jwtSecret) as AuthUser;

    if (!decoded.sessionId) {
      sendError(res, 'Invalid or legacy session. Please log in again.', 401);
      return;
    }

    const session = await UserSession.findOne({
      sessionId: decoded.sessionId,
      userId: decoded.userId,
      isRevoked: false,
      expiresAt: { $gt: new Date() },
    });

    if (!session) {
      sendError(res, 'Session has been revoked or expired. Please log in again.', 401);
      return;
    }

    // Non-blocking lastActivityAt update
    UserSession.updateOne(
      { _id: session._id },
      { $set: { lastActivityAt: new Date() } }
    ).catch(() => {});

    req.user = decoded;

    // MANDATORY PASSWORD CHANGE ENFORCEMENT
    // If user logged in with a temporary password (mustChangePassword === true),
    // restrict access to change-password, me, and logout endpoints only.
    if (decoded.mustChangePassword) {
      const allowedPaths = ['/auth/change-password', '/auth/me', '/auth/logout'];
      const currentPath = req.originalUrl || req.baseUrl;
      const isAllowed = allowedPaths.some((p) => currentPath.includes(p));

      if (!isAllowed) {
        res.status(403).json({
          success: false,
          code: 'PASSWORD_CHANGE_REQUIRED',
          message: 'Mandatory password change required. You must change your temporary password before accessing protected platform features.',
        });
        return;
      }
    }

    next();
  } catch (error: any) {
    if (error.name === 'TokenExpiredError') {
      sendError(res, 'Session expired. Please log in again.', 401);
      return;
    }
    sendError(res, 'Invalid authentication token.', 401);
  }
};

export const optionalAuth = (req: AuthRequest, res: Response, next: NextFunction): void => {
  try {
    let token = req.cookies?.token;

    if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (token) {
      const decoded = jwt.verify(token, config.jwtSecret) as AuthUser;
      req.user = decoded;
    }
    next();
  } catch {
    // Continue unauthenticated
    next();
  }
};

export const authorize = (...allowedRoles: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      sendError(res, 'Unauthorized access.', 401);
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      sendError(res, 'Access denied: insufficient permissions for this resource.', 403);
      return;
    }

    next();
  };
};
