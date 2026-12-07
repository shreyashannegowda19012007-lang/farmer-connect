import { ENV } from '../../../config/env';
import { IMaskedCallProvider } from './maskedCall.interface';
import { MockMaskedCallProvider } from './mockMaskedCallProvider';
import { ExotelMaskedCallProvider } from './exotelMaskedCallProvider';

export function getMaskedCallProvider(): IMaskedCallProvider {
  if (ENV.VOICE_PROVIDER === 'exotel') {
    return new ExotelMaskedCallProvider();
  }
  return new MockMaskedCallProvider();
}
