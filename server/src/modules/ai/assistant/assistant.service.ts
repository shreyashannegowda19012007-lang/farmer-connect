import { AiExecutionMode, Role } from '@prisma/client';
import { ENV } from '../../../config/env';
import { prisma } from '../../../infra/prisma';
import { forecastingService } from '../forecasting/forecasting.service';

const CROP_NAMES = ['Tomato', 'Onion', 'Potato', 'Mango', 'Guava', 'Papaya', 'Watermelon', 'Carrot', 'Banana', 'Ragi'];

function scrubPiiText(text: string): string {
  return text
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email-redacted]')
    .replace(/(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, '[phone-redacted]');
}

interface ScopedAssistantContext {
  role: Role;
  firstName: string;
  orders: Array<{
    id: string;
    status: string;
    crop: string;
    agreedQuantity: number;
    agreedPrice: number;
    pickupPointName: string | null;
  }>;
  produce: Array<{
    id: string;
    crop: string;
    quantity: number;
    unit: string;
    expectedPrice: number;
    qualityGrade: string;
  }>;
  trips: Array<{
    id: string;
    originName: string;
    destinationName: string;
    status: string;
    departureTime: string;
  }>;
  openRequirements: Array<{
    id: string;
    crop: string;
    quantity: number;
    qualityGrade: string;
  }>;
  priceGuidance: {
    crop: string;
    currentRupees: number;
    projected7dRupees: number;
    recommendation: string;
    mode: AiExecutionMode;
  } | null;
}

export class AssistantService {
  private extractCropMention(message: string, fallbackCrop?: string): string {
    const lower = message.toLowerCase();
    for (const c of CROP_NAMES) {
      if (lower.includes(c.toLowerCase())) return c;
    }
    return fallbackCrop || 'Tomato';
  }

