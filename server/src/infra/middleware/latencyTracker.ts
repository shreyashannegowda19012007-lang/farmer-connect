import { Request, Response, NextFunction } from 'express';

const WINDOW_SIZE = 200;
const domainSamples = new Map<string, number[]>();

const TRACKED_DOMAINS = [
  'orders',
  'geo',
  'trips',
  'payments',
  'analytics',
  'ai',
  'logistics',
  'b2b',
  'pilot',
  'scale',
];

const ALLOWED_DOMAINS = new Set([
  'orders',
  'geo',
  'trips',
  'payments',
  'analytics',
  'ai',
  'logistics',
  'b2b',
  'pilot',
  'scale',
  'auth',
  'users',
  'produce',
  'requirements',
  'matches',
  'escrow',
  'media',
  'farmers',
  'fpo',
  'notifications',
  'reports',
  'disputes',
  'support',
  'invoices',
  'payouts',
  'handover',
  'admin',
  'legal',
  'corridors',
  'recommendations',
  'health',
  'other',
]);

function resolveDomain(urlPath: string): string | null {
  if (!urlPath.startsWith('/api/')) return null;
  const parts = urlPath.slice(5).split('/').filter(Boolean);
  if (parts.length === 0) return null;
  if (parts[0] === 'admin' && parts[1]) {
    if (parts[1] === 'scale') return 'scale';
    if (parts[1] === 'analytics') return 'analytics';
    if (parts[1] === 'pilot') return 'pilot';
    if (parts[1] === 'ai') return 'ai';
    if (parts[1] === 'b2b') return 'b2b';
    return 'admin';
  }
  if (parts[0] === 'webhooks') {
    return parts[1] === 'logistics' ? 'logistics' : 'payments';
  }
  // Bounded domain key prevents unbounded Map growth from arbitrary 404 paths
  return ALLOWED_DOMAINS.has(parts[0]) ? parts[0] : 'other';
}

export function latencyTrackerMiddleware(req: Request, res: Response, next: NextFunction) {
  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const domain = resolveDomain(req.path || req.originalUrl || '');
    if (!domain) return;
    const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const arr = domainSamples.get(domain) || [];
    arr.push(Number(elapsedMs.toFixed(2)));
    if (arr.length > WINDOW_SIZE) arr.shift();
    domainSamples.set(domain, arr);
  });
  next();
}

export interface ModuleLatencyStat {
  module: string;
  sampleCount: number;
  p50Ms: number;
  p95Ms: number;
  avgMs: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return Number(sorted[idx].toFixed(2));
}

export function getModuleLatencyStats(): ModuleLatencyStat[] {
  const names = new Set<string>([...TRACKED_DOMAINS, ...domainSamples.keys()]);
  return Array.from(names)
    .sort()
    .map(mod => {
      const samples = domainSamples.get(mod) || [];
      if (samples.length === 0) {
        return { module: mod, sampleCount: 0, p50Ms: 0, p95Ms: 0, avgMs: 0 };
      }
      const sorted = [...samples].sort((a, b) => a - b);
      const avg = sorted.reduce((acc, v) => acc + v, 0) / sorted.length;
      return {
        module: mod,
        sampleCount: sorted.length,
        p50Ms: percentile(sorted, 0.5),
        p95Ms: percentile(sorted, 0.95),
        avgMs: Number(avg.toFixed(2)),
      };
    });
}
