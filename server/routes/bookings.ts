import { Router, Response } from 'express';
import crypto from 'node:crypto';
import {
  BOOKING_STATUSES,
  BookingStatus,
  getDb,
  PAYMENT_STATUSES,
  PaymentStatus,
} from '../../config/db.ts';
import { AuthRequest, optionalToken, verifyToken } from '../middleware/auth.ts';
import {
  dateOffset,
  daysBetween,
  isIntervalWithinOperatingHours,
  loadWeeklyOperatingHours,
  timeToMinutes,
  weekdayForDate,
} from '../lib/operatingHours.ts';

const router = Router();

function normalizeTime(raw: unknown): string | null {
  const val = String(raw ?? '').trim();
  const match = val.match(/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!match) return null;
  return `${match[1]}:${match[2]}:00`;
}

function isValidDateString(raw: unknown): boolean {
  const val = String(raw ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const parsed = new Date(`${val}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime());
}

function formatStoredTime(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00`;
}

function generateBookingCode(bookingDate: string): string {
  const compact = bookingDate.replace(/-/g, '');
  const suffix = crypto.randomInt(1000, 9999);
  return `NGB-${compact}-${suffix}`;
}

router.get('/availability', async (req, res: Response): Promise<void> => {
  try {
    const studioId = Number(req.query.studio_id);
    const bookingDate = String(req.query.booking_date ?? '').trim();

    if (!Number.isInteger(studioId) || studioId <= 0 || !isValidDateString(bookingDate)) {
      res.status(400).json({ error: 'Valid studio_id and booking_date (YYYY-MM-DD) are required.' });
      return;
    }

    const db = await getDb();
    const studio = await db.queryOne<{
      studio_id: number;
      opening_time: string;
      closing_time: string;
      studio_status: string;
    }>(
      'SELECT studio_id, opening_time, closing_time, studio_status FROM studios WHERE studio_id = ?',
      [studioId]
    );
    if (!studio) {
      res.status(404).json({ error: 'Studio not found.' });
      return;
    }

    const slotRows = await db.query<{
      booking_id: number;
      booking_date: string;
      start_time: string;
      end_time: string;
      booking_status: BookingStatus;
    }>(
      `SELECT booking_id, booking_date, start_time, end_time, booking_status
       FROM bookings
       WHERE studio_id = ? AND booking_date BETWEEN ? AND ?
         AND booking_status NOT IN ('CANCELLED', 'REJECTED')
       ORDER BY booking_date ASC, start_time ASC`,
      [studioId, dateOffset(bookingDate, -1), dateOffset(bookingDate, 1)]
    );

    const blockedRows = await db.query<{
      blocked_slot_id: number;
      blocked_date: string;
      start_time: string;
      end_time: string;
      reason: string | null;
    }>(
      `SELECT blocked_slot_id, blocked_date, start_time, end_time, reason
       FROM blocked_slots
       WHERE studio_id = ? AND blocked_date BETWEEN ? AND ?
       ORDER BY blocked_date ASC, start_time ASC`,
      [studioId, dateOffset(bookingDate, -1), dateOffset(bookingDate, 1)]
    );

    const weeklyHours = await loadWeeklyOperatingHours(db, [studio]);
    const schedule = weeklyHours.get(studioId)!;
    const daySchedule = schedule[weekdayForDate(bookingDate)];
    const slots = slotRows.map((slot) => {
      const dayOffset = daysBetween(bookingDate, slot.booking_date);
      return {
        ...slot,
        start_offset_minutes: dayOffset * 1440 + timeToMinutes(slot.start_time),
        end_offset_minutes: dayOffset * 1440 + timeToMinutes(slot.end_time),
        day_offset: dayOffset,
      };
    });
    const blocked_slots = blockedRows.map((slot) => {
      const dayOffset = daysBetween(bookingDate, slot.blocked_date);
      return {
        ...slot,
        start_offset_minutes: dayOffset * 1440 + timeToMinutes(slot.start_time),
        end_offset_minutes: dayOffset * 1440 + timeToMinutes(slot.end_time),
        day_offset: dayOffset,
      };
    });

    res.json({
      opening_time: studio.opening_time,
      closing_time: studio.closing_time,
      studio_status: studio.studio_status,
      day_schedule: daySchedule,
      next_day_schedule: schedule[(weekdayForDate(bookingDate) + 1) % 7],
      slots,
      blocked_slots,
    });
  } catch (error) {
    console.error('Availability error:', error);
    res.status(500).json({ error: 'Failed to check studio availability.' });
  }
});

// Guest booking lookup by booking_code + phone number
router.get('/lookup', async (req, res: Response): Promise<void> => {
  try {
    const code = String(req.query.booking_code ?? '').trim().toUpperCase();
    const phone = String(req.query.phone ?? '').trim().replace(/\s+/g, '');

    if (!code || !phone) {
      res.status(400).json({ error: 'Booking code and phone number are required.' });
      return;
    }

    const db = await getDb();
    const booking = await db.queryOne(
      'SELECT * FROM riwayat_booking WHERE UPPER(booking_code) = ? AND phone_number = ?',
      [code, phone]
    );
    if (!booking) {
      res.status(404).json({ error: 'No booking found matching that booking code and phone number.' });
      return;
    }
    res.json({ booking });
  } catch (error) {
    console.error('Lookup booking error:', error);
    res.status(500).json({ error: 'Failed to look up booking.' });
  }
});

router.get('/', verifyToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const db = await getDb();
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
    if (bookingDate && isValidDateString(bookingDate)) {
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

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const bookings = await db.query(
      `SELECT * FROM riwayat_booking ${whereSql} ORDER BY booking_date DESC, start_time DESC, booking_id DESC`,
      params
    );

    res.json({ bookings });
  } catch (error) {
    console.error('List bookings error:', error);
    res.status(500).json({ error: 'Failed to load bookings.' });
  }
});

// Supports both authenticated USER bookings and unauthenticated Guest bookings (user_id NULL)
router.post('/', optionalToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const studioId = Number(req.body?.studio_id);
    const requestedRoomId = req.body?.room_id ? Number(req.body.room_id) : null;
    const bookingDate = String(req.body?.booking_date ?? '').trim();
    const startTime = normalizeTime(req.body?.start_time);
    const endTime = normalizeTime(req.body?.end_time);
    const notes = req.body?.notes ? String(req.body.notes).trim().slice(0, 255) : null;

    const isGuest = !req.user;
    const guestName = isGuest ? String(req.body?.guest_name ?? '').trim().slice(0, 100) : null;
    const guestPhone = isGuest
      ? String(req.body?.guest_phone ?? '').trim().replace(/\s+/g, '').slice(0, 20)
      : null;
    const guestEmail =
      isGuest && req.body?.guest_email ? String(req.body.guest_email).trim().slice(0, 150) : null;

    if (isGuest) {
      if (!guestName || guestName.length < 2) {
        res.status(400).json({ error: 'Guest name (min 2 characters) is required when booking without signing in.' });
        return;
      }
      if (!guestPhone || !/^[0-9+\-]{8,20}$/.test(guestPhone)) {
        res.status(400).json({ error: 'Valid guest phone/WhatsApp number (8-20 digits) is required.' });
        return;
      }
    }

    if (!Number.isInteger(studioId) || studioId <= 0) {
      res.status(400).json({ error: 'Valid studio_id is required.' });
      return;
    }
    if (!isValidDateString(bookingDate)) {
      res.status(400).json({ error: 'Valid booking_date (YYYY-MM-DD) is required.' });
      return;
    }
    if (!startTime || !endTime) {
      res.status(400).json({ error: 'Valid start_time and end_time (HH:MM) are required.' });
      return;
    }

    const startMins = timeToMinutes(startTime);
    const rawEndMins = timeToMinutes(endTime);
    const endMins = rawEndMins <= startMins ? rawEndMins + 1440 : rawEndMins;

    const durationHours = Number(((endMins - startMins) / 60).toFixed(2));
    if (durationHours > 12) {
      res.status(400).json({ error: 'Single booking duration cannot exceed 12 hours.' });
      return;
    }

    const db = await getDb();

    const createdId = await db.transaction(async (tx) => {
      const studio = await tx.queryOne<{
        studio_id: number;
        studio_name: string;
        hourly_rate: number;
        studio_status: string;
        opening_time: string;
        closing_time: string;
      }>(
        'SELECT studio_id, studio_name, hourly_rate, studio_status, opening_time, closing_time FROM studios WHERE studio_id = ?',
        [studioId]
      );

      if (!studio) {
        throw { status: 404, message: 'Selected studio was not found.' };
      }
      if (studio.studio_status !== 'ACTIVE') {
        throw {
          status: 409,
          message: `${studio.studio_name} is currently ${studio.studio_status} and cannot accept bookings.`,
        };
      }
      const weeklyHours = await loadWeeklyOperatingHours(tx, [studio]);
      if (!isIntervalWithinOperatingHours(
        bookingDate,
        startMins,
        endMins,
        weeklyHours.get(studioId)!
      )) {
        const selectedDay = weeklyHours.get(studioId)![weekdayForDate(bookingDate)];
        if (!selectedDay.is_known) {
          throw {
            status: 409,
            message: `${studio.studio_name} belum mencantumkan jam operasional. Silakan hubungi studio.`,
          };
        }
        throw {
          status: 400,
          message: `Pemesanan harus berada dalam jam operasional ${studio.studio_name}.`,
        };
      }

      // One room per studio; resolve single room record
      let roomId = requestedRoomId;
      let effectiveRate = Number(studio.hourly_rate);

      if (roomId) {
        const room = await tx.queryOne<{ room_id: number; studio_id: number; hourly_rate: number | null }>(
          'SELECT room_id, studio_id, hourly_rate FROM studio_rooms WHERE room_id = ? AND studio_id = ?',
          [roomId, studioId]
        );
        if (!room) {
          throw { status: 404, message: 'Selected studio room does not belong to this studio.' };
        }
        if (room.hourly_rate !== null) {
          effectiveRate = Number(room.hourly_rate);
        }
      } else {
        const defaultRoom = await tx.queryOne<{ room_id: number; hourly_rate: number | null }>(
          'SELECT room_id, hourly_rate FROM studio_rooms WHERE studio_id = ? LIMIT 1',
          [studioId]
        );
        if (defaultRoom) {
          roomId = defaultRoom.room_id;
          if (defaultRoom.hourly_rate !== null) {
            effectiveRate = Number(defaultRoom.hourly_rate);
          }
        }
      }

      const blockedRows = await tx.query<{
        blocked_date: string;
        start_time: string;
        end_time: string;
        reason: string | null;
      }>(
        `SELECT blocked_date, start_time, end_time, reason FROM blocked_slots
         WHERE studio_id = ? AND blocked_date BETWEEN ? AND ?`,
        [studioId, dateOffset(bookingDate, -1), dateOffset(bookingDate, 1)]
      );
      const blockedConflict = blockedRows.find((slot) => {
        const dayOffset = daysBetween(bookingDate, slot.blocked_date);
        const blockedStart = dayOffset * 1440 + timeToMinutes(slot.start_time);
        const blockedEnd = dayOffset * 1440 + timeToMinutes(slot.end_time);
        return blockedStart < endMins && blockedEnd > startMins;
      });
      if (blockedConflict) {
        throw {
          status: 409,
          message: `Studio is blocked during ${blockedConflict.start_time.slice(0, 5)}–${blockedConflict.end_time.slice(0, 5)}${blockedConflict.reason ? ` (${blockedConflict.reason})` : ''}.`,
        };
      }

      const bookingRows = await tx.query<{
        booking_id: number;
        booking_date: string;
        start_time: string;
        end_time: string;
      }>(
        `SELECT booking_id, booking_date, start_time, end_time FROM bookings
         WHERE studio_id = ? AND booking_date BETWEEN ? AND ?
           AND booking_status NOT IN ('CANCELLED', 'REJECTED')`,
        [studioId, dateOffset(bookingDate, -1), dateOffset(bookingDate, 1)]
      );
      const conflict = bookingRows.find((booking) => {
        const dayOffset = daysBetween(bookingDate, booking.booking_date);
        const bookedStart = dayOffset * 1440 + timeToMinutes(booking.start_time);
        const bookedEnd = dayOffset * 1440 + timeToMinutes(booking.end_time);
        return bookedStart < endMins && bookedEnd > startMins;
      });

      if (conflict) {
        throw {
          status: 409,
          message: `Waktu yang dipilih bertabrakan dengan pemesanan lain (${conflict.start_time.slice(0, 5)}–${conflict.end_time.slice(0, 5)}).`,
        };
      }

      let bookingCode = generateBookingCode(bookingDate);
      for (let i = 0; i < 5; i++) {
        const dup = await tx.queryOne<{ booking_id: number }>(
          'SELECT booking_id FROM bookings WHERE booking_code = ?',
          [bookingCode]
        );
        if (!dup) break;
        bookingCode = generateBookingCode(bookingDate);
      }

      const totalAmount = Number((durationHours * effectiveRate).toFixed(2));
      const inserted = await tx.execute(
        `INSERT INTO bookings (user_id, guest_name, guest_phone, guest_email, studio_id, room_id, booking_code, booking_date, start_time, end_time, duration_hours, total_amount, booking_status, payment_status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 'UNPAID', ?)`,
        [
          req.user ? req.user.user_id : null,
          guestName,
          guestPhone,
          guestEmail,
          studioId,
          roomId,
          bookingCode,
          bookingDate,
          startTime,
          formatStoredTime(endMins),
          durationHours,
          totalAmount,
          notes,
        ]
      );

      return inserted.insertId;
    });

    const booking = await db.queryOne('SELECT * FROM riwayat_booking WHERE booking_id = ?', [createdId]);
    res.status(201).json({ booking });
  } catch (error: unknown) {
    const appErr = error as { status?: number; message?: string };
    if (appErr?.status && appErr?.message) {
      res.status(appErr.status).json({ error: appErr.message });
      return;
    }
    console.error('Create booking error:', error);
    res.status(500).json({ error: 'Failed to create studio booking.' });
  }
});

