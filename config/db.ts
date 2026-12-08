import mysql, { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import path from 'node:path';

export const PANGKALPINANG_DISTRICTS = [
  'Bukit Intan',
  'Gabek',
  'Rangkui',
  'Girimaya',
  'Taman Sari',
  'Pangkalbalam',
  'Gerunggang',
] as const;

export const USER_ROLES = ['USER', 'STUDIO_ADMIN', 'SUPER_ADMIN'] as const;
export const STUDIO_STATUSES = ['ACTIVE', 'MAINTENANCE', 'INACTIVE', 'PENDING'] as const;
export const BOOKING_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'COMPLETED',
  'CANCELLED',
  'REJECTED',
  'NO_SHOW',
] as const;
export const PAYMENT_STATUSES = ['UNPAID', 'PAID', 'REFUNDED'] as const;

export type UserRole = (typeof USER_ROLES)[number];
export type StudioStatus = (typeof STUDIO_STATUSES)[number];
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export type PangkalpinangDistrict = (typeof PANGKALPINANG_DISTRICTS)[number];

/**
 * Spatial WKT helpers for MySQL POINT SRID 4326.
 * MySQL 8 SRID 4326 expects axis order POINT(latitude longitude).
 */
export function validateCoordinates(lat: unknown, lng: unknown): { lat: number; lng: number } {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error('Invalid spatial coordinates: latitude must be [-90, 90] and longitude [-180, 180].');
  }
  return {
    lat: Number(latitude.toFixed(8)),
    lng: Number(longitude.toFixed(8)),
  };
}

export function toWktPoint(lat: number, lng: number): string {
  const safe = validateCoordinates(lat, lng);
  return `POINT(${safe.lat} ${safe.lng})`;
}

export function parseWktPoint(wkt: string | null | undefined): { latitude: number; longitude: number } {
  if (!wkt) {
    return { latitude: -2.1296, longitude: 106.1132 };
  }
  const match = wkt.match(/POINT\(\s*([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s*\)/i);
  if (!match) {
    return { latitude: -2.1296, longitude: 106.1132 };
  }
  return {
    latitude: Number(match[1]),
    longitude: Number(match[2]),
  };
}

export function slugifyStudioName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 140) || 'studio';
}

export interface DbQueryExecutor {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  execute(sql: string, params?: unknown[]): Promise<{ insertId: number; affectedRows: number }>;
}

export interface DbClient extends DbQueryExecutor {
  dialect: 'mysql' | 'sqlite';
  transaction<T>(fn: (tx: DbQueryExecutor) => Promise<T>): Promise<T>;
}

let activeDialect: 'mysql' | 'sqlite' | null = null;
let mysqlPool: Pool | null = null;
let sqliteDb: DatabaseSync | null = null;
let initPromise: Promise<void> | null = null;

function getMysqlPool(): Pool {
  if (!mysqlPool) {
    mysqlPool = mysql.createPool({
      host: process.env.MYSQL_HOST,
      port: Number(process.env.MYSQL_PORT || 3306),
      user: process.env.MYSQL_USER,
      password: process.env.MYSQL_PASSWORD || '',
      database: process.env.MYSQL_DATABASE || 'ngeband_db',
      connectTimeout: 2500,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      decimalNumbers: true,
      dateStrings: true,
    });
  }
  return mysqlPool;
}

function getSqliteDb(): DatabaseSync {
  if (!sqliteDb) {
    const dbPath = path.resolve(process.cwd(), 'ngeband_db.sqlite');
    sqliteDb = new DatabaseSync(dbPath);
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
    sqliteDb.exec('PRAGMA journal_mode = WAL;');
  }
  return sqliteDb;
}

function normalizeSqliteParam(val: unknown): string | number | bigint | Uint8Array | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number' || typeof val === 'string' || typeof val === 'bigint') return val;
  if (val instanceof Uint8Array) return val;
  return String(val);
}

function createSqliteExecutor(database: DatabaseSync): DbQueryExecutor {
  return {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const stmt = database.prepare(sql);
      const rows = stmt.all(...params.map(normalizeSqliteParam));
      return rows as T[];
    },
    async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
      const stmt = database.prepare(sql);
      const row = stmt.get(...params.map(normalizeSqliteParam));
      return (row as T | undefined) ?? null;
    },
    async execute(sql: string, params: unknown[] = []): Promise<{ insertId: number; affectedRows: number }> {
      const stmt = database.prepare(sql);
      const result = stmt.run(...params.map(normalizeSqliteParam));
      return {
        insertId: Number(result.lastInsertRowid ?? 0),
        affectedRows: Number(result.changes ?? 0),
      };
    },
  };
}

