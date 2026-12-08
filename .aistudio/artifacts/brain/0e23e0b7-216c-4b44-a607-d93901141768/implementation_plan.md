# Ngeband — Pangkalpinang Music Studio Booking & Monitoring System

A centralized music studio discovery, slot booking, and real-time administration platform for musicians and studio owners across Pangkalpinang City.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> Because our previous clarification step hit a submission error, this plan applies the recommended defaults below. Review these choices and click **Proceed** to start building, or reply with any adjustments.

- **Database Strategy (Recommended Default)**: Implement a full `mysql2` database layer and `ngeband_pangkalpinang` SQL schema supporting `POINT SRID 4326` spatial coordinates, paired with an automatic embedded SQLite preview store when external MySQL credentials are absent so every feature runs live immediately in preview. *(Alternative: switch to hosted Cloud SQL PostgreSQL with Google Sign-In if you prefer a managed cloud database over MySQL.)*
- **Authentication Flow (Recommended Default)**: Email or phone number + password login and registration backed by `bcryptjs` password hashing and signed JWT bearer tokens for `USER`, `STUDIO_ADMIN`, and `SUPER_ADMIN` roles.
- **Visual Theme (Recommended Default)**: Deep Slate studio console (`#0F172A` / `#1E293B`) with Electric Cyan (`#06B6D4`) primary actions and semantic Amber/Emerald/Crimson status indicators.
- **Location Experience (Recommended Default)**: Interactive 7-district Pangkalpinang studio locator map (`Bukit Intan`, `Gabek`, `Rangkui`, `Girimaya`, `Taman Sari`, `Pangkalbalam`, `Gerunggang`) with a visual latitude/longitude coordinate picker for studio admins.

---

## 1. Overview & Core Concept

- **What It Does**: Centralizes music studio listings across Pangkalpinang so musicians (`USER`) can search studios by district, equipment, and hourly rate, check live room availability, and book practice or recording sessions—while studio administrators (`STUDIO_ADMIN`) manage only their own studios, rooms, and incoming bookings in real time, and `SUPER_ADMIN` oversees platform-wide operations.
- **Target Audience / Persona**:
  - **Musicians & Bands (`USER`)**: Local Pangkalpinang bands and solo artists seeking transparent pricing, gear details, and instant slot reservation without scattered chats.
  - **Studio Administrators (`STUDIO_ADMIN`)**: Owners/operators managing room rates, maintenance status, GPS coordinates, payment verification, and session approvals.
  - **Platform Oversight (`SUPER_ADMIN`)**: Optional city-wide administrator reviewing all studios, users, and booking volume.
- **Key Value**: Eliminates double-bookings with server-side time-window conflict checks, automates duration and IDR total calculation, and separates customer discovery from owner-scoped operational monitoring.

---

## 2. User Experience & Visual Design

### Key User Flows
1. **Authentication & Role Entry**:
   - Unified Sign In / Register screen supporting login via `email` or `phone_number` + `password`, plus role selection (`USER` or `STUDIO_ADMIN`) during registration and quick-fill demo accounts for testing each role.
2. **Studio Discovery & District Filtering (`USER` & Public Browse)**:
   - Interactive search bar (studio name, equipment summary), Pangkalpinang 7-district selector (`Bukit Intan`, `Gabek`, `Rangkui`, `Girimaya`, `Taman Sari`, `Pangkalbalam`, `Gerunggang`), studio status filter (`ACTIVE`, `MAINTENANCE`, `INACTIVE`), and interactive district coordinate map showing studio pins.
   - Selecting a studio opens its room catalog (showing room-level hourly rate overrides or studio default rates, capacity, gear summary, and exact coordinates).
3. **Overlap-Safe Booking Drawer (`USER`)**:
   - Choose a room, pick `booking_date`, `start_time`, and `end_time`, and optionally add session notes.
   - Live availability slot timeline shows already-reserved windows for that room & date; server validates no overlapping active/pending slots exist, computes `duration_hours` and `total_amount`, and creates a `PENDING` / `UNPAID` booking.
   - Musicians view and cancel their own upcoming bookings in the Booking History (`riwayat_booking`) table.
4. **Studio Admin Monitoring & Studio Editor (`STUDIO_ADMIN` / `SUPER_ADMIN`)**:
   - Four top summary metric cards: **Total Studios**, **Active / Upcoming Bookings**, **Confirmed Revenue (IDR)**, and **Pending Approvals**.
   - **Booking Monitor & `riwayat_booking` Table**: Filter by owned `studio_id`, `booking_date`, `booking_status` (`PENDING`, `CONFIRMED`, `COMPLETED`, `CANCELLED`), and `payment_status` (`UNPAID`, `PAID`, `REFUNDED`). One-click actions allow studio admins to confirm, mark paid, complete, or cancel bookings belonging strictly to their owned studio(s).
   - **Studio & Room Manager**: Create or edit owned studio metadata, district, status, gear summary, `POINT SRID 4326` lat/lng via interactive map click or numeric inputs, and add/update `studio_rooms` with optional `hourly_rate` overrides.

