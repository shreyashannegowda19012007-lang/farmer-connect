import { PrismaClient } from '@prisma/client';
import { ENV } from '../config/env';

export const prisma = new PrismaClient();

const replicaUrl = (ENV.DATABASE_READ_REPLICA_URL || process.env.DATABASE_READ_REPLICA_URL || '').trim();
export const hasReadReplicaConfigured = Boolean(replicaUrl && replicaUrl !== ENV.DATABASE_URL);

export const prismaRead: PrismaClient = hasReadReplicaConfigured
  ? new PrismaClient({ datasources: { db: { url: replicaUrl } } })
  : prisma;

export function getDbRoutingStatus() {
  return {
    mode: hasReadReplicaConfigured ? ('primary_plus_read_replica' as const) : ('primary_only' as const),
    readReplicaConfigured: hasReadReplicaConfigured,
    writeTarget: 'primary',
    readTarget: hasReadReplicaConfigured ? 'read_replica' : 'primary_fallback',
  };
}

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
  if (hasReadReplicaConfigured && prismaRead !== prisma) {
    await prismaRead.$disconnect();
  }
}
