import { Router } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { prisma } from '../prismaClient';
import { authenticate } from '../middleware/auth';
import { ENV } from '../config/env';
import { isNonEmptyString, isValidEmail } from '../utils/validation';

const router = Router();
const SALT_ROUNDS = 10;
const ALLOWED_ROLES = ['FARMER', 'FPO', 'BUYER']; // Admin cannot be self-registered

function getJwtSecret(): string {
  const secret = ENV.JWT_SECRET || process.env.JWT_SECRET;
  if (!secret || secret.trim() === '') {
    throw new Error('JWT_SECRET_MISSING');
  }
  return secret;
}

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { email, password, name, role, location } = req.body ?? {};

    if (!isValidEmail(email) || !isNonEmptyString(password) || !isNonEmptyString(name) || typeof role !== 'string') {
      return res.status(400).json({ success: false, message: 'Valid email, password, name, and role are required' });
    }

    if (location !== undefined && location !== null && typeof location !== 'string') {
      return res.status(400).json({ success: false, message: 'Invalid location format' });
    }

    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ success: false, message: 'Password must be between 8 and 128 characters long' });
    }

    if (!ALLOWED_ROLES.includes(role)) {
      return res.status(400).json({ success: false, message: 'Invalid role' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const trimmedName = name.trim();
    const trimmedLocation = typeof location === 'string' && location.trim() ? location.trim() : null;

    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      return res.status(400).json({ success: false, message: 'Registration failed. Email is already in use.' });
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        name: trimmedName,
        role,
        location: trimmedLocation,
      },
    });

    const token = jwt.sign(
      { userId: user.id },
      getJwtSecret(),
      { algorithm: 'HS256', expiresIn: '24h' }
    );

    const userPayload = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      location: user.location,
    };

    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      data: {
        ...userPayload,
        token,
        user: userPayload,
      },
    });
  } catch (error: any) {
    if (error.code === 'P2002') {
      return res.status(400).json({ success: false, message: 'Registration failed. Email is already in use.' });
    }
    console.error('Registration error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body ?? {};

    if (!isValidEmail(email) || typeof password !== 'string' || password.length === 0) {
      return res.status(400).json({ success: false, message: 'Valid email and password are required' });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);

    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const token = jwt.sign(
      { userId: user.id },
      getJwtSecret(),
      { algorithm: 'HS256', expiresIn: '24h' }
    );

    res.json({
      success: true,
      message: 'Login successful',
      data: {
        token,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          location: user.location,
        },
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// GET /api/auth/me
router.get('/me', authenticate, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, email: true, name: true, role: true, location: true, createdAt: true },
    });

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    res.json({
      success: true,
      data: { user },
    });
  } catch (error) {
    console.error('Get me error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