### Visual Identity & Theme
- **Aesthetic Direction**: Modern coastal studio console—crisp, functional, and grounded in Pangkalpinang's local music scene without noisy cyberpunk clichés or decorative clutter.
- **Color Palette & Mood (60-30-10 Discipline)**:
  - *60% Dominant Neutral Canvas*: Deep Slate (`#0F172A`) workspace background.
  - *30% Structural Surfaces*: Cool Slate (`#1E293B`) cards and table panels separated by subtle `1px` borders (`#334155`), single-elevation depth with no nested cards-within-cards.
  - *10% Accent Budget*: Electric Cyan (`#06B6D4`) reserved strictly for primary CTAs, active navigation indicators, and focused inputs.
  - *Semantic Status Colors (Always Paired with Text Labels)*: Emerald (`#16A34A`) for `ACTIVE` / `CONFIRMED` / `PAID`, Amber (`#D97706`) for `PENDING` / `MAINTENANCE`, Crimson (`#DC2626`) for `CANCELLED` / `INACTIVE` / `UNPAID` warnings.
- **Typography & Hierarchy**:
  - *Display & Headings*: `Plus Jakarta Sans` (`600`/`700`, `text-wrap: balance`).
  - *Body & Controls*: `DM Sans` (`14px`–`15px` readable prose, single-line `whitespace-nowrap` controls).
  - *Rates, Timestamps, Coordinates & Metrics*: `JetBrains Mono` with `tabular-nums` for vertical alignment across tables and KPI cards.
- **Component Styling & Layout**:
  - `240px` left workspace sidebar + `1-row` top header with contextual breadcrumbs and primary action + `1440px`-ready main viewport.
  - Zero static pill enclosures: studio metadata (district, room count, rate) renders as clean unboxed text separated by `·`.
  - Complete populated, loading skeleton, empty-state CTA, and inline error banner states across all tables and grids.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Dual-Mode MySQL + Embedded SQLite Preview Engine**
  - *Chosen Approach*: Ship the complete `ngeband_pangkalpinang` MySQL `schema.sql`, `mysql2/promise` connection pool, and `ST_GeomFromText('POINT(lng lat)', 4326)` / `ST_AsText(location)` query wrappers, while automatically activating an identical embedded SQLite store in environments where no external MySQL daemon is configured.
  - *Why*: Guarantees the app is 100% functional out-of-the-box during preview and testing while remaining strictly faithful to the requested MySQL `mysql2` schema and spatial SQL architecture when deployed with MySQL credentials.
  - *Alternatives Considered*: Requiring external MySQL exclusively (would fail to boot in an isolated sandbox without a running MySQL server).
- **Decision 2: Server-Authoritative Overlap & Pricing Engine**
  - *Chosen Approach*: Validate `start_time < end_time`, check room/date interval collisions (`existing_start < new_end AND existing_end > new_start` for non-cancelled bookings), and compute `duration_hours` and `total_amount` on the server using the room's override rate or studio base rate.
  - *Why*: Prevents race-condition double-bookings and client-side price tampering.
- **Decision 3: In-Memory Session Token + Role/Ownership Enforcement**
  - *Chosen Approach*: Express middleware (`verifyToken`, `requireRole`) validates signed JWTs on every protected endpoint, scoping `STUDIO_ADMIN` queries and mutations to `studios.owner_id = req.user.user_id`.
  - *Why*: Protects studio revenue and customer phone numbers from cross-studio access while keeping `SUPER_ADMIN` oversight cleanly separated.

---

## 4. Technical Architecture & Data Strategy

