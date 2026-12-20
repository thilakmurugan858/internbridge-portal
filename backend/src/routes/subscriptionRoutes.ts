import { Router } from 'express';
import {
  getPlans,
  getCurrentSubscription,
  getQuota,
  getSubscriptionHistory,
  getPaymentHistory,
  getInvoices,
  downloadInvoicePdf,
  initiateCheckout,
  verifyPayment,
  scheduleDowngrade,
  cancelSubscription,
  handleRazorpayWebhook,
} from '../controllers/subscriptionController';
import { authenticate } from '../middleware/auth';

const router = Router();

router.get('/plans', getPlans);
router.get('/current', authenticate, getCurrentSubscription);
router.get('/quota', authenticate, getQuota);
router.get('/history', authenticate, getSubscriptionHistory);
router.get('/payments', authenticate, getPaymentHistory);
router.get('/invoices', authenticate, getInvoices);
router.get('/invoices/:id/download', authenticate, downloadInvoicePdf);

router.post('/checkout', authenticate, initiateCheckout);
router.post('/upgrade', authenticate, (req, res, next) => {
  req.body.actionType = 'UPGRADE';
  return initiateCheckout(req, res).catch(next);
});
router.post('/renew', authenticate, (req, res, next) => {
  req.body.actionType = 'RENEW';
  return initiateCheckout(req, res).catch(next);
});
router.post('/verify-payment', authenticate, verifyPayment);
router.post('/downgrade', authenticate, scheduleDowngrade);
router.post('/cancel', authenticate, cancelSubscription);

router.post('/webhook', handleRazorpayWebhook);

export default router;
