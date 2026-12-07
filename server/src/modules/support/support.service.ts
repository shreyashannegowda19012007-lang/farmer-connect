import { Request } from 'express';
import {
  AuditAction,
  Prisma,
  Role,
  SupportTicketPriority,
  SupportTicketStatus,
} from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { enqueueNotification } from '../../infra/queues';
import { auditService } from '../audit/audit.service';

async function generateTicketCodeInTx(tx: Prisma.TransactionClient): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ seq: bigint }>>`
    SELECT nextval('support_ticket_seq') AS seq
  `;
  const seq = Number(rows[0]?.seq ?? 1);
  const year = new Date().getUTCFullYear();
  return `SUP-${year}-${String(seq).padStart(5, '0')}`;
}

export class SupportService {
  async createTicket(
    userId: string,
    role: Role,
    input: {
      subject: string;
      category: string;
      priority?: SupportTicketPriority;
      orderId?: string;
      disputeId?: string;
      body: string;
    },
    req?: Request
  ) {
    const subject = String(input.subject || '').trim();
    const category = String(input.category || '').trim();
    const body = String(input.body || '').trim();
    if (subject.length < 4 || subject.length > 200) {
      throw new Error('VALIDATION:subject must be between 4 and 200 characters');
    }
    if (!category || category.length > 80) {
      throw new Error('VALIDATION:category is required');
    }
    if (body.length < 5 || body.length > 3000) {
      throw new Error('VALIDATION:body must be between 5 and 3000 characters');
    }

    const priority =
      input.priority && Object.values(SupportTicketPriority).includes(input.priority)
        ? input.priority
        : SupportTicketPriority.MEDIUM;

    const ticket = await prisma.$transaction(async tx => {
      if (input.orderId) {
        const order = await tx.order.findUnique({ where: { id: input.orderId } });
        if (!order) throw new Error('ORDER_NOT_FOUND');
      }
      if (input.disputeId) {
        const dispute = await tx.dispute.findUnique({ where: { id: input.disputeId } });
        if (!dispute) throw new Error('DISPUTE_NOT_FOUND');
      }

      const ticketCode = await generateTicketCodeInTx(tx);
      return await tx.supportTicket.create({
        data: {
          ticketCode,
          userId,
          orderId: input.orderId || null,
          disputeId: input.disputeId || null,
          subject,
          category,
          priority,
          status: SupportTicketStatus.OPEN,
          messages: {
            create: [{ senderId: userId, body, isInternalNote: false }],
          },
        },
        include: {
          user: { select: { id: true, name: true, role: true } },
          messages: {
            orderBy: { createdAt: 'asc' },
            include: { sender: { select: { id: true, name: true, role: true } } },
          },
        },
      });
    });

    await auditService.record({
      actorId: userId,
      actorRole: role,
      action: AuditAction.SUPPORT_TICKET_CREATED,
      entityType: 'SupportTicket',
      entityId: ticket.id,
      metadata: { ticketCode: ticket.ticketCode, category, priority },
      req,
    });

    return ticket;
  }

