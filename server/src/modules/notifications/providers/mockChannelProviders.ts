import crypto from 'crypto';
import { logger } from '../../../config/logger';
import {
  ChannelDeliveryResult,
  IEmailProvider,
  IPushProvider,
  ISmsProvider,
  IWhatsAppProvider,
} from './notificationChannels.interface';

function mockRef(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export class MockPushProvider implements IPushProvider {
  readonly providerName = 'mock_fcm';
  async sendPush(input: { tokens: string[]; title: string; body: string }): Promise<ChannelDeliveryResult> {
    logger.debug({ count: input.tokens.length, title: input.title }, 'MockPushProvider dispatched');
    return { provider: this.providerName, providerRef: mockRef('fcm'), status: 'SENT' };
  }
}

export class MockSmsProvider implements ISmsProvider {
  readonly providerName = 'mock_sms';
  async sendSms(input: { phone: string; message: string; templateKey: string }): Promise<ChannelDeliveryResult> {
    logger.debug({ templateKey: input.templateKey }, 'MockSmsProvider dispatched');
    return { provider: this.providerName, providerRef: mockRef('sms'), status: 'SENT' };
  }
}

export class MockWhatsAppProvider implements IWhatsAppProvider {
  readonly providerName = 'mock_whatsapp';
  async sendTemplate(input: { templateKey: string }): Promise<ChannelDeliveryResult> {
    logger.debug({ templateKey: input.templateKey }, 'MockWhatsAppProvider dispatched');
    return { provider: this.providerName, providerRef: mockRef('wa'), status: 'SENT' };
  }
}

export class MockEmailProvider implements IEmailProvider {
  readonly providerName = 'mock_email';
  async sendEmail(input: { subject: string }): Promise<ChannelDeliveryResult> {
    logger.debug({ subject: input.subject }, 'MockEmailProvider dispatched');
    return { provider: this.providerName, providerRef: mockRef('mail'), status: 'SENT' };
  }
}
