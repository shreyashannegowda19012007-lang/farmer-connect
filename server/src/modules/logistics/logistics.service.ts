import crypto from 'crypto';
import { Request } from 'express';
import {
  AuditAction,
  FulfillmentMode,
  OrderStatus,
  Prisma,
  Role,
  ShipmentStatus,
  WebhookStatus,
} from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { emitToOrderRoom } from '../../infra/socket';
import { auditService } from '../audit/audit.service';
import { analyticsService } from '../pilot/analytics.service';
import { forecastingService } from '../ai/forecasting/forecasting.service';
import { isValidCoordinates } from '../../utils/validation';
import { getLogisticsProvider, resolveLogisticsProviderEnum } from './providers/logisticsFactory';

export class LogisticsService {
  private canViewOrderShipment(
    order: { buyerId: string; supplierId: string; produce: { managedByFpoId: string | null } },
    actorId: string,
    actorRole: Role
  ): boolean {
    if (actorRole === Role.ADMIN) return true;
    if (order.buyerId === actorId || order.supplierId === actorId) return true;
    if (actorRole === Role.FPO && order.produce.managedByFpoId === actorId) return true;
    return false;
  }

  private canManageOrderShipment(
    order: { supplierId: string; produce: { managedByFpoId: string | null } },
    actorId: string,
    actorRole: Role
  ): boolean {
    if (actorRole === Role.ADMIN) return true;
    if (order.supplierId === actorId) return true;
    if (actorRole === Role.FPO && order.produce.managedByFpoId === actorId) return true;
    return false;
  }

