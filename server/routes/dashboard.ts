import { Router, Response } from 'express';
import {
  BOOKING_STATUSES,
  BookingStatus,
  getDb,
  PAYMENT_STATUSES,
  PaymentStatus,
} from '../../config/db.ts';
import { AuthRequest, requireRole, verifyToken } from '../middleware/auth.ts';

const router = Router();

router.get('/summary', verifyToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const db = await getDb();
    const today = new Date().toISOString().slice(0, 10);

    let studioCountRow: { total: number } | null;
    if (req.user!.role === 'STUDIO_ADMIN') {
      studioCountRow = await db.queryOne<{ total: number }>(
        'SELECT COUNT(*) AS total FROM studios WHERE owner_id = ?',
        [req.user!.user_id]
      );
    } else if (req.user!.role === 'USER') {
      studioCountRow = await db.queryOne<{ total: number }>(
        "SELECT COUNT(*) AS total FROM studios WHERE studio_status = 'ACTIVE'"
      );
    } else {
      studioCountRow = await db.queryOne<{ total: number }>('SELECT COUNT(*) AS total FROM studios');
    }

    const scopeWhere =
      req.user!.role === 'USER'
        ? 'WHERE user_id = ?'
        : req.user!.role === 'STUDIO_ADMIN'
          ? 'WHERE owner_id = ?'
          : '';
    const scopeParams = req.user!.role === 'SUPER_ADMIN' ? [] : [req.user!.user_id];

    const stats = await db.queryOne<{
      active_upcoming_bookings: number;
      confirmed_revenue: number;
      pending_approvals: number;
      total_bookings: number;
    }>(
      `SELECT
         COALESCE(SUM(CASE WHEN booking_status IN ('PENDING', 'CONFIRMED') AND booking_date >= ? THEN 1 ELSE 0 END), 0) AS active_upcoming_bookings,
         COALESCE(SUM(CASE WHEN payment_status = 'PAID' AND booking_status NOT IN ('CANCELLED', 'REJECTED') THEN total_amount ELSE 0 END), 0) AS confirmed_revenue,
         COALESCE(SUM(CASE WHEN booking_status = 'PENDING' THEN 1 ELSE 0 END), 0) AS pending_approvals,
         COUNT(*) AS total_bookings
       FROM riwayat_booking
       ${scopeWhere}`,
      [today, ...scopeParams]
    );

    const where: string[] = [];
    const params: unknown[] = [];

    if (req.user!.role === 'USER') {
      where.push('user_id = ?');
      params.push(req.user!.user_id);
    } else if (req.user!.role === 'STUDIO_ADMIN') {
      where.push('owner_id = ?');
      params.push(req.user!.user_id);
    }

    const studioId = req.query.studio_id ? Number(req.query.studio_id) : null;
    if (studioId && Number.isInteger(studioId)) {
      where.push('studio_id = ?');
      params.push(studioId);
    }

    const bookingDate = String(req.query.booking_date ?? '').trim();
    if (bookingDate && /^\d{4}-\d{2}-\d{2}$/.test(bookingDate)) {
      where.push('booking_date = ?');
      params.push(bookingDate);
    }

    const bookingStatus = String(req.query.booking_status ?? '').trim().toUpperCase();
    if (bookingStatus && bookingStatus !== 'ALL' && BOOKING_STATUSES.includes(bookingStatus as BookingStatus)) {
      where.push('booking_status = ?');
      params.push(bookingStatus);
    }

    const paymentStatus = String(req.query.payment_status ?? '').trim().toUpperCase();
    if (paymentStatus && paymentStatus !== 'ALL' && PAYMENT_STATUSES.includes(paymentStatus as PaymentStatus)) {
      where.push('payment_status = ?');
      params.push(paymentStatus);
    }

    const search = String(req.query.search ?? '').trim().toLowerCase();
    if (search) {
      where.push(
        '(LOWER(booking_code) LIKE ? OR LOWER(full_name) LIKE ? OR phone_number LIKE ? OR LOWER(studio_name) LIKE ? OR LOWER(room_name) LIKE ?)'
      );
      const pattern = `%${search}%`;
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    const tableWhere = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const riwayat_booking = await db.query(
      `SELECT * FROM riwayat_booking ${tableWhere} ORDER BY booking_date DESC, start_time DESC, booking_id DESC`,
      params
    );

    res.json({
      metrics: {
        total_studios: Number(studioCountRow?.total ?? 0),
        active_upcoming_bookings: Number(stats?.active_upcoming_bookings ?? 0),
        confirmed_revenue: Number(stats?.confirmed_revenue ?? 0),
        pending_approvals: Number(stats?.pending_approvals ?? 0),
        total_bookings: Number(stats?.total_bookings ?? 0),
      },
      riwayat_booking,
    });
  } catch (error) {
    console.error('Dashboard summary error:', error);
    res.status(500).json({ error: 'Failed to load dashboard summary.' });
  }
});

