import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ENV } from '../../config/env';
import { StorageProvider, UploadPrivateParams, UploadPublicParams } from './storage.interface';

export class S3StorageProvider implements StorageProvider {
  readonly mode = 's3' as const;
  private readonly s3: S3Client;

  constructor() {
    this.s3 = new S3Client({ region: ENV.AWS_REGION });
  }

  async uploadPublicMedia(params: UploadPublicParams): Promise<{ storageKey: string; publicUrl: string }> {
    if (!ENV.S3_PUBLIC_BUCKET) {
      throw new Error('S3_PUBLIC_BUCKET_MISSING');
    }
    const cleanKey = params.key.replace(/^\/+/, '');
    await this.s3.send(
      new PutObjectCommand({
        Bucket: ENV.S3_PUBLIC_BUCKET,
        Key: cleanKey,
        Body: params.buffer,
        ContentType: params.contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      })
    );

    const publicUrl = ENV.CLOUDFRONT_DOMAIN
      ? `https://${ENV.CLOUDFRONT_DOMAIN.replace(/\/$/, '')}/${cleanKey}`
      : `https://${ENV.S3_PUBLIC_BUCKET}.s3.${ENV.AWS_REGION}.amazonaws.com/${cleanKey}`;

    return { storageKey: cleanKey, publicUrl };
  }

  async uploadPrivateKyc(params: UploadPrivateParams): Promise<{ storageKey: string }> {
    if (!ENV.S3_PRIVATE_KYC_BUCKET) {
      throw new Error('S3_PRIVATE_KYC_BUCKET_MISSING');
    }
    const cleanKey = params.key.replace(/^\/+/, '');
    await this.s3.send(
      new PutObjectCommand({
        Bucket: ENV.S3_PRIVATE_KYC_BUCKET,
        Key: cleanKey,
        Body: params.buffer,
        ContentType: params.contentType,
        ServerSideEncryption: 'AES256',
      })
    );
    return { storageKey: cleanKey };
  }

  async getSignedPrivateUrl(storageKey: string, ttlSeconds = 300): Promise<string> {
    if (!ENV.S3_PRIVATE_KYC_BUCKET) {
      throw new Error('S3_PRIVATE_KYC_BUCKET_MISSING');
    }
    const cleanKey = storageKey.replace(/^\/+/, '');
    const command = new GetObjectCommand({
      Bucket: ENV.S3_PRIVATE_KYC_BUCKET,
      Key: cleanKey,
    });
    return await getSignedUrl(this.s3, command, { expiresIn: ttlSeconds });
  }

  async deleteObject(bucketType: 'PUBLIC' | 'PRIVATE', storageKey: string): Promise<void> {
    const bucket = bucketType === 'PUBLIC' ? ENV.S3_PUBLIC_BUCKET : ENV.S3_PRIVATE_KYC_BUCKET;
    if (!bucket) return;
    await this.s3.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: storageKey.replace(/^\/+/, ''),
      })
    );
  }
}
