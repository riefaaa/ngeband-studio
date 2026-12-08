import { DbQueryExecutor } from '../../config/db.ts';

export interface DailyOperatingHours {
  weekday: number;
  opening_time: string | null;
  closing_time: string | null;
  is_open: boolean;
  is_24_hours: boolean;
  is_known: boolean;
}

export type WeeklyOperatingHours = Record<number, DailyOperatingHours>;

interface ScheduleRow {
  studio_id: number;
  weekday: number;
  opening_time: string | null;
  closing_time: string | null;
  is_open: number | boolean;
  is_24_hours: number | boolean;
  is_known: number | boolean;
}

interface StudioHoursFallback {
  studio_id: number;
  opening_time: string;
  closing_time: string;
}

function isSet(value: number | boolean): boolean {
  return value === true || Number(value) === 1;
}

export async function loadWeeklyOperatingHours(
  db: DbQueryExecutor,
  studios: StudioHoursFallback[]
): Promise<Map<number, WeeklyOperatingHours>> {
  if (studios.length === 0) return new Map();

  const rows = await db.query<ScheduleRow>(
    `SELECT studio_id, weekday, opening_time, closing_time, is_open, is_24_hours, is_known
     FROM studio_operating_hours
     WHERE studio_id IN (${studios.map(() => '?').join(', ')})
     ORDER BY studio_id, weekday`,
    studios.map((studio) => studio.studio_id)
  );
  const rowsByStudio = new Map<number, ScheduleRow[]>();
  for (const row of rows) {
    const list = rowsByStudio.get(Number(row.studio_id)) ?? [];
    list.push(row);
    rowsByStudio.set(Number(row.studio_id), list);
  }

  const result = new Map<number, WeeklyOperatingHours>();
  for (const studio of studios) {
    const scheduleRows = rowsByStudio.get(studio.studio_id);
    const weekly: WeeklyOperatingHours = {};
    for (let weekday = 0; weekday < 7; weekday += 1) {
      const row = scheduleRows?.find((item) => Number(item.weekday) === weekday);
      weekly[weekday] = row
        ? {
            weekday,
            opening_time: row.opening_time,
            closing_time: row.closing_time,
            is_open: isSet(row.is_open),
            is_24_hours: isSet(row.is_24_hours),
            is_known: isSet(row.is_known),
          }
        : {
            weekday,
            opening_time: studio.opening_time,
            closing_time: studio.closing_time,
            is_open: true,
            is_24_hours: false,
            is_known: true,
          };
    }
    result.set(studio.studio_id, weekly);
  }
  return result;
}

export function weekdayForDate(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function dateOffset(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  const fromTime = new Date(`${from}T00:00:00Z`).getTime();
  const toTime = new Date(`${to}T00:00:00Z`).getTime();
  return Math.round((toTime - fromTime) / 86_400_000);
}

export function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

export function isIntervalWithinOperatingHours(
  date: string,
  startMinutes: number,
  endMinutes: number,
  weeklyHours: WeeklyOperatingHours
): boolean {
  if (endMinutes <= startMinutes) return false;

  let cursor = startMinutes;
  while (cursor < endMinutes) {
    const dayOffset = Math.floor(cursor / 1440);
    const dayMinutes = cursor % 1440;
    const weekday = (weekdayForDate(date) + dayOffset) % 7;
    const day = weeklyHours[weekday];

    if (!day?.is_known || !day.is_open) return false;

    const opening = day.is_24_hours ? 0 : timeToMinutes(day.opening_time ?? '00:00');
    let closing = day.is_24_hours ? 1440 : timeToMinutes(day.closing_time ?? '00:00');
    if (!day.is_24_hours && closing === 0 && opening > 0) closing = 1440;

    if (dayMinutes < opening || dayMinutes >= closing) return false;

    const endOfOpenPeriod = dayOffset * 1440 + closing;
    const nextCursor = Math.min(endMinutes, endOfOpenPeriod);
    if (nextCursor <= cursor) return false;
    cursor = nextCursor;
  }
  return true;
}