  async listMine(userId: string, status?: SupportTicketStatus) {
    const where: Prisma.SupportTicketWhereInput = { userId };
    if (status) where.status = status;

    return await prisma.supportTicket.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      include: {
        order: { select: { id: true, status: true, produce: { select: { crop: true } } } },
        dispute: { select: { id: true, disputeCode: true, status: true } },
        assignedAdmin: { select: { id: true, name: true, role: true } },
        messages: {
          where: { isInternalNote: false },
          orderBy: { createdAt: 'asc' },
          include: { sender: { select: { id: true, name: true, role: true } } },
        },
      },
    });
  }

  async getById(ticketId: string, userId: string, role: Role) {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        user: { select: { id: true, name: true, role: true } },
        order: { select: { id: true, status: true, produce: { select: { crop: true } } } },
        dispute: { select: { id: true, disputeCode: true, status: true } },
        assignedAdmin: { select: { id: true, name: true, role: true } },
        messages: {
          where: role === Role.ADMIN ? {} : { isInternalNote: false },
          orderBy: { createdAt: 'asc' },
          include: { sender: { select: { id: true, name: true, role: true } } },
        },
      },
    });
    if (!ticket) throw new Error('TICKET_NOT_FOUND');
    if (ticket.userId !== userId && role !== Role.ADMIN) {
      throw new Error('FORBIDDEN');
    }
    return ticket;
  }

  async addMessage(
    ticketId: string,
    userId: string,
    role: Role,
    input: { body: string; isInternalNote?: boolean },
    req?: Request
  ) {
    const body = String(input.body || '').trim();
    if (body.length < 2 || body.length > 3000) {
      throw new Error('VALIDATION:body must be between 2 and 3000 characters');
    }

    const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
    if (!ticket) throw new Error('TICKET_NOT_FOUND');
    if (ticket.userId !== userId && role !== Role.ADMIN) {
      throw new Error('FORBIDDEN');
    }

    const isInternalNote = role === Role.ADMIN ? Boolean(input.isInternalNote) : false;

    await prisma.$transaction(async tx => {
      await tx.supportMessage.create({
        data: { ticketId, senderId: userId, body, isInternalNote },
      });

      const nextStatus =
        role === Role.ADMIN && !isInternalNote && ticket.status === SupportTicketStatus.OPEN
          ? SupportTicketStatus.IN_PROGRESS
          : ticket.status;

      await tx.supportTicket.update({
        where: { id: ticketId },
        data: { status: nextStatus },
      });
    });

    await auditService.record({
      actorId: userId,
      actorRole: role,
      action: AuditAction.SUPPORT_TICKET_UPDATED,
      entityType: 'SupportTicket',
      entityId: ticketId,
      metadata: { isInternalNote },
      req,
    });

    if (role === Role.ADMIN && !isInternalNote && ticket.userId !== userId) {
      await enqueueNotification({
        type: 'SUPPORT_TICKET_UPDATED',
        recipientId: ticket.userId,
        orderId: ticket.orderId || undefined,
        message: `Support replied on ${ticket.ticketCode}: ${body.slice(0, 120)}`,
        payload: { ticketId, ticketCode: ticket.ticketCode },
      });
    }

    return await this.getById(ticketId, userId, role);
  }

  async listAdmin(opts?: {
    status?: SupportTicketStatus;
    priority?: SupportTicketPriority;
    q?: string;
  }) {
    const where: Prisma.SupportTicketWhereInput = {};
    if (opts?.status) where.status = opts.status;
    if (opts?.priority) where.priority = opts.priority;
    if (opts?.q && opts.q.trim()) {
      const q = opts.q.trim();
      where.OR = [
        { ticketCode: { contains: q, mode: 'insensitive' } },
        { subject: { contains: q, mode: 'insensitive' } },
        { user: { name: { contains: q, mode: 'insensitive' } } },
      ];
    }

    return await prisma.supportTicket.findMany({
      where,
      orderBy: [{ priority: 'desc' }, { updatedAt: 'desc' }],
      take: 100,
      include: {
        user: { select: { id: true, name: true, role: true } },
        order: { select: { id: true, status: true, produce: { select: { crop: true } } } },
        dispute: { select: { id: true, disputeCode: true, status: true } },
        assignedAdmin: { select: { id: true, name: true, role: true } },
        messages: {
          orderBy: { createdAt: 'asc' },
          include: { sender: { select: { id: true, name: true, role: true } } },
        },
      },
    });
  }

  async updateTicketAdmin(
    ticketId: string,
    adminId: string,
    input: {
      status?: SupportTicketStatus;
      priority?: SupportTicketPriority;
      assignedAdminId?: string | null;
    },
    req?: Request
  ) {
    const existing = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
    if (!existing) throw new Error('TICKET_NOT_FOUND');

    const updateData: Prisma.SupportTicketUpdateInput = {};
    if (input.status) {
      if (!Object.values(SupportTicketStatus).includes(input.status)) {
        throw new Error('VALIDATION:Invalid SupportTicketStatus');
      }
      updateData.status = input.status;
    }
    if (input.priority) {
      if (!Object.values(SupportTicketPriority).includes(input.priority)) {
        throw new Error('VALIDATION:Invalid SupportTicketPriority');
      }
      updateData.priority = input.priority;
    }
    if (input.assignedAdminId !== undefined) {
      if (input.assignedAdminId) {
        const assignee = await prisma.user.findUnique({ where: { id: input.assignedAdminId } });
        if (!assignee || assignee.role !== Role.ADMIN) {
          throw new Error('VALIDATION:assignedAdminId must reference an ADMIN user');
        }
        updateData.assignedAdmin = { connect: { id: input.assignedAdminId } };
      } else {
        updateData.assignedAdmin = { disconnect: true };
      }
    }

    const updated = await prisma.supportTicket.update({
      where: { id: ticketId },
      data: updateData,
    });

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.SUPPORT_TICKET_UPDATED,
      entityType: 'SupportTicket',
      entityId: ticketId,
      metadata: {
        status: updated.status,
        priority: updated.priority,
        assignedAdminId: updated.assignedAdminId,
      },
      req,
    });

    if (input.status && input.status !== existing.status) {
      await enqueueNotification({
        type: 'SUPPORT_TICKET_UPDATED',
        recipientId: existing.userId,
        message: `${existing.ticketCode} status updated to ${updated.status}.`,
        payload: { ticketId, ticketCode: existing.ticketCode, status: updated.status },
      });
    }

    return await this.getById(ticketId, adminId, Role.ADMIN);
  }
}

export const supportService = new SupportService();
