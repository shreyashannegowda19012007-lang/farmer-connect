import { Router } from 'express';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { tripsController } from './trips.controller';

const router = Router();

router.post('/', authenticate, authorize(['TRAVELLER', 'ADMIN']), (req, res) => tripsController.createTrip(req, res));
router.get('/mine', authenticate, authorize(['TRAVELLER', 'ADMIN']), (req, res) => tripsController.listMine(req, res));
router.get('/:id', authenticate, authorize(['TRAVELLER', 'ADMIN']), (req, res) => tripsController.getById(req, res));
router.patch('/:id', authenticate, authorize(['TRAVELLER', 'ADMIN']), (req, res) => tripsController.update(req, res));
router.delete('/:id', authenticate, authorize(['TRAVELLER', 'ADMIN']), (req, res) => tripsController.remove(req, res));
router.get('/:id/corridor-produce', authenticate, authorize(['TRAVELLER', 'ADMIN']), (req, res) =>
  tripsController.corridorProduce(req, res)
);

export const travellerProfileRouter = Router();
travellerProfileRouter.get('/me/profile', authenticate, authorize(['TRAVELLER', 'ADMIN']), (req, res) =>
  tripsController.getProfile(req, res)
);
travellerProfileRouter.put('/me/profile', authenticate, authorize(['TRAVELLER', 'ADMIN']), (req, res) =>
  tripsController.upsertProfile(req, res)
);

export default router;
