import { ENV } from '../../config/env';
import { LocalStorageProvider } from './localStorageProvider';
import { S3StorageProvider } from './s3StorageProvider';
import { StorageProvider } from './storage.interface';

let providerInstance: StorageProvider | null = null;

export function getStorageProvider(): StorageProvider {
  if (!providerInstance) {
    providerInstance =
      ENV.STORAGE_PROVIDER === 's3' ? new S3StorageProvider() : new LocalStorageProvider();
  }
  return providerInstance;
}
