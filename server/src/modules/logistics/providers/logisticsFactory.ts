import { LogisticsProviderType } from '@prisma/client';
import { ENV } from '../../../config/env';
import { ExternalLogisticsProvider } from './externalLogisticsProvider';
import { LogisticsProvider } from './logistics.interface';
import { MockLogisticsProvider } from './mockLogisticsProvider';

export function resolveLogisticsProviderEnum(raw?: string | null): LogisticsProviderType {
  const clean = (raw || ENV.LOGISTICS_PROVIDER || process.env.LOGISTICS_PROVIDER || 'mock')
    .trim()
    .toUpperCase();
  if (clean === 'PORTER') return LogisticsProviderType.PORTER;
  if (clean === 'DELHIVERY') return LogisticsProviderType.DELHIVERY;
  if (clean === 'SHADOWFAX') return LogisticsProviderType.SHADOWFAX;
  return LogisticsProviderType.MOCK;
}

export function getLogisticsProvider(override?: string | LogisticsProviderType | null): LogisticsProvider {
  const enumVal = resolveLogisticsProviderEnum(override ? String(override) : undefined);
  if (enumVal === LogisticsProviderType.MOCK) {
    return new MockLogisticsProvider();
  }
  return new ExternalLogisticsProvider(enumVal);
}
