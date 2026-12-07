import { Router } from 'express';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { requirementsController } from './requirements.controller';

const router = Router();

router.get('/', authenticate, (req, res) => requirementsController.listOpen(req, res));
router.get('/mine', authenticate, authorize(['BUYER']), (req, res) => requirementsController.listMine(req, res));
router.get('/:id', authenticate, (req, res) => requirementsController.getById(req, res));
router.post('/', authenticate, authorize(['BUYER']), (req, res) => requirementsController.create(req, res));
router.patch('/:id', authenticate, authorize(['BUYER', 'ADMIN']), (req, res) => requirementsController.update(req, res));
router.delete('/:id', authenticate, authorize(['BUYER', 'ADMIN']), (req, res) => requirementsController.delete(req, res));

export default router;
