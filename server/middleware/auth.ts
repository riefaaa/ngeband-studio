import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { getDb, UserRole } from '../../config/db.ts';

const RUNTIME_JWT_FALLBACK = crypto.randomBytes(32).toString('hex');

function getJwtSecret(): string {
  return process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length > 0
    ? process.env.JWT_SECRET.trim()
    : RUNTIME_JWT_FALLBACK;
}

export interface AuthUser {
  user_id: number;
  email: string;
  full_name: string;
  phone_number: string;
  role: UserRole;
  is_active: number;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

export function signToken(user: AuthUser): string {
  return jwt.sign(
    {
      user_id: user.user_id,
      email: user.email,
      role: user.role,
    },
    getJwtSecret(),
    { expiresIn: '24h' }
  );
}

export async function verifyToken(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Empty token.' });
    return;
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret()) as { user_id: number; email: string; role: UserRole };
    const db = await getDb();
    const user = await db.queryOne<AuthUser>(
      'SELECT user_id, email, full_name, phone_number, role, is_active FROM users WHERE user_id = ?',
      [decoded.user_id]
    );
    if (!user) {
      res.status(401).json({ error: 'Account no longer exists.' });
      return;
    }
    if (!user.is_active) {
      res.status(403).json({ error: 'Account is deactivated. Contact platform administrator.' });
      return;
    }
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

export async function optionalToken(req: AuthRequest, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    next();
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    next();
    return;
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret()) as { user_id: number };
    const db = await getDb();
    const user = await db.queryOne<AuthUser>(
      'SELECT user_id, email, full_name, phone_number, role, is_active FROM users WHERE user_id = ?',
      [decoded.user_id]
    );
    if (user && user.is_active) {
      req.user = user;
    }
  } catch {
    // Ignore invalid optional tokens on public endpoints
  }
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: `Access denied. Requires role: ${allowedRoles.join(' or ')}.` });
      return;
    }
    next();
  };
}
