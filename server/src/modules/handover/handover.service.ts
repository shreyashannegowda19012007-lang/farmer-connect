import crypto from 'crypto';
import { Request } from 'express';
import {
  AuditAction,
  FulfillmentMode,
  OrderStatus,
  Prisma,
  ProduceStatus,
  RefundReason,
  Role,
} from '@prisma/client';
import { ENV } from '../../config/env';
import { prisma } from '../../infra/prisma';
import { enqueueNotification } from '../../infra/queues';
import { auditService } from '../audit/audit.service';
import { analyticsService } from '../pilot/analytics.service';
import { forecastingService } from '../ai/forecasting/forecasting.service';
import { escrowService } from '../escrow/escrow.service';
import { calculateOrderGrossPaise, calculatePolicyCancellationSplit } from '../payments/feeCalculator';
import { isValidCoordinates, roundQuantity } from '../../utils/validation';

function getHandoverKeySeed(): string {
  const secret = ENV.JWT_SECRET || process.env.JWT_SECRET;
  if (!secret || secret.trim() === '') {
    throw new Error('JWT_SECRET_MISSING');
  }
  return secret;
}

function hashOtp(orderId: string, otp: string): string {
  return crypto
    .createHmac('sha256', getHandoverKeySeed())
    .update(`${orderId}:${otp}`)
    .digest('hex');
}

