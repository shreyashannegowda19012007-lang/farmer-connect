import crypto from 'crypto';
import { Request, Response } from 'express';

export function sendCachedJson(
  req: Request,
  res: Response,
  payload: unknown,
  maxAgeSeconds = 30
) {
  const serialized = JSON.stringify(payload);
  const etag = `"${crypto.createHash('sha1').update(serialized).digest('hex').slice(0, 16)}"`;
  const swr = Math.max(maxAgeSeconds, maxAgeSeconds * 2);

  const cacheHeader =
    maxAgeSeconds <= 0
      ? 'public, max-age=0, must-revalidate'
      : `public, max-age=${maxAgeSeconds}, stale-while-revalidate=${swr}`;

  res.setHeader('Cache-Control', cacheHeader);
  res.setHeader('ETag', etag);

  const ifNoneMatch = req.headers['if-none-match'];
  if (ifNoneMatch && String(ifNoneMatch).trim() === etag) {
    return res.status(304).end();
  }

  return res.type('application/json').send(serialized);
}
