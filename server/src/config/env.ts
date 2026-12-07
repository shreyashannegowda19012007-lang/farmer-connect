import dotenv from 'dotenv';
dotenv.config();

export const ENV = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: process.env.PORT ? Number(process.env.PORT) : 3001,
  DATABASE_URL: process.env.DATABASE_URL,
  DIRECT_URL: process.env.DIRECT_URL,
  REDIS_URL: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  JWT_SECRET: process.env.JWT_SECRET,
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
  JWT_ACCESS_TTL: process.env.JWT_ACCESS_TTL || '15m',
  JWT_REFRESH_TTL: process.env.JWT_REFRESH_TTL || '30d',
  OTP_PROVIDER: (process.env.OTP_PROVIDER || 'mock').toLowerCase(),
  MSG91_AUTH_KEY: process.env.MSG91_AUTH_KEY || '',
  MSG91_TEMPLATE_ID: process.env.MSG91_TEMPLATE_ID || '',
  SENTRY_DSN: process.env.SENTRY_DSN || '',
  LOG_LEVEL: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  TRUST_PROXY: process.env.TRUST_PROXY === 'true',
  DISABLE_WORKERS: process.env.DISABLE_WORKERS === 'true',
  ENABLE_API_DOCS: process.env.ENABLE_API_DOCS === 'true',
  CORS_ORIGINS: process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',').map(s => s.trim()).filter(Boolean)
    : [],
};

// Validate configuration
export function validateEnv() {
  if (!Number.isInteger(ENV.PORT) || ENV.PORT < 1 || ENV.PORT > 65535) {
    console.error('FATAL ERROR: PORT must be a valid integer between 1 and 65535.');
    process.exit(1);
  }

  if (ENV.NODE_ENV === 'production') {
    if (!ENV.JWT_SECRET || ENV.JWT_SECRET.trim() === '') {
      console.error('FATAL ERROR: JWT_SECRET is missing in production.');
      process.exit(1);
    } else if (ENV.JWT_SECRET.trim().length < 32) {
      console.error('FATAL ERROR: JWT_SECRET must be at least 32 characters in production.');
      process.exit(1);
    }
  } else if (!ENV.JWT_SECRET || ENV.JWT_SECRET.trim() === '') {
    console.warn('WARNING: JWT_SECRET is missing. Authentication endpoints will fail until configured.');
  }

  if (!ENV.DATABASE_URL) {
    console.warn('WARNING: DATABASE_URL is missing. Prisma may fail to connect.');
  }

  if (ENV.CORS_ORIGINS.length === 0) {
    if (ENV.NODE_ENV === 'production') {
      console.warn('WARNING: CORS_ORIGINS is empty in production. The API may reject all cross-origin requests.');
    } else {
      ENV.CORS_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];
    }
  }
}
