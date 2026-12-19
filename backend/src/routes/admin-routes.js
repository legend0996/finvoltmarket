import { Router } from 'express';
import { requireAuth, requireRole, requireActiveAccount } from '../middleware/auth.js';
import * as admin from '../controllers/admin-controller.js';

const router=Router();
router.use(requireAuth,requireActiveAccount,requireRole('admin'));
router.get('/stats',admin.stats);
router.get('/users',admin.listUsers);
router.patch('/users/:id/status',admin.setUserStatus);
router.post('/users/:id/disconnect-whatsapp',admin.disconnectUser);
router.get('/campaigns',admin.listCampaigns);
router.delete('/campaigns/:id',admin.deleteCampaign);
export default router;
