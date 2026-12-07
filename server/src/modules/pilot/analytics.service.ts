import { Prisma, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { incrementWithWindow } from '../../infra/redis';

const ALLOWED_EVENTS = new Set([
  'signup_completed',
  'kyc_submitted',
  'kyc_approved',
  'trip_created',
  'corridor_searched',
  'cart_reserved',
  'booking_checked_out',
  'payment_captured',
  'handover_completed',
  'dispute_opened',
  'app_opened',
  'account_deleted',
]);

export class AnalyticsService {
  async trackEvent(input: {
    eventName: string;
    userId?: string | null;
    role?: Role | null;
    corridorCode?: string | null;
    entityType?: string | null;
    entityId?: string | null;
    properties?: Record<string, unknown>;
    requestId?: string | null;
  }): Promise<void> {
    try {
      const cleanName = input.eventName.trim().toLowerCase().slice(0, 80);
      await prisma.analyticsEvent.create({
        data: {
          eventName: cleanName,
          userId: input.userId || null,
          role: input.role || null,
          corridorCode: input.corridorCode || 'BLR_MYS_NH275',
          entityType: input.entityType || null,
          entityId: input.entityId || null,
          properties: (input.properties || {}) as Prisma.InputJsonValue,
          requestId: input.requestId || null,
        },
      });
    } catch {
      // Telemetry failures must never disrupt business flows
    }
  }

  async ingestClientEvent(
    userId: string,
    role: Role,
    input: {
      eventName: string;
      corridorCode?: string;
      entityType?: string;
      entityId?: string;
      properties?: Record<string, unknown>;
    },
    requestId?: string
  ) {
    const cleanName = String(input.eventName || '').trim().toLowerCase();
    if (!ALLOWED_EVENTS.has(cleanName)) {
      throw new Error('VALIDATION:Unsupported eventName');
    }

    const rateCount = await incrementWithWindow(`analytics:${userId}`, 60);
    if (rateCount > 60) {
      throw new Error('RATE_LIMITED:Analytics ingestion rate limit exceeded');
    }

    return await prisma.analyticsEvent.create({
      data: {
        eventName: cleanName,
        userId,
        role,
        corridorCode: input.corridorCode?.trim().toUpperCase() || 'BLR_MYS_NH275',
        entityType: input.entityType?.trim() || null,
        entityId: input.entityId?.trim() || null,
        properties: (input.properties || {}) as Prisma.InputJsonValue,
        requestId: requestId || null,
      },
    });
  }
}

export const analyticsService = new AnalyticsService();
