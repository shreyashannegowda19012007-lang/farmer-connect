import dotenv from 'dotenv';
dotenv.config();

const port = process.env.PORT ? Number(process.env.PORT) : 3001;

export const ENV = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: port,
  API_PUBLIC_URL: process.env.API_PUBLIC_URL || `http://localhost:${port}`,
  DATABASE_URL: process.env.DATABASE_URL,
  DIRECT_URL: process.env.DIRECT_URL,
  DATABASE_READ_REPLICA_URL: process.env.DATABASE_READ_REPLICA_URL || '',
  REDIS_URL: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  JWT_SECRET: process.env.JWT_SECRET,
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
  JWT_ACCESS_TTL: process.env.JWT_ACCESS_TTL || '15m',
  JWT_REFRESH_TTL: process.env.JWT_REFRESH_TTL || '30d',
  OTP_PROVIDER: (process.env.OTP_PROVIDER || 'mock').toLowerCase(),
  MSG91_AUTH_KEY: process.env.MSG91_AUTH_KEY || '',
  MSG91_TEMPLATE_ID: process.env.MSG91_TEMPLATE_ID || '',
  STORAGE_PROVIDER: (process.env.STORAGE_PROVIDER || 'local').toLowerCase(),
  AWS_REGION: process.env.AWS_REGION || 'ap-south-1',
  S3_PUBLIC_BUCKET: process.env.S3_PUBLIC_BUCKET || '',
  S3_PRIVATE_KYC_BUCKET: process.env.S3_PRIVATE_KYC_BUCKET || '',
  CLOUDFRONT_DOMAIN: process.env.CLOUDFRONT_DOMAIN || '',
  KYC_PROVIDER: (process.env.KYC_PROVIDER || 'sandbox').toLowerCase(),
  KYC_API_KEY: process.env.KYC_API_KEY || '',
  KYC_API_BASE_URL: process.env.KYC_API_BASE_URL || '',
  REQUIRE_VERIFIED_FARMER_TO_PUBLISH: process.env.REQUIRE_VERIFIED_FARMER_TO_PUBLISH === 'true',
  MAPS_PROVIDER: (process.env.MAPS_PROVIDER || 'mock').toLowerCase(),
  GOOGLE_MAPS_API_KEY: process.env.GOOGLE_MAPS_API_KEY || '',
  MAPBOX_ACCESS_TOKEN: process.env.MAPBOX_ACCESS_TOKEN || '',
  OLA_MAPS_API_KEY: process.env.OLA_MAPS_API_KEY || '',
  OSRM_BASE_URL: process.env.OSRM_BASE_URL || '',
  ROUTE_CACHE_TTL_SECONDS: process.env.ROUTE_CACHE_TTL_SECONDS ? Number(process.env.ROUTE_CACHE_TTL_SECONDS) : 3600,
  RESERVATION_TTL_MINUTES: process.env.RESERVATION_TTL_MINUTES ? Number(process.env.RESERVATION_TTL_MINUTES) : 15,
  HANDOVER_OTP_TTL_MINUTES: process.env.HANDOVER_OTP_TTL_MINUTES ? Number(process.env.HANDOVER_OTP_TTL_MINUTES) : 1440,
  LOGISTICS_PROVIDER: (process.env.LOGISTICS_PROVIDER || 'mock').toLowerCase(),
  LOGISTICS_API_KEY: process.env.LOGISTICS_API_KEY || '',
  LOGISTICS_WEBHOOK_SECRET: process.env.LOGISTICS_WEBHOOK_SECRET || 'dev-logistics-webhook-secret-local',
  MONTHLY_FINOPS_BUDGET_USD: process.env.MONTHLY_FINOPS_BUDGET_USD ? Number(process.env.MONTHLY_FINOPS_BUDGET_USD) : 300,
  PAYMENT_PROVIDER: (process.env.PAYMENT_PROVIDER || 'mock').toLowerCase(),
  RAZORPAY_MODE: (process.env.RAZORPAY_MODE || 'test').toLowerCase(),
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID || '',
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET || '',
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET || 'dev-razorpay-webhook-secret-local',
  PLATFORM_COMMISSION_BPS: process.env.PLATFORM_COMMISSION_BPS ? Number(process.env.PLATFORM_COMMISSION_BPS) : 500,
  GST_ON_COMMISSION_BPS: process.env.GST_ON_COMMISSION_BPS ? Number(process.env.GST_ON_COMMISSION_BPS) : 1800,
  LATE_CANCEL_FEE_BPS: process.env.LATE_CANCEL_FEE_BPS ? Number(process.env.LATE_CANCEL_FEE_BPS) : 1000,
  NO_SHOW_FEE_BPS: process.env.NO_SHOW_FEE_BPS ? Number(process.env.NO_SHOW_FEE_BPS) : 2500,
  PLATFORM_LEGAL_NAME: process.env.PLATFORM_LEGAL_NAME || 'Farmer Connect Agritech Pvt Ltd',
  PLATFORM_GSTIN: process.env.PLATFORM_GSTIN || '29AABCF1234K1Z5',
  PLATFORM_STATE: process.env.PLATFORM_STATE || 'Karnataka',
  FCM_ENABLED: process.env.FCM_ENABLED === 'true',
  FCM_PROJECT_ID: process.env.FCM_PROJECT_ID || '',
  FCM_SERVER_KEY: process.env.FCM_SERVER_KEY || '',
  SMS_PROVIDER: (process.env.SMS_PROVIDER || 'mock').toLowerCase(),
  WHATSAPP_PROVIDER: (process.env.WHATSAPP_PROVIDER || 'mock').toLowerCase(),
  WHATSAPP_TOKEN: process.env.WHATSAPP_TOKEN || '',
  WHATSAPP_PHONE_NUMBER_ID: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
  EMAIL_PROVIDER: (process.env.EMAIL_PROVIDER || 'mock').toLowerCase(),
  EMAIL_FROM: process.env.EMAIL_FROM || 'noreply@farmerconnect.local',
  VOICE_PROVIDER: (process.env.VOICE_PROVIDER || 'mock').toLowerCase(),
  EXOTEL_SID: process.env.EXOTEL_SID || '',
  EXOTEL_API_KEY: process.env.EXOTEL_API_KEY || '',
  EXOTEL_API_TOKEN: process.env.EXOTEL_API_TOKEN || '',
  EXOTEL_VIRTUAL_NUMBER: process.env.EXOTEL_VIRTUAL_NUMBER || '+918040009000',
  SENTRY_DSN: process.env.SENTRY_DSN || '',
  AI_VISION_PROVIDER: (process.env.AI_VISION_PROVIDER || 'fallback').toLowerCase(),
  AI_LLM_PROVIDER: (process.env.AI_LLM_PROVIDER || 'fallback').toLowerCase(),
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  OPENAI_API_KEY: process.env.OPENAI_API_KEY || '',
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
