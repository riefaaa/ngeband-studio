import { Router, Response } from 'express';
import {
  getDb,
  PANGKALPINANG_DISTRICTS,
  parseWktPoint,
  slugifyStudioName,
  STUDIO_STATUSES,
  StudioStatus,
  UserRole,
  toWktPoint,
  validateCoordinates,
} from '../../config/db.ts';
import { AuthRequest, optionalToken, requireRole, verifyToken } from '../middleware/auth.ts';
import { loadWeeklyOperatingHours, WeeklyOperatingHours } from '../lib/operatingHours.ts';

const router = Router();

interface RawStudioRow {
  studio_id: number;
  owner_id: number;
  owner_name: string;
  owner_phone: string;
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
  studio_status: StudioStatus;
  capacity: number;
  whatsapp: string | null;
  opening_time: string;
  closing_time: string;
  created_at: string;
}

interface RoomRow {
  room_id: number;
  studio_id: number;
  room_name: string;
  hourly_rate: number | null;
  capacity: number;
}

interface BlockedSlotRow {
  blocked_slot_id: number;
  studio_id: number;
  blocked_date: string;
  start_time: string;
  end_time: string;
  reason: string | null;
  created_at: string;
}

function normalizeTimeValue(raw: unknown, fallback: string): string {
  const val = String(raw ?? '').trim();
  const match = val.match(/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!match) return fallback;
  return `${match[1]}:${match[2]}:00`;
}

function hydrateStudio(
  row: RawStudioRow,
  rooms: RoomRow[],
  blockedSlots: BlockedSlotRow[] = [],
  weeklyHours?: WeeklyOperatingHours
) {
  const coords =
    row.latitude !== null && row.longitude !== null
      ? { latitude: Number(row.latitude), longitude: Number(row.longitude) }
      : parseWktPoint(row.location_wkt);

  const hydratedRooms = rooms.map((r) => ({
    room_id: r.room_id,
    studio_id: r.studio_id,
    room_name: r.room_name,
    hourly_rate: r.hourly_rate !== null ? Number(r.hourly_rate) : null,
    effective_rate: r.hourly_rate !== null ? Number(r.hourly_rate) : Number(row.hourly_rate),
    capacity: Number(r.capacity),
  }));

  return {
    studio_id: row.studio_id,
    owner_id: row.owner_id,
    owner_name: row.owner_name,
    owner_phone: row.owner_phone,
    studio_name: row.studio_name,
    slug: row.slug,
    address: row.address,
    district: row.district,
    hourly_rate: Number(row.hourly_rate),
    equipment_summary: row.equipment_summary,
    description: row.description,
    studio_status: row.studio_status,
    capacity: Number(row.capacity),
    whatsapp: row.whatsapp,
    opening_time: row.opening_time,
    closing_time: row.closing_time,
    weekly_hours: weeklyHours ?? {},
    latitude: coords.latitude,
    longitude: coords.longitude,
    location_wkt: row.location_wkt || toWktPoint(coords.latitude, coords.longitude),
    created_at: row.created_at,
    rooms: hydratedRooms,
    blocked_slots: blockedSlots,
  };
}

async function generateUniqueSlug(name: string, excludeStudioId?: number): Promise<string> {
  const db = await getDb();
  const base = slugifyStudioName(name);
  let candidate = base;
  let counter = 2;

  while (true) {
    const existing = excludeStudioId
      ? await db.queryOne<{ studio_id: number }>(
          'SELECT studio_id FROM studios WHERE slug = ? AND studio_id != ?',
          [candidate, excludeStudioId]
        )
      : await db.queryOne<{ studio_id: number }>('SELECT studio_id FROM studios WHERE slug = ?', [
          candidate,
        ]);

    if (!existing) return candidate;
    candidate = `${base}-${counter}`;
    counter += 1;
  }
}

