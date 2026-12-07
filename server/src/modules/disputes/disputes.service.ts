import { Request } from 'express';
import {
  AuditAction,
  DisputeReason,
  DisputeStatus,
  PayoutStatus,
  Prisma,
  Role,
} from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { enqueueNotification } from '../../infra/queues';
import { auditService } from '../audit/audit.service';
import { analyticsService } from '../pilot/analytics.service';
import { payoutService } from '../settlements/payout.service';
import { refundService } from '../settlements/refund.service';

const ACTIVE_DISPUTE_STATUSES: DisputeStatus[] = [
  DisputeStatus.OPEN,
  DisputeStatus.UNDER_REVIEW,
  DisputeStatus.AWAITING_EVIDENCE,
];

const RESOLUTION_STATUSES: DisputeStatus[] = [
  DisputeStatus.RESOLVED_REFUND_FULL,
  DisputeStatus.RESOLVED_REFUND_PARTIAL,
  DisputeStatus.RESOLVED_PAYOUT_RELEASED,
  DisputeStatus.DISMISSED,
];

async function generateDisputeCodeInTx(tx: Prisma.TransactionClient): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ seq: bigint }>>`
    SELECT nextval('dispute_code_seq') AS seq
  `;
  const seq = Number(rows[0]?.seq ?? 1);
  const year = new Date().getUTCFullYear();
  return `DSP-${year}-${String(seq).padStart(5, '0')}`;
}