type MysqlValue = string | number | boolean | Date | Uint8Array | null;

function toMysqlParams(params: unknown[]): MysqlValue[] {
  return params.map((v) => (v === undefined ? null : (v as MysqlValue)));
}

function createMysqlExecutor(conn: Pool | PoolConnection): DbQueryExecutor {
  return {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const [rows] = await conn.query<RowDataPacket[]>(sql, toMysqlParams(params));
      return rows as unknown as T[];
    },
    async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
      const [rows] = await conn.query<RowDataPacket[]>(sql, toMysqlParams(params));
      return (rows[0] as unknown as T | undefined) ?? null;
    },
    async execute(sql: string, params: unknown[] = []): Promise<{ insertId: number; affectedRows: number }> {
      const [result] = await conn.execute<ResultSetHeader>(sql, toMysqlParams(params));
      return {
        insertId: Number(result.insertId ?? 0),
        affectedRows: Number(result.affectedRows ?? 0),
      };
    },
  };
}

async function ensureInitialized(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const mysqlConfigured = Boolean(process.env.MYSQL_HOST && process.env.MYSQL_USER);

    if (mysqlConfigured) {
      try {
        const pool = getMysqlPool();
        await pool.query('SELECT 1');
        await pool.query(`
          CREATE TABLE IF NOT EXISTS studio_operating_hours (
            studio_id INT UNSIGNED NOT NULL,
            weekday TINYINT UNSIGNED NOT NULL,
            opening_time TIME NULL,
            closing_time TIME NULL,
            is_open TINYINT(1) NOT NULL DEFAULT 1,
            is_24_hours TINYINT(1) NOT NULL DEFAULT 0,
            is_known TINYINT(1) NOT NULL DEFAULT 1,
            PRIMARY KEY (studio_id, weekday),
            CONSTRAINT fk_operating_hours_studio FOREIGN KEY (studio_id)
              REFERENCES studios(studio_id) ON DELETE CASCADE ON UPDATE CASCADE
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `);
        const exec = createMysqlExecutor(pool);
        await seedInitialData(exec, 'mysql');
        activeDialect = 'mysql';
        return;
      } catch (err) {
        console.warn(
          'MySQL unavailable for ngeband_db, falling back to local SQLite store:',
          err instanceof Error ? err.message : String(err)
        );
        if (mysqlPool) {
          try {
            await mysqlPool.end();
          } catch {
            // ignore pool cleanup errors
          }
          mysqlPool = null;
        }
      }
    }

    const db = getSqliteDb();
    db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        user_id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        full_name TEXT NOT NULL,
        phone_number TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'STUDIO_ADMIN', 'SUPER_ADMIN')),
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS studios (
        studio_id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL,
        studio_name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        address TEXT NOT NULL,
        district TEXT NOT NULL,
        latitude REAL NULL,
        longitude REAL NULL,
        location_wkt TEXT NULL,
        hourly_rate REAL NOT NULL DEFAULT 50000.00,
        equipment_summary TEXT NULL,
        description TEXT NULL,
        studio_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (studio_status IN ('ACTIVE', 'MAINTENANCE', 'INACTIVE', 'PENDING')),
        capacity INTEGER NOT NULL DEFAULT 5,
        whatsapp TEXT NULL,
        opening_time TEXT NOT NULL DEFAULT '10:00:00',
        closing_time TEXT NOT NULL DEFAULT '22:00:00',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE RESTRICT ON UPDATE CASCADE
      );

      CREATE TABLE IF NOT EXISTS studio_rooms (
        room_id INTEGER PRIMARY KEY AUTOINCREMENT,
        studio_id INTEGER NOT NULL UNIQUE,
        room_name TEXT NOT NULL DEFAULT 'Ruang Utama',
        hourly_rate REAL NULL,
        capacity INTEGER NOT NULL DEFAULT 5,
        FOREIGN KEY (studio_id) REFERENCES studios(studio_id) ON DELETE CASCADE ON UPDATE CASCADE
      );

      CREATE TABLE IF NOT EXISTS studio_operating_hours (
        studio_id INTEGER NOT NULL,
        weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
        opening_time TEXT NULL,
        closing_time TEXT NULL,
        is_open INTEGER NOT NULL DEFAULT 1,
        is_24_hours INTEGER NOT NULL DEFAULT 0,
        is_known INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (studio_id, weekday),
        FOREIGN KEY (studio_id) REFERENCES studios(studio_id) ON DELETE CASCADE ON UPDATE CASCADE
      );

      CREATE TABLE IF NOT EXISTS bookings (
        booking_id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NULL,
        guest_name TEXT NULL,
        guest_phone TEXT NULL,
        guest_email TEXT NULL,
        studio_id INTEGER NOT NULL,
        room_id INTEGER NULL,
        booking_code TEXT NOT NULL UNIQUE,
        booking_date TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        duration_hours REAL NOT NULL,
        total_amount REAL NOT NULL DEFAULT 0.00,
        booking_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (booking_status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW')),
        payment_status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID', 'PAID', 'REFUNDED')),
        notes TEXT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL ON UPDATE CASCADE,
        FOREIGN KEY (studio_id) REFERENCES studios(studio_id) ON DELETE RESTRICT ON UPDATE CASCADE,
        FOREIGN KEY (room_id) REFERENCES studio_rooms(room_id) ON DELETE SET NULL ON UPDATE CASCADE,
        CHECK (end_time > start_time)
      );

      CREATE TABLE IF NOT EXISTS blocked_slots (
        blocked_slot_id INTEGER PRIMARY KEY AUTOINCREMENT,
        studio_id INTEGER NOT NULL,
        blocked_date TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        reason TEXT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (studio_id) REFERENCES studios(studio_id) ON DELETE CASCADE ON UPDATE CASCADE,
        CHECK (end_time > start_time)
      );

      CREATE VIEW IF NOT EXISTS riwayat_booking AS
      SELECT
        b.booking_id,
        b.booking_code,
        b.user_id,
        COALESCE(u.full_name, b.guest_name) AS full_name,
        COALESCE(u.phone_number, b.guest_phone) AS phone_number,
        COALESCE(u.email, b.guest_email) AS email,
        b.studio_id,
        s.owner_id,
        s.studio_name,
        s.district,
        b.room_id,
        COALESCE(r.room_name, 'Ruang Utama') AS room_name,
        b.booking_date,
        b.start_time,
        b.end_time,
        b.duration_hours,
        b.total_amount,
        b.booking_status,
        b.payment_status,
        b.notes,
        b.created_at
      FROM bookings b
      LEFT JOIN users u ON u.user_id = b.user_id
      JOIN studios s ON s.studio_id = b.studio_id
      LEFT JOIN studio_rooms r ON r.room_id = b.room_id;
    `);

    const exec = createSqliteExecutor(db);
    await seedInitialData(exec, 'sqlite');
    activeDialect = 'sqlite';
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

async function seedInitialData(exec: DbQueryExecutor, dialect: 'mysql' | 'sqlite'): Promise<void> {
  const existingUsers = await exec.queryOne<{ total: number }>('SELECT COUNT(*) AS total FROM users');
  if (existingUsers && Number(existingUsers.total) > 0) {
    return;
  }

  const musicianHash = await bcrypt.hash('Ngeband123!', 10);
  const adminHash = await bcrypt.hash('StudioAdmin123!', 10);
  const superHash = await bcrypt.hash('SuperAdmin123!', 10);

  await exec.execute(
    'INSERT INTO users (email, password_hash, full_name, phone_number, role, is_active) VALUES (?, ?, ?, ?, ?, 1)',
    ['raka@ngeband.id', musicianHash, 'Raka Pratama', '081271001122', 'USER']
  );
  await exec.execute(
    'INSERT INTO users (email, password_hash, full_name, phone_number, role, is_active) VALUES (?, ?, ?, ?, ?, 1)',
    ['arif@bukitintan.studio', adminHash, 'Arif Wijaya', '081271002233', 'STUDIO_ADMIN']
  );
  await exec.execute(
    'INSERT INTO users (email, password_hash, full_name, phone_number, role, is_active) VALUES (?, ?, ?, ?, ?, 1)',
    ['dina@sonicroom.id', adminHash, 'Dina Lestari', '081271003344', 'STUDIO_ADMIN']
  );
  const u4 = await exec.execute(
    'INSERT INTO users (email, password_hash, full_name, phone_number, role, is_active) VALUES (?, ?, ?, ?, ?, 1)',
    ['admin@ngeband.id', superHash, 'Hendra Kusuma', '081271009900', 'SUPER_ADMIN']
  );
  await exec.execute(
    'INSERT INTO users (email, password_hash, full_name, phone_number, role, is_active) VALUES (?, ?, ?, ?, ?, 1)',
    ['maya.band@ngeband.id', musicianHash, 'Maya Sari', '081367004455', 'USER']
  );

  const dailyHours = (opening: string, closing: string) =>
    Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      opening_time: opening,
      closing_time: closing,
      is_open: true,
      is_24_hours: false,
      is_known: true,
    }));
  const allDayHours = () =>
    Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      opening_time: null,
      closing_time: null,
      is_open: true,
      is_24_hours: true,
      is_known: true,
    }));
  const unknownHours = () =>
    Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      opening_time: null,
      closing_time: null,
      is_open: false,
      is_24_hours: false,
      is_known: false,
    }));
  const funchopatHours = [
    ...Array.from({ length: 6 }, (_, weekday) => ({
      weekday,
      opening_time: '09:00:00',
      closing_time: '00:00:00',
      is_open: true,
      is_24_hours: false,
      is_known: true,
    })),
    {
      weekday: 6,
      opening_time: null,
      closing_time: null,
      is_open: true,
      is_24_hours: true,
      is_known: true,
    },
  ];

  const studiosSeed = [
    {
      owner_id: u4.insertId,
      studio_name: 'Desta Gallery Musik',
      slug: 'desta-gallery-musik',
      address: 'Perumahan Bumi Kampak Permai, Cluster Cempaka Blok G No. 1, Tua Tunu, Kec. Gerunggang, Kota Pangkal Pinang 33123',
      district: 'Gerunggang',
      hourly_rate: 50000,
      equipment_summary: null,
      description: null,
      studio_status: 'ACTIVE',
      capacity: 0,
      whatsapp: '085279422769',
      opening_time: '00:00:00',
      closing_time: '23:59:00',
      lat: -2.1029,
      lng: 106.080535,
      operating_hours: allDayHours(),
      room: { room_name: 'Nama ruang belum diinformasikan', hourly_rate: null, capacity: 0 },
    },
    {
      owner_id: u4.insertId,
      studio_name: 'Sella Studio Musik',
      slug: 'sella-studio-musik',
      address: 'Jl. Batin Iso / Jl. Dewi Sartika No. 113, Keramat, Kec. Rangkui, Kota Pangkal Pinang 33134',
      district: 'Rangkui',
      hourly_rate: 50000,
      equipment_summary: null,
      description: 'Instagram: @sellastudio_pangkalpinang',
      studio_status: 'ACTIVE',
      capacity: 0,
      whatsapp: '081274340513',
      opening_time: '08:00:00',
      closing_time: '22:00:00',
      lat: -2.133278,
      lng: 106.0971822,
      operating_hours: dailyHours('08:00:00', '22:00:00'),
      room: { room_name: 'Nama ruang belum diinformasikan', hourly_rate: null, capacity: 0 },
    },
    {
      owner_id: u4.insertId,
      studio_name: 'Rental Band Seven Studio',
      slug: 'rental-band-seven-studio',
      address: 'Plus Code W448+79V, Selindung Baru, Kec. Gabek, Kota Pangkal Pinang 33172',
      district: 'Gabek',
      hourly_rate: 45000,
      equipment_summary: null,
      description: null,
      studio_status: 'ACTIVE',
      capacity: 0,
      whatsapp: '08230692052',
      opening_time: '08:00:00',
      closing_time: '23:59:00',
      lat: -2.0942513,
      lng: 106.1159171,
      operating_hours: dailyHours('08:00:00', '00:00:00'),
      room: { room_name: 'Nama ruang belum diinformasikan', hourly_rate: null, capacity: 0 },
    },
    {
      owner_id: u4.insertId,
      studio_name: 'BeMus Studio',
      slug: 'bemus-studio',
      address: 'Plus Code W46C+RVV, Lontong Pancur, Kec. Pangkal Balam, Kota Pangkal Pinang 33172',
      district: 'Pangkalbalam',
      hourly_rate: 45000,
      equipment_summary: null,
      description: 'Jam operasional belum diinformasikan. Silakan hubungi studio untuk memastikan ketersediaan.',
      studio_status: 'ACTIVE',
      capacity: 0,
      whatsapp: null,
      opening_time: '00:00:00',
      closing_time: '23:59:00',
      lat: -2.0878801,
      lng: 106.1221669,
      operating_hours: unknownHours(),
      room: { room_name: 'Nama ruang belum diinformasikan', hourly_rate: null, capacity: 0 },
    },
    {
      owner_id: u4.insertId,
      studio_name: 'Funchopat Studio',
      slug: 'funchopat-studio',
      address: 'Jl. Labu I No. 68, Parit Lalang, Kec. Rangkui, Kota Pangkal Pinang 33684',
      district: 'Rangkui',
      hourly_rate: 45000,
      equipment_summary: null,
      description: null,
      studio_status: 'ACTIVE',
      capacity: 0,
      whatsapp: '082176515122',
      opening_time: '09:00:00',
      closing_time: '23:59:00',
      lat: -2.1420539,
      lng: 106.107649,
      operating_hours: funchopatHours,
      room: { room_name: 'Nama ruang belum diinformasikan', hourly_rate: null, capacity: 0 },
    },
  ];

  for (const s of studiosSeed) {
    const wkt = toWktPoint(s.lat, s.lng);
    let studioRes;
    if (dialect === 'mysql') {
      studioRes = await exec.execute(
        `INSERT INTO studios (owner_id, studio_name, slug, address, district, latitude, longitude, location, hourly_rate, equipment_summary, description, studio_status, capacity, whatsapp, opening_time, closing_time)
         VALUES (?, ?, ?, ?, ?, ?, ?, ST_GeomFromText(?, 4326), ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          s.owner_id,
          s.studio_name,
          s.slug,
          s.address,
          s.district,
          s.lat,
          s.lng,
          wkt,
          s.hourly_rate,
          s.equipment_summary,
          s.description,
          s.studio_status,
          s.capacity,
          s.whatsapp,
          s.opening_time,
          s.closing_time,
        ]
      );
    } else {
      studioRes = await exec.execute(
        `INSERT INTO studios (owner_id, studio_name, slug, address, district, latitude, longitude, location_wkt, hourly_rate, equipment_summary, description, studio_status, capacity, whatsapp, opening_time, closing_time)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          s.owner_id,
          s.studio_name,
          s.slug,
          s.address,
          s.district,
          s.lat,
          s.lng,
          wkt,
          s.hourly_rate,
          s.equipment_summary,
          s.description,
          s.studio_status,
          s.capacity,
          s.whatsapp,
          s.opening_time,
          s.closing_time,
        ]
      );
    }

    await exec.execute(
      'INSERT INTO studio_rooms (studio_id, room_name, hourly_rate, capacity) VALUES (?, ?, ?, ?)',
      [studioRes.insertId, s.room.room_name, s.room.hourly_rate, s.room.capacity]
    );
    for (const day of s.operating_hours) {
      await exec.execute(
        `INSERT INTO studio_operating_hours
          (studio_id, weekday, opening_time, closing_time, is_open, is_24_hours, is_known)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          studioRes.insertId,
          day.weekday,
          day.opening_time,
          day.closing_time,
          day.is_open ? 1 : 0,
          day.is_24_hours ? 1 : 0,
          day.is_known ? 1 : 0,
        ]
      );
    }
  }
}

export async function getDb(): Promise<DbClient> {
  await ensureInitialized();

  if (activeDialect === 'mysql') {
    const pool = getMysqlPool();
    const exec = createMysqlExecutor(pool);
    return {
      dialect: 'mysql',
      ...exec,
      async transaction<T>(fn: (tx: DbQueryExecutor) => Promise<T>): Promise<T> {
        const conn = await pool.getConnection();
        try {
          await conn.beginTransaction();
          const txExec = createMysqlExecutor(conn);
          const result = await fn(txExec);
          await conn.commit();
          return result;
        } catch (error) {
          await conn.rollback();
          throw error;
        } finally {
          conn.release();
        }
      },
    };
  }

  const db = getSqliteDb();
  const exec = createSqliteExecutor(db);
  return {
    dialect: 'sqlite',
    ...exec,
    async transaction<T>(fn: (tx: DbQueryExecutor) => Promise<T>): Promise<T> {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(exec);
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