router.get('/', optionalToken, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const db = await getDb();
    const search = String(req.query.search ?? '').trim();
    const district = String(req.query.district ?? '').trim();
    const status = String(req.query.studio_status ?? '').trim().toUpperCase();
    const mineOnly = req.query.mine === 'true';

    const where: string[] = [];
    const params: unknown[] = [];

    if (mineOnly) {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required to view owned studios.' });
        return;
      }
      if (req.user.role === 'STUDIO_ADMIN') {
        where.push('s.owner_id = ?');
        params.push(req.user.user_id);
      }
    }

    if (search) {
      where.push(
        "(LOWER(s.studio_name) LIKE ? OR LOWER(COALESCE(s.equipment_summary, '')) LIKE ? OR LOWER(COALESCE(s.description, '')) LIKE ? OR LOWER(s.address) LIKE ?)"
      );
      const pattern = `%${search.toLowerCase()}%`;
      params.push(pattern, pattern, pattern, pattern);
    }

    if (district && district !== 'ALL') {
      where.push('s.district = ?');
      params.push(district);
    }

    if (status && status !== 'ALL' && STUDIO_STATUSES.includes(status as StudioStatus)) {
      where.push('s.studio_status = ?');
      params.push(status);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const spatialCols =
      db.dialect === 'mysql'
        ? 's.latitude, s.longitude, ST_AsText(s.location) AS location_wkt'
        : 's.latitude, s.longitude, s.location_wkt';

    const studioRows = await db.query<RawStudioRow>(
      `SELECT
         s.studio_id, s.owner_id, u.full_name AS owner_name, u.phone_number AS owner_phone,
         s.studio_name, s.slug, s.address, s.district, ${spatialCols},
         s.hourly_rate, s.equipment_summary, s.description, s.studio_status,
         s.capacity, s.whatsapp, s.opening_time, s.closing_time, s.created_at
       FROM studios s
       INNER JOIN users u ON s.owner_id = u.user_id
       ${whereSql}
       ORDER BY s.studio_id ASC`,
      params
    );

    if (studioRows.length === 0) {
      res.json({ studios: [] });
      return;
    }

    const ids = studioRows.map((s) => s.studio_id);
    const placeholders = ids.map(() => '?').join(', ');

    const roomRows = await db.query<RoomRow>(
      `SELECT room_id, studio_id, room_name, hourly_rate, capacity
       FROM studio_rooms
       WHERE studio_id IN (${placeholders})
       ORDER BY room_id ASC`,
      ids
    );

    const today = new Date().toISOString().slice(0, 10);
    const blockedRows = await db.query<BlockedSlotRow>(
      `SELECT blocked_slot_id, studio_id, blocked_date, start_time, end_time, reason, created_at
       FROM blocked_slots
       WHERE studio_id IN (${placeholders}) AND blocked_date >= ?
       ORDER BY blocked_date ASC, start_time ASC`,
      [...ids, today]
    );

    const roomsByStudio = new Map<number, RoomRow[]>();
    for (const r of roomRows) {
      const list = roomsByStudio.get(r.studio_id) || [];
      list.push(r);
      roomsByStudio.set(r.studio_id, list);
    }

    const blockedByStudio = new Map<number, BlockedSlotRow[]>();
    for (const b of blockedRows) {
      const list = blockedByStudio.get(b.studio_id) || [];
      list.push(b);
      blockedByStudio.set(b.studio_id, list);
    }

    const weeklyHoursByStudio = await loadWeeklyOperatingHours(db, studioRows);
    const studios = studioRows.map((s) =>
      hydrateStudio(
        s,
        roomsByStudio.get(s.studio_id) || [],
        blockedByStudio.get(s.studio_id) || [],
        weeklyHoursByStudio.get(s.studio_id)
      )
    );
    res.json({ studios });
  } catch (error) {
    console.error('List studios error:', error);
    res.status(500).json({ error: 'Failed to load Pangkalpinang studios.' });
  }
});

router.get('/:id', async (req, res: Response): Promise<void> => {
  try {
    const studioId = Number(req.params.id);
    if (!Number.isInteger(studioId) || studioId <= 0) {
      res.status(400).json({ error: 'Invalid studio ID.' });
      return;
    }

    const db = await getDb();
    const spatialCols =
      db.dialect === 'mysql'
        ? 's.latitude, s.longitude, ST_AsText(s.location) AS location_wkt'
        : 's.latitude, s.longitude, s.location_wkt';

    const row = await db.queryOne<RawStudioRow>(
      `SELECT
         s.studio_id, s.owner_id, u.full_name AS owner_name, u.phone_number AS owner_phone,
         s.studio_name, s.slug, s.address, s.district, ${spatialCols},
         s.hourly_rate, s.equipment_summary, s.description, s.studio_status,
         s.capacity, s.whatsapp, s.opening_time, s.closing_time, s.created_at
       FROM studios s
       INNER JOIN users u ON s.owner_id = u.user_id
       WHERE s.studio_id = ?`,
      [studioId]
    );

    if (!row) {
      res.status(404).json({ error: 'Studio not found.' });
      return;
    }

    const rooms = await db.query<RoomRow>(
      'SELECT room_id, studio_id, room_name, hourly_rate, capacity FROM studio_rooms WHERE studio_id = ? ORDER BY room_id ASC',
      [studioId]
    );
    const blocked = await db.query<BlockedSlotRow>(
      'SELECT blocked_slot_id, studio_id, blocked_date, start_time, end_time, reason, created_at FROM blocked_slots WHERE studio_id = ? ORDER BY blocked_date ASC, start_time ASC',
      [studioId]
    );

    const weeklyHours = await loadWeeklyOperatingHours(db, [row]);
    res.json({ studio: hydrateStudio(row, rooms, blocked, weeklyHours.get(studioId)) });
  } catch (error) {
    console.error('Get studio error:', error);
    res.status(500).json({ error: 'Failed to load studio details.' });
  }
});

