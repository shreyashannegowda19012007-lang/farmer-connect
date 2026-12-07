import { Router } from 'express';
import { authenticate } from '../../infra/middleware/auth';
import { usersService } from './users.service';
import { isNonEmptyString, isValidCoordinates } from '../../utils/validation';

const router = Router();

router.get('/me', authenticate, async (req, res) => {
  try {
    const user = await usersService.getProfile(req.user!.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    res.json({ success: true, data: { user } });
  } catch (err) {
    req.log?.error({ err }, 'Get user profile error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.patch('/me', authenticate, async (req, res) => {
  try {
    const { name, location, latitude, longitude } = req.body ?? {};
    if (name !== undefined && !isNonEmptyString(name)) {
      return res.status(400).json({ success: false, message: 'Invalid name' });
    }
    if (location !== undefined && location !== null && typeof location !== 'string') {
      return res.status(400).json({ success: false, message: 'Invalid location' });
    }
    if ((latitude !== undefined || longitude !== undefined) && !isValidCoordinates(latitude, longitude)) {
      return res.status(400).json({ success: false, message: 'Valid latitude and longitude coordinates are required' });
    }

    const user = await usersService.updateProfile(req.user!.id, {
      name: typeof name === 'string' ? name.trim() : undefined,
      location: typeof location === 'string' ? location.trim() : undefined,
      latitude: typeof latitude === 'number' ? latitude : undefined,
      longitude: typeof longitude === 'number' ? longitude : undefined,
    });

    res.json({ success: true, message: 'Profile updated', data: { user } });
  } catch (err) {
    req.log?.error({ err }, 'Update user profile error');
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
