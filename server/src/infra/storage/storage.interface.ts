export interface UploadPublicParams {
  key: string;
  buffer: Buffer;
  contentType: string;
}

export interface UploadPrivateParams {
  key: string;
  buffer: Buffer;
  contentType: string;
}

export interface StorageProvider {
  readonly mode: 'local' | 's3';
  uploadPublicMedia(params: UploadPublicParams): Promise<{ storageKey: string; publicUrl: string }>;
  uploadPrivateKyc(params: UploadPrivateParams): Promise<{ storageKey: string }>;
  getSignedPrivateUrl(storageKey: string, ttlSeconds?: number): Promise<string>;
  deleteObject(bucketType: 'PUBLIC' | 'PRIVATE', storageKey: string): Promise<void>;
  readPrivateObject?(storageKey: string): Promise<{ buffer: Buffer; contentType: string } | null>;
}
