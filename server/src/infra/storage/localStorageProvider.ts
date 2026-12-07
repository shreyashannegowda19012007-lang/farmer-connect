import fs from 'fs/promises';
import path from 'path';
import jwt from 'jsonwebtoken';
import { ENV } from '../../config/env';
import { StorageProvider, UploadPrivateParams, UploadPublicParams } from './storage.interface';

interface SignedPrivateTokenClaims {
  key: string;
  contentType: string;
  typ: 'kyc-doc';
}

function sanitizeKey(rawKey: string): string {
  const normalized = rawKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('..')) {
    throw new Error('INVALID_STORAGE_KEY');
  }
  return normalized;
}

function inferContentType(storageKey: string): string {
  const ext = path.extname(storageKey).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.pdf') return 'application/pdf';
  return 'image/jpeg';
}

function getSigningSecret(): string {
  const secret = ENV.JWT_SECRET || process.env.JWT_SECRET;
  if (!secret || secret.trim() === '') {
    throw new Error('JWT_SECRET_MISSING');
  }
  return secret;
}

export function verifyPrivateMediaToken(token: string): SignedPrivateTokenClaims {
  const decoded = jwt.verify(token, getSigningSecret(), { algorithms: ['HS256'] }) as SignedPrivateTokenClaims;
  if (!decoded || decoded.typ !== 'kyc-doc' || !decoded.key) {
    throw new Error('INVALID_MEDIA_TOKEN');
  }
  return {
    key: sanitizeKey(decoded.key),
    contentType: decoded.contentType || inferContentType(decoded.key),
    typ: 'kyc-doc',
  };
}

export class LocalStorageProvider implements StorageProvider {
  readonly mode = 'local' as const;
  readonly uploadsRoot: string;
  readonly publicDir: string;
  readonly privateKycDir: string;

  constructor() {
    this.uploadsRoot = path.resolve(__dirname, '../../../uploads');
    this.publicDir = path.join(this.uploadsRoot, 'public');
    this.privateKycDir = path.join(this.uploadsRoot, 'private-kyc');
  }

  private resolveSafePath(baseDir: string, storageKey: string): string {
    const cleanKey = sanitizeKey(storageKey);
    const fullPath = path.resolve(baseDir, cleanKey);
    if (!fullPath.startsWith(baseDir + path.sep) && fullPath !== baseDir) {
      throw new Error('INVALID_STORAGE_KEY');
    }
    return fullPath;
  }

  async uploadPublicMedia(params: UploadPublicParams): Promise<{ storageKey: string; publicUrl: string }> {
    const cleanKey = sanitizeKey(params.key);
    const targetPath = this.resolveSafePath(this.publicDir, cleanKey);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, params.buffer);

    const baseUrl = ENV.API_PUBLIC_URL.replace(/\/$/, '');
    return {
      storageKey: cleanKey,
      publicUrl: `${baseUrl}/uploads/public/${cleanKey}`,
    };
  }

  async uploadPrivateKyc(params: UploadPrivateParams): Promise<{ storageKey: string }> {
    const cleanKey = sanitizeKey(params.key);
    const targetPath = this.resolveSafePath(this.privateKycDir, cleanKey);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, params.buffer);
    return { storageKey: cleanKey };
  }

  async getSignedPrivateUrl(storageKey: string, ttlSeconds = 300): Promise<string> {
    const cleanKey = sanitizeKey(storageKey);
    const token = jwt.sign(
      {
        key: cleanKey,
        contentType: inferContentType(cleanKey),
        typ: 'kyc-doc',
      } satisfies SignedPrivateTokenClaims,
      getSigningSecret(),
      { algorithm: 'HS256', expiresIn: ttlSeconds }
    );
    const baseUrl = ENV.API_PUBLIC_URL.replace(/\/$/, '');
    return `${baseUrl}/api/media/private/${token}`;
  }

  async readPrivateObject(storageKey: string): Promise<{ buffer: Buffer; contentType: string } | null> {
    try {
      const cleanKey = sanitizeKey(storageKey);
      const targetPath = this.resolveSafePath(this.privateKycDir, cleanKey);
      const buffer = await fs.readFile(targetPath);
      return { buffer, contentType: inferContentType(cleanKey) };
    } catch {
      return null;
    }
  }

  async deleteObject(bucketType: 'PUBLIC' | 'PRIVATE', storageKey: string): Promise<void> {
    try {
      const baseDir = bucketType === 'PUBLIC' ? this.publicDir : this.privateKycDir;
      const targetPath = this.resolveSafePath(baseDir, storageKey);
      await fs.unlink(targetPath);
    } catch {
      // Ignore if file already missing
    }
  }
}
