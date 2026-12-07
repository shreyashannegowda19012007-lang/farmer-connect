import { Request, Response } from 'express';
import { bookingsService, ReserveItemInput } from './bookings.service';
import { slotsService } from './slots.service';
import { isValidUUID } from '../../utils/validation';

export class BookingsController {
  async listSlots(req: Request, res: Response) {
    try {
      const produceId = req.params.produceId as string;
      if (!isValidUUID(produceId)) return res.status(400).json({ success: false, message: 'Invalid produce ID format' });
      const slots = await slotsService.listActiveSlots(produceId);
      return res.json({ success: true, data: { slots } });
    } catch (error: any) {
      if (error.message === 'PRODUCE_NOT_FOUND') return res.status(404).json({ success: false, message: 'Produce not found' });
      req.log?.error({ err: error }, 'List pickup slots error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async createSlots(req: Request, res: Response) {
    try {
      const produceId = req.params.produceId as string;
      if (!isValidUUID(produceId)) return res.status(400).json({ success: false, message: 'Invalid produce ID format' });

      const rawSlots = Array.isArray(req.body?.slots)
        ? req.body.slots
        : [
            {
              slotStart: req.body?.slotStart,
              slotEnd: req.body?.slotEnd,
              maxBookings: req.body?.maxBookings,
            },
          ];

      const parsed = rawSlots.map((s: any) => ({
        slotStart: new Date(String(s?.slotStart || '')),
        slotEnd: new Date(String(s?.slotEnd || '')),
        maxBookings: s?.maxBookings !== undefined ? Number(s.maxBookings) : 5,
      }));

      const slots = await slotsService.createSlots(produceId, req.user!.id, req.user!.role, parsed);
      return res.status(201).json({ success: true, message: 'Pickup slots created', data: { slots } });
    } catch (error: any) {
      if (error.message === 'PRODUCE_NOT_FOUND') return res.status(404).json({ success: false, message: 'Produce not found' });
      if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
      if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
      }
      req.log?.error({ err: error }, 'Create pickup slots error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async getCart(req: Request, res: Response) {
    try {
      const cart = await bookingsService.getCart(req.user!.id);
      return res.json({ success: true, data: cart });
    } catch (error) {
      req.log?.error({ err: error }, 'Get cart error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async upsertCartItem(req: Request, res: Response) {
    try {
      const { produceId, quantity, pickupSlotId, tripId } = req.body ?? {};
      const item = await bookingsService.upsertCartItem(req.user!.id, {
        produceId,
        quantity: Number(quantity),
        pickupSlotId: pickupSlotId || null,
        tripId: tripId || null,
      });
      return res.status(201).json({ success: true, message: 'Cart updated', data: { item } });
    } catch (error: any) {
      return handleBookingError(error, req, res);
    }
  }

  async removeCartItem(req: Request, res: Response) {
    try {
      const itemId = req.params.itemId as string;
      if (!isValidUUID(itemId)) return res.status(400).json({ success: false, message: 'Invalid cart item ID format' });
      await bookingsService.removeCartItem(req.user!.id, itemId);
      return res.json({ success: true, message: 'Cart item removed' });
    } catch (error: any) {
      if (error.message === 'CART_ITEM_NOT_FOUND') return res.status(404).json({ success: false, message: 'Cart item not found' });
      req.log?.error({ err: error }, 'Remove cart item error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async clearCart(req: Request, res: Response) {
    try {
      await bookingsService.clearCart(req.user!.id);
      return res.json({ success: true, message: 'Cart cleared' });
    } catch (error) {
      req.log?.error({ err: error }, 'Clear cart error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async reserveCart(req: Request, res: Response) {
    try {
      const rawItems = Array.isArray(req.body?.items) ? (req.body.items as ReserveItemInput[]) : undefined;
      const ttlMinutes = req.body?.ttlMinutes !== undefined ? Number(req.body.ttlMinutes) : undefined;
      const result = await bookingsService.reserveCart(
        req.user!.id,
        req.user!.role,
        { items: rawItems, ttlMinutes },
        req
      );
      return res.status(201).json({
        success: true,
        message: 'Stock reserved cleanly',
        data: result,
      });
    } catch (error: any) {
      return handleBookingError(error, req, res);
    }
  }

  async checkout(req: Request, res: Response) {
    try {
      const { tripId, pickupSlotId, ttlMinutes } = req.body ?? {};
      if (tripId !== undefined && tripId !== null && !isValidUUID(tripId)) {
        return res.status(400).json({ success: false, message: 'Invalid tripId format' });
      }
      if (pickupSlotId !== undefined && pickupSlotId !== null && !isValidUUID(pickupSlotId)) {
        return res.status(400).json({ success: false, message: 'Invalid pickupSlotId format' });
      }
      const data = await bookingsService.checkoutBooking(
        req.user!.id,
        req.user!.role,
        {
          tripId: typeof tripId === 'string' ? tripId : undefined,
          pickupSlotId: typeof pickupSlotId === 'string' ? pickupSlotId : undefined,
          ttlMinutes: ttlMinutes !== undefined ? Number(ttlMinutes) : undefined,
        },
        req
      );
      return res.status(201).json({ success: true, message: 'Route-pickup booking created', data });
    } catch (error: any) {
      return handleBookingError(error, req, res);
    }
  }
}

function handleBookingError(error: any, req: Request, res: Response) {
  if (error.message === 'PRODUCE_NOT_FOUND') return res.status(404).json({ success: false, message: 'Produce not found' });
  if (error.message === 'PRODUCE_UNAVAILABLE') return res.status(409).json({ success: false, message: 'Produce is unavailable' });
  if (error.message === 'INSUFFICIENT_INVENTORY') return res.status(409).json({ success: false, message: 'Insufficient bookable stock remaining' });
  if (error.message === 'CONCURRENT_LOCK_BUSY') return res.status(409).json({ success: false, message: 'Concurrent stock reservation in progress, please retry' });
  if (error.message === 'ORDER_BELOW_MIN_QTY') return res.status(400).json({ success: false, message: 'Quantity is below the minimum order quantity' });
  if (error.message === 'ORDER_ABOVE_MAX_QTY') return res.status(400).json({ success: false, message: 'Quantity exceeds the maximum order quantity' });
  if (error.message === 'SLOT_UNAVAILABLE') return res.status(400).json({ success: false, message: 'Pickup slot is invalid or inactive' });
  if (error.message === 'SLOT_FULL') return res.status(409).json({ success: false, message: 'Pickup slot capacity is full' });
  if (error.message === 'INVALID_TRIP') return res.status(400).json({ success: false, message: 'Invalid or unauthorized tripId' });
  if (error.message === 'EMPTY_CART') return res.status(400).json({ success: false, message: 'Cart is empty' });
  if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
    return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
  }
  req.log?.error({ err: error }, 'Booking operation error');
  return res.status(500).json({ success: false, message: 'Internal server error' });
}

export const bookingsController = new BookingsController();
