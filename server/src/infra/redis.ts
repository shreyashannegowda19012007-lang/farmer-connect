import Redis from 'ioredis';
import { v4 as uuidv4 } from 'uuid';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import { ENV } from '../config/env';
import { logger } from '../config/logger';

let redisClient: Redis | null = null;
const memoryFallbackCounters = new Map<string, { count: number; expiresAt: number }>();

export function getRedisClient(): Redis {
  if (!redisClient) {
    redisClient = new Redis(ENV.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
      lazyConnect: true,
      retryStrategy(times) {
        if (ENV.NODE_ENV === 'test' && times > 2) {
          return null;
        }
        return Math.min(times * 100, 3000);
      },
    });

    redisClient.on('error', err => {
      logger.warn({ err: err.message }, 'Redis client error');
    });
  }
  return redisClient;
}

export async function ensureRedisConnected(): Promise<boolean> {
  try {
    const client = getRedisClient();
    if (client.status === 'wait') {
      await client.connect();
    }
    const pong = await client.ping();
    return pong === 'PONG';
  } catch {
    return false;
  }
}

export async function isRedisHealthy(): Promise<boolean> {
  return ensureRedisConnected();
}

export async function getRedisRuntimeStats(): Promise<{
  healthy: boolean;
  usedMemoryHuman: string;
  keyspaceHits: number;
  keyspaceMisses: number;
  cacheHitRatePct: number;
}> {
  try {
    const connected = await ensureRedisConnected();
    if (!connected) {
      return {
        healthy: false,
        usedMemoryHuman: '0B',
        keyspaceHits: 0,
        keyspaceMisses: 0,
        cacheHitRatePct: 0,
      };
    }
    const client = getRedisClient();
    const [memInfo, statsInfo] = await Promise.all([client.info('memory'), client.info('stats')]);
    const memMatch = memInfo.match(/used_memory_human:([^\r\n]+)/);
    const hitsMatch = statsInfo.match(/keyspace_hits:(\d+)/);
    const missesMatch = statsInfo.match(/keyspace_misses:(\d+)/);
    const keyspaceHits = hitsMatch ? Number(hitsMatch[1]) : 0;
    const keyspaceMisses = missesMatch ? Number(missesMatch[1]) : 0;
    const total = keyspaceHits + keyspaceMisses;
    const cacheHitRatePct = total > 0 ? Number(((keyspaceHits * 100) / total).toFixed(1)) : 0;

    return {
      healthy: true,
      usedMemoryHuman: memMatch ? memMatch[1].trim() : 'unknown',
      keyspaceHits,
      keyspaceMisses,
      cacheHitRatePct,
    };
  } catch {
    return {
      healthy: false,
      usedMemoryHuman: '0B',
      keyspaceHits: 0,
      keyspaceMisses: 0,
      cacheHitRatePct: 0,
    };
  }
}

export function createRedisRateLimitStore(prefix: string): RedisStore | undefined {
  if (ENV.NODE_ENV === 'test' || process.env.NODE_ENV === 'test') {
    return undefined;
  }
  const client = getRedisClient();
  return new RedisStore({
    prefix: `rl:${prefix}:`,
    sendCommand: (command: string, ...args: string[]) =>
      client.call(command, ...args) as Promise<RedisReply>,
  });
}

export async function acquireLock(key: string, ttlMs = 5000): Promise<string | null> {
  const token = uuidv4();
  const lockKey = `lock:${key}`;
  try {
    const connected = await ensureRedisConnected();
    if (!connected) return token; // Non-blocking fallback when Redis is unavailable in unit tests
    const res = await getRedisClient().set(lockKey, token, 'PX', ttlMs, 'NX');
    return res === 'OK' ? token : null;
  } catch {
    return token;
  }
}

export async function acquireLockWithWait(
  key: string,
  ttlMs = 8000,
  maxWaitMs = 1500
): Promise<string | null> {
  const deadline = Date.now() + maxWaitMs;
  while (true) {
    const token = await acquireLock(key, ttlMs);
    if (token) return token;
    if (Date.now() >= deadline) return null;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}

export async function releaseLock(key: string, token: string): Promise<void> {
  const lockKey = `lock:${key}`;
  const lua = `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
  `;
  try {
    const client = getRedisClient();
    if (client.status === 'ready') {
      await client.eval(lua, 1, lockKey, token);
    }
  } catch {
    // Best-effort lock release
  }
}

export async function getJson<T>(key: string): Promise<T | null> {
  try {
    if (!(await ensureRedisConnected())) return null;
    const raw = await getRedisClient().get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  try {
    if (!(await ensureRedisConnected())) return;
    await getRedisClient().set(key, JSON.stringify(value), 'EX', ttlSeconds);
  } catch {
    // Non-fatal cache miss
  }
}

export async function incrementWithWindow(key: string, windowSeconds: number): Promise<number> {
  try {
    if (await ensureRedisConnected()) {
      const client = getRedisClient();
      const count = await client.incr(key);
      if (count === 1) {
        await client.expire(key, windowSeconds);
      }
      return count;
    }
  } catch {
    // Fallback below if Redis unavailable in unit test
  }

  const now = Date.now();
  const current = memoryFallbackCounters.get(key);
  if (!current || current.expiresAt <= now) {
    memoryFallbackCounters.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
    return 1;
  }
  current.count += 1;
  return current.count;
}

export async function getCooldownTtl(key: string): Promise<number> {
  try {
    if (await ensureRedisConnected()) {
      return await getRedisClient().ttl(key);
    }
  } catch {
    // Ignore
  }
  return -2;
}

export async function setCooldown(key: string, seconds: number): Promise<void> {
  try {
    if (await ensureRedisConnected()) {
      await getRedisClient().set(key, '1', 'EX', seconds);
    }
  } catch {
    // Ignore
  }
}

export async function resetRedisTestCounters(prefix = 'otp:'): Promise<void> {
  memoryFallbackCounters.clear();
  try {
    if (await ensureRedisConnected()) {
      const client = getRedisClient();
      const keys = await client.keys(`${prefix}*`);
      if (keys.length > 0) {
        await client.del(...keys);
      }
    }
  } catch {
    // Ignore
  }
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      redisClient.disconnect();
    }
    redisClient = null;
  }
}