export class DisputesService {
  async openDispute(
    orderId: string,
    userId: string,
    role: Role,
    input: {
      reason: DisputeReason;
      description: string;
      requestedRefundPaise?: number;
      evidenceUrls?: string[];
    },
    req?: Request
  ) {
    if (!Object.values(DisputeReason).includes(input.reason)) {
      throw new Error('VALIDATION:Invalid DisputeReason');
    }
    const description = String(input.description || '').trim();
    if (description.length < 10 || description.length > 3000) {
      throw new Error('VALIDATION:description must be between 10 and 3000 characters');
    }

    if (
      input.requestedRefundPaise !== undefined &&
      (!Number.isInteger(input.requestedRefundPaise) || input.requestedRefundPaise <= 0)
    ) {
      throw new Error('VALIDATION:requestedRefundPaise must be a positive integer');
    }

    let evidenceUrls: string[] = [];
    if (input.evidenceUrls !== undefined) {
      if (!Array.isArray(input.evidenceUrls) || input.evidenceUrls.length > 6) {
        throw new Error('VALIDATION:evidenceUrls must be an array of at most 6 URLs');
      }
      evidenceUrls = input.evidenceUrls
        .map(u => String(u).trim())
        .filter(Boolean)
        .slice(0, 6);
    }

    const result = await prisma.$transaction(async tx => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: {
          produce: { select: { crop: true, managedByFpoId: true } },
          payments: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      });
      if (!order) throw new Error('ORDER_NOT_FOUND');

      const isBuyer = order.buyerId === userId;
      const isSupplier = order.supplierId === userId;
      const isDelegatedFpo = role === Role.FPO && order.produce?.managedByFpoId === userId;
      if (!isBuyer && !isSupplier && !isDelegatedFpo) {
        throw new Error('FORBIDDEN');
      }

      const activeExisting = await tx.dispute.findFirst({
        where: { orderId, status: { in: ACTIVE_DISPUTE_STATUSES } },
      });
      if (activeExisting) {
        throw new Error('ACTIVE_DISPUTE_EXISTS');
      }

      if (
        input.requestedRefundPaise !== undefined &&
        order.payments[0] &&
        input.requestedRefundPaise > order.payments[0].amount
      ) {
        throw new Error('VALIDATION:requestedRefundPaise exceeds order payment amount');
      }

      const againstUserId = isBuyer ? order.supplierId : order.buyerId;
      const disputeCode = await generateDisputeCodeInTx(tx);

      const dispute = await tx.dispute.create({
        data: {
          disputeCode,
          orderId,
          raisedById: userId,
          againstUserId,
          reason: input.reason,
          status: DisputeStatus.OPEN,
          description,
          requestedRefundPaise: input.requestedRefundPaise ?? null,
          evidenceUrls: evidenceUrls.length > 0 ? evidenceUrls : [],
        },
      });

      await tx.disputeTimelineEvent.create({
        data: {
          disputeId: dispute.id,
          actorId: userId,
          actorRole: role,
          eventType: 'DISPUTE_OPENED',
          note: `${disputeCode} opened (${input.reason}): ${description.slice(0, 160)}`,
          isInternal: false,
        },
      });

      // Wire into Phase 4 payout engine: hold any SCHEDULED or FAILED payout immediately
      const payout = await tx.farmerPayout.findUnique({ where: { orderId } });
      let heldPayoutId: string | null = null;
      if (
        payout &&
        (payout.status === PayoutStatus.SCHEDULED ||
          payout.status === PayoutStatus.FAILED ||
          payout.status === PayoutStatus.ON_HOLD)
      ) {
        await tx.farmerPayout.update({
          where: { id: payout.id },
          data: {
            status: PayoutStatus.ON_HOLD,
            failureReason: `Held automatically by open dispute ${disputeCode}`,
          },
        });
        heldPayoutId = payout.id;

        await tx.disputeTimelineEvent.create({
          data: {
            disputeId: dispute.id,
            actorId: null,
            actorRole: Role.ADMIN,
            eventType: 'PAYOUT_HELD',
            note: `FarmerPayout moved to ON_HOLD pending ${disputeCode} resolution.`,
            isInternal: false,
          },
        });
      }

      return { dispute, againstUserId, heldPayoutId, crop: order.produce.crop, supplierId: order.supplierId };
    });

    await auditService.record({
      actorId: userId,
      actorRole: role,
      action: AuditAction.DISPUTE_OPENED,
      entityType: 'Dispute',
      entityId: result.dispute.id,
      metadata: {
        disputeCode: result.dispute.disputeCode,
        orderId,
        reason: result.dispute.reason,
        heldPayoutId: result.heldPayoutId,
      },
      req,
    });

    void analyticsService.trackEvent({
      eventName: 'dispute_opened',
      userId,
      role,
      entityType: 'Dispute',
      entityId: result.dispute.id,
      properties: { reason: result.dispute.reason, orderId },
      requestId: req?.id ? String(req.id) : null,
    });

    if (result.heldPayoutId) {
      await auditService.record({
        actorId: userId,
        actorRole: role,
        action: AuditAction.PAYOUT_HELD,
        entityType: 'FarmerPayout',
        entityId: result.heldPayoutId,
        metadata: {
          orderId,
          disputeCode: result.dispute.disputeCode,
          trigger: 'DISPUTE_OPENED',
        },
        req,
      });

      await enqueueNotification({
        type: 'PAYOUT_HELD',
        orderId,
        recipientId: result.supplierId,
        message: `Payout for ${result.crop} order is held under ${result.dispute.disputeCode}.`,
        payload: { disputeId: result.dispute.id, disputeCode: result.dispute.disputeCode },
      });
    }

    await enqueueNotification({
      type: 'DISPUTE_OPENED',
      orderId,
      recipientId: result.againstUserId,
      message: `Dispute ${result.dispute.disputeCode} opened for ${result.crop} order.`,
      payload: { disputeId: result.dispute.id, disputeCode: result.dispute.disputeCode },
    });

    return await this.getById(result.dispute.id, userId, role);
  }

  async listMine(userId: string, role: Role) {
    const disputes = await prisma.dispute.findMany({
      where: {
        OR: [
          { raisedById: userId },
          { againstUserId: userId },
          ...(role === Role.FPO ? [{ order: { produce: { managedByFpoId: userId } } }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      include: {
        order: {
          select: {
            id: true,
            status: true,
            agreedQuantity: true,
            agreedPrice: true,
            produce: { select: { id: true, crop: true, unit: true } },
            farmerPayout: { select: { id: true, status: true, grossAmountPaise: true, netPayoutPaise: true } },
          },
        },
        raisedBy: { select: { id: true, name: true, role: true } },
        againstUser: { select: { id: true, name: true, role: true } },
        timeline: {
          where: role === Role.ADMIN ? {} : { isInternal: false },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    return disputes;
  }

  async getById(disputeId: string, userId: string, role: Role) {
    const dispute = await prisma.dispute.findUnique({
      where: { id: disputeId },
      include: {
        order: {
          select: {
            id: true,
            status: true,
            agreedQuantity: true,
            agreedPrice: true,
            produce: { select: { id: true, crop: true, unit: true, managedByFpoId: true } },
            payments: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: { id: true, amount: true, refundedAmountPaise: true, status: true },
            },
            farmerPayout: {
              select: { id: true, status: true, grossAmountPaise: true, netPayoutPaise: true, failureReason: true },
            },
            refunds: {
              select: { id: true, amountPaise: true, reason: true, status: true, createdAt: true },
            },
          },
        },
        raisedBy: { select: { id: true, name: true, role: true } },
        againstUser: { select: { id: true, name: true, role: true } },
        assignedAdmin: { select: { id: true, name: true, role: true } },
        timeline: {
          where: role === Role.ADMIN ? {} : { isInternal: false },
          orderBy: { createdAt: 'asc' },
          include: { actor: { select: { id: true, name: true, role: true } } },
        },
      },
    });

    if (!dispute) throw new Error('DISPUTE_NOT_FOUND');

    const isDelegatedFpo = role === Role.FPO && dispute.order.produce?.managedByFpoId === userId;
    if (
      dispute.raisedById !== userId &&
      dispute.againstUserId !== userId &&
      !isDelegatedFpo &&
      role !== Role.ADMIN
    ) {
      throw new Error('FORBIDDEN');
    }

    return dispute;
  }

  async addEvidence(
    disputeId: string,
    userId: string,
    role: Role,
    input: { evidenceUrls?: string[]; note?: string },
    req?: Request
  ) {
    const existing = await this.getById(disputeId, userId, role);
    if (RESOLUTION_STATUSES.includes(existing.status)) {
      throw new Error('DISPUTE_ALREADY_RESOLVED');
    }

    const newUrls = Array.isArray(input.evidenceUrls)
      ? input.evidenceUrls.map(u => String(u).trim()).filter(Boolean)
      : [];
    const note = typeof input.note === 'string' ? input.note.trim() : '';

    if (newUrls.length === 0 && note.length < 3) {
      throw new Error('VALIDATION:Provide evidenceUrls or a note (>=3 chars)');
    }

    const existingUrls = Array.isArray(existing.evidenceUrls)
      ? (existing.evidenceUrls as string[])
      : [];
    const mergedUrls = Array.from(new Set([...existingUrls, ...newUrls])).slice(0, 12);

    await prisma.$transaction(async tx => {
      await tx.dispute.update({
        where: { id: disputeId },
        data: {
          evidenceUrls: mergedUrls,
          status:
            existing.status === DisputeStatus.AWAITING_EVIDENCE
              ? DisputeStatus.UNDER_REVIEW
              : existing.status,
        },
      });

      await tx.disputeTimelineEvent.create({
        data: {
          disputeId,
          actorId: userId,
          actorRole: role,
          eventType: 'EVIDENCE_ADDED',
          note: note || `Added ${newUrls.length} evidence attachment(s).`,
          isInternal: false,
        },
      });
    });

    await auditService.record({
      actorId: userId,
      actorRole: role,
      action: AuditAction.DISPUTE_UPDATED,
      entityType: 'Dispute',
      entityId: disputeId,
      metadata: { addedUrlsCount: newUrls.length },
      req,
    });

    return await this.getById(disputeId, userId, role);
  }

  async listAdmin(opts?: { status?: DisputeStatus; assignedAdminId?: string; q?: string }) {
    const where: Prisma.DisputeWhereInput = {};
    if (opts?.status) where.status = opts.status;
    if (opts?.assignedAdminId) where.assignedAdminId = opts.assignedAdminId;
    if (opts?.q && opts.q.trim()) {
      const q = opts.q.trim();
      where.OR = [
        { disputeCode: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { raisedBy: { name: { contains: q, mode: 'insensitive' } } },
        { againstUser: { name: { contains: q, mode: 'insensitive' } } },
      ];
    }

    return await prisma.dispute.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        order: {
          select: {
            id: true,
            status: true,
            agreedQuantity: true,
            agreedPrice: true,
            produce: { select: { crop: true } },
            payments: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: { id: true, amount: true, refundedAmountPaise: true, status: true },
            },
            farmerPayout: {
              select: { id: true, status: true, grossAmountPaise: true, netPayoutPaise: true, failureReason: true },
            },
          },
        },
        raisedBy: { select: { id: true, name: true, role: true } },
        againstUser: { select: { id: true, name: true, role: true } },
        assignedAdmin: { select: { id: true, name: true, role: true } },
      },
    });
  }

  async assignAdmin(disputeId: string, adminId: string, targetAdminId?: string, req?: Request) {
    const assigneeId = targetAdminId || adminId;
    const targetAdmin = await prisma.user.findUnique({ where: { id: assigneeId } });
    if (!targetAdmin || targetAdmin.role !== Role.ADMIN) {
      throw new Error('VALIDATION:assignedAdminId must reference an ADMIN user');
    }

    const existing = await prisma.dispute.findUnique({ where: { id: disputeId } });
    if (!existing) throw new Error('DISPUTE_NOT_FOUND');

    const updated = await prisma.$transaction(async tx => {
      const nextStatus =
        existing.status === DisputeStatus.OPEN ? DisputeStatus.UNDER_REVIEW : existing.status;
      const d = await tx.dispute.update({
        where: { id: disputeId },
        data: { assignedAdminId: assigneeId, status: nextStatus },
      });
      await tx.disputeTimelineEvent.create({
        data: {
          disputeId,
          actorId: adminId,
          actorRole: Role.ADMIN,
          eventType: 'ADMIN_ASSIGNED',
          note: `Assigned to ${targetAdmin.name}`,
          isInternal: false,
        },
      });
      return d;
    });

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.DISPUTE_UPDATED,
      entityType: 'Dispute',
      entityId: disputeId,
      metadata: { assignedAdminId: assigneeId, status: updated.status },
      req,
    });

    return await this.getById(disputeId, adminId, Role.ADMIN);
  }

  async addAdminNote(
    disputeId: string,
    adminId: string,
    input: { note: string; isInternal?: boolean; nextStatus?: DisputeStatus },
    req?: Request
  ) {
    const note = String(input.note || '').trim();
    if (note.length < 3) {
      throw new Error('VALIDATION:note must be at least 3 characters');
    }

    const existing = await prisma.dispute.findUnique({ where: { id: disputeId } });
    if (!existing) throw new Error('DISPUTE_NOT_FOUND');

    if (input.nextStatus && RESOLUTION_STATUSES.includes(input.nextStatus)) {
      throw new Error('VALIDATION:Use /resolve endpoint to close disputes with financial settlement');
    }

    await prisma.$transaction(async tx => {
      if (input.nextStatus && ACTIVE_DISPUTE_STATUSES.includes(input.nextStatus)) {
        await tx.dispute.update({
          where: { id: disputeId },
          data: { status: input.nextStatus },
        });
      }
      await tx.disputeTimelineEvent.create({
        data: {
          disputeId,
          actorId: adminId,
          actorRole: Role.ADMIN,
          eventType: input.isInternal ? 'INTERNAL_NOTE' : 'ADMIN_COMMENT',
          note,
          isInternal: Boolean(input.isInternal),
        },
      });
    });

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.DISPUTE_UPDATED,
      entityType: 'Dispute',
      entityId: disputeId,
      metadata: { isInternal: Boolean(input.isInternal), nextStatus: input.nextStatus },
      req,
    });

    return await this.getById(disputeId, adminId, Role.ADMIN);
  }

  async resolveDispute(
    disputeId: string,
    adminId: string,
    input: {
      resolution: DisputeStatus;
      refundAmountPaise?: number;
      resolutionNotes: string;
      releasePayoutNow?: boolean;
    },
    req?: Request
  ) {
    if (!RESOLUTION_STATUSES.includes(input.resolution)) {
      throw new Error(
        'VALIDATION:resolution must be RESOLVED_REFUND_FULL, RESOLVED_REFUND_PARTIAL, RESOLVED_PAYOUT_RELEASED, or DISMISSED'
      );
    }
    const resolutionNotes = String(input.resolutionNotes || '').trim();
    if (resolutionNotes.length < 5) {
      throw new Error('VALIDATION:resolutionNotes (>=5 chars) is required');
    }

    const outcome = await prisma.$transaction(async tx => {
      const dispute = await tx.dispute.findUnique({
        where: { id: disputeId },
        include: {
          order: { select: { id: true, buyerId: true, supplierId: true, produce: { select: { crop: true } } } },
        },
      });
      if (!dispute) throw new Error('DISPUTE_NOT_FOUND');
      if (RESOLUTION_STATUSES.includes(dispute.status)) {
        throw new Error('DISPUTE_ALREADY_RESOLVED');
      }

      let resolvedRefundPaise = 0;
      let payoutToExecuteId: string | null = null;
      let unheldPayoutId: string | null = null;

      if (
        input.resolution === DisputeStatus.RESOLVED_REFUND_FULL ||
        input.resolution === DisputeStatus.RESOLVED_REFUND_PARTIAL
      ) {
        if (input.resolution === DisputeStatus.RESOLVED_REFUND_PARTIAL && !input.refundAmountPaise) {
          throw new Error('VALIDATION:refundAmountPaise is required for RESOLVED_REFUND_PARTIAL');
        }
        const refund = await refundService.executeDisputeResolutionRefundInTx(tx, {
          orderId: dispute.orderId,
          adminId,
          disputeCode: dispute.disputeCode,
          amountPaise:
            input.resolution === DisputeStatus.RESOLVED_REFUND_PARTIAL
              ? input.refundAmountPaise
              : undefined,
          notes: resolutionNotes,
          idempotencyKey: `dispute-resolve-refund-${dispute.id}`,
        });
        resolvedRefundPaise = refund.amountPaise;

        if (input.resolution === DisputeStatus.RESOLVED_REFUND_PARTIAL) {
          const remainingPayout = await tx.farmerPayout.findUnique({
            where: { orderId: dispute.orderId },
          });
          if (remainingPayout && remainingPayout.status === PayoutStatus.SCHEDULED) {
            payoutToExecuteId = input.releasePayoutNow ? remainingPayout.id : null;
          }
        }
      } else {
        // RESOLVED_PAYOUT_RELEASED or DISMISSED -> release hold on any ON_HOLD FarmerPayout
        const payout = await tx.farmerPayout.findUnique({ where: { orderId: dispute.orderId } });
        if (payout && payout.status === PayoutStatus.ON_HOLD) {
          await tx.farmerPayout.update({
            where: { id: payout.id },
            data: { status: PayoutStatus.SCHEDULED, failureReason: null },
          });
          unheldPayoutId = payout.id;
          payoutToExecuteId = input.releasePayoutNow ? payout.id : null;

          await tx.disputeTimelineEvent.create({
            data: {
              disputeId,
              actorId: adminId,
              actorRole: Role.ADMIN,
              eventType: 'PAYOUT_UNHELD',
              note: `FarmerPayout hold cleared upon ${input.resolution}.`,
              isInternal: false,
            },
          });
        }
      }

      const updatedDispute = await tx.dispute.update({
        where: { id: disputeId },
        data: {
          status: input.resolution,
          assignedAdminId: dispute.assignedAdminId ?? adminId,
          resolvedRefundPaise,
          resolutionNotes,
          resolvedAt: new Date(),
        },
      });

      await tx.disputeTimelineEvent.create({
        data: {
          disputeId,
          actorId: adminId,
          actorRole: Role.ADMIN,
          eventType: 'DISPUTE_RESOLVED',
          note: `Resolved as ${input.resolution}${
            resolvedRefundPaise > 0 ? ` (Refund Rs ${(resolvedRefundPaise / 100).toFixed(2)})` : ''
          }: ${resolutionNotes}`,
          isInternal: false,
        },
      });

      return {
        dispute: updatedDispute,
        buyerId: dispute.order.buyerId,
        supplierId: dispute.order.supplierId,
        crop: dispute.order.produce.crop,
        resolvedRefundPaise,
        unheldPayoutId,
        payoutToExecuteId,
      };
    });

    if (outcome.payoutToExecuteId) {
      try {
        await payoutService.executePayoutTransfer(
          outcome.payoutToExecuteId,
          adminId,
          Role.ADMIN,
          req,
          { allowUnhold: true }
        );
      } catch {
        // Leave payout in SCHEDULED state so settlement batch/retry picks it up cleanly
      }
    }

    await auditService.record({
      actorId: adminId,
      actorRole: Role.ADMIN,
      action: AuditAction.DISPUTE_RESOLVED,
      entityType: 'Dispute',
      entityId: disputeId,
      metadata: {
        disputeCode: outcome.dispute.disputeCode,
        orderId: outcome.dispute.orderId,
        resolution: input.resolution,
        resolvedRefundPaise: outcome.resolvedRefundPaise,
        unheldPayoutId: outcome.unheldPayoutId,
      },
      req,
    });

    if (outcome.unheldPayoutId) {
      await auditService.record({
        actorId: adminId,
        actorRole: Role.ADMIN,
        action: AuditAction.PAYOUT_APPROVED,
        entityType: 'FarmerPayout',
        entityId: outcome.unheldPayoutId,
        metadata: { disputeCode: outcome.dispute.disputeCode },
        req,
      });
    }

    for (const recipientId of new Set([outcome.buyerId, outcome.supplierId])) {
      await enqueueNotification({
        type: 'DISPUTE_RESOLVED',
        orderId: outcome.dispute.orderId,
        recipientId,
        message: `${outcome.dispute.disputeCode} (${outcome.crop}) resolved: ${input.resolution}.`,
        payload: {
          disputeId,
          disputeCode: outcome.dispute.disputeCode,
          resolution: input.resolution,
          resolvedRefundPaise: outcome.resolvedRefundPaise,
        },
      });
    }

    if (outcome.resolvedRefundPaise > 0) {
      await enqueueNotification({
        type: 'REFUND_PROCESSED',
        orderId: outcome.dispute.orderId,
        recipientId: outcome.buyerId,
        message: `Dispute refund of Rs ${(outcome.resolvedRefundPaise / 100).toFixed(2)} processed for ${outcome.dispute.disputeCode}.`,
        payload: { disputeId, refundAmountPaise: outcome.resolvedRefundPaise },
      });
    }

    return await this.getById(disputeId, adminId, Role.ADMIN);
  }
}

export const disputesService = new DisputesService();
