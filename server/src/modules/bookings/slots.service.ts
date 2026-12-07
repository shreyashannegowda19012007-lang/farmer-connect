import { Produce, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { canManageProduceAsset } from '../media/media.service';

export interface CreateSlotInput {
  slotStart: Date;
  slotEnd: Date;
  maxBookings?: number;
}

export class SlotsService {
  async listActiveSlots(produceId: string) {
    const produce = await prisma.produce.findUnique({ where: { id: produceId }, select: { id: true } });
    if (!produce) throw new Error('PRODUCE_NOT_FOUND');

    const now = new Date();
    const slots = await prisma.pickupSlot.findMany({
      where: {
        produceId,
        isActive: true,
        slotEnd: { gt: now },
      },
      orderBy: { slotStart: 'asc' },
    });

    return slots.map(s => ({
      ...s,
      remainingCapacity: Math.max(0, s.maxBookings - s.bookedCount),
    }));
  }

  async createSlots(
    produceId: string,
    actorId: string,
    actorRole: Role,
    slotsInput: CreateSlotInput[]
  ) {
    const auth = await canManageProduceAsset(produceId, actorId, actorRole);
    if (!auth.produceExists) throw new Error('PRODUCE_NOT_FOUND');
    if (!auth.ok) throw new Error('FORBIDDEN');
    if (!Array.isArray(slotsInput) || slotsInput.length === 0 || slotsInput.length > 30) {
      throw new Error('VALIDATION:Provide between 1 and 30 pickup slots');
    }

    const produce = await prisma.produce.findUnique({ where: { id: produceId }, select: { farmId: true } });

    const normalized = slotsInput.map(item => {
      if (!(item.slotStart instanceof Date) || isNaN(item.slotStart.getTime())) {
        throw new Error('VALIDATION:Invalid slotStart timestamp');
      }
      if (!(item.slotEnd instanceof Date) || isNaN(item.slotEnd.getTime())) {
        throw new Error('VALIDATION:Invalid slotEnd timestamp');
      }
      if (item.slotEnd <= item.slotStart) {
        throw new Error('VALIDATION:slotEnd must be strictly after slotStart');
      }
      const maxBookings = item.maxBookings ?? 5;
      if (!Number.isInteger(maxBookings) || maxBookings < 1 || maxBookings > 100) {
        throw new Error('VALIDATION:maxBookings must be an integer between 1 and 100');
      }
      return {
        produceId,
        farmId: produce?.farmId ?? null,
        slotStart: item.slotStart,
        slotEnd: item.slotEnd,
        maxBookings,
      };
    });

    await prisma.pickupSlot.createMany({ data: normalized });
    return await this.listActiveSlots(produceId);
  }

  async createDefaultSlotsIfEligible(produce: Pick<Produce, 'id' | 'farmId' | 'availableFrom' | 'availableUntil' | 'pickupLat' | 'pickupLng'>) {
    if (!produce.availableFrom || !produce.availableUntil || produce.pickupLat === null || produce.pickupLng === null) {
      return [];
    }
    const existing = await prisma.pickupSlot.count({ where: { produceId: produce.id } });
    if (existing > 0) return [];

    const now = new Date();
    const startBase = new Date(Math.max(now.getTime(), produce.availableFrom.getTime()));
    const endLimit = produce.availableUntil;
    if (endLimit <= startBase) return [];

    const slotsData: Array<{ produceId: string; farmId: string | null; slotStart: Date; slotEnd: Date; maxBookings: number }> = [];
    const cursor = new Date(startBase);
    cursor.setUTCHours(0, 0, 0, 0);

    for (let day = 0; day < 5; day++) {
      const dayBase = new Date(cursor.getTime() + day * 86400_000);
      const morningStart = new Date(dayBase.getTime() + 7 * 3600_000);
      const morningEnd = new Date(morningStart.getTime() + 3 * 3600_000);
      const eveningStart = new Date(dayBase.getTime() + 15 * 3600_000);
      const eveningEnd = new Date(eveningStart.getTime() + 3 * 3600_000);

      for (const [slotStart, slotEnd] of [
        [morningStart, morningEnd],
        [eveningStart, eveningEnd],
      ]) {
        if (slotEnd > now && slotStart >= produce.availableFrom && slotEnd <= endLimit) {
          slotsData.push({
            produceId: produce.id,
            farmId: produce.farmId,
            slotStart,
            slotEnd,
            maxBookings: 5,
          });
        }
      }
    }

    if (slotsData.length > 0) {
      await prisma.pickupSlot.createMany({ data: slotsData });
    }
    return slotsData;
  }
}

export const slotsService = new SlotsService();
