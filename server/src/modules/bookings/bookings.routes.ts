import { Router } from 'express';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { bookingsController } from './bookings.controller';

export const cartRouter = Router();
cartRouter.use(authenticate, authorize(['TRAVELLER', 'ADMIN']));
cartRouter.get('/', (req, res) => bookingsController.getCart(req, res));
cartRouter.post('/items', (req, res) => bookingsController.upsertCartItem(req, res));
cartRouter.delete('/items/:itemId', (req, res) => bookingsController.removeCartItem(req, res));
cartRouter.delete('/', (req, res) => bookingsController.clearCart(req, res));
cartRouter.post('/reserve', (req, res) => bookingsController.reserveCart(req, res));

export const bookingsRouter = Router();
bookingsRouter.use(authenticate, authorize(['TRAVELLER', 'ADMIN']));
bookingsRouter.post('/checkout', (req, res) => bookingsController.checkout(req, res));
