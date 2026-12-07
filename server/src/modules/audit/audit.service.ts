import { Request } from 'express';
import { AuditAction, Prisma, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { logger } from '../../config/logger';

export interface AuditInput {
  actorId?: string | null;
  actorRole?: Role | null;
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  metadata?: Prisma.InputJsonValue;
  req?: Request;
}

export class AuditService {
  async record(input: AuditInput): Promise<void> {
    try {
      const ipAddress = input.req
        ? (input.req.ip || input.req.socket?.remoteAddress || null)
        : null;
      const userAgent = input.req?.get('user-agent') || null;
      const requestId = input.req?.requestId || null;

      await prisma.auditLog.create({
        data: {
          actorId: input.actorId || null,
          actorRole: input.actorRole || null,
          action: input.action,
          entityType: input.entityType,
          entityId: input.entityId || null,
          metadata: input.metadata,
          ipAddress,
          userAgent,
          requestId,
        },
      });
    } catch (err: any) {
      logger.warn({ err: err?.message, action: input.action }, 'Failed to write AuditLog record');
    }
  }

  async listLogs(filters: {
    action?: AuditAction;
    actorId?: string;
    entityType?: string;
    from?: Date;
    to?: Date;
    page: number;
    limit: number;
  }) {
    const where: Prisma.AuditLogWhereInput = {};
    if (filters.action) where.action = filters.action;
    if (filters.actorId) where.actorId = filters.actorId;
    if (filters.entityType) where.entityType = filters.entityType;
    if (filters.from || filters.to) {
      where.createdAt = {
        ...(filters.from ? { gte: filters.from } : {}),
        ...(filters.to ? { lte: filters.to } : {}),
      };
    }

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
        include: {
          actor: { select: { id: true, name: true, email: true, phone: true, role: true } },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);

    return {
      logs,
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.ceil(total / filters.limit),
      },
    };
  }
}

export const auditService = new AuditService();
