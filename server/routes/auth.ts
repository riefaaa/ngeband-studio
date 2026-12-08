import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { getDb, UserRole } from '../../config/db.ts';
import { AuthRequest, AuthUser, signToken, verifyToken } from '../middleware/auth.ts';

const router = Router();

interface UserRow extends AuthUser {
  password_hash: string;
  created_at: string;
}

router.post('/register', async (req, res: Response): Promise<void> => {
  try {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const fullName = String(req.body?.full_name ?? '').trim();
    const phoneNumber = String(req.body?.phone_number ?? '').trim().replace(/\s+/g, '');
    const requestedRole = String(req.body?.role ?? 'USER').toUpperCase();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }
    if (fullName.length < 2 || fullName.length > 100) {
      res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
      return;
    }
    if (!/^[0-9+\-]{8,20}$/.test(phoneNumber)) {
      res.status(400).json({ error: 'Phone number must be 8-20 characters (e.g., 081271001122).' });
      return;
    }

    const role: UserRole = requestedRole === 'STUDIO_ADMIN' ? 'STUDIO_ADMIN' : 'USER';

    const db = await getDb();
    const existing = await db.queryOne<{ user_id: number; email: string; phone_number: string }>(
      'SELECT user_id, email, phone_number FROM users WHERE email = ? OR phone_number = ?',
      [email, phoneNumber]
    );

    if (existing) {
      const conflictField = existing.email === email ? 'email address' : 'phone number';
      res.status(409).json({ error: `An account with this ${conflictField} already exists.` });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await db.execute(
      'INSERT INTO users (email, password_hash, full_name, phone_number, role, is_active) VALUES (?, ?, ?, ?, ?, 1)',
      [email, passwordHash, fullName, phoneNumber, role]
    );

    const user: AuthUser = {
      user_id: result.insertId,
      email,
      full_name: fullName,
      phone_number: phoneNumber,
      role,
      is_active: 1,
    };

    const token = signToken(user);
    res.status(201).json({ token, user });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Unable to complete registration right now.' });
  }
});

router.post('/login', async (req, res: Response): Promise<void> => {
  try {
    const identifier = String(
      req.body?.identifier ?? req.body?.email ?? req.body?.phone_number ?? ''
    )
      .trim()
      .toLowerCase();
    const password = String(req.body?.password ?? '');

    if (!identifier || !password) {
      res.status(400).json({ error: 'Email or phone number and password are required.' });
      return;
    }

    const db = await getDb();
    const userRow = await db.queryOne<UserRow>(
      'SELECT user_id, email, password_hash, full_name, phone_number, role, is_active, created_at FROM users WHERE LOWER(email) = ? OR phone_number = ?',
      [identifier, identifier]
    );

    if (!userRow) {
      res.status(401).json({ error: 'Invalid credentials. Please check your email/phone and password.' });
      return;
    }

    const validPassword = await bcrypt.compare(password, userRow.password_hash);
    if (!validPassword) {
      res.status(401).json({ error: 'Invalid credentials. Please check your email/phone and password.' });
      return;
    }

    if (!userRow.is_active) {
      res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
      return;
    }

    const user: AuthUser = {
      user_id: userRow.user_id,
      email: userRow.email,
      full_name: userRow.full_name,
      phone_number: userRow.phone_number,
      role: userRow.role,
      is_active: Number(userRow.is_active),
    };

    const token = signToken(user);
    res.json({ token, user });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Unable to sign in right now.' });
  }
});

router.get('/me', verifyToken, (req: AuthRequest, res: Response): void => {
  res.json({ user: req.user });
});

export default router;
