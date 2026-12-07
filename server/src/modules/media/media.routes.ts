import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { getStorageProvider } from '../../infra/storage/storageFactory';
import { verifyPrivateMediaToken } from '../../infra/storage/localStorageProvider';
import { isValidUUID } from '../../utils/validation';
import { MAX_FILE_SIZE_BYTES, mediaService } from './media.service';

const router = Router();

export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
});

function handleMulterError(err: unknown, _req: Request, res: Response, next: NextFunction) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ success: false, message: 'File exceeds maximum size of 5 MB' });
    }
    return res.status(400).json({ success: false, message: err.message });
  }
  return next(err);
}

// POST /api/media/produce/:produceId/photos
router.post(
  '/produce/:produceId/photos',
  authenticate,
  authorize(['FARMER', 'FPO', 'ADMIN']),
  uploadMiddleware.single('file'),
  handleMulterError,
  async (req: Request, res: Response) => {
    try {
      const produceId = req.params.produceId as string;
      if (!isValidUUID(produceId)) {
        return res.status(400).json({ success: false, message: 'Invalid produce ID format' });
      }
      if (!req.file?.buffer) {
        return res.status(400).json({ success: false, message: 'Photo file is required' });
      }

      const isPrimary = req.body?.isPrimary === 'true' || req.body?.isPrimary === true;
      const photo = await mediaService.uploadProducePhoto(
        produceId,
        req.user!.id,
        req.user!.role,
        req.file.buffer,
        isPrimary,
        req
      );
      return res.status(201).json({ success: true, message: 'Photo uploaded successfully', data: { photo } });
    } catch (error: any) {
      if (error.message === 'FILE_TOO_LARGE') return res.status(400).json({ success: false, message: 'File exceeds maximum size of 5 MB' });
      if (error.message === 'UNSUPPORTED_IMAGE_TYPE') return res.status(400).json({ success: false, message: 'Only JPEG, PNG, and WebP images are allowed' });
      if (error.message === 'PRODUCE_NOT_FOUND') return res.status(404).json({ success: false, message: 'Produce not found' });
      if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
      if (error.message === 'MAX_PHOTOS_REACHED') return res.status(400).json({ success: false, message: 'Maximum of 5 photos per produce listing reached' });

      req.log?.error({ err: error }, 'Upload produce photo error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }
);

// DELETE /api/media/produce/:produceId/photos/:photoId
router.delete(
  '/produce/:produceId/photos/:photoId',
  authenticate,
  authorize(['FARMER', 'FPO', 'ADMIN']),
  async (req: Request, res: Response) => {
    try {
      const produceId = req.params.produceId as string;
      const photoId = req.params.photoId as string;
      if (!isValidUUID(produceId) || !isValidUUID(photoId)) {
        return res.status(400).json({ success: false, message: 'Invalid ID format' });
      }

      await mediaService.deleteProducePhoto(produceId, photoId, req.user!.id, req.user!.role);
      return res.json({ success: true, message: 'Photo deleted successfully' });
    } catch (error: any) {
      if (error.message === 'PRODUCE_NOT_FOUND') return res.status(404).json({ success: false, message: 'Produce not found' });
      if (error.message === 'PHOTO_NOT_FOUND') return res.status(404).json({ success: false, message: 'Photo not found' });
      if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });

      req.log?.error({ err: error }, 'Delete produce photo error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }
);

// GET /api/media/private/:token — time-limited signed URL endpoint for private KYC documents
router.get('/private/:token', async (req: Request, res: Response) => {
  try {
    const token = req.params.token as string;
    const claims = verifyPrivateMediaToken(token);
    const storage = getStorageProvider();
    if (!storage.readPrivateObject) {
      return res.status(404).json({ success: false, message: 'Private object store not served directly' });
    }

    const obj = await storage.readPrivateObject(claims.key);
    if (!obj) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }

    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Type', claims.contentType || obj.contentType);
    return res.send(obj.buffer);
  } catch {
    return res.status(401).json({ success: false, message: 'Signed document URL is invalid or expired' });
  }
});

export default router;
