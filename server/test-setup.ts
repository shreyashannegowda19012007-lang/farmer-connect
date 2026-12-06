import dotenv from 'dotenv';
import path from 'path';

// Load .env.test before anything else
dotenv.config({ path: path.resolve(__dirname, '.env.test'), override: true });

// Align test environment defaults with .env.test
process.env.DATABASE_URL = process.env.DATABASE_URL || 'file:./test.db';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key-for-testing-only-1234';
process.env.PORT = process.env.PORT || '3002';