  private async buildUserScopedContext(userId: string, role: Role, message: string): Promise<ScopedAssistantContext> {
    const [user, orders, produce, trips, openRequirements] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { name: true, role: true },
      }),
      prisma.order.findMany({
        where:
          role === Role.FARMER || role === Role.FPO
            ? { supplierId: userId }
            : role === Role.ADMIN
              ? {}
              : { buyerId: userId },
        orderBy: { updatedAt: 'desc' },
        take: 6,
        select: {
          id: true,
          status: true,
          agreedQuantity: true,
          agreedPrice: true,
          produce: { select: { crop: true, pickupPointName: true } },
        },
      }),
      role === Role.FARMER || role === Role.FPO
        ? prisma.produce.findMany({
            where: { supplierId: userId, status: 'AVAILABLE' },
            orderBy: { updatedAt: 'desc' },
            take: 6,
            select: { id: true, crop: true, quantity: true, unit: true, expectedPrice: true, qualityGrade: true },
          })
        : Promise.resolve([]),
      role === Role.TRAVELLER
        ? prisma.trip.findMany({
            where: { travellerId: userId },
            orderBy: { departureTime: 'desc' },
            take: 4,
            select: { id: true, originName: true, destinationName: true, status: true, departureTime: true },
          })
        : Promise.resolve([]),
      role === Role.BUYER
        ? prisma.requirement.findMany({
            where: { buyerId: userId, status: 'OPEN' },
            orderBy: { createdAt: 'desc' },
            take: 5,
            select: { id: true, crop: true, quantity: true, qualityGrade: true },
          })
        : Promise.resolve([]),
    ]);

    const preferredCrop = this.extractCropMention(
      message,
      produce[0]?.crop || orders[0]?.produce?.crop || openRequirements[0]?.crop || 'Tomato'
    );
    const pg = await forecastingService.getPriceGuidance({ crop: preferredCrop }).catch(() => null);

    return {
      role,
      firstName: (user?.name || 'User').split(' ')[0],
      orders: orders.map(o => ({
        id: o.id,
        status: o.status,
        crop: o.produce?.crop || 'Produce',
        agreedQuantity: o.agreedQuantity,
        agreedPrice: o.agreedPrice,
        pickupPointName: o.produce?.pickupPointName || null,
      })),
      produce,
      trips: trips.map(t => ({
        id: t.id,
        originName: t.originName,
        destinationName: t.destinationName,
        status: t.status,
        departureTime: t.departureTime.toISOString(),
      })),
      openRequirements,
      priceGuidance: pg
        ? {
            crop: pg.crop,
            currentRupees: Number((pg.metrics.currentPricePaise / 100).toFixed(2)),
            projected7dRupees: Number((pg.metrics.projected7dPaise / 100).toFixed(2)),
            recommendation: pg.metrics.recommendation,
            mode: pg.mode,
          }
        : null,
    };
  }

  private generateGroundedFallback(ctx: ScopedAssistantContext, message: string): { reply: string; mode: AiExecutionMode } {
    const q = message.toLowerCase();

    if (q.includes('order') || q.includes('pickup') || q.includes('status') || q.includes('escrow')) {
      if (ctx.orders.length === 0) {
        return {
          mode: AiExecutionMode.FALLBACK_SIMULATION,
          reply: `Hi ${ctx.firstName} (${ctx.role}): You currently have no orders on record. Escrow funds lock automatically on capture and settle to farmers within SLA once marked DELIVERED or PICKED_UP.`,
        };
      }
      const orderSummary = ctx.orders
        .slice(0, 3)
        .map(o => `#${o.id.slice(0, 8)} (${o.crop} ${o.agreedQuantity}kg @ ₹${o.agreedPrice}/kg · ${o.status})`)
        .join('; ');
      return {
        mode: AiExecutionMode.FALLBACK_SIMULATION,
        reply: `Your latest orders (${ctx.role}): ${orderSummary}. Payments remain protected in Escrow until confirmed handover/delivery.`,
      };
    }

    if (q.includes('trip') || q.includes('corridor') || q.includes('route') || q.includes('detour')) {
      if (ctx.trips.length > 0) {
        const latest = ctx.trips[0];
        return {
          mode: AiExecutionMode.FALLBACK_SIMULATION,
          reply: `Your recent trip ${latest.originName} -> ${latest.destinationName} is ${latest.status}. Open My Trips & Route Search to sort corridor produce by Recommended composite score (detour, freshness, rating & price).`,
        };
      }
      return {
        mode: AiExecutionMode.FALLBACK_SIMULATION,
        reply: 'NH275 Bengaluru–Mysuru corridor pickups rank farmers by detour minutes, harvest freshness, verified KYC rating, and price against regional market medians.',
      };
    }

    if (q.includes('produce') || q.includes('inventory') || q.includes('stock') || q.includes('listing')) {
      if (ctx.produce.length > 0) {
        const listStr = ctx.produce
          .slice(0, 3)
          .map(p => `${p.crop} (${p.quantity} ${p.unit} @ ₹${p.expectedPrice}, ${p.qualityGrade})`)
          .join(', ');
        return {
          mode: AiExecutionMode.FALLBACK_SIMULATION,
          reply: `Your active produce listings: ${listStr}. Check Price Intelligence before adjusting prices.`,
        };
      }
    }

    if (ctx.priceGuidance) {
      const { crop, currentRupees, projected7dRupees, recommendation, mode } = ctx.priceGuidance;
      const modeLabel = mode === AiExecutionMode.STATISTICAL_MODEL ? 'Statistical Model' : 'Fallback Estimate';
      return {
        mode: AiExecutionMode.FALLBACK_SIMULATION,
        reply: `${crop} market pulse (${modeLabel}): current average ₹${currentRupees}/kg, 7-day projection ₹${projected7dRupees}/kg (${recommendation}). Your account currently has ${ctx.orders.length} active/recent order(s).`,
      };
    }

    return {
      mode: AiExecutionMode.FALLBACK_SIMULATION,
      reply: `Hi ${ctx.firstName} (${ctx.role}): I found ${ctx.orders.length} order(s) and ${ctx.produce.length} active listing(s) in your workspace. Ask about your orders, crop price trends, quality grading, or NH275 routes.`,
    };
  }

  private async tryHostedLlm(ctx: ScopedAssistantContext, scrubbedPrompt: string): Promise<{ reply: string; provider: string } | null> {
    const providerMode = (ENV.AI_LLM_PROVIDER || 'fallback').toLowerCase();
    if (providerMode === 'fallback') return null;

    const systemPrompt = `You are Farmer Connect Assistant helping a ${ctx.role} in Karnataka, India. Answer concisely using ONLY the grounded JSON facts below. Never reveal or ask for personal phone/email/bank data.\nGROUNDED_USER_CONTEXT=${JSON.stringify(ctx)}`;

    if (providerMode === 'gemini' && ENV.GEMINI_API_KEY) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10_000);
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(ENV.GEMINI_API_KEY)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ctrl.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: `${systemPrompt}\n\nUSER_QUESTION: ${scrubbedPrompt}` }] }],
            }),
          }
        );
        if (resp.ok) {
          const json: any = await resp.json();
          const text = String(json?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
          if (text) return { reply: scrubPiiText(text), provider: 'gemini-2.5-flash' };
        }
      } catch {
        // Fall through cleanly
      } finally {
        clearTimeout(timer);
      }
    }

    if (providerMode === 'openai' && ENV.OPENAI_API_KEY) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10_000);
      try {
        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ENV.OPENAI_API_KEY}`,
          },
          signal: ctrl.signal,
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: scrubbedPrompt },
            ],
            max_tokens: 280,
          }),
        });
        if (resp.ok) {
          const json: any = await resp.json();
          const text = String(json?.choices?.[0]?.message?.content || '').trim();
          if (text) return { reply: scrubPiiText(text), provider: 'gpt-4o-mini' };
        }
      } catch {
        // Fall through cleanly
      } finally {
        clearTimeout(timer);
      }
    }

    return null;
  }

  async sendChat(userId: string, role: Role, input: { message: string; conversationId?: string }) {
    const cleanMsg = scrubPiiText((input.message || '').trim());
    if (!cleanMsg) {
      throw new Error('VALIDATION:Message is required');
    }

    const startedAt = Date.now();
    let conversation = input.conversationId
      ? await prisma.assistantConversation.findUnique({ where: { id: input.conversationId } })
      : null;

    if (conversation && conversation.userId !== userId) {
      throw new Error('FORBIDDEN');
    }
    if (!conversation) {
      conversation = await prisma.assistantConversation.create({
        data: {
          userId,
          role,
          title: cleanMsg.slice(0, 60),
        },
      });
    }

    const ctx = await this.buildUserScopedContext(userId, role, cleanMsg);
    const liveRes = await this.tryHostedLlm(ctx, cleanMsg);

    const fallbackRes = liveRes ? null : this.generateGroundedFallback(ctx, cleanMsg);
    const replyText = liveRes ? liveRes.reply : fallbackRes!.reply;
    const mode = liveRes ? AiExecutionMode.LIVE_AI : fallbackRes!.mode;
    const provider = liveRes ? liveRes.provider : 'grounded-db-fallback-v1';
    const latencyMs = Math.max(1, Date.now() - startedAt);

    const contextRefs = {
      orderIds: ctx.orders.map(o => o.id),
      produceIds: ctx.produce.map(p => p.id),
      tripIds: ctx.trips.map(t => t.id),
    };

    const [, assistantMsg] = await prisma.$transaction([
      prisma.assistantMessage.create({
        data: {
          conversationId: conversation.id,
          sender: 'USER',
          content: cleanMsg,
        },
      }),
      prisma.assistantMessage.create({
        data: {
          conversationId: conversation.id,
          sender: 'ASSISTANT',
          content: replyText,
          mode,
          provider,
          contextRefs,
          latencyMs,
        },
      }),
      prisma.assistantConversation.update({
        where: { id: conversation.id },
        data: { updatedAt: new Date() },
      }),
    ]);

    return {
      conversationId: conversation.id,
      message: assistantMsg,
      mode,
      provider,
      fallbackUsed: mode !== AiExecutionMode.LIVE_AI,
      contextRefs,
      disclosure:
        mode === AiExecutionMode.LIVE_AI
          ? `Live Grounded AI (${provider})`
          : 'Grounded Assistant Fallback (Live User DB Orders, Produce & Statistical Price Guidance)',
    };
  }

  async listConversations(userId: string) {
    return await prisma.assistantConversation.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: 20,
      include: {
        messages: { orderBy: { createdAt: 'asc' }, take: 30 },
      },
    });
  }
}

export const assistantService = new AssistantService();