  async dispatchShipment(
    orderId: string,
    actorId: string,
    actorRole: Role,
    providerOverride?: string,
    req?: Request
  ) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        produce: {
          select: {
            crop: true,
            location: true,
            latitude: true,
            longitude: true,
            pickupLat: true,
            pickupLng: true,
            managedByFpoId: true,
          },
        },
        buyer: { select: { location: true } },
        shipment: true,
      },
    });
    if (!order) throw new Error('ORDER_NOT_FOUND');
    if (!this.canManageOrderShipment(order, actorId, actorRole)) {
      throw new Error('FORBIDDEN');
    }
    if (order.fulfillmentMode !== FulfillmentMode.B2B_DELIVERY) {
      throw new Error('VALIDATION:Logistics partner dispatch is only valid for B2B_DELIVERY orders');
    }
    if (!([OrderStatus.CONFIRMED, OrderStatus.PROCESSING, OrderStatus.PICKUP] as OrderStatus[]).includes(order.status)) {
      throw new Error(`VALIDATION:Order must be CONFIRMED, PROCESSING, or PICKUP before dispatching (current: ${order.status})`);
    }
    if (order.shipment && order.shipment.status !== ShipmentStatus.CANCELLED) {
      throw new Error('SHIPMENT_ALREADY_EXISTS');
    }

    const originLat = order.produce.pickupLat ?? order.produce.latitude ?? 12.6518;
    const originLng = order.produce.pickupLng ?? order.produce.longitude ?? 77.2066;

    const provider = getLogisticsProvider(providerOverride);
    const createdByPartner = await provider.createShipment({
      orderId,
      pickupLocation: order.produce.location,
      pickupLat: originLat,
      pickupLng: originLng,
      dropLocation: order.buyer.location || 'Bengaluru APMC',
      crop: order.produce.crop,
      quantityKg: order.agreedQuantity,
    });

    const shipment = await prisma.$transaction(async tx => {
      const s = await tx.logisticsShipment.create({
        data: {
          orderId,
          provider: createdByPartner.provider,
          externalTrackingId: createdByPartner.externalTrackingId,
          awbNumber: createdByPartner.awbNumber,
          driverName: createdByPartner.driverName,
          vehicleNumber: createdByPartner.vehicleNumber,
          maskedDriverPhone: createdByPartner.maskedDriverPhone,
          status: createdByPartner.status,
          currentLat: originLat,
          currentLng: originLng,
          etaMinutes: createdByPartner.etaMinutes,
          lastPingAt: new Date(),
          pings: {
            create: [
              {
                latitude: originLat,
                longitude: originLng,
                speedKmh: 0,
                headingDeg: 0,
                status: createdByPartner.status,
              },
            ],
          },
        },
        include: { pings: { orderBy: { recordedAt: 'asc' } } },
      });

      await tx.$executeRaw`
        UPDATE "LogisticsShipment"
        SET "currentGeo" = ST_SetSRID(ST_MakePoint(${originLng}, ${originLat}), 4326)::geography
        WHERE "id" = ${s.id}
      `;

      return s;
    });

    await auditService.record({
      actorId,
      actorRole,
      action: AuditAction.SHIPMENT_CREATED,
      entityType: 'LogisticsShipment',
      entityId: shipment.id,
      metadata: {
        orderId,
        provider: shipment.provider,
        externalTrackingId: shipment.externalTrackingId,
        awbNumber: shipment.awbNumber,
      },
      req,
    });

    void analyticsService.trackEvent({
      eventName: 'shipment_created',
      userId: actorId,
      role: actorRole,
      entityType: 'LogisticsShipment',
      entityId: shipment.id,
      properties: { provider: shipment.provider, orderId },
    });

    emitToOrderRoom(orderId, 'shipment:location_updated', {
      orderId,
      shipmentId: shipment.id,
      status: shipment.status,
      latitude: shipment.currentLat,
      longitude: shipment.currentLng,
      etaMinutes: shipment.etaMinutes,
      recordedAt: shipment.lastPingAt?.toISOString(),
    });

    return {
      shipment,
      isSimulation: createdByPartner.isSimulation,
      disclosure: createdByPartner.isSimulation
        ? 'Mock Logistics & Simulated GPS Telemetry active (configure LOGISTICS_API_KEY + partner provider for live fleet).'
        : `Live ${shipment.provider} logistics dispatch active.`,
    };
  }

  async getOrderShipment(orderId: string, actorId: string, actorRole: Role) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        produce: { select: { managedByFpoId: true, crop: true, location: true } },
        shipment: {
          include: {
            pings: { orderBy: { recordedAt: 'asc' }, take: 50 },
          },
        },
      },
    });
    if (!order) throw new Error('ORDER_NOT_FOUND');
    if (!this.canViewOrderShipment(order, actorId, actorRole)) {
      throw new Error('FORBIDDEN');
    }
    if (!order.shipment) {
      throw new Error('SHIPMENT_NOT_FOUND');
    }

    return {
      shipment: order.shipment,
      orderStatus: order.status,
      isSimulation: order.shipment.provider === 'MOCK',
      disclosure:
        order.shipment.provider === 'MOCK'
          ? 'Mock Logistics & Simulated GPS Telemetry'
          : `Partner ${order.shipment.provider} Tracking`,
    };
  }

  async recordTrackingPing(
    orderId: string,
    actorId: string,
    actorRole: Role,
    input: {
      latitude: number;
      longitude: number;
      speedKmh?: number;
      headingDeg?: number;
      etaMinutes?: number;
      status?: ShipmentStatus;
    }
  ) {
    if (!isValidCoordinates(input.latitude, input.longitude)) {
      throw new Error('VALIDATION:Valid latitude (-90..90) and longitude (-180..180) are required');
    }
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        produce: { select: { managedByFpoId: true } },
        shipment: true,
      },
    });
    if (!order) throw new Error('ORDER_NOT_FOUND');
    if (!this.canManageOrderShipment(order, actorId, actorRole)) {
      throw new Error('FORBIDDEN');
    }
    if (!order.shipment) throw new Error('SHIPMENT_NOT_FOUND');

    const nextStatus =
      input.status && Object.values(ShipmentStatus).includes(input.status)
        ? input.status
        : order.shipment.status;

    const now = new Date();
    const { shipment, ping } = await prisma.$transaction(async tx => {
      const p = await tx.shipmentTrackingPing.create({
        data: {
          shipmentId: order.shipment!.id,
          latitude: input.latitude,
          longitude: input.longitude,
          speedKmh: input.speedKmh !== undefined && Number.isFinite(input.speedKmh) ? input.speedKmh : null,
          headingDeg: input.headingDeg !== undefined && Number.isFinite(input.headingDeg) ? input.headingDeg : null,
          status: nextStatus,
          recordedAt: now,
        },
      });
      const updated = await tx.logisticsShipment.update({
        where: { id: order.shipment!.id },
        data: {
          status: nextStatus,
          currentLat: input.latitude,
          currentLng: input.longitude,
          etaMinutes:
            input.etaMinutes !== undefined && Number.isInteger(input.etaMinutes)
              ? Math.max(0, input.etaMinutes)
              : order.shipment!.etaMinutes,
          lastPingAt: now,
          ...(nextStatus === ShipmentStatus.DELIVERED ? { deliveredAt: now } : {}),
        },
        include: { pings: { orderBy: { recordedAt: 'asc' }, take: 50 } },
      });
      await tx.$executeRaw`
        UPDATE "LogisticsShipment"
        SET "currentGeo" = ST_SetSRID(ST_MakePoint(${input.longitude}, ${input.latitude}), 4326)::geography
        WHERE "id" = ${updated.id}
      `;
      return { shipment: updated, ping: p };
    });

    emitToOrderRoom(orderId, 'shipment:location_updated', {
      orderId,
      shipmentId: shipment.id,
      status: shipment.status,
      latitude: ping.latitude,
      longitude: ping.longitude,
      etaMinutes: shipment.etaMinutes,
      recordedAt: ping.recordedAt.toISOString(),
    });

    return { shipment, ping };
  }

  async processWebhook(params: {
    providerParam: string;
    rawBody: Buffer;
    signatureHeader: string;
    req?: Request;
  }) {
    const providerEnum = resolveLogisticsProviderEnum(params.providerParam);
    const provider = getLogisticsProvider(providerEnum);

    if (!provider.verifyWebhookSignature(params.rawBody, params.signatureHeader)) {
      await auditService.record({
        action: AuditAction.SHIPMENT_WEBHOOK_INVALID,
        entityType: 'LogisticsWebhookEvent',
        metadata: {
          provider: providerEnum,
          reason: 'INVALID_SIGNATURE',
        },
        req: params.req,
      });
      throw new Error('INVALID_WEBHOOK_SIGNATURE');
    }

    if (!params.rawBody || params.rawBody.length === 0) {
      throw new Error('EMPTY_BODY');
    }

    let payload: Record<string, any>;
    try {
      payload = JSON.parse(params.rawBody.toString('utf8'));
    } catch {
      throw new Error('INVALID_JSON');
    }

    const providerEventId = String(payload.eventId || payload.id || '').trim();
    const eventType = String(payload.eventType || payload.event || '').trim();
    if (!providerEventId || !eventType) {
      throw new Error('MISSING_EVENT_METADATA');
    }

    const payloadHash = crypto.createHash('sha256').update(params.rawBody).digest('hex');

    let webhookEventId: string;
    try {
      const created = await prisma.logisticsWebhookEvent.create({
        data: {
          provider: providerEnum,
          providerEventId,
          eventType,
          payloadHash,
          payload: payload as Prisma.InputJsonValue,
          status: WebhookStatus.RECEIVED,
        },
      });
      webhookEventId = created.id;
    } catch (err: any) {
      if (err?.code === 'P2002') {
        return { duplicate: true, eventId: providerEventId };
      }
      throw err;
    }

    try {
      const trackingId = payload.externalTrackingId ? String(payload.externalTrackingId).trim() : undefined;
      const orderId = payload.orderId ? String(payload.orderId).trim() : undefined;
      if (!trackingId && !orderId) {
        throw new Error('SHIPMENT_IDENTIFIER_MISSING');
      }

      const rawNextStatus = String(payload.status || eventType.replace(/^shipment\./i, ''))
        .trim()
        .toUpperCase() as ShipmentStatus;
      if (!Object.values(ShipmentStatus).includes(rawNextStatus)) {
        throw new Error('INVALID_SHIPMENT_STATUS');
      }

      const hasCoords = payload.latitude !== undefined || payload.longitude !== undefined;
      const lat = Number(payload.latitude);
      const lng = Number(payload.longitude);
      if (hasCoords && !isValidCoordinates(lat, lng)) {
        throw new Error('INVALID_COORDINATES');
      }

      const outcome = await prisma.$transaction(async tx => {
        const shipment = await tx.logisticsShipment.findFirst({
          where: trackingId ? { externalTrackingId: trackingId } : { orderId },
          include: { order: true },
        });
        if (!shipment) throw new Error('SHIPMENT_NOT_FOUND');

        const now = new Date();
        if (hasCoords) {
          await tx.shipmentTrackingPing.create({
            data: {
              shipmentId: shipment.id,
              latitude: lat,
              longitude: lng,
              speedKmh: typeof payload.speedKmh === 'number' ? payload.speedKmh : null,
              headingDeg: typeof payload.headingDeg === 'number' ? payload.headingDeg : null,
              status: rawNextStatus,
              recordedAt: now,
            },
          });
          await tx.$executeRaw`
            UPDATE "LogisticsShipment"
            SET "currentGeo" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
            WHERE "id" = ${shipment.id}
          `;
        }

        const updatedShipment = await tx.logisticsShipment.update({
          where: { id: shipment.id },
          data: {
            status: rawNextStatus,
            ...(hasCoords ? { currentLat: lat, currentLng: lng, lastPingAt: now } : {}),
            ...(typeof payload.etaMinutes === 'number' ? { etaMinutes: Math.max(0, Math.round(payload.etaMinutes)) } : {}),
            ...(rawNextStatus === ShipmentStatus.DELIVERED ? { deliveredAt: now, etaMinutes: 0 } : {}),
          },
        });

        let finalOrderStatus: OrderStatus = shipment.order.status;
        if (
          shipment.order.fulfillmentMode === FulfillmentMode.B2B_DELIVERY &&
          shipment.order.status !== OrderStatus.CANCELLED &&
          shipment.order.status !== OrderStatus.DELIVERED
        ) {
          const stepsToApply: Array<{ status: OrderStatus; desc: string }> = [];
          const cur = shipment.order.status;
          const locLabel = hasCoords ? `${lat.toFixed(4)}, ${lng.toFixed(4)}` : `${providerEnum} Partner Hub`;

          if (rawNextStatus === ShipmentStatus.PICKED_UP && (cur === OrderStatus.CONFIRMED || cur === OrderStatus.PROCESSING)) {
            stepsToApply.push({ status: OrderStatus.PICKUP, desc: `Picked up by ${providerEnum} logistics partner` });
          } else if (
            (rawNextStatus === ShipmentStatus.IN_TRANSIT || rawNextStatus === ShipmentStatus.OUT_FOR_DELIVERY) &&
            (cur === OrderStatus.CONFIRMED || cur === OrderStatus.PROCESSING || cur === OrderStatus.PICKUP)
          ) {
            if (cur === OrderStatus.CONFIRMED || cur === OrderStatus.PROCESSING) {
              stepsToApply.push({ status: OrderStatus.PICKUP, desc: `Picked up by ${providerEnum} logistics partner` });
            }
            stepsToApply.push({ status: OrderStatus.IN_TRANSIT, desc: `In transit via ${providerEnum} (${shipment.externalTrackingId})` });
          } else if (rawNextStatus === ShipmentStatus.DELIVERED) {
            if (cur === OrderStatus.CONFIRMED || cur === OrderStatus.PROCESSING) {
              stepsToApply.push({ status: OrderStatus.PICKUP, desc: `Picked up by ${providerEnum} logistics partner` });
            }
            if (cur === OrderStatus.CONFIRMED || cur === OrderStatus.PROCESSING || cur === OrderStatus.PICKUP) {
              stepsToApply.push({ status: OrderStatus.IN_TRANSIT, desc: `In transit via ${providerEnum}` });
            }
            stepsToApply.push({ status: OrderStatus.DELIVERED, desc: `Delivered via ${providerEnum} webhook confirmation` });
          }

          if (stepsToApply.length > 0) {
            finalOrderStatus = stepsToApply[stepsToApply.length - 1].status;
            await tx.order.update({
              where: { id: shipment.orderId },
              data: {
                status: finalOrderStatus,
                events: {
                  create: stepsToApply.map(s => ({
                    status: s.status,
                    description: s.desc,
                    location: locLabel,
                  })),
                },
              },
            });
          }
        }

        await tx.logisticsWebhookEvent.update({
          where: { id: webhookEventId },
          data: { status: WebhookStatus.PROCESSED, processedAt: now },
        });

        return { updatedShipment, finalOrderStatus, orderId: shipment.orderId };
      });

      await auditService.record({
        action: AuditAction.SHIPMENT_WEBHOOK_PROCESSED,
        entityType: 'LogisticsShipment',
        entityId: outcome.updatedShipment.id,
        metadata: {
          provider: providerEnum,
          providerEventId,
          shipmentStatus: outcome.updatedShipment.status,
          orderStatus: outcome.finalOrderStatus,
        },
        req: params.req,
      });

      if (outcome.finalOrderStatus === OrderStatus.DELIVERED) {
        await forecastingService.recordCompletedOrderPricePoint(outcome.orderId);
      }

      emitToOrderRoom(outcome.orderId, 'shipment:location_updated', {
        orderId: outcome.orderId,
        shipmentId: outcome.updatedShipment.id,
        status: outcome.updatedShipment.status,
        latitude: outcome.updatedShipment.currentLat,
        longitude: outcome.updatedShipment.currentLng,
        etaMinutes: outcome.updatedShipment.etaMinutes,
      });

      return {
        duplicate: false,
        eventId: providerEventId,
        shipmentId: outcome.updatedShipment.id,
        shipmentStatus: outcome.updatedShipment.status,
        orderStatus: outcome.finalOrderStatus,
      };
    } catch (err: any) {
      await prisma.logisticsWebhookEvent
        .update({
          where: { id: webhookEventId },
          data: { status: WebhookStatus.FAILED, errorMessage: String(err?.message || 'Unknown error') },
        })
        .catch(() => {});
      throw err;
    }
  }
}

export const logisticsService = new LogisticsService();
