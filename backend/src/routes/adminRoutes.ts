import { Router } from 'express';
import {
  getPlatformStats,
  getReports,
  resolveReport,
  getAllUsers,
  verifyEmployerOrCompany,
  getEmailDiagnostics,
  sendDiagnosticEmail,
} from '../controllers/adminController';
import { apiLimiter, authLimiter } from '../middleware/rateLimiter';
import { authenticate, authorize } from '../middleware/auth';

const router = Router();

// Protect ALL admin routes with server-side authentication and role check
router.use(authenticate, authorize('admin'));

router.get('/stats', getPlatformStats);
router.get('/reports', getReports);
router.patch('/reports/:id', resolveReport);
router.get('/users', getAllUsers);
router.patch('/verify-company', verifyEmployerOrCompany);
router.get('/email-diagnostics', apiLimiter, getEmailDiagnostics);
router.post('/email-diagnostics/test-send', authLimiter, sendDiagnosticEmail);

export default router;
