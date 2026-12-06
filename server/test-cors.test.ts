import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from './src/index';
import { ENV } from './src/config/env';

describe('CORS Integration (Real App)', () => {
  it('allows configured origin from ENV.CORS_ORIGINS', async () => {
    const allowedOrigin = ENV.CORS_ORIGINS[0];
    expect(allowedOrigin).toBe('http://localhost:5173');

    const res = await request(app)
      .get('/api/health')
      .set('Origin', allowedOrigin);
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe(allowedOrigin);
  });

  it('omits allow-origin header for unapproved origin', async () => {
    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'http://unapproved-evil-site.com');
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('omits allow-origin header when Origin header is missing', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('sets security headers via helmet', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
