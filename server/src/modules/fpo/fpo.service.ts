import { Request } from 'express';
import { AuditAction, OrderStatus, Role } from '@prisma/client';
import { prisma } from '../../infra/prisma';
import { auditService } from '../audit/audit.service';
import { isNonEmptyString, isValidEmail, normalizePhone } from '../../utils/validation';

export class FpoService {
  async listMembers(fpoUserId: string) {
    const memberships = await prisma.fpoMembership.findMany({
      where: { fpoUserId },
      orderBy: { createdAt: 'desc' },
      include: {
        farmerUser: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            phoneVerified: true,
            location: true,
            verificationStatus: true,
            _count: {
              select: { produce: true },
            },
          },
        },
      },
    });

    return memberships.map(m => ({
      id: m.id,
      fpoUserId: m.fpoUserId,
      farmerUserId: m.farmerUserId,
      status: m.status,
      canManageListings: m.canManageListings,
      canReceivePayouts: m.canReceivePayouts,
      createdAt: m.createdAt,
      farmer: {
        id: m.farmerUser.id,
        name: m.farmerUser.name,
        email: m.farmerUser.email,
        phone: m.farmerUser.phone,
        phoneVerified: m.farmerUser.phoneVerified,
        location: m.farmerUser.location,
        verificationStatus: m.farmerUser.verificationStatus,
        produceCount: m.farmerUser._count.produce,
      },
    }));
  }

  async addMember(
    fpoUserId: string,
    input: {
      phone?: string;
      email?: string;
      name?: string;
      location?: string;
      canManageListings?: boolean;
      canReceivePayouts?: boolean;
    },
    req?: Request
  ) {
    const normalizedPhone = input.phone ? normalizePhone(input.phone) : null;
    if (input.phone && !normalizedPhone) {
      throw new Error('VALIDATION:Invalid phone format');
    }

    const normalizedEmail = input.email ? input.email.trim().toLowerCase() : null;
    if (input.email && !isValidEmail(normalizedEmail)) {
      throw new Error('VALIDATION:Invalid email format');
    }

    if (!normalizedPhone && !normalizedEmail) {
      throw new Error('VALIDATION:Phone or email is required to add a member farmer');
    }

    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [
          ...(normalizedPhone ? [{ phone: normalizedPhone }] : []),
          ...(normalizedEmail ? [{ email: normalizedEmail }] : []),
        ],
      },
    });

    if (existingUser && existingUser.role !== Role.FARMER) {
      throw new Error('VALIDATION:Only FARMER accounts can be added as FPO members');
    }

    let farmerUser = existingUser;
    if (!farmerUser) {
      if (!isNonEmptyString(input.name)) {
        throw new Error('VALIDATION:Name is required when onboarding a new member farmer');
      }
      farmerUser = await prisma.user.create({
        data: {
          name: input.name.trim(),
          phone: normalizedPhone,
          email: normalizedEmail,
          location: input.location && input.location.trim() ? input.location.trim() : null,
          role: Role.FARMER,
        },
      });
    }

    const existingMembership = await prisma.fpoMembership.findUnique({
      where: { fpoUserId_farmerUserId: { fpoUserId, farmerUserId: farmerUser.id } },
    });
    if (existingMembership) {
      throw new Error('ALREADY_MEMBER');
    }

    const membership = await prisma.$transaction(async tx => {
      const created = await tx.fpoMembership.create({
        data: {
          fpoUserId,
          farmerUserId: farmerUser!.id,
          status: 'ACTIVE',
          canManageListings: input.canManageListings ?? true,
          canReceivePayouts: input.canReceivePayouts ?? false,
        },
        include: {
          farmerUser: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              location: true,
              verificationStatus: true,
            },
          },
        },
      });

      const existingProfile = await tx.farmerProfile.findUnique({ where: { userId: farmerUser!.id } });
      if (existingProfile) {
        await tx.farmerProfile.update({
          where: { id: existingProfile.id },
          data: { fpoId: fpoUserId },
        });
      }

      return created;
    });

    await auditService.record({
      actorId: fpoUserId,
      actorRole: Role.FPO,
      action: AuditAction.FPO_MEMBER_ADDED,
      entityType: 'FpoMembership',
      entityId: membership.id,
      metadata: { farmerUserId: farmerUser.id, canManageListings: membership.canManageListings },
      req,
    });

    return membership;
  }

  async updateMember(
    fpoUserId: string,
    farmerUserId: string,
    patch: { status?: string; canManageListings?: boolean; canReceivePayouts?: boolean }
  ) {
    const existing = await prisma.fpoMembership.findUnique({
      where: { fpoUserId_farmerUserId: { fpoUserId, farmerUserId } },
    });
    if (!existing) throw new Error('MEMBERSHIP_NOT_FOUND');

    if (patch.status !== undefined && patch.status !== 'ACTIVE' && patch.status !== 'SUSPENDED') {
      throw new Error('VALIDATION:status must be ACTIVE or SUSPENDED');
    }

    return await prisma.fpoMembership.update({
      where: { id: existing.id },
      data: {
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(typeof patch.canManageListings === 'boolean' ? { canManageListings: patch.canManageListings } : {}),
        ...(typeof patch.canReceivePayouts === 'boolean' ? { canReceivePayouts: patch.canReceivePayouts } : {}),
      },
    });
  }

  async removeMember(fpoUserId: string, farmerUserId: string, req?: Request) {
    const existing = await prisma.fpoMembership.findUnique({
      where: { fpoUserId_farmerUserId: { fpoUserId, farmerUserId } },
    });
    if (!existing) throw new Error('MEMBERSHIP_NOT_FOUND');

    await prisma.$transaction(async tx => {
      await tx.fpoMembership.delete({ where: { id: existing.id } });
      await tx.farmerProfile.updateMany({
        where: { userId: farmerUserId, fpoId: fpoUserId },
        data: { fpoId: null },
      });
    });

    await auditService.record({
      actorId: fpoUserId,
      actorRole: Role.FPO,
      action: AuditAction.FPO_MEMBER_REMOVED,
      entityType: 'FpoMembership',
      entityId: existing.id,
      metadata: { farmerUserId },
      req,
    });
  }

  async listAggregatedOrders(fpoUserId: string) {
    const memberships = await prisma.fpoMembership.findMany({
      where: { fpoUserId, status: 'ACTIVE' },
      select: { farmerUserId: true },
    });
    const memberIds = memberships.map(m => m.farmerUserId);

    return await prisma.order.findMany({
      where: {
        OR: [
          { supplierId: fpoUserId },
          ...(memberIds.length > 0 ? [{ supplierId: { in: memberIds } }] : []),
          { produce: { managedByFpoId: fpoUserId } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      include: {
        buyer: { select: { name: true, location: true } },
        supplier: { select: { id: true, name: true, location: true } },
        produce: { select: { id: true, crop: true, unit: true, managedByFpoId: true } },
        events: { orderBy: { createdAt: 'asc' } },
      },
    });
  }

  async getEarningsSummary(fpoUserId: string) {
    const memberships = await prisma.fpoMembership.findMany({
      where: { fpoUserId, status: 'ACTIVE' },
      select: { farmerUserId: true },
    });
    const supplierIds = [fpoUserId, ...memberships.map(m => m.farmerUserId)];

    const orders = await prisma.order.findMany({
      where: { supplierId: { in: supplierIds }, status: { not: OrderStatus.CANCELLED } },
      select: { agreedQuantity: true, agreedPrice: true, status: true },
    });

    const ledgerEntries = await prisma.escrowLedger.findMany({
      where: { supplierId: { in: supplierIds } },
      orderBy: { createdAt: 'desc' },
      include: {
        order: { select: { id: true, produce: { select: { crop: true } } } },
        supplier: { select: { id: true, name: true } },
      },
    });

    let lockedPaise = 0;
    let releasedPaise = 0;
    for (const entry of ledgerEntries) {
      if (entry.entryType === 'ESCROW_LOCKED') lockedPaise += entry.amount;
      if (entry.entryType === 'ESCROW_RELEASED') releasedPaise += entry.amount;
      if (entry.entryType === 'ESCROW_CANCELLED') lockedPaise -= entry.amount;
    }
    const netHeldPaise = Math.max(0, lockedPaise - releasedPaise);
    const totalOrderValueInr = orders.reduce((acc, o) => acc + o.agreedPrice * o.agreedQuantity, 0);

    return {
      isSimulation: true,
      simulationNotice: 'Simulated ledger summary only — no real payouts or fiat settlement occur in Phase 2.',
      memberCount: memberships.length,
      totalActiveOrders: orders.length,
      deliveredOrders: orders.filter(o => o.status === OrderStatus.DELIVERED).length,
      totalOrderValueInr: Math.round(totalOrderValueInr * 100) / 100,
      escrowHeldPaise: netHeldPaise,
      escrowReleasedPaise: releasedPaise,
      recentLedger: ledgerEntries.slice(0, 15),
    };
  }
}

export const fpoService = new FpoService();
