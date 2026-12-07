import * as Sentry from '@sentry/node';
import { Express } from 'express';
import { ENV } from './env';

let sentryEnabled = false;

export function initSentry(): void {
  if (!ENV.SENTRY_DSN || ENV.SENTRY_DSN.trim() === '') {
    sentryEnabled = false;
    return;
  }

  Sentry.init({
    dsn: ENV.SENTRY_DSN,
    environment: ENV.NODE_ENV,
    tracesSampleRate: ENV.NODE_ENV === 'production' ? 0.1 : 1.0,
    beforeSend(event) {
      if (event.request?.headers) {
        delete event.request.headers.authorization;
        delete event.request.headers.cookie;
        delete event.request.headers['x-razorpay-signature'];
      }
      if (event.user) {
        delete event.user.email;
        delete event.user.ip_address;
      }
      return event;
    },
  });
  sentryEnabled = true;
}

export function attachSentryErrorHandler(app: Express): void {
  if (sentryEnabled) {
    Sentry.setupExpressErrorHandler(app);
  }
}

export function captureError(err: unknown, context?: Record<string, unknown>): void {
  if (!sentryEnabled) return;
  Sentry.withScope(scope => {
    if (context) {
      scope.setContext('metadata', context);
    }
    Sentry.captureException(err);
  });
}
