import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { register, login, forgotPassword, resetPassword } from '../controllers/auth-controller.js';

const router = Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.post('/forgot-password', authLimiter, forgotPassword);
router.post('/reset-password', authLimiter, resetPassword);
export default router;
