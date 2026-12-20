import { Router } from 'express';
import {
  getEligibility,
  getResumeDraft,
  saveResumeDraft,
  requestGenerationOtp,
  verifyGenerationOtp,
  createResumePaymentOrder,
  verifyResumePaymentAndGenerate,
  getResumeHistory,
  downloadResumeVersion,
  setDefaultResumeVersion,
  deleteResumeVersion,
} from '../controllers/resumeBuilderController';
import { authenticate } from '../middleware/auth';

const router = Router();

router.use(authenticate);

router.get('/eligibility', getEligibility);
router.get('/draft', getResumeDraft);
router.put('/draft', saveResumeDraft);
router.post('/request-otp', requestGenerationOtp);
router.post('/verify-otp', verifyGenerationOtp);
router.post('/create-order', createResumePaymentOrder);
router.post('/verify-payment', verifyResumePaymentAndGenerate);
router.get('/history', getResumeHistory);
router.get('/versions/:id/download', downloadResumeVersion);
router.patch('/versions/:id/default', setDefaultResumeVersion);
router.delete('/versions/:id', deleteResumeVersion);

export default router;