function encryptOtp(otp: string): string {
  const key = crypto.createHash('sha256').update(getHandoverKeySeed()).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(otp, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptOtp(payload: string | null | undefined): string | null {
  if (!payload) return null;
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, dataHex] = parts;
  const key = crypto.createHash('sha256').update(getHandoverKeySeed()).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
}

function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

function safeEqualHexOrUtf8(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function canActAsOrderSupplier(
  actorId: string,
  actorRole: Role,
  order: { supplierId: string; produce: { managedByFpoId: string | null } }
): Promise<boolean> {
  if (actorRole === Role.ADMIN || order.supplierId === actorId) return true;
  if (actorRole === Role.FPO) {
    if (order.produce?.managedByFpoId === actorId) return true;
    const mem = await prisma.fpoMembership.findUnique({
      where: { fpoUserId_farmerUserId: { fpoUserId: actorId, farmerUserId: order.supplierId } },
    });
    return Boolean(mem && mem.status === 'ACTIVE');
  }
  return false;
}

export class HandoverService {
  async ensureHandoverRecordInTx(
    tx: Prisma.TransactionClient,
    orderId: string
  ): Promise<{ created: boolean; record: Awaited<ReturnType<typeof tx.handoverRecord.create>> }> {
    const existing = await tx.handoverRecord.findUnique({ where: { orderId } });
    if (existing) {
      return { created: false, record: existing };
    }

    const otp = generateSixDigitOtp();
    const ttlMinutes = ENV.HANDOVER_OTP_TTL_MINUTES || 1440;
    const otpExpiresAt = new Date(Date.now() + ttlMinutes * 60_000);
    const qrToken = `fc:handover:${orderId}:${crypto.randomBytes(12).toString('hex')}`;

    const record = await tx.handoverRecord.create({
      data: {
        orderId,
        pickupOtpHash: hashOtp(orderId, otp),
        pickupOtpCiphertext: encryptOtp(otp),
        qrToken,
        otpExpiresAt,
      },
    });
    return { created: true, record };
  }

  async getTravellerHandoverPass(orderId: string, actorId: string, actorRole: Role, req?: Request) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        handoverRecord: true,
        produce: { select: { crop: true, pickupPointName: true, pickupInstructions: true } },
      },
    });
    if (!order) throw new Error('ORDER_NOT_FOUND');
    if (order.fulfillmentMode !== FulfillmentMode.ROUTE_PICKUP) {
      throw new Error('NOT_ROUTE_PICKUP_ORDER');
    }
    if (order.buyerId !== actorId && actorRole !== Role.ADMIN) {
      throw new Error('FORBIDDEN');
    }

    let record = order.handoverRecord;
    let newlyGenerated = false;
    if (!record) {
      const created = await prisma.$transaction(tx => this.ensureHandoverRecordInTx(tx, orderId));
      record = created.record;
      newlyGenerated = created.created;
    }

    if (newlyGenerated) {
      await auditService.record({
        actorId,
        actorRole,
        action: AuditAction.HANDOVER_OTP_GENERATED,
        entityType: 'HandoverRecord',
        entityId: record.id,
        metadata: { orderId },
        req,
      });
    }

    return {
      orderId: order.id,
      status: order.status,
      crop: order.produce.crop,
      pickupPointName: order.produce.pickupPointName,
      pickupInstructions: order.produce.pickupInstructions,
      pickupWindowStart: order.pickupWindowStart,
      pickupWindowEnd: order.pickupWindowEnd,
      otp: decryptOtp(record.pickupOtpCiphertext),
      qrToken: record.qrToken,
      otpExpiresAt: record.otpExpiresAt,
      attempts: record.attempts,
      maxAttempts: record.maxAttempts,
      verifiedAt: record.verifiedAt,
      verificationMethod: record.verificationMethod,
    };
  }

  async confirmHandover(
    orderId: string,
    actorId: string,
    actorRole: Role,
    input: { otp?: string; qrToken?: string; lat?: number; lng?: number; notes?: string },
    req?: Request
  ) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        produce: { select: { managedByFpoId: true, crop: true } },
        handoverRecord: true,
      },
    });
    if (!order) throw new Error('ORDER_NOT_FOUND');
    if (order.fulfillmentMode !== FulfillmentMode.ROUTE_PICKUP) {
      throw new Error('NOT_ROUTE_PICKUP_ORDER');
    }

    const authorized = await canActAsOrderSupplier(actorId, actorRole, order);
    if (!authorized) {
      throw new Error('FORBIDDEN');
    }

    if (
      order.status !== OrderStatus.READY_FOR_PICKUP &&
      order.status !== OrderStatus.CONFIRMED
    ) {
      throw new Error('INVALID_HANDOVER_STATE');
    }

    if (!order.handoverRecord) {
      throw new Error('HANDOVER_NOT_INITIALIZED');
    }
    const rec = order.handoverRecord;
    if (rec.verifiedAt) {
      throw new Error('HANDOVER_ALREADY_VERIFIED');
    }
    if (rec.otpExpiresAt <= new Date()) {
      throw new Error('HANDOVER_EXPIRED');
    }
    if (rec.attempts >= rec.maxAttempts) {
      throw new Error('HANDOVER_LOCKED');
    }

    let method: 'OTP' | 'QR' | null = null;
    if (typeof input.otp === 'string' && /^\d{6}$/.test(input.otp.trim())) {
      const candidateHash = hashOtp(orderId, input.otp.trim());
      if (safeEqualHexOrUtf8(candidateHash, rec.pickupOtpHash)) {
        method = 'OTP';
      }
    } else if (typeof input.qrToken === 'string' && input.qrToken.trim().length > 0) {
      if (safeEqualHexOrUtf8(input.qrToken.trim(), rec.qrToken)) {
        method = 'QR';
      }
    } else {
      throw new Error('VALIDATION:Provide a 6-digit otp or valid qrToken');
    }

    if (!method) {
      const updatedRec = await prisma.handoverRecord.update({
        where: { id: rec.id },
        data: { attempts: { increment: 1 } },
      });
      if (updatedRec.attempts >= updatedRec.maxAttempts) {
        throw new Error('HANDOVER_LOCKED');
      }
      throw new Error('INVALID_HANDOVER_CREDENTIALS');
    }

    const lat = typeof input.lat === 'number' && isValidCoordinates(input.lat, input.lng ?? 0) ? input.lat : null;
    const lng = typeof input.lng === 'number' && isValidCoordinates(input.lat ?? 0, input.lng) ? input.lng : null;

    const updatedOrder = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
      const lockedOrder = await tx.order.findUnique({
        where: { id: orderId },
        include: { handoverRecord: true },
      });
      if (!lockedOrder) throw new Error('ORDER_NOT_FOUND');
      if (
        lockedOrder.status !== OrderStatus.READY_FOR_PICKUP &&
        lockedOrder.status !== OrderStatus.CONFIRMED
      ) {
        throw new Error('INVALID_HANDOVER_STATE');
      }
      if (!lockedOrder.handoverRecord || lockedOrder.handoverRecord.verifiedAt) {
        throw new Error('HANDOVER_ALREADY_VERIFIED');
      }

      const now = new Date();
      await tx.handoverRecord.update({
        where: { id: rec.id },
        data: {
          verifiedAt: now,
          verifiedById: actorId,
          verificationMethod: method,
          handoverLat: lat,
          handoverLng: lng,
          notes: input.notes?.trim() || null,
        },
      });

      const updated = await tx.order.update({
        where: { id: orderId },
        data: { status: OrderStatus.PICKED_UP },
        include: {
          buyer: { select: { name: true, location: true } },
          supplier: { select: { name: true, location: true } },
          produce: { select: { crop: true, unit: true, managedByFpoId: true } },
          events: { orderBy: { createdAt: 'asc' } },
        },
      });

      await tx.orderEvent.create({
        data: {
          orderId,
          status: OrderStatus.PICKED_UP,
          description: `Handover confirmed cleanly via ${method}`,
          location: input.notes?.trim() || 'Pickup Point',
        },
      });

      return updated;
    });

    await auditService.record({
      actorId,
      actorRole,
      action: AuditAction.HANDOVER_CONFIRMED,
      entityType: 'Order',
      entityId: orderId,
      metadata: { method },
      req,
    });

    await enqueueNotification({
      type: 'HANDOVER_CONFIRMED',
      orderId,
      recipientId: order.buyerId,
      message: `Handover confirmed via ${method} for ${order.produce.crop}`,
    });

    void analyticsService.trackEvent({
      eventName: 'handover_completed',
      userId: actorId,
      role: actorRole,
      entityType: 'Order',
      entityId: orderId,
      properties: { method },
      requestId: req?.id ? String(req.id) : null,
    });
    void forecastingService.recordCompletedOrderPricePoint(orderId);

    return updatedOrder;
  }

  async markNoShow(
    orderId: string,
    actorId: string,
    actorRole: Role,
    input: { forceAfterWindow?: boolean; reason?: string },
    req?: Request
  ) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        produce: { select: { id: true, crop: true, managedByFpoId: true, availableUntil: true } },
      },
    });
    if (!order) throw new Error('ORDER_NOT_FOUND');
    if (order.fulfillmentMode !== FulfillmentMode.ROUTE_PICKUP) {
      throw new Error('NOT_ROUTE_PICKUP_ORDER');
    }

    const authorized = await canActAsOrderSupplier(actorId, actorRole, order);
    if (!authorized) {
      throw new Error('FORBIDDEN');
    }

    if (
      order.status !== OrderStatus.READY_FOR_PICKUP &&
      order.status !== OrderStatus.CONFIRMED
    ) {
      throw new Error('INVALID_NO_SHOW_STATE');
    }

    const now = new Date();
    const overrideAllowed = actorRole === Role.ADMIN && input.forceAfterWindow === true;
    if (order.pickupWindowEnd && now <= order.pickupWindowEnd && !overrideAllowed) {
      throw new Error('BEFORE_PICKUP_WINDOW_END');
    }

    const grossPaise = calculateOrderGrossPaise(order.agreedPrice, order.agreedQuantity);
    const noShowFeePaise = calculatePolicyCancellationSplit(grossPaise, 'NO_SHOW').cancellationFeePaise;

    const updated = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
      const lockedOrder = await tx.order.findUnique({ where: { id: orderId } });
      if (!lockedOrder) throw new Error('ORDER_NOT_FOUND');
      if (
        lockedOrder.status !== OrderStatus.READY_FOR_PICKUP &&
        lockedOrder.status !== OrderStatus.CONFIRMED
      ) {
        throw new Error('INVALID_NO_SHOW_STATE');
      }

      const updatedOrder = await tx.order.update({
        where: { id: orderId },
        data: {
          status: OrderStatus.NO_SHOW,
          noShowMarkedAt: now,
          cancellationFeePaise: noShowFeePaise,
        },
        include: {
          buyer: { select: { name: true, location: true } },
          supplier: { select: { name: true, location: true } },
          produce: { select: { crop: true, unit: true, managedByFpoId: true } },
          events: { orderBy: { createdAt: 'asc' } },
        },
      });

      await tx.$queryRaw`SELECT "id" FROM "Produce" WHERE "id" = ${order.produceId} FOR UPDATE`;
      const produce = await tx.produce.findUnique({ where: { id: order.produceId } });
      if (produce) {
        const stillFresh = !produce.availableUntil || produce.availableUntil > now;
        if (stillFresh) {
          await tx.produce.update({
            where: { id: produce.id },
            data: {
              quantity: roundQuantity(produce.quantity + order.agreedQuantity),
              status: ProduceStatus.AVAILABLE,
            },
          });
        }
      }

      if (order.pickupSlotId) {
        await tx.pickupSlot.updateMany({
          where: { id: order.pickupSlotId, bookedCount: { gt: 0 } },
          data: { bookedCount: { decrement: 1 } },
        });
      }

      await escrowService.cancelOrderEscrowInTx(tx, orderId, {
        reason: RefundReason.NO_SHOW,
        cancellationFeePaise: noShowFeePaise,
        actorId,
        notes: input.reason?.trim() || 'No-show policy deduction applied',
      });

      await tx.orderEvent.create({
        data: {
          orderId,
          status: OrderStatus.NO_SHOW,
          description: input.reason?.trim() || 'Marked NO_SHOW after pickup window closed',
          location: 'Pickup Point',
        },
      });

      return updatedOrder;
    });

    await auditService.record({
      actorId,
      actorRole,
      action: AuditAction.ORDER_NO_SHOW,
      entityType: 'Order',
      entityId: orderId,
      metadata: { cancellationFeePaise: noShowFeePaise },
      req,
    });

    await enqueueNotification({
      type: 'ORDER_NO_SHOW',
      orderId,
      recipientId: order.buyerId,
      message: `Pickup booking marked NO_SHOW for ${order.produce.crop}`,
    });

    return updated;
  }
}

export const handoverService = new HandoverService();
