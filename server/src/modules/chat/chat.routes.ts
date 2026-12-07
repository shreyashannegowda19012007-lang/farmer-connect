import { Router } from 'express';
import { authenticate } from '../../infra/middleware/auth';
import { chatService } from './chat.service';

const router = Router();
router.use(authenticate);

function mapChatError(res: any, err: any, fallbackMessage: string) {
  const msg = String(err?.message || '');
  if (msg === 'ORDER_NOT_FOUND') {
    return res.status(404).json({ success: false, message: 'Order not found' });
  }
  if (msg === 'FORBIDDEN' || msg === 'FORBIDDEN_MASKED_CALL') {
    return res.status(403).json({ success: false, message: 'Forbidden for this order' });
  }
  if (msg === 'CHAT_ROOM_CLOSED') {
    return res.status(403).json({
      success: false,
      code: 'CHAT_ROOM_CLOSED',
      message: 'Chat room closed 48 hours after order completion',
    });
  }
  if (msg.startsWith('VALIDATION:')) {
    return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
  }
  if (msg.startsWith('RATE_LIMITED:')) {
    return res.status(429).json({ success: false, message: msg.replace('RATE_LIMITED:', '') });
  }
  if (msg.startsWith('PHONE_UNAVAILABLE:')) {
    return res.status(409).json({ success: false, message: msg.replace('PHONE_UNAVAILABLE:', '') });
  }
  if (msg.startsWith('VOICE_PROVIDER_NOT_CONFIGURED:')) {
    return res.status(503).json({ success: false, message: msg.replace('VOICE_PROVIDER_NOT_CONFIGURED:', '') });
  }
  return res.status(500).json({ success: false, message: fallbackMessage });
}

router.get('/:orderId/chat', async (req, res) => {
  try {
    const data = await chatService.getRoomHistory(
      String(req.params.orderId),
      req.user!.id,
      req.user!.role,
      req.query.limit ? Number(req.query.limit) : 50,
      typeof req.query.before === 'string' ? req.query.before : undefined
    );
    return res.json({ success: true, data });
  } catch (err) {
    return mapChatError(res, err, 'Failed to fetch order chat messages');
  }
});

router.post('/:orderId/chat/messages', async (req, res) => {
  try {
    const data = await chatService.sendMessage(
      String(req.params.orderId),
      req.user!.id,
      req.user!.role,
      {
        body: req.body?.body,
        attachmentUrl: req.body?.attachmentUrl,
      },
      req
    );
    return res.status(201).json({
      success: true,
      message: data.redacted
        ? 'Message sent with personal contact details hidden for privacy'
        : 'Message sent',
      data,
    });
  } catch (err) {
    return mapChatError(res, err, 'Failed to send chat message');
  }
});

router.post('/:orderId/chat/read', async (req, res) => {
  try {
    const data = await chatService.markMessagesRead(
      String(req.params.orderId),
      req.user!.id,
      req.user!.role
    );
    return res.json({ success: true, data });
  } catch (err) {
    return mapChatError(res, err, 'Failed to mark chat messages read');
  }
});

router.post('/:orderId/masked-call', async (req, res) => {
  try {
    const data = await chatService.initiateMaskedCall(
      String(req.params.orderId),
      req.user!.id,
      req.user!.role,
      req
    );
    return res.status(201).json({
      success: true,
      message: 'Masked call bridge initialized',
      data: { call: data },
    });
  } catch (err) {
    return mapChatError(res, err, 'Failed to initiate masked call');
  }
});

export default router;