### Architecture & Component Diagram
```text
┌──────────────────────────────────────────────────────────────────────────┐
│                       React SPA Workspace (Vite + Tailwind)              │
│  ┌──────────────┐  ┌────────────────────────┐  ┌──────────────────────┐  │
│  │ Sidebar Nav  │  │ Top Bar & Breadcrumbs  │  │ Auth Modal / Gate    │  │
│  └──────┬───────┘  └───────────┬────────────┘  └──────────┬───────────┘  │
│         │                      │                          │              │
│         ▼                      ▼                          ▼              │
│  ┌────────────────────────────────────────────────────────────────────┐  │
│  │ Role-Aware Views                                                   │  │
│  │  • Studio Directory + Pangkalpinang 7-District Map & Filter Bar    │  │
│  │  • Booking Drawer (Room Select, Time Slot Check, Auto IDR Calc)    │  │
│  │  • Dashboard KPI Strip (4 Metrics) + riwayat_booking History Table │  │
│  │  • Studio Admin Console (Studio/Room CRUD, SRID 4326 Pin Picker)   │  │
│  └─────────────────────────────────┬──────────────────────────────────┘  │
└────────────────────────────────────┼─────────────────────────────────────┘
                                     │ HTTPS REST + Bearer JWT
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                     Express.js REST API (server.ts)                      │
│  ┌──────────────────────┐   ┌─────────────────────────────────────────┐  │
│  │ Auth Middleware      │   │ Route Modules                           │  │
│  │ • verifyToken (JWT)  ├──►│ • /api/auth      (register, login, me)  │  │
│  │ • requireRole        │   │ • /api/studios   (catalog, spatial,     │  │
│  │ • owner_id checks    │   │                   rooms, CRUD)          │  │
│  └──────────────────────┘   │ • /api/bookings  (availability, create, │  │
│                             │                   status/payment, list) │  │
│                             │ • /api/dashboard (KPI metrics, history) │  │
│                             └────────────────────┬────────────────────┘  │
└──────────────────────────────────────────────────┼───────────────────────┘
                                                   │ Parameterized Queries
                                                   ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                   Database Abstraction & Query Wrappers                  │
│  ┌──────────────────────────────────┐  ┌──────────────────────────────┐  │
│  │ MySQL Pool (mysql2/promise)      │  │ Embedded SQLite Fallback     │  │
│  │ • ST_GeomFromText(..., 4326)     │  │ (Active when MYSQL_HOST      │  │
│  │ • ST_AsText(location)            │  │  is not configured)          │  │
│  └──────────────────────────────────┘  └──────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────┘
```

### Data Model & Relationships (`ngeband_pangkalpinang`)
- **`users`**: `user_id` (PK), `email` (unique), `password_hash`, `full_name`, `phone_number` (unique), `role` (`USER` | `STUDIO_ADMIN` | `SUPER_ADMIN`), `created_at`.
- **`studios`**: `studio_id` (PK), `owner_id` (FK -> `users.user_id`), `studio_name` (unique), `address`, `district`, `hourly_rate`, `equipment_summary`, `studio_status` (`ACTIVE` | `MAINTENANCE` | `INACTIVE`), `location` (`POINT SRID 4326` stored as lat/lng), `created_at`.
- **`studio_rooms`**: `room_id` (PK), `studio_id` (FK -> `studios.studio_id`), `room_name`, `hourly_rate` (nullable override), `capacity`.
- **`bookings`**: `booking_id` (PK), `user_id` (FK -> `users.user_id`), `studio_id` (FK -> `studios.studio_id`), `room_id` (FK -> `studio_rooms.room_id`), `booking_date`, `start_time`, `end_time`, `duration_hours`, `total_amount`, `booking_status` (`PENDING` | `CONFIRMED` | `COMPLETED` | `CANCELLED`), `payment_status` (`UNPAID` | `PAID` | `REFUNDED`), `notes`, `created_at`.

### Interactive Component & State Mapping
- **Auth State & Session Context**: Holds current user profile (`user_id`, `role`, `full_name`) and JWT bearer token; updates navigation tabs and action permissions immediately upon login/logout.
- **Studio Discovery & Filter Controller**: Live search string, selected Pangkalpinang `district`, and `studio_status` filter re-query `/api/studios` and synchronize map pins with the studio card grid.
- **Booking Drawer State**: Selecting a studio/room and date fetches reserved time slots from `/api/bookings/availability`; changing `start_time` / `end_time` recalculates duration and estimated IDR amount in real time and disables conflicting submissions with inline validation feedback.
- **Admin Monitoring & Mutation Handlers**: Status/payment dropdowns and quick-action buttons on `riwayat_booking` rows trigger `PATCH /api/bookings/:id/status`, refreshing both the table and the 4 KPI summary cards seamlessly.

### Security & Integrity Safeguards
- All SQL operations use parameterized placeholders to prevent injection; spatial coordinates are validated as bounded latitude/longitude numbers before constructing `POINT(lng lat)`.
- Passwords are hashed with `bcryptjs` and JWTs are signed using `process.env.JWT_SECRET` (with a runtime random fallback in dev).
- Every studio edit, room mutation, and booking status/payment transition enforces server-side `req.user` verification and `owner_id` ownership checks.
