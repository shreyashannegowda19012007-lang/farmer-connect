import { prisma } from '../../infra/prisma';
import { geoService } from '../geo/geo.service';

export class UsersService {
  async getProfile(userId: string) {
    return await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        phone: true,
        phoneVerified: true,
        name: true,
        role: true,
        location: true,
        latitude: true,
        longitude: true,
        verificationStatus: true,
        createdAt: true,
      },
    });
  }

  async updateProfile(
    userId: string,
    data: { name?: string; location?: string; latitude?: number; longitude?: number }
  ) {
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.location !== undefined ? { location: data.location } : {}),
        ...(data.latitude !== undefined ? { latitude: data.latitude } : {}),
        ...(data.longitude !== undefined ? { longitude: data.longitude } : {}),
      },
      select: {
        id: true,
        email: true,
        phone: true,
        phoneVerified: true,
        name: true,
        role: true,
        location: true,
        latitude: true,
        longitude: true,
        verificationStatus: true,
      },
    });

    if (data.latitude !== undefined && data.longitude !== undefined) {
      await geoService.syncUserLocationGeo(userId, data.latitude, data.longitude);
    }

    return updated;
  }
}

export const usersService = new UsersService();
