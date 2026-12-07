import type { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { Role } from '@prisma/client';
import { ENV } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from './prisma';

export interface SocketUser {
  id: string;
  role: Role;
  name: string;
}

interface AuthedSocket extends Socket {
  data: {
    user?: SocketUser;
  };
}

let io: SocketIOServer | null = null;

function extractToken(socket: Socket): string | null {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.replace(/^Bearer\s+/i, '').trim();
  }
  const authHeader = socket.handshake.headers?.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const queryToken = socket.handshake.query?.token;
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return queryToken.trim();
  }
  return null;
}

export function initSocketServer(httpServer: HttpServer): SocketIOServer {
  if (io) return io;

  io = new SocketIOServer(httpServer, {
    cors: {
      origin: ENV.CORS_ORIGINS,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  io.use(async (socket: AuthedSocket, next) => {
    try {
      const token = extractToken(socket);
      if (!token) {
        return next(new Error('UNAUTHORIZED'));
      }
      if (!ENV.JWT_SECRET) {
        return next(new Error('UNAUTHORIZED'));
      }
      const decoded = jwt.verify(token, ENV.JWT_SECRET, {
        algorithms: ['HS256'],
      }) as unknown as {
        userId?: string;
        id?: string;
        role?: Role;
      };
      const resolvedUserId = decoded.userId || decoded.id;
      if (!resolvedUserId) {
        return next(new Error('UNAUTHORIZED'));
      }
      const user = await prisma.user.findUnique({
        where: { id: resolvedUserId },
        select: { id: true, role: true, name: true, isSuspended: true, deletedAt: true, anonymizedAt: true },
      });
      if (!user) {
        return next(new Error('UNAUTHORIZED'));
      }
      if (user.deletedAt || user.anonymizedAt) {
        return next(new Error('ACCOUNT_DELETED'));
      }
      if (user.isSuspended) {
        return next(new Error('ACCOUNT_SUSPENDED'));
      }

      socket.data.user = { id: user.id, role: user.role, name: user.name };
      return next();
    } catch {
      return next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket: AuthedSocket) => {
    const user = socket.data.user;
    if (!user) {
      socket.disconnect(true);
      return;
    }

    void socket.join(`user:${user.id}`);

    socket.on(
      'join_order_room',
      async (
        payload: { orderId?: string },
        ack?: (res: { ok: boolean; room?: string; error?: string }) => void
      ) => {
        try {
          const orderId = typeof payload?.orderId === 'string' ? payload.orderId.trim() : '';
          if (!orderId) {
            ack?.({ ok: false, error: 'VALIDATION:orderId is required' });
            return;
          }
          const { chatService } = await import('../modules/chat/chat.service');
          await chatService.assertOrderChatAccess(orderId, user.id, user.role);
          const roomName = `order:${orderId}`;
          await socket.join(roomName);
          ack?.({ ok: true, room: roomName });
        } catch (err: any) {
          const msg = err?.message || 'FORBIDDEN';
          socket.emit('error_event', { code: msg });
          ack?.({ ok: false, error: msg });
        }
      }
    );

    socket.on(
      'send_message',
      async (
        payload: { orderId?: string; body?: string; attachmentUrl?: string },
        ack?: (res: { ok: boolean; message?: unknown; error?: string }) => void
      ) => {
        try {
          const orderId = typeof payload?.orderId === 'string' ? payload.orderId.trim() : '';
          if (!orderId) {
            ack?.({ ok: false, error: 'VALIDATION:orderId is required' });
            return;
          }
          const { chatService } = await import('../modules/chat/chat.service');
          const result = await chatService.sendMessage(orderId, user.id, user.role, {
            body: String(payload?.body ?? ''),
            attachmentUrl: payload?.attachmentUrl,
          });
          ack?.({ ok: true, message: result.message });
        } catch (err: any) {
          const msg = err?.message || 'SEND_FAILED';
          socket.emit('error_event', { code: msg });
          ack?.({ ok: false, error: msg });
        }
      }
    );

    socket.on('typing', (payload: { orderId?: string; isTyping?: boolean }) => {
      const orderId = typeof payload?.orderId === 'string' ? payload.orderId.trim() : '';
      if (!orderId) return;
      const roomName = `order:${orderId}`;
      if (socket.rooms.has(roomName)) {
        socket.to(roomName).emit('typing', {
          orderId,
          userId: user.id,
          name: user.name,
          isTyping: Boolean(payload.isTyping),
        });
      }
    });

    socket.on('disconnect', () => {
      logger.debug({ userId: user.id, socketId: socket.id }, 'Socket disconnected');
    });
  });

  logger.info('Socket.IO server initialized');
  return io;
}

export function getSocketServer(): SocketIOServer | null {
  return io;
}

export function emitToOrderRoom(orderId: string, event: string, payload: unknown): void {
  io?.to(`order:${orderId}`).emit(event, payload);
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  io?.to(`user:${userId}`).emit(event, payload);
}

export async function closeSocketServer(): Promise<void> {
  if (!io) return;
  await new Promise<void>(resolve => {
    io?.close(() => resolve());
  });
  io = null;
}