router.post('/', verifyToken, requireRole('STUDIO_ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const studioName = String(req.body?.studio_name ?? '').trim();
    const address = String(req.body?.address ?? '').trim();
    const district = String(req.body?.district ?? '').trim();
    const hourlyRate = Number(req.body?.hourly_rate ?? 50000);
    const equipmentSummary = req.body?.equipment_summary ? String(req.body.equipment_summary).trim() : null;
    const description = req.body?.description ? String(req.body.description).trim() : null;
    const rawCapacity = Number(req.body?.capacity ?? 5);
    const capacity = Math.max(0, Math.min(50, Number.isFinite(rawCapacity) ? rawCapacity : 5));
    const whatsapp = req.body?.whatsapp ? String(req.body.whatsapp).trim().slice(0, 20) : null;
    const openingTime = normalizeTimeValue(req.body?.opening_time, '10:00:00');
    const closingTime = normalizeTimeValue(req.body?.closing_time, '22:00:00');

    const defaultStatus: StudioStatus = req.user!.role === 'SUPER_ADMIN' ? 'ACTIVE' : 'PENDING';
    const statusRaw = String(req.body?.studio_status ?? defaultStatus).toUpperCase();
    const studioStatus: StudioStatus = STUDIO_STATUSES.includes(statusRaw as StudioStatus)
      ? (statusRaw as StudioStatus)
      : defaultStatus;

    if (studioName.length < 3 || studioName.length > 150) {
      res.status(400).json({ error: 'Studio name must be between 3 and 150 characters.' });
      return;
    }
    if (address.length < 5) {
      res.status(400).json({ error: 'Please provide a complete studio street address.' });
      return;
    }
    if (!PANGKALPINANG_DISTRICTS.includes(district as (typeof PANGKALPINANG_DISTRICTS)[number])) {
      res.status(400).json({ error: 'Please select a valid Pangkalpinang district.' });
      return;
    }
    if (!Number.isFinite(hourlyRate) || hourlyRate <= 0) {
      res.status(400).json({ error: 'Hourly rate must be greater than 0.' });
      return;
    }
    if (closingTime <= openingTime) {
      res.status(400).json({ error: 'Closing time must be later than opening time.' });
      return;
    }

    const coords = validateCoordinates(req.body?.latitude ?? -2.1296, req.body?.longitude ?? 106.1132);
    const wkt = toWktPoint(coords.lat, coords.lng);
    const ownerId =
      req.user!.role === 'SUPER_ADMIN' && req.body?.owner_id !== undefined
        ? Number(req.body.owner_id)
        : req.user!.user_id;

    const slug = await generateUniqueSlug(studioName);

    const roomName = String(req.body?.room_name ?? 'Ruang Utama').trim().slice(0, 80) || 'Ruang Utama';
    const roomHourlyRate =
      req.body?.room_hourly_rate !== null &&
      req.body?.room_hourly_rate !== undefined &&
      req.body?.room_hourly_rate !== ''
        ? Number(req.body.room_hourly_rate)
        : null;
    const rawRoomCapacity = Number(req.body?.room_capacity ?? capacity);
    const roomCapacity = Math.max(0, Math.min(50, Number.isFinite(rawRoomCapacity) ? rawRoomCapacity : capacity));

    const db = await getDb();

    const createdId = await db.transaction(async (tx) => {
      const owner = await tx.queryOne<{ user_id: number; role: UserRole; is_active: number }>(
        `SELECT user_id, role, is_active FROM users WHERE user_id = ?${db.dialect === 'mysql' ? ' FOR UPDATE' : ''}`,
        [ownerId]
      );
      if (!owner || !['STUDIO_ADMIN', 'SUPER_ADMIN'].includes(owner.role)) {
        throw { status: 400, message: 'A studio must be assigned to an active studio admin or Super Admin.' };
      }
      if (!Number(owner.is_active)) {
        throw { status: 409, message: 'The selected studio admin account is inactive.' };
      }
      if (owner.role === 'STUDIO_ADMIN') {
        const ownedCount = await tx.queryOne<{ total: number }>(
          'SELECT COUNT(*) AS total FROM studios WHERE owner_id = ?',
          [ownerId]
        );
        if (Number(ownedCount?.total ?? 0) >= 1) {
          throw { status: 409, message: 'Each Admin Studio account can manage only one studio.' };
        }
      }

      let studioRes;
      if (db.dialect === 'mysql') {
        studioRes = await tx.execute(
          `INSERT INTO studios (owner_id, studio_name, slug, address, district, latitude, longitude, location, hourly_rate, equipment_summary, description, studio_status, capacity, whatsapp, opening_time, closing_time)
           VALUES (?, ?, ?, ?, ?, ?, ?, ST_GeomFromText(?, 4326), ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            ownerId,
            studioName,
            slug,
            address,
            district,
            coords.lat,
            coords.lng,
            wkt,
            hourlyRate,
            equipmentSummary,
            description,
            studioStatus,
            capacity,
            whatsapp,
            openingTime,
            closingTime,
          ]
        );
      } else {
        studioRes = await tx.execute(
          `INSERT INTO studios (owner_id, studio_name, slug, address, district, latitude, longitude, location_wkt, hourly_rate, equipment_summary, description, studio_status, capacity, whatsapp, opening_time, closing_time)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            ownerId,
            studioName,
            slug,
            address,
            district,
            coords.lat,
            coords.lng,
            wkt,
            hourlyRate,
            equipmentSummary,
            description,
            studioStatus,
            capacity,
            whatsapp,
            openingTime,
            closingTime,
          ]
        );
      }

      // Enforce one room per studio per schema UNIQUE(studio_id)
      await tx.execute(
        'INSERT INTO studio_rooms (studio_id, room_name, hourly_rate, capacity) VALUES (?, ?, ?, ?)',
        [studioRes.insertId, roomName, roomHourlyRate, roomCapacity]
      );

      return studioRes.insertId;
    });

    const spatialCols =
      db.dialect === 'mysql'
        ? 's.latitude, s.longitude, ST_AsText(s.location) AS location_wkt'
        : 's.latitude, s.longitude, s.location_wkt';

    const created = await db.queryOne<RawStudioRow>(
      `SELECT
         s.studio_id, s.owner_id, u.full_name AS owner_name, u.phone_number AS owner_phone,
         s.studio_name, s.slug, s.address, s.district, ${spatialCols},
         s.hourly_rate, s.equipment_summary, s.description, s.studio_status,
         s.capacity, s.whatsapp, s.opening_time, s.closing_time, s.created_at
       FROM studios s
       INNER JOIN users u ON s.owner_id = u.user_id
       WHERE s.studio_id = ?`,
      [createdId]
    );
    const rooms = await db.query<RoomRow>(
      'SELECT room_id, studio_id, room_name, hourly_rate, capacity FROM studio_rooms WHERE studio_id = ?',
      [createdId]
    );
    const weeklyHours = await loadWeeklyOperatingHours(db, [created!]);

    res.status(201).json({ studio: hydrateStudio(created!, rooms, [], weeklyHours.get(createdId)) });
  } catch (error) {
    const appError = error as { status?: number; message?: string };
    if (appError?.status && appError.message) {
      res.status(appError.status).json({ error: appError.message });
      return;
    }
    console.error('Create studio error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to create studio.' });
  }
});

