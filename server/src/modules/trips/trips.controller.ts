import { Request, Response } from 'express';
import { VehicleType } from '@prisma/client';
import { tripsService } from './trips.service';
import { isNonEmptyString, isValidCoordinates, isValidUUID } from '../../utils/validation';

const VALID_VEHICLES = Object.values(VehicleType);

export class TripsController {
  async getProfile(req: Request, res: Response) {
    try {
      const profile = await tripsService.getTravellerProfile(req.user!.id);
      return res.json({ success: true, data: { profile } });
    } catch (error: any) {
      if (error.message === 'USER_NOT_FOUND') return res.status(404).json({ success: false, message: 'User not found' });
      req.log?.error({ err: error }, 'Get traveller profile error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async upsertProfile(req: Request, res: Response) {
    try {
      const { displayName, preferredLanguage, defaultVehicleType, vehicleNumber, emergencyContact } = req.body ?? {};
      const profile = await tripsService.upsertTravellerProfile(req.user!.id, {
        displayName,
        preferredLanguage,
        defaultVehicleType,
        vehicleNumber,
        emergencyContact,
      });
      return res.json({ success: true, message: 'Traveller profile saved', data: { profile } });
    } catch (error: any) {
      if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
      }
      req.log?.error({ err: error }, 'Upsert traveller profile error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async createTrip(req: Request, res: Response) {
    try {
      const {
        originName,
        originLat,
        originLng,
        destinationName,
        destinationLat,
        destinationLng,
        departureTime,
        vehicleType,
        corridorRadiusKm,
      } = req.body ?? {};

      const oLat = Number(originLat);
      const oLng = Number(originLng);
      const dLat = Number(destinationLat);
      const dLng = Number(destinationLng);

      if (
        !isNonEmptyString(originName) ||
        !isNonEmptyString(destinationName) ||
        !isValidCoordinates(oLat, oLng) ||
        !isValidCoordinates(dLat, dLng)
      ) {
        return res.status(400).json({
          success: false,
          message: 'Valid originName, destinationName, and lat/lng coordinates are required',
        });
      }

      const depDate = departureTime ? new Date(String(departureTime)) : new Date();
      if (isNaN(depDate.getTime())) {
        return res.status(400).json({ success: false, message: 'Valid departureTime timestamp is required' });
      }

      let parsedVehicle: VehicleType | undefined;
      if (vehicleType !== undefined) {
        if (!VALID_VEHICLES.includes(vehicleType as VehicleType)) {
          return res.status(400).json({ success: false, message: 'Invalid vehicleType' });
        }
        parsedVehicle = vehicleType as VehicleType;
      }

      const radius = corridorRadiusKm !== undefined ? Number(corridorRadiusKm) : 5;
      if (!Number.isFinite(radius) || radius < 1 || radius > 50) {
        return res.status(400).json({ success: false, message: 'corridorRadiusKm must be between 1 and 50 km' });
      }

      const trip = await tripsService.createTrip(
        req.user!.id,
        req.user!.role,
        {
          originName,
          originLat: oLat,
          originLng: oLng,
          destinationName,
          destinationLat: dLat,
          destinationLng: dLng,
          departureTime: depDate,
          vehicleType: parsedVehicle,
          corridorRadiusKm: radius,
        },
        req
      );
      return res.status(201).json({ success: true, message: 'Trip created successfully', data: { trip } });
    } catch (error: any) {
      if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
      }
      req.log?.error({ err: error }, 'Create trip error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async listMine(req: Request, res: Response) {
    try {
      const corridorCode = typeof req.query.corridorCode === 'string' ? req.query.corridorCode : undefined;
      const trips = await tripsService.listMyTrips(req.user!.id, corridorCode);
      return res.json({ success: true, data: { trips } });
    } catch (error) {
      req.log?.error({ err: error }, 'List my trips error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async getById(req: Request, res: Response) {
    try {
      const tripId = req.params.id as string;
      if (!isValidUUID(tripId)) return res.status(400).json({ success: false, message: 'Invalid trip ID format' });
      const trip = await tripsService.getTripById(tripId, req.user!.id, req.user!.role);
      return res.json({ success: true, data: { trip } });
    } catch (error: any) {
      if (error.message === 'TRIP_NOT_FOUND') return res.status(404).json({ success: false, message: 'Trip not found' });
      if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
      req.log?.error({ err: error }, 'Get trip error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async update(req: Request, res: Response) {
    try {
      const tripId = req.params.id as string;
      if (!isValidUUID(tripId)) return res.status(400).json({ success: false, message: 'Invalid trip ID format' });
      const trip = await tripsService.updateTrip(
        tripId,
        req.user!.id,
        req.user!.role,
        (req.body ?? {}) as Record<string, unknown>,
        req
      );
      return res.json({ success: true, message: 'Trip updated', data: { trip } });
    } catch (error: any) {
      if (error.message === 'TRIP_NOT_FOUND') return res.status(404).json({ success: false, message: 'Trip not found' });
      if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
      if (typeof error?.message === 'string' && error.message.startsWith('VALIDATION:')) {
        return res.status(400).json({ success: false, message: error.message.slice('VALIDATION:'.length) });
      }
      req.log?.error({ err: error }, 'Update trip error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async remove(req: Request, res: Response) {
    try {
      const tripId = req.params.id as string;
      if (!isValidUUID(tripId)) return res.status(400).json({ success: false, message: 'Invalid trip ID format' });
      const trip = await tripsService.cancelTrip(tripId, req.user!.id, req.user!.role, req);
      return res.json({ success: true, message: 'Trip cancelled', data: { trip } });
    } catch (error: any) {
      if (error.message === 'TRIP_NOT_FOUND') return res.status(404).json({ success: false, message: 'Trip not found' });
      if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
      req.log?.error({ err: error }, 'Cancel trip error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }

  async corridorProduce(req: Request, res: Response) {
    try {
      const tripId = req.params.id as string;
      if (!isValidUUID(tripId)) return res.status(400).json({ success: false, message: 'Invalid trip ID format' });

      const crop = typeof req.query.crop === 'string' && req.query.crop.trim() ? req.query.crop.trim() : undefined;
      const verifiedOnly = req.query.verifiedOnly === 'true';
      const maxDetourMinutes =
        req.query.maxDetourMinutes !== undefined && String(req.query.maxDetourMinutes).trim() !== ''
          ? Number(req.query.maxDetourMinutes)
          : undefined;
      if (maxDetourMinutes !== undefined && (!Number.isFinite(maxDetourMinutes) || maxDetourMinutes < 0)) {
        return res.status(400).json({ success: false, message: 'Invalid maxDetourMinutes filter' });
      }

      const sortBy = typeof req.query.sortBy === 'string' ? (req.query.sortBy as any) : 'recommended';

      const data = await tripsService.getTripCorridorProduce(tripId, req.user!.id, req.user!.role, {
        crop,
        verifiedOnly,
        maxDetourMinutes,
        sortBy,
      });
      return res.json({ success: true, data });
    } catch (error: any) {
      if (error.message === 'TRIP_NOT_FOUND') return res.status(404).json({ success: false, message: 'Trip not found' });
      if (error.message === 'FORBIDDEN') return res.status(403).json({ success: false, message: 'Forbidden' });
      req.log?.error({ err: error }, 'Trip corridor produce error');
      return res.status(500).json({ success: false, message: 'Internal server error' });
    }
  }
}

export const tripsController = new TripsController();
