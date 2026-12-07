import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { ENV } from '../../config/env';
import { createRedisRateLimitStore } from '../../infra/redis';
import { authenticate } from '../../infra/middleware/auth';
import { authController } from './auth.controller';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  store: createRedisRateLimitStore('auth'),
  skip: req =>
    ENV.NODE_ENV === 'test' ||
    process.env.NODE_ENV === 'test' ||
    req.path === '/me' ||
    req.path === '/refresh' ||
    req.path === '/logout',
  message: { success: false, message: 'Too many authentication attempts, please try again later.' },
});

router.use(authLimiter);

router.post('/register', (req, res) => authController.register(req, res));
router.post('/login', (req, res) => authController.login(req, res));
router.post('/otp/request', (req, res) => authController.requestOtp(req, res));
router.post('/otp/verify', (req, res) => authController.verifyOtp(req, res));
router.post('/refresh', (req, res) => authController.refresh(req, res));
router.post('/logout', (req, res) => authController.logout(req, res));
router.post('/logout-all', authenticate, (req, res) => authController.logoutAll(req, res));
router.get('/me', authenticate, (req, res) => authController.me(req, res));

export default router;
