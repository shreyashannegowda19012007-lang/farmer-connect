import { NotificationChannel, NotificationStatus, Prisma, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import type { NotificationJobData } from '../../infra/queues';
import { emitToUser } from '../../infra/socket';
import {
  getEmailProvider,
  getPushProvider,
  getSmsProvider,
  getWhatsAppProvider,
} from './providers/channelFactory';
import { renderNotificationTemplate } from './templates';

const CRITICAL_EVENTS = new Set<string>([
  'OTP_DISPATCH',
  'READY_FOR_PICKUP',
  'HANDOVER_CONFIRMED',
  'PAYMENT_CAPTURED',
  'PAYOUT_HELD',
  'REFUND_PROCESSED',
  'DISPUTE_OPENED',
  'DISPUTE_RESOLVED',
]);

const WHATSAPP_EVENTS = new Set<string>([
  'ORDER_CREATED',
  'ORDER_STATUS_CHANGED',
  'BOOKING_RESERVED',
  'PICKUP_SLOT_REMINDER',
  'READY_FOR_PICKUP',
  'HANDOVER_CONFIRMED',
  'ORDER_NO_SHOW',
  'PAYMENT_CAPTURED',
  'PAYOUT_TRANSFERRED',
  'PAYOUT_HELD',
  'REFUND_PROCESSED',
  'DISPUTE_OPENED',
  'DISPUTE_RESOLVED',
  'KYC_APPROVED',
  'KYC_REJECTED',
]);

const EMAIL_EVENTS = new Set<string>([
  'PAYMENT_CAPTURED',
  'PAYOUT_TRANSFERRED',
  'PAYOUT_HELD',
  'REFUND_PROCESSED',
  'DISPUTE_OPENED',
  'DISPUTE_RESOLVED',
  'KYC_APPROVED',
  'KYC_REJECTED',
  'SUPPORT_TICKET_UPDATED',
]);

function isWithinQuietHours(startHour: number | null, endHour: number | null): boolean {
  if (startHour === null || endHour === null) return false;
  const istHour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      hour12: false,
    }).format(new Date())
  ) % 24;
  if (startHour <= endHour) {
    return istHour >= startHour && istHour < endHour;
  }
  return istHour >= startHour || istHour < endHour;
}

export class NotificationsService {
  async getPreferences(userId: string) {
    return await prisma.notificationPreference.upsert({
      where: { userId },
      update: {},
      create: {
        userId,
        pushEnabled: true,
        smsEnabled: true,
        whatsappEnabled: true,
        emailEnabled: true,
      },
    });
  }

  async updatePreferences(
    userId: string,
    input: {
      pushEnabled?: boolean;
      smsEnabled?: boolean;
      whatsappEnabled?: boolean;
      emailEnabled?: boolean;
      quietHoursStart?: number | null;
      quietHoursEnd?: number | null;
    }
  ) {
    const validateHour = (h: number | null | undefined, label: string) => {
      if (h === undefined || h === null) return;
      if (!Number.isInteger(h) || h < 0 || h > 23) {
        throw new Error(`VALIDATION:${label} must be an integer hour between 0 and 23`);
      }
    };
    validateHour(input.quietHoursStart, 'quietHoursStart');
    validateHour(input.quietHoursEnd, 'quietHoursEnd');

    const updateData: Prisma.NotificationPreferenceUpdateInput = {};
    if (typeof input.pushEnabled === 'boolean') updateData.pushEnabled = input.pushEnabled;
    if (typeof input.smsEnabled === 'boolean') updateData.smsEnabled = input.smsEnabled;
    if (typeof input.whatsappEnabled === 'boolean') updateData.whatsappEnabled = input.whatsappEnabled;
    if (typeof input.emailEnabled === 'boolean') updateData.emailEnabled = input.emailEnabled;
    if (input.quietHoursStart !== undefined) updateData.quietHoursStart = input.quietHoursStart;
    if (input.quietHoursEnd !== undefined) updateData.quietHoursEnd = input.quietHoursEnd;

    return await prisma.notificationPreference.upsert({
      where: { userId },
      update: updateData,
      create: {
        userId,
        pushEnabled: input.pushEnabled ?? true,
        smsEnabled: input.smsEnabled ?? true,
        whatsappEnabled: input.whatsappEnabled ?? true,
        emailEnabled: input.emailEnabled ?? true,
        quietHoursStart: input.quietHoursStart ?? null,
        quietHoursEnd: input.quietHoursEnd ?? null,
      },
    });
  }

