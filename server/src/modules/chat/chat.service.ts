import { Request } from 'express';
import { AuditAction, ChatRoomStatus, OrderStatus, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { incrementWithWindow } from '../../infra/redis';
import { emitToOrderRoom, emitToUser } from '../../infra/socket';
import { auditService } from '../audit/audit.service';
import { redactContactDetails } from './piiSanitizer';
import { getMaskedCallProvider } from './providers/maskedCallFactory';

const TERMINAL_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.DELIVERED,
  OrderStatus.PICKED_UP,
  OrderStatus.CANCELLED,
  OrderStatus.NO_SHOW,
];
const ROOM_CLOSE_GRACE_MS = 48 * 3600 * 1000;
const MAX_MASKED_CALLS_PER_HOUR = 5;

export class ChatService {
  private async loadAuthorizedOrder(orderId: string, userId: string, role: Role) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        produce: { select: { id: true, crop: true, managedByFpoId: true } },
        buyer: { select: { id: true, name: true, phone: true, role: true } },
        supplier: { select: { id: true, name: true, phone: true, role: true } },
        events: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!order) {
      throw new Error('ORDER_NOT_FOUND');
    }

    const isDelegatedFpo = role === Role.FPO && order.produce?.managedByFpoId === userId;
    if (order.buyerId !== userId && order.supplierId !== userId && !isDelegatedFpo && role !== Role.ADMIN) {
      throw new Error('FORBIDDEN');
    }

    return order;
  }

  async assertOrderChatAccess(orderId: string, userId: string, role: Role) {
    const order = await this.loadAuthorizedOrder(orderId, userId, role);

    let room = await prisma.orderChatRoom.findUnique({ where: { orderId } });
    if (!room) {
      try {
        room = await prisma.orderChatRoom.create({
          data: {
            orderId,
            buyerId: order.buyerId,
            supplierId: order.supplierId,
            status: ChatRoomStatus.ACTIVE,
          },
        });
      } catch (err: any) {
        if (err?.code !== 'P2002') throw err;
        room = await prisma.orderChatRoom.findUniqueOrThrow({ where: { orderId } });
      }
    }

    if (room.status === ChatRoomStatus.ACTIVE && TERMINAL_ORDER_STATUSES.includes(order.status)) {
      const terminalSince = order.events[0]?.createdAt ?? order.updatedAt;
      if (Date.now() - terminalSince.getTime() > ROOM_CLOSE_GRACE_MS) {
        room = await prisma.orderChatRoom.update({
          where: { id: room.id },
          data: { status: ChatRoomStatus.CLOSED, closedAt: new Date() },
        });
      }
    }

    return { order, room };
  }

  async getRoomHistory(orderId: string, userId: string, role: Role, limit = 50, before?: string) {
    const { order, room } = await this.assertOrderChatAccess(orderId, userId, role);
    const take = Math.min(100, Math.max(1, Number(limit) || 50));

    const where: Record<string, unknown> = { roomId: room.id };
    if (before) {
      const parsedBefore = new Date(before);
      if (!Number.isNaN(parsedBefore.getTime())) {
        where.createdAt = { lt: parsedBefore };
      }
    }

    const messages = await prisma.chatMessage.findMany({
      where,
      orderBy: { createdAt: 'asc' },
      take,
      include: {
        sender: { select: { id: true, name: true, role: true } },
      },
    });

    const unreadCount = await prisma.chatMessage.count({
      where: { roomId: room.id, senderId: { not: userId }, readAt: null },
    });

    return {
      room: {
        id: room.id,
        orderId: room.orderId,
        status: room.status,
        closedAt: room.closedAt,
        crop: order.produce.crop,
        orderStatus: order.status,
        counterparty:
          userId === order.buyerId
            ? { id: order.supplier.id, name: order.supplier.name, role: order.supplier.role }
            : { id: order.buyer.id, name: order.buyer.name, role: order.buyer.role },
      },
      unreadCount,
      messages,
    };
  }

  async sendMessage(
    orderId: string,
    senderId: string,
    role: Role,
    input: { body: string; attachmentUrl?: string },
    req?: Request
  ) {
    const rawBody = typeof input.body === 'string' ? input.body.trim() : '';
    if (!rawBody || rawBody.length > 2000) {
      throw new Error('VALIDATION:Message body must be between 1 and 2000 characters');
    }

    if (input.attachmentUrl !== undefined && input.attachmentUrl !== null && input.attachmentUrl !== '') {
      if (
        typeof input.attachmentUrl !== 'string' ||
        input.attachmentUrl.length > 500 ||
        !/^(https?:\/\/|\/uploads\/)/i.test(input.attachmentUrl)
      ) {
        throw new Error('VALIDATION:attachmentUrl must be a valid upload path or HTTP(S) URL');
      }
    }

    const { order, room } = await this.assertOrderChatAccess(orderId, senderId, role);
    if (room.status !== ChatRoomStatus.ACTIVE) {
      throw new Error('CHAT_ROOM_CLOSED');
    }

    const sanitized = redactContactDetails(rawBody);

    const message = await prisma.chatMessage.create({
      data: {
        roomId: room.id,
        senderId,
        body: sanitized.sanitizedText,
        originalRedacted: sanitized.originalRedacted,
        attachmentUrl: input.attachmentUrl?.trim() || null,
      },
      include: {
        sender: { select: { id: true, name: true, role: true } },
      },
    });

    if (sanitized.originalRedacted) {
      await auditService.record({
        actorId: senderId,
        actorRole: role,
        action: AuditAction.CHAT_MESSAGE_FLAGGED,
        entityType: 'ChatMessage',
        entityId: message.id,
        metadata: {
          orderId,
          roomId: room.id,
          redactedTypes: sanitized.redactedTypes,
        },
        req,
      });
    }

    const socketPayload = { orderId, roomId: room.id, message };
    emitToOrderRoom(orderId, 'new_message', socketPayload);

    const recipientId =
      senderId === order.buyerId ? order.supplierId : order.buyerId;
    if (recipientId && recipientId !== senderId) {
      emitToUser(recipientId, 'new_message', socketPayload);
      // Enqueue/dispatch chat notification best-effort
      try {
        const { enqueueNotification } = await import('../../infra/queues');
        await enqueueNotification({
          type: 'ORDER_CHAT_MESSAGE',
          orderId,
          recipientId,
          title: `New message on ${order.produce.crop} order`,
          message: sanitized.sanitizedText.slice(0, 140),
          payload: { orderId, messageId: message.id },
        });
      } catch {
        // Non-blocking notification failure
      }
    }

    return {
      room,
      message,
      redacted: sanitized.originalRedacted,
      redactedTypes: sanitized.redactedTypes,
    };
  }

  async markMessagesRead(orderId: string, userId: string, role: Role) {
    const { room } = await this.assertOrderChatAccess(orderId, userId, role);
    const now = new Date();
    const updated = await prisma.chatMessage.updateMany({
      where: {
        roomId: room.id,
        senderId: { not: userId },
        readAt: null,
      },
      data: { readAt: now },
    });

    if (updated.count > 0) {
      emitToOrderRoom(orderId, 'messages_read', {
        orderId,
        roomId: room.id,
        readBy: userId,
        readAt: now.toISOString(),
      });
    }

    return { markedCount: updated.count, readAt: now.toISOString() };
  }

  async initiateMaskedCall(orderId: string, callerId: string, role: Role, req?: Request) {
    const order = await this.loadAuthorizedOrder(orderId, callerId, role);
    if (role !== Role.ADMIN && callerId !== order.buyerId && callerId !== order.supplierId) {
      throw new Error('FORBIDDEN_MASKED_CALL');
    }

    const caller = callerId === order.buyerId ? order.buyer : order.supplier;
    const callee = callerId === order.buyerId ? order.supplier : order.buyer;

    if (!caller.phone || !callee.phone) {
      throw new Error('PHONE_UNAVAILABLE:Both parties require verified phone numbers for masked calling');
    }

    const rateKey = `masked-call:${orderId}:${callerId}`;
    const callCount = await incrementWithWindow(rateKey, 3600);
    if (callCount > MAX_MASKED_CALLS_PER_HOUR) {
      throw new Error('RATE_LIMITED:Maximum 5 masked calls allowed per order per hour');
    }

    const provider = getMaskedCallProvider();
    const callRes = await provider.initiateCall({
      orderId,
      callerPhone: caller.phone,
      calleePhone: callee.phone,
      maxDurationSeconds: 900,
    });

    const session = await prisma.maskedCallSession.create({
      data: {
        orderId,
        callerId: caller.id,
        calleeId: callee.id,
        provider: callRes.provider,
        providerSessionId: callRes.providerSessionId,
        virtualNumber: callRes.virtualNumber,
        expiresAt: callRes.expiresAt,
        status: callRes.status,
      },
    });

    await auditService.record({
      actorId: callerId,
      actorRole: role,
      action: AuditAction.MASKED_CALL_INITIATED,
      entityType: 'MaskedCallSession',
      entityId: session.id,
      metadata: {
        orderId,
        provider: callRes.provider,
        virtualNumber: callRes.virtualNumber,
      },
      req,
    });

    // Return ONLY the bridge virtual number and metadata; never leak raw phone numbers.
    return {
      sessionId: session.id,
      orderId: session.orderId,
      provider: session.provider,
      virtualNumber: session.virtualNumber,
      expiresAt: session.expiresAt,
      status: session.status,
      disclaimer: 'Phone numbers remain masked. Bridge expires in 15 minutes.',
    };
  }
}

export const chatService = new ChatService();
