import { OrderStatus, Role } from '@prisma/client';

export const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
  CONFIRMED: [OrderStatus.PROCESSING, OrderStatus.PICKUP, OrderStatus.CANCELLED],
  PROCESSING: [OrderStatus.PICKUP, OrderStatus.CANCELLED],
  PICKUP: [OrderStatus.IN_TRANSIT, OrderStatus.CANCELLED],
  IN_TRANSIT: [OrderStatus.DELIVERED, OrderStatus.CANCELLED],
  DELIVERED: [],
  CANCELLED: [],
};

export function validateOrderTransition(params: {
  currentStatus: OrderStatus;
  nextStatus: OrderStatus;
  actorId: string;
  actorRole: Role;
  buyerId: string;
  supplierId: string;
}): void {
  const { currentStatus, nextStatus, actorId, actorRole, buyerId, supplierId } = params;

  if (actorId !== buyerId && actorId !== supplierId && actorRole !== Role.ADMIN) {
    throw new Error('FORBIDDEN');
  }

  if (currentStatus === nextStatus) {
    throw new Error('NO_CHANGE');
  }

  const allowedNext = ALLOWED_TRANSITIONS[currentStatus] || [];
  if (!allowedNext.includes(nextStatus)) {
    throw new Error('INVALID_TRANSITION');
  }

  if (actorRole !== Role.ADMIN) {
    if (actorId === buyerId) {
      if (
        nextStatus === OrderStatus.CONFIRMED ||
        nextStatus === OrderStatus.PROCESSING ||
        nextStatus === OrderStatus.PICKUP ||
        nextStatus === OrderStatus.IN_TRANSIT
      ) {
        throw new Error('FORBIDDEN');
      }
      if (
        nextStatus === OrderStatus.CANCELLED &&
        currentStatus !== OrderStatus.PENDING &&
        currentStatus !== OrderStatus.CONFIRMED
      ) {
        throw new Error('FORBIDDEN');
      }
    } else if (actorId === supplierId) {
      if (nextStatus === OrderStatus.DELIVERED) {
        throw new Error('FORBIDDEN');
      }
      if (nextStatus === OrderStatus.CANCELLED && currentStatus === OrderStatus.IN_TRANSIT) {
        throw new Error('FORBIDDEN');
      }
    }
  }
}
