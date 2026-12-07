import { Router } from 'express';
import { SupportTicketPriority, SupportTicketStatus } from '@prisma/client';
import { authenticate, authorize } from '../../infra/middleware/auth';
import { supportService } from './support.service';

export const supportRouter = Router();
export const adminSupportRouter = Router();

function mapSupportError(res: any, err: any, fallback: string) {
  const msg = String(err?.message || '');
  if (msg === 'TICKET_NOT_FOUND' || msg === 'ORDER_NOT_FOUND' || msg === 'DISPUTE_NOT_FOUND') {
    return res.status(404).json({ success: false, message: 'Support ticket or referenced resource not found' });
  }
  if (msg === 'FORBIDDEN') {
    return res.status(403).json({ success: false, message: 'Forbidden for this support ticket' });
  }
  if (msg.startsWith('VALIDATION:')) {
    return res.status(400).json({ success: false, message: msg.replace('VALIDATION:', '') });
  }
  return res.status(500).json({ success: false, message: fallback });
}

supportRouter.use(authenticate);

supportRouter.post('/tickets', async (req, res) => {
  try {
    const ticket = await supportService.createTicket(
      req.user!.id,
      req.user!.role,
      {
        subject: req.body?.subject,
        category: req.body?.category,
        priority: req.body?.priority
          ? (String(req.body.priority).toUpperCase() as SupportTicketPriority)
          : undefined,
        orderId: req.body?.orderId,
        disputeId: req.body?.disputeId,
        body: req.body?.body,
      },
      req
    );
    return res.status(201).json({
      success: true,
      message: 'Support ticket created',
      data: { ticket },
    });
  } catch (err) {
    return mapSupportError(res, err, 'Failed to create support ticket');
  }
});

supportRouter.get('/tickets/mine', async (req, res) => {
  try {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : undefined;
    const status =
      rawStatus && Object.values(SupportTicketStatus).includes(rawStatus as SupportTicketStatus)
        ? (rawStatus as SupportTicketStatus)
        : undefined;
    const tickets = await supportService.listMine(req.user!.id, status);
    return res.json({ success: true, data: { tickets } });
  } catch (err) {
    return mapSupportError(res, err, 'Failed to list support tickets');
  }
});

supportRouter.get('/tickets/:id', async (req, res) => {
  try {
    const ticket = await supportService.getById(String(req.params.id), req.user!.id, req.user!.role);
    return res.json({ success: true, data: { ticket } });
  } catch (err) {
    return mapSupportError(res, err, 'Failed to load support ticket');
  }
});

supportRouter.post('/tickets/:id/messages', async (req, res) => {
  try {
    const ticket = await supportService.addMessage(
      String(req.params.id),
      req.user!.id,
      req.user!.role,
      {
        body: req.body?.body,
        isInternalNote: Boolean(req.body?.isInternalNote),
      },
      req
    );
    return res.status(201).json({ success: true, message: 'Message added', data: { ticket } });
  } catch (err) {
    return mapSupportError(res, err, 'Failed to add ticket message');
  }
});

adminSupportRouter.use(authenticate, authorize(['ADMIN']));

adminSupportRouter.get('/tickets', async (req, res) => {
  try {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : undefined;
    const rawPriority = typeof req.query.priority === 'string' ? req.query.priority.toUpperCase() : undefined;
    const tickets = await supportService.listAdmin({
      status:
        rawStatus && Object.values(SupportTicketStatus).includes(rawStatus as SupportTicketStatus)
          ? (rawStatus as SupportTicketStatus)
          : undefined,
      priority:
        rawPriority && Object.values(SupportTicketPriority).includes(rawPriority as SupportTicketPriority)
          ? (rawPriority as SupportTicketPriority)
          : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    });
    return res.json({ success: true, data: { tickets } });
  } catch (err) {
    return mapSupportError(res, err, 'Failed to fetch admin support tickets');
  }
});

adminSupportRouter.patch('/tickets/:id', async (req, res) => {
  try {
    const ticket = await supportService.updateTicketAdmin(
      String(req.params.id),
      req.user!.id,
      {
        status: req.body?.status
          ? (String(req.body.status).toUpperCase() as SupportTicketStatus)
          : undefined,
        priority: req.body?.priority
          ? (String(req.body.priority).toUpperCase() as SupportTicketPriority)
          : undefined,
        assignedAdminId: req.body?.assignedAdminId,
      },
      req
    );
    return res.json({ success: true, message: 'Support ticket updated', data: { ticket } });
  } catch (err) {
    return mapSupportError(res, err, 'Failed to update support ticket');
  }
});
