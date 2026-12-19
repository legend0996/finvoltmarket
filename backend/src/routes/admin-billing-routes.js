import { Router } from 'express';
import { requireAuth, requireRole, requireActiveAccount } from '../middleware/auth.js';
import * as billing from '../controllers/billing-controller.js';

const router=Router();
router.use(requireAuth,requireActiveAccount,requireRole('admin'));
router.get('/settings',billing.adminBillingSettings);
router.put('/settings',billing.updateAdminBillingSettings);
router.get('/purchases',billing.listAdminPurchases);
router.get('/metrics',billing.adminFinancialMetrics);
router.get('/users/:id/balance-history',billing.adminUserBalanceHistory);
router.post('/users/:id/balance',billing.adjustAdminUserBalance);
router.get('/redeem-codes',billing.listRedeemCodes);
router.post('/redeem-codes',billing.createRedeemCode);
router.patch('/redeem-codes/:id',billing.setRedeemCodeActive);
export default router;
