import { Router } from 'express';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { produceController } from './produce.controller';

const router = Router();

router.get('/', authenticate, (req, res) => produceController.listAvailable(req, res));
router.get('/mine', authenticate, authorize(['FARMER', 'FPO']), (req, res) => produceController.listMine(req, res));
router.get('/nearby', authenticate, (req, res) => produceController.listNearby(req, res));
router.get('/:id', authenticate, (req, res) => produceController.getById(req, res));
router.post('/', authenticate, authorize(['FARMER', 'FPO']), (req, res) => produceController.create(req, res));
router.patch('/:id', authenticate, authorize(['FARMER', 'FPO', 'ADMIN']), (req, res) => produceController.update(req, res));
router.delete('/:id', authenticate, authorize(['FARMER', 'FPO', 'ADMIN']), (req, res) => produceController.delete(req, res));

export default router;
