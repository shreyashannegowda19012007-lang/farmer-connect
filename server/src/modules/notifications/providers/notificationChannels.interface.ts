export interface ChannelDeliveryResult {
  provider: string;
  providerRef: string;
  status: 'SENT' | 'DELIVERED' | 'FAILED';
  errorMessage?: string;
}

export interface IPushProvider {
  readonly providerName: string;
  sendPush(input: {
    tokens: string[];
    title: string;
    body: string;
    data?: Record<string, string>;
  }): Promise<ChannelDeliveryResult>;
}

export interface ISmsProvider {
  readonly providerName: string;
  sendSms(input: {
    phone: string;
    message: string;
    templateKey: string;
  }): Promise<ChannelDeliveryResult>;
}

export interface IWhatsAppProvider {
  readonly providerName: string;
  sendTemplate(input: {
    phone: string;
    templateKey: string;
    title: string;
    body: string;
    languageCode: string;
  }): Promise<ChannelDeliveryResult>;
}

export interface IEmailProvider {
  readonly providerName: string;
  sendEmail(input: {
    to: string;
    subject: string;
    body: string;
  }): Promise<ChannelDeliveryResult>;
}
