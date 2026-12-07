import { FulfillmentMode, OrderStatus, Role } from '@prisma/client';

export const ALLOWED_B2B_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
  CONFIRMED: [OrderStatus.PROCESSING, OrderStatus.PICKUP, OrderStatus.CANCELLED],
  PROCESSING: [OrderStatus.PICKUP, OrderStatus.CANCELLED],
  PICKUP: [OrderStatus.IN_TRANSIT, OrderStatus.CANCELLED],
  IN_TRANSIT: [OrderStatus.DELIVERED, OrderStatus.CANCELLED],
  DELIVERED: [],
  CANCELLED: [],
  RESERVED: [],
  READY_FOR_PICKUP: [],
  PICKED_UP: [],
  NO_SHOW: [],
};

export const ALLOWED_ROUTE_PICKUP_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  RESERVED: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
  CONFIRMED: [OrderStatus.READY_FOR_PICKUP, OrderStatus.NO_SHOW, OrderStatus.CANCELLED],
  READY_FOR_PICKUP: [OrderStatus.PICKED_UP, OrderStatus.NO_SHOW, OrderStatus.CANCELLED],
  PICKED_UP: [],
  NO_SHOW: [],
  CANCELLED: [],
  PENDING: [],
  PROCESSING: [],
  PICKUP: [],
  IN_TRANSIT: [],
  DELIVERED: [],
};

// Kept exported for existing callers/tests inspecting B2B transitions
export const ALLOWED_TRANSITIONS = ALLOWED_B2B_TRANSITIONS;

export function validateOrderTransition(params: {
  fulfillmentMode?: FulfillmentMode;
  currentStatus: OrderStatus;
  nextStatus: OrderStatus;
  actorId: string;
  actorRole: Role;
  buyerId: string;
  supplierId: string;
  viaVerifiedHandover?: boolean;
  viaNoShowEndpoint?: boolean;
}): void {
  const {
    fulfillmentMode = FulfillmentMode.B2B_DELIVERY,
    currentStatus,
    nextStatus,
    actorId,
    actorRole,
    buyerId,
    supplierId,
    viaVerifiedHandover = false,
    viaNoShowEndpoint = false,
  } = params;

  if (actorId !== buyerId && actorId !== supplierId && actorRole !== Role.ADMIN) {
    throw new Error('FORBIDDEN');
  }

  if (currentStatus === nextStatus) {
    throw new Error('NO_CHANGE');
  }

  const transitionMap =
    fulfillmentMode === FulfillmentMode.ROUTE_PICKUP
      ? ALLOWED_ROUTE_PICKUP_TRANSITIONS
      : ALLOWED_B2B_TRANSITIONS;

  const allowedNext = transitionMap[currentStatus] || [];
  if (!allowedNext.includes(nextStatus)) {
    throw new Error('INVALID_TRANSITION');
  }

  if (fulfillmentMode === FulfillmentMode.ROUTE_PICKUP) {
    if (nextStatus === OrderStatus.PICKED_UP && !viaVerifiedHandover) {
      throw new Error('HANDOVER_VERIFICATION_REQUIRED');
    }
    if (nextStatus === OrderStatus.NO_SHOW && !viaNoShowEndpoint) {
      throw new Error('USE_NO_SHOW_ENDPOINT');
    }
    if (actorRole !== Role.ADMIN) {
      if (actorId === buyerId) {
        if (nextStatus !== OrderStatus.CANCELLED) {
          throw new Error('FORBIDDEN');
        }
        if (currentStatus !== OrderStatus.RESERVED && currentStatus !== OrderStatus.CONFIRMED) {
          throw new Error('FORBIDDEN');
        }
      } else if (actorId === supplierId) {
        if (nextStatus === OrderStatus.PICKED_UP && !viaVerifiedHandover) {
          throw new Error('FORBIDDEN');
        }
      }
    }
    return;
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
