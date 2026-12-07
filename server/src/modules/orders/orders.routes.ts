import { Router } from 'express';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { ordersController } from './orders.controller';

const router = Router();

router.get('/', authenticate, (req, res) => ordersController.listOrders(req, res));
router.get('/mine', authenticate, (req, res) => ordersController.listMine(req, res));
router.get('/:id', authenticate, (req, res) => ordersController.getById(req, res));
router.post('/', authenticate, authorize(['BUYER']), (req, res) => ordersController.create(req, res));
router.patch('/:id/status', authenticate, (req, res) => ordersController.updateStatus(req, res));
router.get('/:id/events', authenticate, (req, res) => ordersController.getEvents(req, res));
router.get('/:id/payment', authenticate, (req, res) => ordersController.getPayment(req, res));
router.get('/:id/escrow', authenticate, (req, res) => ordersController.getEscrow(req, res));

export default router;
