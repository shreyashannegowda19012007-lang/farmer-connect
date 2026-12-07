import { ENV } from '../../../config/env';
import {
  IEmailProvider,
  IPushProvider,
  ISmsProvider,
  IWhatsAppProvider,
} from './notificationChannels.interface';
import {
  MockEmailProvider,
  MockPushProvider,
  MockSmsProvider,
  MockWhatsAppProvider,
} from './mockChannelProviders';
import {
  FcmPushProvider,
  Msg91SmsProvider,
  SesEmailProvider,
  WhatsAppBusinessProvider,
} from './liveChannelProviders';

export function getPushProvider(): IPushProvider {
  return ENV.FCM_ENABLED && ENV.FCM_SERVER_KEY ? new FcmPushProvider() : new MockPushProvider();
}

export function getSmsProvider(): ISmsProvider {
  return ENV.SMS_PROVIDER === 'msg91' ? new Msg91SmsProvider() : new MockSmsProvider();
}

export function getWhatsAppProvider(): IWhatsAppProvider {
  return ENV.WHATSAPP_PROVIDER === 'meta' ? new WhatsAppBusinessProvider() : new MockWhatsAppProvider();
}

export function getEmailProvider(): IEmailProvider {
  return ENV.EMAIL_PROVIDER === 'ses' ? new SesEmailProvider() : new MockEmailProvider();
}