router.get('/users', verifyToken, requireRole('SUPER_ADMIN'), async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const db = await getDb();
    const users = await db.query(
      'SELECT user_id, email, full_name, phone_number, role, is_active, created_at FROM users ORDER BY created_at DESC'
    );
    res.json({ users });
  } catch (error) {
    console.error('List users error:', error);
    res.status(500).json({ error: 'Failed to load platform users.' });
  }
});

router.patch('/users/:id/status', verifyToken, requireRole('SUPER_ADMIN'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    if (userId === req.user!.user_id) {
      res.status(409).json({ error: 'You cannot deactivate your own Super Admin account.' });
      return;
    }

    const isActive = req.body?.is_active ? 1 : 0;
    const db = await getDb();
    await db.execute('UPDATE users SET is_active = ? WHERE user_id = ?', [isActive, userId]);
    const updated = await db.queryOne(
      'SELECT user_id, email, full_name, phone_number, role, is_active, created_at FROM users WHERE user_id = ?',
      [userId]
    );
    res.json({ user: updated });
  } catch (error) {
    console.error('Update user status error:', error);
    res.status(500).json({ error: 'Failed to update user status.' });
  }
});

function sqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
  const escaped = String(val)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
  return `'${escaped}'`;
}

router.get('/export-sql', verifyToken, requireRole('STUDIO_ADMIN', 'SUPER_ADMIN'), async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const db = await getDb();
    const users = await db.query<{
      user_id: number;
      email: string;
      password_hash: string;
      full_name: string;
      phone_number: string;
      role: string;
      is_active: number;
    }>('SELECT user_id, email, password_hash, full_name, phone_number, role, is_active FROM users ORDER BY user_id ASC');

    const spatialCols =
      db.dialect === 'mysql'
        ? 'latitude, longitude, ST_AsText(location) AS location_wkt'
        : 'latitude, longitude, location_wkt';

    const studios = await db.query<{
      studio_id: number;
      owner_id: number;
      studio_name: string;
      slug: string;
      address: string;
      district: string;
      latitude: number | null;
      longitude: number | null;
      location_wkt?: string | null;
      hourly_rate: number;
      equipment_summary: string | null;
      description: string | null;
      studio_status: string;
      capacity: number;
      whatsapp: string | null;
      opening_time: string;
      closing_time: string;
    }>(
      `SELECT studio_id, owner_id, studio_name, slug, address, district, ${spatialCols}, hourly_rate, equipment_summary, description, studio_status, capacity, whatsapp, opening_time, closing_time FROM studios ORDER BY studio_id ASC`
    );

    const rooms = await db.query<{
      room_id: number;
      studio_id: number;
      room_name: string;
      hourly_rate: number | null;
      capacity: number;
    }>('SELECT room_id, studio_id, room_name, hourly_rate, capacity FROM studio_rooms ORDER BY room_id ASC');

    const bookings = await db.query<{
      booking_id: number;
      user_id: number | null;
      guest_name: string | null;
      guest_phone: string | null;
      guest_email: string | null;
      studio_id: number;
      room_id: number | null;
      booking_code: string;
      booking_date: string;
      start_time: string;
      end_time: string;
      duration_hours: number;
      total_amount: number;
      booking_status: string;
      payment_status: string;
      notes: string | null;
    }>(
      'SELECT booking_id, user_id, guest_name, guest_phone, guest_email, studio_id, room_id, booking_code, booking_date, start_time, end_time, duration_hours, total_amount, booking_status, payment_status, notes FROM bookings ORDER BY booking_id ASC'
    );

    const blockedSlots = await db.query<{
      blocked_slot_id: number;
      studio_id: number;
      blocked_date: string;
      start_time: string;
      end_time: string;
      reason: string | null;
    }>(
      'SELECT blocked_slot_id, studio_id, blocked_date, start_time, end_time, reason FROM blocked_slots ORDER BY blocked_slot_id ASC'
    );

    const lines: string[] = [
      '-- Ngeband database for Laragon / MySQL 8+ (Live Export)',
      'SET NAMES utf8mb4;',
      'SET FOREIGN_KEY_CHECKS = 0;',
      '',
      'CREATE DATABASE IF NOT EXISTS ngeband_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
      'USE ngeband_db;',
      '',
      'DROP VIEW IF EXISTS riwayat_booking;',
      'DROP TABLE IF EXISTS blocked_slots;',
      'DROP TABLE IF EXISTS bookings;',
      'DROP TABLE IF EXISTS studio_rooms;',
      'DROP TABLE IF EXISTS studios;',
      'DROP TABLE IF EXISTS users;',
      '',
      'CREATE TABLE users (',
      '  user_id INT UNSIGNED NOT NULL AUTO_INCREMENT,',
      '  email VARCHAR(120) NOT NULL,',
      '  password_hash VARCHAR(255) NOT NULL,',
      '  full_name VARCHAR(100) NOT NULL,',
      '  phone_number VARCHAR(20) NOT NULL,',
      "  role ENUM('USER','STUDIO_ADMIN','SUPER_ADMIN') NOT NULL DEFAULT 'USER',",
      '  is_active TINYINT(1) NOT NULL DEFAULT 1,',
      '  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,',
      '  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,',
      '  PRIMARY KEY (user_id),',
      '  UNIQUE KEY uq_users_email (email),',
      '  UNIQUE KEY uq_users_phone (phone_number)',
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;',
      '',
      'CREATE TABLE studios (',
      '  studio_id INT UNSIGNED NOT NULL AUTO_INCREMENT,',
      '  owner_id INT UNSIGNED NOT NULL,',
      '  studio_name VARCHAR(150) NOT NULL,',
      '  slug VARCHAR(160) NOT NULL,',
      '  address TEXT NOT NULL,',
      '  district VARCHAR(100) NOT NULL,',
      '  latitude DECIMAL(10,8) DEFAULT NULL,',
      '  longitude DECIMAL(11,8) DEFAULT NULL,',
      '  location POINT NULL /*!80003 SRID 4326 */,',
      '  hourly_rate DECIMAL(10,2) NOT NULL DEFAULT 50000.00,',
      '  equipment_summary TEXT DEFAULT NULL,',
      '  description TEXT DEFAULT NULL,',
      "  studio_status ENUM('ACTIVE','MAINTENANCE','INACTIVE','PENDING') NOT NULL DEFAULT 'PENDING',",
      '  capacity SMALLINT UNSIGNED NOT NULL DEFAULT 5,',
      '  whatsapp VARCHAR(20) DEFAULT NULL,',
      "  opening_time TIME NOT NULL DEFAULT '10:00:00',",
      "  closing_time TIME NOT NULL DEFAULT '22:00:00',",
      '  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,',
      '  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,',
      '  PRIMARY KEY (studio_id),',
      '  UNIQUE KEY uq_studios_slug (slug),',
      '  CONSTRAINT fk_studios_owner FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE RESTRICT ON UPDATE CASCADE',
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;',
      '',
      'CREATE TABLE studio_rooms (',
      '  room_id INT UNSIGNED NOT NULL AUTO_INCREMENT,',
      '  studio_id INT UNSIGNED NOT NULL,',
      "  room_name VARCHAR(80) NOT NULL DEFAULT 'Ruang Utama',",
      '  hourly_rate DECIMAL(10,2) DEFAULT NULL,',
      '  capacity SMALLINT UNSIGNED NOT NULL DEFAULT 5,',
      '  PRIMARY KEY (room_id),',
      '  UNIQUE KEY uq_one_room_per_studio (studio_id),',
      '  CONSTRAINT fk_rooms_studio FOREIGN KEY (studio_id) REFERENCES studios(studio_id) ON DELETE CASCADE ON UPDATE CASCADE',
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;',
      '',
      'CREATE TABLE bookings (',
      '  booking_id INT UNSIGNED NOT NULL AUTO_INCREMENT,',
      '  user_id INT UNSIGNED DEFAULT NULL,',
      '  guest_name VARCHAR(100) DEFAULT NULL,',
      '  guest_phone VARCHAR(20) DEFAULT NULL,',
      '  guest_email VARCHAR(150) DEFAULT NULL,',
      '  studio_id INT UNSIGNED NOT NULL,',
      '  room_id INT UNSIGNED DEFAULT NULL,',
      '  booking_code VARCHAR(24) NOT NULL,',
      '  booking_date DATE NOT NULL,',
      '  start_time TIME NOT NULL,',
      '  end_time TIME NOT NULL,',
      '  duration_hours DECIMAL(4,2) NOT NULL,',
      '  total_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,',
      "  booking_status ENUM('PENDING','CONFIRMED','COMPLETED','CANCELLED','REJECTED','NO_SHOW') NOT NULL DEFAULT 'PENDING',",
      "  payment_status ENUM('UNPAID','PAID','REFUNDED') NOT NULL DEFAULT 'UNPAID',",
      '  notes VARCHAR(255) DEFAULT NULL,',
      '  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,',
      '  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,',
      '  PRIMARY KEY (booking_id),',
      '  UNIQUE KEY uq_booking_code (booking_code),',
      '  CONSTRAINT fk_bookings_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL ON UPDATE CASCADE,',
      '  CONSTRAINT fk_bookings_studio FOREIGN KEY (studio_id) REFERENCES studios(studio_id) ON DELETE RESTRICT ON UPDATE CASCADE,',
      '  CONSTRAINT fk_bookings_room FOREIGN KEY (room_id) REFERENCES studio_rooms(room_id) ON DELETE SET NULL ON UPDATE CASCADE,',
      '  CONSTRAINT chk_booking_time CHECK (end_time > start_time)',
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;',
      '',
      'CREATE TABLE blocked_slots (',
      '  blocked_slot_id INT UNSIGNED NOT NULL AUTO_INCREMENT,',
      '  studio_id INT UNSIGNED NOT NULL,',
      '  blocked_date DATE NOT NULL,',
      '  start_time TIME NOT NULL,',
      '  end_time TIME NOT NULL,',
      '  reason VARCHAR(255) DEFAULT NULL,',
      '  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,',
      '  PRIMARY KEY (blocked_slot_id),',
      '  CONSTRAINT fk_blocked_studio FOREIGN KEY (studio_id) REFERENCES studios(studio_id) ON DELETE CASCADE ON UPDATE CASCADE,',
      '  CONSTRAINT chk_blocked_time CHECK (end_time > start_time)',
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;',
      '',
      'CREATE VIEW riwayat_booking AS',
      'SELECT b.booking_id, b.booking_code, b.user_id, COALESCE(u.full_name, b.guest_name) AS full_name,',
      '  COALESCE(u.phone_number, b.guest_phone) AS phone_number, COALESCE(u.email, b.guest_email) AS email,',
      "  b.studio_id, s.owner_id, s.studio_name, s.district, b.room_id, COALESCE(r.room_name, 'Ruang Utama') AS room_name,",
      '  b.booking_date, b.start_time, b.end_time, b.duration_hours, b.total_amount,',
      '  b.booking_status, b.payment_status, b.notes, b.created_at',
      'FROM bookings b',
      'LEFT JOIN users u ON u.user_id = b.user_id',
      'JOIN studios s ON s.studio_id = b.studio_id',
      'LEFT JOIN studio_rooms r ON r.room_id = b.room_id;',
      '',
    ];

    for (const u of users) {
      lines.push(
        `INSERT INTO users (user_id, email, password_hash, full_name, phone_number, role, is_active) VALUES (${sqlLiteral(u.user_id)}, ${sqlLiteral(u.email)}, ${sqlLiteral(u.password_hash)}, ${sqlLiteral(u.full_name)}, ${sqlLiteral(u.phone_number)}, ${sqlLiteral(u.role)}, ${sqlLiteral(u.is_active)});`
      );
    }
    lines.push('');

    for (const s of studios) {
      const wkt = s.location_wkt || `POINT(${Number(s.latitude ?? -2.1296)} ${Number(s.longitude ?? 106.1132)})`;
      lines.push(
        `INSERT INTO studios (studio_id, owner_id, studio_name, slug, address, district, latitude, longitude, location, hourly_rate, equipment_summary, description, studio_status, capacity, whatsapp, opening_time, closing_time) VALUES (${sqlLiteral(s.studio_id)}, ${sqlLiteral(s.owner_id)}, ${sqlLiteral(s.studio_name)}, ${sqlLiteral(s.slug)}, ${sqlLiteral(s.address)}, ${sqlLiteral(s.district)}, ${sqlLiteral(s.latitude)}, ${sqlLiteral(s.longitude)}, ST_GeomFromText(${sqlLiteral(wkt)}, 4326), ${sqlLiteral(Number(s.hourly_rate))}, ${sqlLiteral(s.equipment_summary)}, ${sqlLiteral(s.description)}, ${sqlLiteral(s.studio_status)}, ${sqlLiteral(s.capacity)}, ${sqlLiteral(s.whatsapp)}, ${sqlLiteral(s.opening_time)}, ${sqlLiteral(s.closing_time)});`
      );
    }
    lines.push('');

    for (const r of rooms) {
      lines.push(
        `INSERT INTO studio_rooms (room_id, studio_id, room_name, hourly_rate, capacity) VALUES (${sqlLiteral(r.room_id)}, ${sqlLiteral(r.studio_id)}, ${sqlLiteral(r.room_name)}, ${r.hourly_rate === null ? 'NULL' : sqlLiteral(Number(r.hourly_rate))}, ${sqlLiteral(r.capacity)});`
      );
    }
    lines.push('');

    for (const b of bookings) {
      lines.push(
        `INSERT INTO bookings (booking_id, user_id, guest_name, guest_phone, guest_email, studio_id, room_id, booking_code, booking_date, start_time, end_time, duration_hours, total_amount, booking_status, payment_status, notes) VALUES (${sqlLiteral(b.booking_id)}, ${sqlLiteral(b.user_id)}, ${sqlLiteral(b.guest_name)}, ${sqlLiteral(b.guest_phone)}, ${sqlLiteral(b.guest_email)}, ${sqlLiteral(b.studio_id)}, ${sqlLiteral(b.room_id)}, ${sqlLiteral(b.booking_code)}, ${sqlLiteral(b.booking_date)}, ${sqlLiteral(b.start_time)}, ${sqlLiteral(b.end_time)}, ${sqlLiteral(Number(b.duration_hours))}, ${sqlLiteral(Number(b.total_amount))}, ${sqlLiteral(b.booking_status)}, ${sqlLiteral(b.payment_status)}, ${sqlLiteral(b.notes)});`
      );
    }
    lines.push('');

    for (const bs of blockedSlots) {
      lines.push(
        `INSERT INTO blocked_slots (blocked_slot_id, studio_id, blocked_date, start_time, end_time, reason) VALUES (${sqlLiteral(bs.blocked_slot_id)}, ${sqlLiteral(bs.studio_id)}, ${sqlLiteral(bs.blocked_date)}, ${sqlLiteral(bs.start_time)}, ${sqlLiteral(bs.end_time)}, ${sqlLiteral(bs.reason)});`
      );
    }

    lines.push('', 'SET FOREIGN_KEY_CHECKS = 1;', '');

    res.setHeader('Content-Type', 'application/sql; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ngeband_db.sql"');
    res.send(lines.join('\n'));
  } catch (error) {
    console.error('Export SQL error:', error);
    res.status(500).json({ error: 'Failed to export MySQL dump.' });
  }
});

export default router;
