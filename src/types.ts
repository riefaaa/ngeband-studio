export const PANGKALPINANG_DISTRICTS = [
  'Bukit Intan',
  'Gabek',
  'Rangkui',
  'Girimaya',
  'Taman Sari',
  'Pangkalbalam',
  'Gerunggang',
] as const;

export type UserRole = 'USER' | 'STUDIO_ADMIN' | 'SUPER_ADMIN';
export type StudioStatus = 'ACTIVE' | 'MAINTENANCE' | 'INACTIVE' | 'PENDING';
export type BookingStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REJECTED'
  | 'NO_SHOW';
export type PaymentStatus = 'UNPAID' | 'PAID' | 'REFUNDED';

export interface User {
  user_id: number;
  email: string;
  full_name: string;
  phone_number: string;
  role: UserRole;
  is_active?: number;
  created_at?: string;
}

export interface StudioRoom {
  room_id: number;
  studio_id: number;
  room_name: string;
  hourly_rate: number | null;
  effective_rate: number;
  capacity: number;
}

export interface DailyOperatingHours {
  weekday: number;
  opening_time: string | null;
  closing_time: string | null;
  is_open: boolean;
  is_24_hours: boolean;
  is_known: boolean;
}

export type WeeklyOperatingHours = Record<number, DailyOperatingHours>;

export interface BlockedSlot {
  blocked_slot_id: number;
  studio_id: number;
  blocked_date: string;
  start_time: string;
  end_time: string;
  reason: string | null;
  created_at: string;
}

export interface Studio {
  studio_id: number;
  owner_id: number;
  owner_name: string;
  owner_phone: string;
  studio_name: string;
  slug: string;
  address: string;
  district: string;
  hourly_rate: number;
  equipment_summary: string | null;
  description: string | null;
  studio_status: StudioStatus;
  capacity: number;
  whatsapp: string | null;
  opening_time: string;
  closing_time: string;
  weekly_hours: WeeklyOperatingHours;
  latitude: number;
  longitude: number;
  location_wkt: string;
  created_at: string;
  rooms: StudioRoom[];
  blocked_slots?: BlockedSlot[];
}

export interface BookingRecord {
  booking_id: number;
  booking_code: string;
  user_id: number | null;
  full_name: string;
  phone_number: string;
  email: string | null;
  studio_id: number;
  owner_id: number;
  studio_name: string;
  district: string;
  room_id: number | null;
  room_name: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  duration_hours: number;
  total_amount: number;
  booking_status: BookingStatus;
  payment_status: PaymentStatus;
  notes: string | null;
  created_at: string;
}

export interface DashboardMetrics {
  total_studios: number;
  active_upcoming_bookings: number;
  confirmed_revenue: number;
  pending_approvals: number;
  total_bookings: number;
}

export interface AvailabilitySlot {
  booking_id: number;
  start_time: string;
  end_time: string;
  booking_status: BookingStatus;
  start_offset_minutes: number;
  end_offset_minutes: number;
  day_offset: number;
}

export interface AvailabilityBlockedSlot {
  blocked_slot_id: number;
  start_time: string;
  end_time: string;
  reason: string | null;
  start_offset_minutes: number;
  end_offset_minutes: number;
  day_offset: number;
}

export function formatIDR(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function getGoogleMapsUrl(studio: Pick<Studio, 'studio_name' | 'address' | 'latitude' | 'longitude'>): string {
  const query = `${studio.studio_name}, ${studio.address}, ${studio.latitude},${studio.longitude}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function formatShortTime(timeStr: string): string {
  if (!timeStr) return '';
  const [hours, minutes] = timeStr.split(':').map(Number);
  const normalizedHours = hours % 24;
  const nextDay = hours >= 24 ? ' (+1 hari)' : '';
  return `${String(normalizedHours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}${nextDay}`;
}

export function formatWeeklyHours(hours: WeeklyOperatingHours): string {
  const dayLabels = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const entries = dayLabels.map((_, weekday) => hours[weekday]);
  if (entries.every((day) => !day?.is_known)) return 'Jam operasional belum diketahui';
  if (entries.every((day) => day?.is_known && day.is_open && day.is_24_hours)) {
    return 'Buka 24 jam setiap hari';
  }

  const grouped = new Map<string, number[]>();
  entries.forEach((day, weekday) => {
    const label = !day?.is_known
      ? 'Jam belum diketahui'
      : !day.is_open
        ? 'Tutup'
        : day.is_24_hours
          ? '24 jam'
          : `${formatShortTime(day.opening_time ?? '')}–${formatShortTime(day.closing_time ?? '')}`;
    const weekdays = grouped.get(label) ?? [];
    weekdays.push(weekday);
    grouped.set(label, weekdays);
  });

  return [...grouped.entries()]
    .map(([label, weekdays]) => {
      if (weekdays.length === 7) return `${label} setiap hari`;
      const ranges: string[] = [];
      let start = weekdays[0];
      let previous = start;
      for (const weekday of weekdays.slice(1)) {
        if (weekday !== previous + 1) {
          ranges.push(start === previous ? dayLabels[start] : `${dayLabels[start]}–${dayLabels[previous]}`);
          start = weekday;
        }
        previous = weekday;
      }
      ranges.push(start === previous ? dayLabels[start] : `${dayLabels[start]}–${dayLabels[previous]}`);
      return `${ranges.join(', ')} ${label}`;
    })
    .join(' · ');
}

const STUDIO_IMAGES = [
  '/src/assets/images/studio_bukit_intan_1796731406396.jpg',
  '/src/assets/images/studio_gabek_live_1796731408524.jpg',
  '/src/assets/images/studio_rangkui_acoustic_1796731407746.jpg',
  '/src/assets/images/hero_pangkalpinang_band_1796731410003.jpg',
];

export function getStudioImageUrl(studio: { studio_id: number; district: string }): string {
  const districtMap: Record<string, string> = {
    'Bukit Intan': STUDIO_IMAGES[0],
    Gabek: STUDIO_IMAGES[1],
    Rangkui: STUDIO_IMAGES[2],
    Girimaya: STUDIO_IMAGES[3],
    'Taman Sari': STUDIO_IMAGES[0],
    Pangkalbalam: STUDIO_IMAGES[1],
    Gerunggang: STUDIO_IMAGES[2],
  };
  return districtMap[studio.district] ?? STUDIO_IMAGES[studio.studio_id % STUDIO_IMAGES.length];
}

export const HERO_BANNER_IMAGE = '/src/assets/images/hero_pangkalpinang_band_1796731410003.jpg';
