import pino from 'pino';
import pinoHttp from 'pino-http';
import { Request, Response } from 'express';
import { ENV } from './env';

export const logger = pino({
  level: ENV.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      'password',
      'passwordHash',
      'otp',
      'code',
      'token',
      'refreshToken',
      '*.password',
      '*.otp',
      '*.token',
      '*.refreshToken',
    ],
    censor: '[REDACTED]',
  },
  base: {
    service: 'farmer-connect-api',
    env: ENV.NODE_ENV,
  },
});

export const httpLogger = pinoHttp({
  logger,
  genReqId: (req: Request) => req.requestId || (req.headers['x-request-id'] as string) || '',
  customProps: (req: Request, _res: Response) => ({
    requestId: req.requestId,
    userId: req.user?.id,
    role: req.user?.role,
  }),
  autoLogging: ENV.NODE_ENV !== 'test',
});
