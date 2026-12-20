import { Router } from 'express';
import {
  getSupportedLanguages,
  getLanguagePreference,
  requestLanguageChange,
  verifyFrenchOtp,
  getLanguageHistory,
} from '../controllers/languageController';
import { authenticate } from '../middleware/auth';

const router = Router();

router.get('/supported', getSupportedLanguages);
router.get('/preference', authenticate, getLanguagePreference);
router.post('/change', authenticate, requestLanguageChange);
router.post('/french/verify-otp', authenticate, verifyFrenchOtp);
router.get('/history', authenticate, getLanguageHistory);

export default router;
