import { Router } from 'express';
import { authenticate } from '../../infra/middleware/auth';
import { notificationsService } from './notifications.service';

const router = Router();
router.use(authenticate);

function mapNotifError(res: any, err: any, fallback: string) {
  const msg = String(err?.message || '');
  if (msg === 'NOTIFICATION_NOT_FOUND') {
    return res.status(404).json({ success: false, message: 'Notification not found' });
  }
  if (msg === 'FORBIDDEN') {
    return res.status(403).json({ success: false, message: 'Forbidden' });
  }
  if (msg.startsWith('VALIDATION:')) {
    return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
  }
  return res.status(500).json({ success: false, message: fallback });
}

router.get('/mine', async (req, res) => {
  try {
    const data = await notificationsService.listMine(req.user!.id, {
      unreadOnly: req.query.unreadOnly === 'true',
      channel: typeof req.query.channel === 'string' ? req.query.channel : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 40,
    });
    return res.json({ success: true, data });
  } catch (err) {
    return mapNotifError(res, err, 'Failed to fetch notifications');
  }
});

router.patch('/:id/read', async (req, res) => {
  try {
    const notification = await notificationsService.markRead(String(req.params.id), req.user!.id);
    return res.json({ success: true, data: { notification } });
  } catch (err) {
    return mapNotifError(res, err, 'Failed to mark notification read');
  }
});

router.post('/read-all', async (req, res) => {
  try {
    const data = await notificationsService.markAllRead(req.user!.id);
    return res.json({ success: true, message: 'All notifications marked read', data });
  } catch (err) {
    return mapNotifError(res, err, 'Failed to mark notifications read');
  }
});

router.get('/preferences', async (req, res) => {
  try {
    const preferences = await notificationsService.getPreferences(req.user!.id);
    return res.json({ success: true, data: { preferences } });
  } catch (err) {
    return mapNotifError(res, err, 'Failed to load notification preferences');
  }
});

router.put('/preferences', async (req, res) => {
  try {
    const preferences = await notificationsService.updatePreferences(req.user!.id, {
      pushEnabled: req.body?.pushEnabled,
      smsEnabled: req.body?.smsEnabled,
      whatsappEnabled: req.body?.whatsappEnabled,
      emailEnabled: req.body?.emailEnabled,
      quietHoursStart: req.body?.quietHoursStart,
      quietHoursEnd: req.body?.quietHoursEnd,
    });
    return res.json({ success: true, message: 'Preferences updated', data: { preferences } });
  } catch (err) {
    return mapNotifError(res, err, 'Failed to update notification preferences');
  }
});

router.post('/devices', async (req, res) => {
  try {
    const device = await notificationsService.registerDeviceToken(
      req.user!.id,
      String(req.body?.platform || ''),
      String(req.body?.fcmToken || '')
    );
    return res.status(201).json({ success: true, message: 'Device registered for push alerts', data: { device } });
  } catch (err) {
    return mapNotifError(res, err, 'Failed to register device token');
  }
});

router.delete('/devices/:token', async (req, res) => {
  try {
    const data = await notificationsService.deactivateDeviceToken(req.user!.id, String(req.params.token));
    return res.json({ success: true, message: 'Device token deactivated', data });
  } catch (err) {
    return mapNotifError(res, err, 'Failed to deactivate device token');
  }
});

export default router;
