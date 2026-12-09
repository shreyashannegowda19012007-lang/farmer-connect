import { ENV } from '../../../config/env';
import {
  ChannelDeliveryResult,
  IEmailProvider,
  IPushProvider,
  ISmsProvider,
  IWhatsAppProvider,
} from './notificationChannels.interface';

export class FcmPushProvider implements IPushProvider {
  readonly providerName = 'fcm';

  async sendPush(input: {
    tokens: string[];
    title: string;
    body: string;
    data?: Record<string, string>;
  }): Promise<ChannelDeliveryResult> {
    if (!ENV.FCM_SERVER_KEY || input.tokens.length === 0) {
      return {
        provider: this.providerName,
        providerRef: '',
        status: 'FAILED',
        errorMessage: 'FCM server key or device tokens unavailable',
      };
    }
    const resp = await fetch('https://fcm.googleapis.com/fcm/send', {
      method: 'POST',
      headers: {
        Authorization: `key=${ENV.FCM_SERVER_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        registration_ids: input.tokens,
        notification: { title: input.title, body: input.body },
        data: input.data || {},
      }),
      signal: AbortSignal.timeout(8000),
    });
    const json = (await resp.json().catch(() => ({}))) as { multicast_id?: string | number };
    if (!resp.ok) {
      return {
        provider: this.providerName,
        providerRef: '',
        status: 'FAILED',
        errorMessage: `FCM HTTP ${resp.status}`,
      };
    }
    return {
      provider: this.providerName,
      providerRef: String(json.multicast_id || `fcm_${Date.now()}`),
      status: 'SENT',
    };
  }
}

export class Msg91SmsProvider implements ISmsProvider {
  readonly providerName = 'msg91';

  async sendSms(input: {
    phone: string;
    message: string;
    templateKey: string;
  }): Promise<ChannelDeliveryResult> {
    if (!ENV.MSG91_AUTH_KEY) {
      return {
        provider: this.providerName,
        providerRef: '',
        status: 'FAILED',
        errorMessage: 'Missing MSG91_AUTH_KEY',
      };
    }
    const resp = await fetch('https://control.msg91.com/api/v5/flow/', {
      method: 'POST',
      headers: {
        authkey: ENV.MSG91_AUTH_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        template_id: ENV.MSG91_TEMPLATE_ID || input.templateKey,
        mobiles: input.phone.replace(/^\+/, ''),
        VAR1: input.message,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const json = (await resp.json().catch(() => ({}))) as { request_id?: string };
    if (!resp.ok) {
      return {
        provider: this.providerName,
        providerRef: '',
        status: 'FAILED',
        errorMessage: `MSG91 HTTP ${resp.status}`,
      };
    }
    return {
      provider: this.providerName,
      providerRef: json.request_id || `msg91_${Date.now()}`,
      status: 'SENT',
    };
  }
}

export class WhatsAppBusinessProvider implements IWhatsAppProvider {
  readonly providerName = 'meta_whatsapp';

  async sendTemplate(input: {
    phone: string;
    templateKey: string;
    title: string;
    body: string;
    languageCode: string;
  }): Promise<ChannelDeliveryResult> {
    if (!ENV.WHATSAPP_TOKEN || !ENV.WHATSAPP_PHONE_NUMBER_ID) {
      return {
        provider: this.providerName,
        providerRef: '',
        status: 'FAILED',
        errorMessage: 'Missing Meta WhatsApp Cloud API credentials',
      };
    }
    const endpoint = `https://graph.facebook.com/v19.0/${encodeURIComponent(ENV.WHATSAPP_PHONE_NUMBER_ID)}/messages`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ENV.WHATSAPP_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: input.phone.replace(/[^\d]/g, ''),
        type: 'text',
        text: { body: `${input.title}: ${input.body}` },
      }),
      signal: AbortSignal.timeout(8000),
    });
    const json = (await resp.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
    };
    if (!resp.ok) {
      return {
        provider: this.providerName,
        providerRef: '',
        status: 'FAILED',
        errorMessage: `WhatsApp HTTP ${resp.status}`,
      };
    }
    return {
      provider: this.providerName,
      providerRef: json.messages?.[0]?.id || `wa_${Date.now()}`,
      status: 'SENT',
    };
  }
}

export class SesEmailProvider implements IEmailProvider {
  readonly providerName = 'ses';

  async sendEmail(_input: {
    to: string;
    subject: string;
    body: string;
  }): Promise<ChannelDeliveryResult> {
    return {
      provider: this.providerName,
      providerRef: '',
      status: 'FAILED',
      errorMessage: 'AWS SES SDK client not yet configured; use EMAIL_PROVIDER=mock for sandbox notifications',
    };
  }
}
