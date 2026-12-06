import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { validateEnv, ENV } from './src/config/env';

describe('Environment Validation', () => {
  let exitSpy: any;
  let errorSpy: any;
  let warnSpy: any;
  let originalEnv: NodeJS.ProcessEnv;
  let originalENV: typeof ENV;

  beforeEach(() => {
    exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {}) as any);
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    originalEnv = { ...process.env };
    originalENV = { ...ENV };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
    Object.assign(ENV, originalENV);
  });

  it('development with valid configuration', () => {
    ENV.NODE_ENV = 'development';
    ENV.PORT = 3001;
    ENV.CORS_ORIGINS = ['http://localhost:5173'];
    ENV.JWT_SECRET = 'dev-secret';
    validateEnv();
    expect(exitSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('production with valid 32+ char JWT secret', () => {
    ENV.NODE_ENV = 'production';
    ENV.PORT = 3001;
    ENV.CORS_ORIGINS = ['http://prod.com'];
    ENV.JWT_SECRET = 'a-very-secure-production-secret-key-32chars';
    validateEnv();
    expect(exitSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('production with missing JWT secret exits 1', () => {
    ENV.NODE_ENV = 'production';
    ENV.PORT = 3001;
    ENV.JWT_SECRET = undefined;
    validateEnv();
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('JWT_SECRET is missing'));
  });

  it('production with whitespace JWT secret exits 1', () => {
    ENV.NODE_ENV = 'production';
    ENV.PORT = 3001;
    ENV.JWT_SECRET = '   ';
    validateEnv();
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('JWT_SECRET is missing'));
  });

  it('production with short (<32 chars) JWT secret exits 1', () => {
    ENV.NODE_ENV = 'production';
    ENV.PORT = 3001;
    ENV.JWT_SECRET = 'short-secret';
    validateEnv();
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('at least 32 characters'));
  });

  it('invalid PORT exits 1', () => {
    ENV.NODE_ENV = 'development';
    ENV.PORT = Number.NaN;
    validateEnv();
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('PORT must be a valid integer'));
  });

  it('production with missing CORS configuration warns', () => {
    ENV.NODE_ENV = 'production';
    ENV.PORT = 3001;
    ENV.JWT_SECRET = 'a-very-secure-production-secret-key-32chars';
    ENV.CORS_ORIGINS = [];
    validateEnv();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('CORS_ORIGINS is empty in production'));
  });

  it('development fallback behavior for missing CORS', () => {
    ENV.NODE_ENV = 'development';
    ENV.PORT = 3001;
    ENV.CORS_ORIGINS = [];
    validateEnv();
    expect(ENV.CORS_ORIGINS).toEqual(['http://localhost:5173', 'http://127.0.0.1:5173']);
  });
});