router.put('/:id', verifyToken, requireRole('STUDIO_ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const studioId = Number(req.params.id);
    if (!Number.isInteger(studioId) || studioId <= 0) {
      res.status(400).json({ error: 'Invalid studio ID.' });
      return;
    }

    const db = await getDb();
    const existing = await db.queryOne<{ studio_id: number; owner_id: number; studio_name: string }>(
      'SELECT studio_id, owner_id, studio_name FROM studios WHERE studio_id = ?',
      [studioId]
    );

    if (!existing) {
      res.status(404).json({ error: 'Studio not found.' });
      return;
    }

    if (req.user!.role !== 'SUPER_ADMIN' && existing.owner_id !== req.user!.user_id) {
      res.status(403).json({ error: 'You can only edit studios that you own.' });
      return;
    }

    let ownerId = existing.owner_id;
    if (req.user!.role === 'SUPER_ADMIN' && req.body?.owner_id !== undefined) {
      ownerId = Number(req.body.owner_id);
      if (!Number.isInteger(ownerId) || ownerId <= 0) {
        res.status(400).json({ error: 'A valid studio admin must be selected.' });
        return;
      }
      const owner = await db.queryOne<{ user_id: number; role: UserRole; is_active: number }>(
        'SELECT user_id, role, is_active FROM users WHERE user_id = ?',
        [ownerId]
      );
      if (!owner || !['STUDIO_ADMIN', 'SUPER_ADMIN'].includes(owner.role)) {
        res.status(400).json({ error: 'A studio must be assigned to a studio admin or Super Admin.' });
        return;
      }
      if (!Number(owner.is_active)) {
        res.status(409).json({ error: 'The selected studio admin account is inactive.' });
        return;
      }
      if (owner.role === 'STUDIO_ADMIN') {
        const otherStudio = await db.queryOne<{ studio_id: number }>(
          'SELECT studio_id FROM studios WHERE owner_id = ? AND studio_id != ? LIMIT 1',
          [ownerId, studioId]
        );
        if (otherStudio) {
          res.status(409).json({ error: 'Each Admin Studio account can manage only one studio.' });
          return;
        }
      }
    }

    const studioName = String(req.body?.studio_name ?? '').trim();
    const address = String(req.body?.address ?? '').trim();
    const district = String(req.body?.district ?? '').trim();
    const hourlyRate = Number(req.body?.hourly_rate);
    const equipmentSummary = req.body?.equipment_summary ? String(req.body.equipment_summary).trim() : null;
    const description = req.body?.description ? String(req.body.description).trim() : null;
    const statusRaw = String(req.body?.studio_status ?? 'ACTIVE').toUpperCase();
    const rawCapacity = Number(req.body?.capacity ?? 5);
    const capacity = Math.max(0, Math.min(50, Number.isFinite(rawCapacity) ? rawCapacity : 5));
    const whatsapp = req.body?.whatsapp ? String(req.body.whatsapp).trim().slice(0, 20) : null;
    const openingTime = normalizeTimeValue(req.body?.opening_time, '10:00:00');
    const closingTime = normalizeTimeValue(req.body?.closing_time, '22:00:00');

    if (studioName.length < 3 || studioName.length > 150) {
      res.status(400).json({ error: 'Studio name must be between 3 and 150 characters.' });
      return;
    }
    if (!PANGKALPINANG_DISTRICTS.includes(district as (typeof PANGKALPINANG_DISTRICTS)[number])) {
      res.status(400).json({ error: 'Please select a valid Pangkalpinang district.' });
      return;
    }
    if (!Number.isFinite(hourlyRate) || hourlyRate <= 0) {
      res.status(400).json({ error: 'Hourly rate must be greater than 0.' });
      return;
    }
    if (!STUDIO_STATUSES.includes(statusRaw as StudioStatus)) {
      res.status(400).json({ error: 'Invalid studio status.' });
      return;
    }
    if (closingTime <= openingTime) {
      res.status(400).json({ error: 'Closing time must be later than opening time.' });
      return;
    }

    const coords = validateCoordinates(req.body?.latitude ?? -2.1296, req.body?.longitude ?? 106.1132);
    const wkt = toWktPoint(coords.lat, coords.lng);
    const slug =
      existing.studio_name !== studioName ? await generateUniqueSlug(studioName, studioId) : undefined;

    await db.transaction(async (tx) => {
      if (req.user!.role === 'SUPER_ADMIN' && req.body?.owner_id !== undefined) {
        const owner = await tx.queryOne<{ user_id: number; role: UserRole; is_active: number }>(
          `SELECT user_id, role, is_active FROM users WHERE user_id = ?${db.dialect === 'mysql' ? ' FOR UPDATE' : ''}`,
          [ownerId]
        );
        if (!owner || !['STUDIO_ADMIN', 'SUPER_ADMIN'].includes(owner.role)) {
          throw { status: 400, message: 'A studio must be assigned to a studio admin or Super Admin.' };
        }
        if (!Number(owner.is_active)) {
          throw { status: 409, message: 'The selected studio admin account is inactive.' };
        }
        if (owner.role === 'STUDIO_ADMIN') {
          const otherStudio = await tx.queryOne<{ studio_id: number }>(
            'SELECT studio_id FROM studios WHERE owner_id = ? AND studio_id != ? LIMIT 1',
            [ownerId, studioId]
          );
          if (otherStudio) {
            throw { status: 409, message: 'Each Admin Studio account can manage only one studio.' };
          }
        }
      }

      if (db.dialect === 'mysql') {
        await tx.execute(
          `UPDATE studios
           SET owner_id = ?, studio_name = ?, ${slug ? 'slug = ?,' : ''} address = ?, district = ?, latitude = ?, longitude = ?, location = ST_GeomFromText(?, 4326),
               hourly_rate = ?, equipment_summary = ?, description = ?, studio_status = ?, capacity = ?, whatsapp = ?, opening_time = ?, closing_time = ?
           WHERE studio_id = ?`,
          slug
            ? [
                ownerId,
                studioName,
                slug,
                address,
                district,
                coords.lat,
                coords.lng,
                wkt,
                hourlyRate,
                equipmentSummary,
                description,
                statusRaw,
                capacity,
                whatsapp,
                openingTime,
                closingTime,
                studioId,
              ]
            : [
                ownerId,
                studioName,
                address,
                district,
                coords.lat,
                coords.lng,
                wkt,
                hourlyRate,
                equipmentSummary,
                description,
                statusRaw,
                capacity,
                whatsapp,
                openingTime,
                closingTime,
                studioId,
              ]
        );
      } else {
        await tx.execute(
          `UPDATE studios
           SET owner_id = ?, studio_name = ?, ${slug ? 'slug = ?,' : ''} address = ?, district = ?, latitude = ?, longitude = ?, location_wkt = ?,
               hourly_rate = ?, equipment_summary = ?, description = ?, studio_status = ?, capacity = ?, whatsapp = ?, opening_time = ?, closing_time = ?, updated_at = datetime('now')
           WHERE studio_id = ?`,
          slug
            ? [
                ownerId,
                studioName,
                slug,
                address,
                district,
                coords.lat,
                coords.lng,
                wkt,
                hourlyRate,
                equipmentSummary,
                description,
                statusRaw,
                capacity,
                whatsapp,
                openingTime,
                closingTime,
                studioId,
              ]
            : [
                ownerId,
                studioName,
                address,
                district,
                coords.lat,
                coords.lng,
                wkt,
                hourlyRate,
                equipmentSummary,
                description,
                statusRaw,
                capacity,
                whatsapp,
                openingTime,
                closingTime,
                studioId,
              ]
        );
      }

      if (req.body?.room_name !== undefined) {
        const roomName = String(req.body.room_name).trim().slice(0, 80) || 'Ruang Utama';
        const roomRate =
          req.body?.room_hourly_rate !== null &&
          req.body?.room_hourly_rate !== undefined &&
          req.body?.room_hourly_rate !== ''
            ? Number(req.body.room_hourly_rate)
            : null;
        const rawRoomCapacity = Number(req.body?.room_capacity ?? capacity);
        const roomCap = Math.max(0, Math.min(50, Number.isFinite(rawRoomCapacity) ? rawRoomCapacity : capacity));

        const existingRoom = await tx.queryOne<{ room_id: number }>(
          'SELECT room_id FROM studio_rooms WHERE studio_id = ?',
          [studioId]
        );
        if (existingRoom) {
          await tx.execute(
            'UPDATE studio_rooms SET room_name = ?, hourly_rate = ?, capacity = ? WHERE room_id = ?',
            [roomName, roomRate, roomCap, existingRoom.room_id]
          );
        } else {
          await tx.execute(
            'INSERT INTO studio_rooms (studio_id, room_name, hourly_rate, capacity) VALUES (?, ?, ?, ?)',
            [studioId, roomName, roomRate, roomCap]
          );
        }
      }
    });

    const spatialCols =
      db.dialect === 'mysql'
        ? 's.latitude, s.longitude, ST_AsText(s.location) AS location_wkt'
        : 's.latitude, s.longitude, s.location_wkt';

    const updated = await db.queryOne<RawStudioRow>(
      `SELECT
         s.studio_id, s.owner_id, u.full_name AS owner_name, u.phone_number AS owner_phone,
         s.studio_name, s.slug, s.address, s.district, ${spatialCols},
         s.hourly_rate, s.equipment_summary, s.description, s.studio_status,
         s.capacity, s.whatsapp, s.opening_time, s.closing_time, s.created_at
       FROM studios s
       INNER JOIN users u ON s.owner_id = u.user_id
       WHERE s.studio_id = ?`,
      [studioId]
    );
    const rooms = await db.query<RoomRow>(
      'SELECT room_id, studio_id, room_name, hourly_rate, capacity FROM studio_rooms WHERE studio_id = ?',
      [studioId]
    );
    const blocked = await db.query<BlockedSlotRow>(
      'SELECT blocked_slot_id, studio_id, blocked_date, start_time, end_time, reason, created_at FROM blocked_slots WHERE studio_id = ?',
      [studioId]
    );
    const weeklyHours = await loadWeeklyOperatingHours(db, [updated!]);

    res.json({ studio: hydrateStudio(updated!, rooms, blocked, weeklyHours.get(studioId)) });
  } catch (error) {
    const appError = error as { status?: number; message?: string };
    if (appError?.status && appError.message) {
      res.status(appError.status).json({ error: appError.message });
      return;
    }
    console.error('Update studio error:', error);
    res.status(500).json({ error: 'Failed to update studio.' });
  }
});

