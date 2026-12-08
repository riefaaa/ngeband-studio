-- ============================================================================
-- Ngeband database for Laragon / MySQL 8+ (Schema + Seed Data)
-- Database name: ngeband_db
-- ============================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE DATABASE IF NOT EXISTS ngeband_db
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE ngeband_db;

DROP VIEW IF EXISTS riwayat_booking;
DROP TABLE IF EXISTS booking_equipment;
DROP TABLE IF EXISTS blocked_slots;
DROP TABLE IF EXISTS studio_operating_hours;
DROP TABLE IF EXISTS studio_photos;
DROP TABLE IF EXISTS bookings;
DROP TABLE IF EXISTS studio_rooms;
DROP TABLE IF EXISTS studios;
DROP TABLE IF EXISTS users;

CREATE TABLE users (
  user_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  email VARCHAR(120) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(100) NOT NULL,
  phone_number VARCHAR(20) NOT NULL,
  role ENUM('USER','STUDIO_ADMIN','SUPER_ADMIN') NOT NULL DEFAULT 'USER',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_phone (phone_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE studios (
  studio_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  owner_id INT UNSIGNED NOT NULL,
  studio_name VARCHAR(150) NOT NULL,
  slug VARCHAR(160) NOT NULL,
  address TEXT NOT NULL,
  district VARCHAR(100) NOT NULL,
  latitude DECIMAL(10,8) DEFAULT NULL,
  longitude DECIMAL(11,8) DEFAULT NULL,
  location POINT NULL /*!80003 SRID 4326 */,
  hourly_rate DECIMAL(10,2) NOT NULL DEFAULT 50000.00,
  equipment_summary TEXT DEFAULT NULL,
  description TEXT DEFAULT NULL,
  studio_status ENUM('ACTIVE','MAINTENANCE','INACTIVE','PENDING') NOT NULL DEFAULT 'PENDING',
  capacity SMALLINT UNSIGNED NOT NULL DEFAULT 5,
  whatsapp VARCHAR(20) DEFAULT NULL,
  opening_time TIME NOT NULL DEFAULT '10:00:00',
  closing_time TIME NOT NULL DEFAULT '22:00:00',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (studio_id),
  UNIQUE KEY uq_studios_slug (slug),
  KEY idx_studios_owner (owner_id),
  KEY idx_studios_district (district),
  KEY idx_studios_status (studio_status),
  CONSTRAINT fk_studios_owner FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE studio_rooms (
  room_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  studio_id INT UNSIGNED NOT NULL,
  room_name VARCHAR(80) NOT NULL DEFAULT 'Ruang Utama',
  hourly_rate DECIMAL(10,2) DEFAULT NULL,
  capacity SMALLINT UNSIGNED NOT NULL DEFAULT 5,
  PRIMARY KEY (room_id),
  UNIQUE KEY uq_one_room_per_studio (studio_id),
  CONSTRAINT fk_rooms_studio FOREIGN KEY (studio_id) REFERENCES studios(studio_id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE studio_operating_hours (
  studio_id INT UNSIGNED NOT NULL,
  weekday TINYINT UNSIGNED NOT NULL,
  opening_time TIME DEFAULT NULL,
  closing_time TIME DEFAULT NULL,
  is_open TINYINT(1) NOT NULL DEFAULT 1,
  is_24_hours TINYINT(1) NOT NULL DEFAULT 0,
  is_known TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (studio_id, weekday),
  CONSTRAINT fk_operating_hours_studio FOREIGN KEY (studio_id) REFERENCES studios(studio_id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE bookings (
  booking_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id INT UNSIGNED DEFAULT NULL,
  guest_name VARCHAR(100) DEFAULT NULL,
  guest_phone VARCHAR(20) DEFAULT NULL,
  guest_email VARCHAR(150) DEFAULT NULL,
  studio_id INT UNSIGNED NOT NULL,
  room_id INT UNSIGNED DEFAULT NULL,
  booking_code VARCHAR(24) NOT NULL,
  booking_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  duration_hours DECIMAL(4,2) NOT NULL,
  total_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  booking_status ENUM('PENDING','CONFIRMED','COMPLETED','CANCELLED','REJECTED','NO_SHOW') NOT NULL DEFAULT 'PENDING',
  payment_status ENUM('UNPAID','PAID','REFUNDED') NOT NULL DEFAULT 'UNPAID',
  notes VARCHAR(255) DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (booking_id),
  UNIQUE KEY uq_booking_code (booking_code),
  KEY idx_booking_schedule (studio_id, booking_date, booking_status),
  KEY idx_booking_user (user_id, booking_date),
  KEY idx_booking_room (room_id, booking_date),
  CONSTRAINT fk_bookings_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_bookings_studio FOREIGN KEY (studio_id) REFERENCES studios(studio_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_bookings_room FOREIGN KEY (room_id) REFERENCES studio_rooms(room_id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT chk_booking_time CHECK (end_time > start_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE blocked_slots (
  blocked_slot_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  studio_id INT UNSIGNED NOT NULL,
  blocked_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  reason VARCHAR(255) DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (blocked_slot_id),
  KEY idx_blocked_schedule (studio_id, blocked_date),
  CONSTRAINT fk_blocked_studio FOREIGN KEY (studio_id) REFERENCES studios(studio_id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT chk_blocked_time CHECK (end_time > start_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE VIEW riwayat_booking AS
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

INSERT INTO users (user_id, email, password_hash, full_name, phone_number, role, is_active) VALUES
  (1, 'raka@ngeband.id', '$2b$10$0mg/Ra5rj6f1RHEJ2G33meqUWWPFGkt5.oIYbQfxSyw.HQ2/QhRPa', 'Raka Pratama', '081271001122', 'USER', 1),
  (2, 'arif@bukitintan.studio', '$2b$10$kXGKijgfbOJWdMNZUz0fcuzUytctT328AjfT3nLTVes7rNoioDddS', 'Arif Wijaya', '081271002233', 'STUDIO_ADMIN', 1),
  (3, 'dina@sonicroom.id', '$2b$10$kXGKijgfbOJWdMNZUz0fcuzUytctT328AjfT3nLTVes7rNoioDddS', 'Dina Lestari', '081271003344', 'STUDIO_ADMIN', 1),
  (4, 'admin@ngeband.id', '$2b$10$/gCDLttx65C1rsohaM6YCuzD27dWWtbDi2PpTfhwN3mvmZg8iR7da', 'Hendra Kusuma', '081271009900', 'SUPER_ADMIN', 1),
  (5, 'maya.band@ngeband.id', '$2b$10$0mg/Ra5rj6f1RHEJ2G33meqUWWPFGkt5.oIYbQfxSyw.HQ2/QhRPa', 'Maya Sari', '081367004455', 'USER', 1);

INSERT INTO studios (studio_id, owner_id, studio_name, slug, address, district, latitude, longitude, location, hourly_rate, equipment_summary, description, studio_status, capacity, whatsapp, opening_time, closing_time) VALUES
  (1, 4, 'Desta Gallery Musik', 'desta-gallery-musik', 'Perumahan Bumi Kampak Permai, Cluster Cempaka Blok G No. 1, Tua Tunu, Kec. Gerunggang, Kota Pangkal Pinang 33123', 'Gerunggang', -2.10290000, 106.08053500, ST_GeomFromText('POINT(-2.102900 106.080535)', 4326), 50000.00, NULL, NULL, 'ACTIVE', 0, '085279422769', '00:00:00', '23:59:00'),
  (2, 4, 'Sella Studio Musik', 'sella-studio-musik', 'Jl. Batin Iso / Jl. Dewi Sartika No. 113, Keramat, Kec. Rangkui, Kota Pangkal Pinang 33134', 'Rangkui', -2.13327800, 106.09718220, ST_GeomFromText('POINT(-2.133278 106.0971822)', 4326), 50000.00, NULL, 'Instagram: @sellastudio_pangkalpinang', 'ACTIVE', 0, '081274340513', '08:00:00', '22:00:00'),
  (3, 4, 'Rental Band Seven Studio', 'rental-band-seven-studio', 'Plus Code W448+79V, Selindung Baru, Kec. Gabek, Kota Pangkal Pinang 33172', 'Gabek', -2.09425130, 106.11591710, ST_GeomFromText('POINT(-2.0942513 106.1159171)', 4326), 45000.00, NULL, NULL, 'ACTIVE', 0, '08230692052', '08:00:00', '23:59:00'),
  (4, 4, 'BeMus Studio', 'bemus-studio', 'Plus Code W46C+RVV, Lontong Pancur, Kec. Pangkal Balam, Kota Pangkal Pinang 33172', 'Pangkalbalam', -2.08788010, 106.12216690, ST_GeomFromText('POINT(-2.0878801 106.1221669)', 4326), 45000.00, NULL, 'Jam operasional belum diinformasikan. Silakan hubungi studio untuk memastikan ketersediaan.', 'ACTIVE', 0, NULL, '00:00:00', '23:59:00'),
  (5, 4, 'Funchopat Studio', 'funchopat-studio', 'Jl. Labu I No. 68, Parit Lalang, Kec. Rangkui, Kota Pangkal Pinang 33684', 'Rangkui', -2.14205390, 106.10764900, ST_GeomFromText('POINT(-2.1420539 106.107649)', 4326), 45000.00, NULL, NULL, 'ACTIVE', 0, '082176515122', '09:00:00', '23:59:00');

INSERT INTO studio_rooms (room_id, studio_id, room_name, hourly_rate, capacity) VALUES
  (1, 1, 'Nama ruang belum diinformasikan', NULL, 0),
  (2, 2, 'Nama ruang belum diinformasikan', NULL, 0),
  (3, 3, 'Nama ruang belum diinformasikan', NULL, 0),
  (4, 4, 'Nama ruang belum diinformasikan', NULL, 0),
  (5, 5, 'Nama ruang belum diinformasikan', NULL, 0);

INSERT INTO studio_operating_hours (studio_id, weekday, opening_time, closing_time, is_open, is_24_hours, is_known) VALUES
  (1, 0, NULL, NULL, 1, 1, 1), (1, 1, NULL, NULL, 1, 1, 1), (1, 2, NULL, NULL, 1, 1, 1), (1, 3, NULL, NULL, 1, 1, 1), (1, 4, NULL, NULL, 1, 1, 1), (1, 5, NULL, NULL, 1, 1, 1), (1, 6, NULL, NULL, 1, 1, 1),
  (2, 0, '08:00:00', '22:00:00', 1, 0, 1), (2, 1, '08:00:00', '22:00:00', 1, 0, 1), (2, 2, '08:00:00', '22:00:00', 1, 0, 1), (2, 3, '08:00:00', '22:00:00', 1, 0, 1), (2, 4, '08:00:00', '22:00:00', 1, 0, 1), (2, 5, '08:00:00', '22:00:00', 1, 0, 1), (2, 6, '08:00:00', '22:00:00', 1, 0, 1),
  (3, 0, '08:00:00', '00:00:00', 1, 0, 1), (3, 1, '08:00:00', '00:00:00', 1, 0, 1), (3, 2, '08:00:00', '00:00:00', 1, 0, 1), (3, 3, '08:00:00', '00:00:00', 1, 0, 1), (3, 4, '08:00:00', '00:00:00', 1, 0, 1), (3, 5, '08:00:00', '00:00:00', 1, 0, 1), (3, 6, '08:00:00', '00:00:00', 1, 0, 1),
  (4, 0, NULL, NULL, 0, 0, 0), (4, 1, NULL, NULL, 0, 0, 0), (4, 2, NULL, NULL, 0, 0, 0), (4, 3, NULL, NULL, 0, 0, 0), (4, 4, NULL, NULL, 0, 0, 0), (4, 5, NULL, NULL, 0, 0, 0), (4, 6, NULL, NULL, 0, 0, 0),
  (5, 0, '09:00:00', '00:00:00', 1, 0, 1), (5, 1, '09:00:00', '00:00:00', 1, 0, 1), (5, 2, '09:00:00', '00:00:00', 1, 0, 1), (5, 3, '09:00:00', '00:00:00', 1, 0, 1), (5, 4, '09:00:00', '00:00:00', 1, 0, 1), (5, 5, '09:00:00', '00:00:00', 1, 0, 1), (5, 6, NULL, NULL, 1, 1, 1);

SET FOREIGN_KEY_CHECKS = 1;
