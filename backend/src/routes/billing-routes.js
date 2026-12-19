import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireAuth, requireActiveAccount } from '../middleware/auth.js';
import * as billing from '../controllers/billing-controller.js';

const router=Router();
const paymentLimiter=rateLimit({windowMs:15*60*1000,limit:8,standardHeaders:true,legacyHeaders:false,message:{error:'Too many payment prompts. Wait a few minutes before trying again.'}});
const redeemLimiter=rateLimit({windowMs:15*60*1000,limit:12,standardHeaders:true,legacyHeaders:false,message:{error:'Too many redeem attempts. Wait a few minutes and try again.'}});
router.post('/daraja/callback',billing.darajaCallback);
router.use(requireAuth,requireActiveAccount);
router.get('/summary',billing.clientBillingSummary);
router.post('/stk-push',paymentLimiter,billing.startPurchase);
router.get('/purchases/:id',billing.purchaseStatus);
router.post('/redeem',redeemLimiter,billing.redeemCode);
export default router;