router.delete('/:id', verifyToken, requireRole('STUDIO_ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const studioId = Number(req.params.id);
    const db = await getDb();
    const existing = await db.queryOne<{ studio_id: number; owner_id: number }>(
      'SELECT studio_id, owner_id FROM studios WHERE studio_id = ?',
      [studioId]
    );
    if (!existing) {
      res.status(404).json({ error: 'Studio not found.' });
      return;
    }
    if (req.user!.role !== 'SUPER_ADMIN' && existing.owner_id !== req.user!.user_id) {
      res.status(403).json({ error: 'You can only remove studios that you own.' });
      return;
    }

    const bookingCount = await db.queryOne<{ total: number }>(
      'SELECT COUNT(*) AS total FROM bookings WHERE studio_id = ?',
      [studioId]
    );
    if (bookingCount && Number(bookingCount.total) > 0) {
      res.status(409).json({
        error: 'Cannot delete a studio with existing booking history. Change status to INACTIVE instead.',
      });
      return;
    }

    await db.execute('DELETE FROM studios WHERE studio_id = ?', [studioId]);
    res.json({ deleted: true, studio_id: studioId });
  } catch (error) {
    console.error('Delete studio error:', error);
    res.status(500).json({ error: 'Failed to delete studio.' });
  }
});

// Single-room-per-studio upsert endpoint (enforces UNIQUE(studio_id))
router.put('/:id/room', verifyToken, requireRole('STUDIO_ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const studioId = Number(req.params.id);
    const db = await getDb();
    const existing = await db.queryOne<{ studio_id: number; owner_id: number }>(
      'SELECT studio_id, owner_id FROM studios WHERE studio_id = ?',
      [studioId]
    );
    if (!existing) {
      res.status(404).json({ error: 'Studio not found.' });
      return;
    }
    if (req.user!.role !== 'SUPER_ADMIN' && existing.owner_id !== req.user!.user_id) {
      res.status(403).json({ error: 'You can only manage the room for your own studio.' });
      return;
    }

    const roomName = String(req.body?.room_name ?? 'Ruang Utama').trim().slice(0, 80);
    const hourlyRate =
      req.body?.hourly_rate !== null && req.body?.hourly_rate !== undefined && req.body?.hourly_rate !== ''
        ? Number(req.body.hourly_rate)
        : null;
    const rawCapacity = Number(req.body?.capacity ?? 5);
    const capacity = Math.max(0, Math.min(50, Number.isFinite(rawCapacity) ? rawCapacity : 5));

    if (!roomName) {
      res.status(400).json({ error: 'Room name is required (max 80 characters).' });
      return;
    }
    if (hourlyRate !== null && (!Number.isFinite(hourlyRate) || hourlyRate <= 0)) {
      res.status(400).json({ error: 'Room hourly rate override must be positive or blank.' });
      return;
    }

    const currentRoom = await db.queryOne<{ room_id: number }>(
      'SELECT room_id FROM studio_rooms WHERE studio_id = ?',
      [studioId]
    );
    if (currentRoom) {
      await db.execute(
        'UPDATE studio_rooms SET room_name = ?, hourly_rate = ?, capacity = ? WHERE room_id = ?',
        [roomName, hourlyRate, capacity, currentRoom.room_id]
      );
    } else {
      await db.execute(
        'INSERT INTO studio_rooms (studio_id, room_name, hourly_rate, capacity) VALUES (?, ?, ?, ?)',
        [studioId, roomName, hourlyRate, capacity]
      );
    }

    const room = await db.queryOne<RoomRow>(
      'SELECT room_id, studio_id, room_name, hourly_rate, capacity FROM studio_rooms WHERE studio_id = ?',
      [studioId]
    );
    res.json({ room });
  } catch (error) {
    console.error('Update studio room error:', error);
    res.status(500).json({ error: 'Failed to update studio room.' });
  }
});

