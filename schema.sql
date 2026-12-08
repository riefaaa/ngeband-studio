-- Ngeband database for Laragon / MySQL 8+
-- Database name: ngeband_db
-- One room per studio is enforced by UNIQUE(studio_id).
-- bookings.user_id is nullable to support guest bookings.

CREATE DATABASE IF NOT EXISTS ngeband_db
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE ngeband_db;

SET FOREIGN_KEY_CHECKS = 0;
DROP VIEW IF EXISTS riwayat_booking;
DROP TABLE IF EXISTS booking_equipment;
DROP TABLE IF EXISTS blocked_slots;
DROP TABLE IF EXISTS studio_photos;
DROP TABLE IF EXISTS bookings;
DROP TABLE IF EXISTS studio_rooms;
DROP TABLE IF EXISTS studios;
DROP TABLE IF EXISTS users;
SET FOREIGN_KEY_CHECKS = 1;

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
