import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { uploadMiddleware } from '../media/media.routes';
import { farmersController } from './farmers.controller';

const router = Router();

function handleMulterError(err: unknown, _req: Request, res: Response, next: NextFunction) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ success: false, message: 'File exceeds maximum size of 5 MB' });
    }
    return res.status(400).json({ success: false, message: err.message });
  }
  return next(err);
}

router.use(authenticate, authorize(['FARMER', 'FPO']));

router.get('/me/onboarding', (req, res) => farmersController.getOnboarding(req, res));
router.put('/me/profile', (req, res) => farmersController.upsertProfile(req, res));
router.post('/me/farms', (req, res) => farmersController.createFarm(req, res));
router.patch('/me/farms/:id', (req, res) => farmersController.updateFarm(req, res));
router.post(
  '/me/kyc/documents',
  uploadMiddleware.single('file'),
  handleMulterError,
  (req: Request, res: Response) => farmersController.uploadKycDocument(req, res)
);
router.post('/me/kyc/submit', (req, res) => farmersController.submitKyc(req, res));

export default router;