// Blocked slots management
router.get('/:id/blocked-slots', async (req, res: Response): Promise<void> => {
  try {
    const studioId = Number(req.params.id);
    if (!Number.isInteger(studioId) || studioId <= 0) {
      res.status(400).json({ error: 'Invalid studio ID.' });
      return;
    }
    const db = await getDb();
    const blocked_slots = await db.query<BlockedSlotRow>(
      'SELECT blocked_slot_id, studio_id, blocked_date, start_time, end_time, reason, created_at FROM blocked_slots WHERE studio_id = ? ORDER BY blocked_date ASC, start_time ASC',
      [studioId]
    );
    res.json({ blocked_slots });
  } catch (error) {
    console.error('List blocked slots error:', error);
    res.status(500).json({ error: 'Failed to load blocked slots.' });
  }
});

router.post('/:id/blocked-slots', verifyToken, requireRole('STUDIO_ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const studioId = Number(req.params.id);
    const db = await getDb();
    const studio = await db.queryOne<{ studio_id: number; owner_id: number }>(
      'SELECT studio_id, owner_id FROM studios WHERE studio_id = ?',
      [studioId]
    );
    if (!studio) {
      res.status(404).json({ error: 'Studio not found.' });
      return;
    }
    if (req.user!.role !== 'SUPER_ADMIN' && studio.owner_id !== req.user!.user_id) {
      res.status(403).json({ error: 'You can only manage blocked slots for your own studio.' });
      return;
    }

    const blockedDate = String(req.body?.blocked_date ?? '').trim();
    const startTime = normalizeTimeValue(req.body?.start_time, '');
    const endTime = normalizeTimeValue(req.body?.end_time, '');
    const reason = req.body?.reason ? String(req.body.reason).trim().slice(0, 255) : null;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(blockedDate) || !startTime || !endTime) {
      res.status(400).json({ error: 'Valid blocked_date, start_time, and end_time are required.' });
      return;
    }
    if (endTime <= startTime) {
      res.status(400).json({ error: 'End time must be later than start time.' });
      return;
    }

    const inserted = await db.execute(
      'INSERT INTO blocked_slots (studio_id, blocked_date, start_time, end_time, reason) VALUES (?, ?, ?, ?, ?)',
      [studioId, blockedDate, startTime, endTime, reason]
    );

    const slot = await db.queryOne<BlockedSlotRow>(
      'SELECT blocked_slot_id, studio_id, blocked_date, start_time, end_time, reason, created_at FROM blocked_slots WHERE blocked_slot_id = ?',
      [inserted.insertId]
    );
    res.status(201).json({ blocked_slot: slot });
  } catch (error) {
    console.error('Create blocked slot error:', error);
    res.status(500).json({ error: 'Failed to block studio slot.' });
  }
});

router.delete('/:id/blocked-slots/:slotId', verifyToken, requireRole('STUDIO_ADMIN', 'SUPER_ADMIN'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const studioId = Number(req.params.id);
    const slotId = Number(req.params.slotId);
    const db = await getDb();
    const studio = await db.queryOne<{ studio_id: number; owner_id: number }>(
      'SELECT studio_id, owner_id FROM studios WHERE studio_id = ?',
      [studioId]
    );
    if (!studio) {
      res.status(404).json({ error: 'Studio not found.' });
      return;
    }
    if (req.user!.role !== 'SUPER_ADMIN' && studio.owner_id !== req.user!.user_id) {
      res.status(403).json({ error: 'You can only manage blocked slots for your own studio.' });
      return;
    }

    await db.execute('DELETE FROM blocked_slots WHERE blocked_slot_id = ? AND studio_id = ?', [
      slotId,
      studioId,
    ]);
    res.json({ deleted: true, blocked_slot_id: slotId });
  } catch (error) {
    console.error('Delete blocked slot error:', error);
    res.status(500).json({ error: 'Failed to remove blocked slot.' });
  }
});

export default router;