  async registerDeviceToken(userId: string, platform: string, fcmToken: string) {
    const cleanPlatform = String(platform || '').toUpperCase().trim();
    if (!['ANDROID', 'IOS', 'WEB'].includes(cleanPlatform)) {
      throw new Error('VALIDATION:platform must be ANDROID, IOS, or WEB');
    }
    const cleanToken = String(fcmToken || '').trim();
    if (cleanToken.length < 10 || cleanToken.length > 512) {
      throw new Error('VALIDATION:fcmToken must be between 10 and 512 characters');
    }

    return await prisma.deviceToken.upsert({
      where: { fcmToken: cleanToken },
      update: { userId, platform: cleanPlatform, isActive: true, lastSeenAt: new Date() },
      create: { userId, platform: cleanPlatform, fcmToken: cleanToken, isActive: true },
    });
  }

  async deactivateDeviceToken(userId: string, fcmToken: string) {
    const cleanToken = String(fcmToken || '').trim();
    const updated = await prisma.deviceToken.updateMany({
      where: { userId, fcmToken: cleanToken },
      data: { isActive: false },
    });
    return { deactivated: updated.count };
  }

  async listMine(userId: string, opts?: { unreadOnly?: boolean; channel?: string; limit?: number }) {
    const take = Math.min(100, Math.max(1, Number(opts?.limit) || 40));
    const where: Prisma.NotificationLogWhereInput = { userId };

    if (opts?.channel && opts.channel !== 'ALL') {
      const ch = opts.channel.toUpperCase();
      if (Object.values(NotificationChannel).includes(ch as NotificationChannel)) {
        where.channel = ch as NotificationChannel;
      }
    } else if (!opts?.channel) {
      where.channel = NotificationChannel.IN_APP;
    }

    if (opts?.unreadOnly) {
      where.readAt = null;
    }

    const [notifications, unreadCount] = await Promise.all([
      prisma.notificationLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take,
      }),
      prisma.notificationLog.count({
        where: { userId, channel: NotificationChannel.IN_APP, readAt: null },
      }),
    ]);

    return { notifications, unreadCount };
  }

  async markRead(id: string, userId: string) {
    const existing = await prisma.notificationLog.findUnique({ where: { id } });
    if (!existing) throw new Error('NOTIFICATION_NOT_FOUND');
    if (existing.userId !== userId) throw new Error('FORBIDDEN');

    return await prisma.notificationLog.update({
      where: { id },
      data: { status: NotificationStatus.READ, readAt: existing.readAt ?? new Date() },
    });
  }

  async markAllRead(userId: string) {
    const now = new Date();
    const res = await prisma.notificationLog.updateMany({
      where: { userId, channel: NotificationChannel.IN_APP, readAt: null },
      data: { status: NotificationStatus.READ, readAt: now },
    });
    return { updatedCount: res.count };
  }

  async dispatchNotification(data: NotificationJobData) {
    if (!data.recipientId) return { skipped: true };

    const user = await prisma.user.findUnique({
      where: { id: data.recipientId },
      include: {
        farmerProfile: { select: { preferredLanguage: true } },
        travellerProfile: { select: { preferredLanguage: true } },
        notificationPreference: true,
        deviceTokens: { where: { isActive: true } },
      },
    });
    if (!user || user.isSuspended) {
      return { skipped: true };
    }

    const pref = user.notificationPreference ?? (await this.getPreferences(user.id));
    const lang =
      user.farmerProfile?.preferredLanguage ||
      user.travellerProfile?.preferredLanguage ||
      'en';
    const rendered = renderNotificationTemplate(data.type, lang, data.title, data.message);
    const payloadJson = {
      orderId: data.orderId,
      status: data.status,
      ...(data.payload || {}),
    } as Prisma.InputJsonValue;

    const now = new Date();
    // 1. Always record persistent IN_APP notification + Socket.IO push
    const inApp = await prisma.notificationLog.create({
      data: {
        userId: user.id,
        channel: NotificationChannel.IN_APP,
        templateKey: data.type,
        title: rendered.title,
        body: rendered.body,
        payload: payloadJson,
        status: NotificationStatus.DELIVERED,
        sentAt: now,
      },
    });
    emitToUser(user.id, 'notification', inApp);

    const quiet = !CRITICAL_EVENTS.has(data.type) && isWithinQuietHours(pref.quietHoursStart, pref.quietHoursEnd);
    if (quiet) {
      return { inAppId: inApp.id, quietHoursSuppressedExternal: true };
    }

    let pushSucceeded = false;

    // 2. Push notification via FCM / MockPushProvider
    if (pref.pushEnabled && user.deviceTokens.length > 0) {
      const pushRes = await getPushProvider().sendPush({
        tokens: user.deviceTokens.map(t => t.fcmToken),
        title: rendered.title,
        body: rendered.body,
        data: {
          type: data.type,
          orderId: data.orderId || '',
        },
      });
      pushSucceeded = pushRes.status !== 'FAILED';
      await prisma.notificationLog.create({
        data: {
          userId: user.id,
          channel: NotificationChannel.PUSH,
          templateKey: data.type,
          title: rendered.title,
          body: rendered.body,
          payload: payloadJson,
          status: pushRes.status === 'FAILED' ? NotificationStatus.FAILED : NotificationStatus.SENT,
          providerRef: pushRes.providerRef || null,
          errorMessage: pushRes.errorMessage || null,
          sentAt: pushRes.status === 'FAILED' ? null : new Date(),
        },
      });
    }

    // 3. SMS (critical events + rural farmer SMS fallback when push unavailable/failed)
    const needsFarmerFallback =
      (user.role === Role.FARMER || user.role === Role.FPO) && !pushSucceeded;
    if (pref.smsEnabled && user.phone && (CRITICAL_EVENTS.has(data.type) || needsFarmerFallback)) {
      const smsRes = await getSmsProvider().sendSms({
        phone: user.phone,
        message: `${rendered.title}: ${rendered.body}`,
        templateKey: data.type,
      });
      await prisma.notificationLog.create({
        data: {
          userId: user.id,
          channel: NotificationChannel.SMS,
          templateKey: data.type,
          title: rendered.title,
          body: rendered.body,
          payload: payloadJson,
          status: smsRes.status === 'FAILED' ? NotificationStatus.FAILED : NotificationStatus.SENT,
          providerRef: smsRes.providerRef || null,
          errorMessage: smsRes.errorMessage || null,
          sentAt: smsRes.status === 'FAILED' ? null : new Date(),
        },
      });
    }

    // 4. WhatsApp template on key lifecycle events
    if (pref.whatsappEnabled && user.phone && WHATSAPP_EVENTS.has(data.type)) {
      const waRes = await getWhatsAppProvider().sendTemplate({
        phone: user.phone,
        templateKey: data.type,
        title: rendered.title,
        body: rendered.body,
        languageCode: rendered.lang,
      });
      await prisma.notificationLog.create({
        data: {
          userId: user.id,
          channel: NotificationChannel.WHATSAPP,
          templateKey: data.type,
          title: rendered.title,
          body: rendered.body,
          payload: payloadJson,
          status: waRes.status === 'FAILED' ? NotificationStatus.FAILED : NotificationStatus.SENT,
          providerRef: waRes.providerRef || null,
          errorMessage: waRes.errorMessage || null,
          sentAt: waRes.status === 'FAILED' ? null : new Date(),
        },
      });
    }

    // 5. Email on billing, disputes, and KYC milestones
    if (pref.emailEnabled && user.email && EMAIL_EVENTS.has(data.type)) {
      const mailRes = await getEmailProvider().sendEmail({
        to: user.email,
        subject: `[Farmer Connect] ${rendered.title}`,
        body: rendered.body,
      });
      await prisma.notificationLog.create({
        data: {
          userId: user.id,
          channel: NotificationChannel.EMAIL,
          templateKey: data.type,
          title: rendered.title,
          body: rendered.body,
          payload: payloadJson,
          status: mailRes.status === 'FAILED' ? NotificationStatus.FAILED : NotificationStatus.SENT,
          providerRef: mailRes.providerRef || null,
          errorMessage: mailRes.errorMessage || null,
          sentAt: mailRes.status === 'FAILED' ? null : new Date(),
        },
      });
    }

    return { inAppId: inApp.id, dispatched: true };
  }
}

export const notificationsService = new NotificationsService();