router.patch('/:id/status', verifyToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const bookingId = Number(req.params.id);
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      res.status(400).json({ error: 'Invalid booking ID.' });
      return;
    }

    const db = await getDb();
    const existing = await db.queryOne<{
      booking_id: number;
      user_id: number | null;
      studio_id: number;
      owner_id: number;
      booking_date: string;
      start_time: string;
      end_time: string;
      booking_status: BookingStatus;
      payment_status: PaymentStatus;
    }>(
      `SELECT b.*, s.owner_id
       FROM bookings b
       INNER JOIN studios s ON b.studio_id = s.studio_id
       WHERE b.booking_id = ?`,
      [bookingId]
    );

    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const nextBookingStatus = req.body?.booking_status
      ? (String(req.body.booking_status).toUpperCase() as BookingStatus)
      : existing.booking_status;
    const nextPaymentStatus = req.body?.payment_status
      ? (String(req.body.payment_status).toUpperCase() as PaymentStatus)
      : existing.payment_status;

    if (!BOOKING_STATUSES.includes(nextBookingStatus) || !PAYMENT_STATUSES.includes(nextPaymentStatus)) {
      res.status(400).json({ error: 'Invalid booking_status or payment_status value.' });
      return;
    }

    if (req.user!.role === 'USER') {
      if (existing.user_id !== req.user!.user_id) {
        res.status(403).json({ error: 'You can only manage your own bookings.' });
        return;
      }
      if (nextBookingStatus !== 'CANCELLED' || nextPaymentStatus !== existing.payment_status) {
        res.status(403).json({ error: 'Musicians can only cancel their own bookings.' });
        return;
      }
      if (existing.booking_status === 'COMPLETED') {
        res.status(409).json({ error: 'Completed sessions cannot be cancelled.' });
        return;
      }
    } else if (req.user!.role === 'STUDIO_ADMIN') {
      if (existing.owner_id !== req.user!.user_id) {
        res.status(403).json({ error: 'You can only manage bookings for studios you own.' });
        return;
      }
    }

    const wasInactive = existing.booking_status === 'CANCELLED' || existing.booking_status === 'REJECTED';
    const willBeActive = nextBookingStatus !== 'CANCELLED' && nextBookingStatus !== 'REJECTED';

    if (wasInactive && willBeActive) {
      const startMins = timeToMinutes(existing.start_time);
      const endMins = timeToMinutes(existing.end_time);
      const blockedRows = await db.query<{
        blocked_date: string;
        start_time: string;
        end_time: string;
      }>(
        `SELECT blocked_date, start_time, end_time FROM blocked_slots
         WHERE studio_id = ? AND blocked_date BETWEEN ? AND ?`,
        [existing.studio_id, dateOffset(existing.booking_date, -1), dateOffset(existing.booking_date, 1)]
      );
      const blockedConflict = blockedRows.some((slot) => {
        const dayOffset = daysBetween(existing.booking_date, slot.blocked_date);
        const blockedStart = dayOffset * 1440 + timeToMinutes(slot.start_time);
        const blockedEnd = dayOffset * 1440 + timeToMinutes(slot.end_time);
        return blockedStart < endMins && blockedEnd > startMins;
      });
      if (blockedConflict) {
        res.status(409).json({ error: 'Cannot restore booking because a blocked slot covers this time.' });
        return;
      }

      const bookingRows = await db.query<{
        booking_id: number;
        booking_date: string;
        start_time: string;
        end_time: string;
      }>(
        `SELECT booking_id, booking_date, start_time, end_time FROM bookings
         WHERE studio_id = ? AND booking_date BETWEEN ? AND ? AND booking_id != ?
           AND booking_status NOT IN ('CANCELLED', 'REJECTED')`,
        [existing.studio_id, dateOffset(existing.booking_date, -1), dateOffset(existing.booking_date, 1), bookingId]
      );
      const hasConflict = bookingRows.some((booking) => {
        const dayOffset = daysBetween(existing.booking_date, booking.booking_date);
        const bookedStart = dayOffset * 1440 + timeToMinutes(booking.start_time);
        const bookedEnd = dayOffset * 1440 + timeToMinutes(booking.end_time);
        return bookedStart < endMins && bookedEnd > startMins;
      });
      if (hasConflict) {
        res.status(409).json({ error: 'Cannot restore booking because another active session overlaps this slot.' });
        return;
      }
    }

    await db.execute(
      'UPDATE bookings SET booking_status = ?, payment_status = ? WHERE booking_id = ?',
      [nextBookingStatus, nextPaymentStatus, bookingId]
    );

    const updated = await db.queryOne('SELECT * FROM riwayat_booking WHERE booking_id = ?', [bookingId]);
    res.json({ booking: updated });
  } catch (error) {
    console.error('Update booking status error:', error);
    res.status(500).json({ error: 'Failed to update booking status.' });
  }
});

export default router;
