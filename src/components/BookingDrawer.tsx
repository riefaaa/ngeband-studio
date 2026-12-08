import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, ShieldAlert, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  AvailabilityBlockedSlot,
  AvailabilitySlot,
  BookingRecord,
  DailyOperatingHours,
  formatIDR,
  formatShortTime,
  formatWeeklyHours,
  Studio,
  User,
} from '../types';

interface BookingDrawerProps {
  studio: Studio | null;
  currentUser: User | null;
  token: string | null;
  onClose: () => void;
  onRequireAuth: () => void;
  onBookingCreated: (booking: BookingRecord) => void;
}

const ALL_HOURS = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`);

function toMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

function dateWeekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function openIntervalEnd(day: DailyOperatingHours): number {
  if (day.is_24_hours) return 1440;
  const opening = toMinutes(day.opening_time ?? '00:00');
  const closing = toMinutes(day.closing_time ?? '00:00');
  return closing === 0 && opening > 0 ? 1440 : closing;
}

function scheduleAllowsInterval(
  date: string,
  startMinutes: number,
  endMinutes: number,
  weeklyHours: Studio['weekly_hours']
): boolean {
  let cursor = startMinutes;
  while (cursor < endMinutes) {
    const dayOffset = Math.floor(cursor / 1440);
    const dayMinutes = cursor % 1440;
    const day = weeklyHours[(dateWeekday(date) + dayOffset) % 7];
    if (!day?.is_known || !day.is_open) return false;
    const opening = day.is_24_hours ? 0 : toMinutes(day.opening_time ?? '00:00');
    const closing = openIntervalEnd(day);
    if (dayMinutes < opening || dayMinutes >= closing) return false;
    const nextCursor = Math.min(endMinutes, dayOffset * 1440 + closing);
    if (nextCursor <= cursor) return false;
    cursor = nextCursor;
  }
  return true;
}

function optionTime(totalMinutes: number): { value: string; label: string } {
  const hour = Math.floor(totalMinutes / 60) % 24;
  const minute = totalMinutes % 60;
  const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return {
    value: time,
    label: `${time}${totalMinutes >= 1440 ? ' (+1 hari)' : ''}`,
  };
}

export const BookingDrawer: React.FC<BookingDrawerProps> = ({
  studio,
  currentUser,
  token,
  onClose,
  onRequireAuth,
  onBookingCreated,
}) => {
  const today = new Date().toISOString().slice(0, 10);
  const [bookingDate, setBookingDate] = useState(today);
  const [startTime, setStartTime] = useState('14:00');
  const [endTime, setEndTime] = useState('16:00');
  const [notes, setNotes] = useState('');

  // Guest booking fields when not logged in
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');

  const [occupiedSlots, setOccupiedSlots] = useState<AvailabilitySlot[]>([]);
  const [blockedSlots, setBlockedSlots] = useState<AvailabilityBlockedSlot[]>([]);
  const [daySchedule, setDaySchedule] = useState<DailyOperatingHours | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (studio) {
      setBookingDate(today);
      setStartTime('14:00');
      setEndTime('16:00');
      setNotes('');
      setError(null);
    }
  }, [studio, today]);

  useEffect(() => {
    if (!studio || !bookingDate) return;
    let active = true;
    setLoadingSlots(true);
    setDaySchedule(null);
    const params = new URLSearchParams({
      studio_id: String(studio.studio_id),
      booking_date: bookingDate,
    });

    apiRequest<{
      slots: AvailabilitySlot[];
      blocked_slots: AvailabilityBlockedSlot[];
      day_schedule: DailyOperatingHours;
    }>(`/api/bookings/availability?${params.toString()}`)
      .then((res) => {
        if (active) {
          setOccupiedSlots(res.slots);
          setBlockedSlots(res.blocked_slots || []);
          setDaySchedule(res.day_schedule);
        }
      })
      .catch(() => {
        if (active) {
          setOccupiedSlots([]);
          setBlockedSlots([]);
          setDaySchedule(null);
        }
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });

    return () => {
      active = false;
    };
  }, [studio, bookingDate]);

  const singleRoom = studio?.rooms[0] ?? null;
  const effectiveRate = singleRoom ? singleRoom.effective_rate : studio?.hourly_rate ?? 0;

  const currentSchedule =
    daySchedule ?? studio?.weekly_hours[dateWeekday(bookingDate)] ?? null;

  const operatingHoursOptions = useMemo(() => {
    if (!studio || !currentSchedule?.is_known || !currentSchedule.is_open) return [];
    return ALL_HOURS.filter((time) => {
      const start = toMinutes(time);
      return scheduleAllowsInterval(bookingDate, start, start + 60, studio.weekly_hours);
    });
  }, [studio, bookingDate, currentSchedule]);

  const endTimeOptions = useMemo(() => {
    if (!studio || !currentSchedule?.is_known || !currentSchedule.is_open) return [];
    const start = toMinutes(startTime);
    return Array.from({ length: 12 }, (_, index) => {
      const end = start + (index + 1) * 60;
      return scheduleAllowsInterval(bookingDate, start, end, studio.weekly_hours)
        ? { ...optionTime(end), totalMinutes: end }
        : null;
    }).filter((option): option is { value: string; label: string; totalMinutes: number } =>
      option !== null
    );
  }, [studio, bookingDate, currentSchedule, startTime]);

  const durationHours = useMemo(() => {
    const startMins = toMinutes(startTime);
    let endMins = toMinutes(endTime);
    if (endMins <= startMins) endMins += 1440;
    return Number(((endMins - startMins) / 60).toFixed(2));
  }, [startTime, endTime]);

  const totalAmount = Number((durationHours * effectiveRate).toFixed(2));

  const overlappingSlot = useMemo(() => {
    const reqStart = toMinutes(startTime);
    let reqEnd = toMinutes(endTime);
    if (reqEnd <= reqStart) reqEnd += 1440;
    return (
      occupiedSlots.find((slot) => {
        return slot.start_offset_minutes < reqEnd && slot.end_offset_minutes > reqStart;
      }) ?? null
    );
  }, [occupiedSlots, startTime, endTime]);

  const overlappingBlocked = useMemo(() => {
    const reqStart = toMinutes(startTime);
    let reqEnd = toMinutes(endTime);
    if (reqEnd <= reqStart) reqEnd += 1440;
    return (
      blockedSlots.find((b) => {
        return b.start_offset_minutes < reqEnd && b.end_offset_minutes > reqStart;
      }) ?? null
    );
  }, [blockedSlots, startTime, endTime]);

  if (!studio) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (durationHours <= 0) {
      setError('Waktu selesai harus setelah waktu mulai.');
      return;
    }
    if (overlappingBlocked) {
      setError(
        `Studio tidak tersedia pada pukul ${formatShortTime(overlappingBlocked.start_time)}–${formatShortTime(overlappingBlocked.end_time)}.`
      );
      return;
    }
    if (overlappingSlot) {
      setError(
        `Waktu yang dipilih bertabrakan dengan sesi lain (${formatShortTime(overlappingSlot.start_time)}–${formatShortTime(overlappingSlot.end_time)}).`
      );
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ booking: BookingRecord }>('/api/bookings', {
        method: 'POST',
        token,
        body: {
          studio_id: studio.studio_id,
          room_id: singleRoom?.room_id ?? null,
          booking_date: bookingDate,
          start_time: startTime,
          end_time: endTime,
          notes: notes.trim() || null,
          ...(currentUser
            ? {}
            : {
                guest_name: guestName.trim(),
                guest_phone: guestPhone.trim(),
                guest_email: guestEmail.trim() || null,
              }),
        },
      });
      onBookingCreated(res.booking);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tidak dapat membuat pemesanan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/75 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-slate-900 border-l border-slate-800 h-full flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div>
            <span className="text-xs text-cyan-400 font-medium">
              {studio.district} · {formatWeeklyHours(studio.weekly_hours)}
            </span>
            <h2 className="text-base font-semibold text-slate-100">{studio.studio_name}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded-lg transition-colors"
            aria-label="Tutup formulir pemesanan"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Room Summary (1 room per studio) */}
          <div className="px-4 py-3 rounded-lg border border-slate-800 bg-slate-950 flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-slate-100">
                {singleRoom?.room_name ?? 'Ruang Utama'}
              </div>
              <div className="text-xs text-slate-400 font-mono tabular-nums">
                {(singleRoom?.capacity ?? studio.capacity) > 0
                  ? `Kapasitas ${singleRoom?.capacity ?? studio.capacity} orang`
                  : 'Kapasitas belum diinformasikan'}
              </div>
            </div>
            <span className="text-sm font-mono tabular-nums font-semibold text-cyan-300">
              {formatIDR(effectiveRate)}/jam
            </span>
          </div>

          {/* Guest Booking Info when not signed in */}
          {!currentUser && (
            <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-200">
                  Kontak Pemesan
                </span>
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
                >
                  Atau Masuk
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Nama Anda / Nama Band"
                  className="px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
                />
                <input
                  type="tel"
                  required
                  value={guestPhone}
                  onChange={(e) => setGuestPhone(e.target.value)}
                  placeholder="WhatsApp / Telepon (08...)"
                  className="px-3 py-2 text-xs font-mono bg-slate-900 border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>
              <input
                type="email"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                placeholder="Email (opsional)"
                className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>
          )}

          {error && (
            <div className="px-3.5 py-2.5 text-xs text-rose-200 bg-rose-950/60 border border-rose-800/70 rounded-lg">
              {error}
            </div>
          )}

          {/* Date Picker */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Tanggal Pemesanan
            </label>
            <div className="relative">
              <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                required
                min={today}
                value={bookingDate}
                onChange={(e) => setBookingDate(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 text-sm font-mono tabular-nums bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* Occupied & Blocked Slots Monitor */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-300 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                Jadwal tanggal {bookingDate}
              </span>
              {loadingSlots && <span className="text-slate-500">Memeriksa...</span>}
            </div>

            {!currentSchedule?.is_known ? (
              <p className="text-xs text-amber-300">Jam operasional belum diketahui. Silakan hubungi studio.</p>
            ) : !currentSchedule.is_open ? (
              <p className="text-xs text-amber-300">Studio tutup pada tanggal ini.</p>
            ) : occupiedSlots.length === 0 && blockedSlots.length === 0 ? (
              <p className="text-xs text-emerald-400">
                {currentSchedule.is_24_hours
                  ? 'Studio buka 24 jam pada tanggal ini.'
                  : `Jam operasional ${formatShortTime(currentSchedule.opening_time ?? '')}–${formatShortTime(currentSchedule.closing_time ?? '')}.`}
                {' '}Belum ada jadwal terisi.
              </p>
            ) : (
              <div className="space-y-1.5">
                {blockedSlots.map((b) => (
                  <div
                    key={`blk-${b.blocked_slot_id}`}
                    className="flex items-center justify-between text-xs py-1 border-b border-slate-800/70"
                  >
                    <span className="font-mono tabular-nums text-rose-300 flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      {b.day_offset < 0 ? 'Kemarin · ' : b.day_offset > 0 ? 'Besok · ' : ''}
                      {formatShortTime(b.start_time)} – {formatShortTime(b.end_time)}
                    </span>
                    <span className="text-rose-400 font-medium truncate max-w-[180px]">
                      DIBLOKIR{b.reason ? `: ${b.reason}` : ''}
                    </span>
                  </div>
                ))}
                {occupiedSlots.map((slot) => (
                  <div
                    key={slot.booking_id}
                    className="flex items-center justify-between text-xs py-1 border-b border-slate-800/70 last:border-0"
                  >
                    <span className="font-mono tabular-nums text-slate-200">
                      {slot.day_offset && slot.day_offset < 0
                        ? 'Kemarin · '
                        : slot.day_offset && slot.day_offset > 0
                          ? 'Besok · '
                          : ''}
                      {formatShortTime(slot.start_time)} – {formatShortTime(slot.end_time)}
                    </span>
                    <span className="text-amber-400 font-medium">
                      {{ PENDING: 'MENUNGGU', CONFIRMED: 'DIKONFIRMASI', COMPLETED: 'SELESAI', CANCELLED: 'DIBATALKAN', REJECTED: 'DITOLAK', NO_SHOW: 'TIDAK HADIR' }[slot.booking_status] ?? slot.booking_status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Time Window */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Waktu Mulai</label>
              <select
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                {operatingHoursOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Waktu Selesai</label>
              <select
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                {endTimeOptions.map((option) => (
                  <option key={option.totalMinutes} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {(overlappingSlot || overlappingBlocked) && (
            <div className="px-3.5 py-2.5 text-xs text-amber-200 bg-amber-950/50 border border-amber-800/70 rounded-lg">
              {overlappingBlocked
                ? `Studio tidak tersedia pada pukul ${formatShortTime(overlappingBlocked.start_time)}–${formatShortTime(overlappingBlocked.end_time)}.`
                : `Waktu ini bertabrakan dengan pemesanan ${formatShortTime(overlappingSlot!.start_time)}–${formatShortTime(overlappingSlot!.end_time)}.`}
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Catatan Sesi (Opsional)
            </label>
            <textarea
              rows={2}
              maxLength={255}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Perlu mikrofon vokal tambahan atau pedal ganda"
              className="w-full px-3.5 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>

          {/* Calculation Summary */}
          <div className="pt-4 border-t border-slate-800 space-y-2 text-sm">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Tarif per Jam</span>
              <span className="font-mono tabular-nums text-slate-200">
                {formatIDR(effectiveRate)} / jam
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Durasi</span>
              <span className="font-mono tabular-nums text-slate-200">{durationHours} jam</span>
            </div>
            <div className="flex items-center justify-between text-base font-semibold text-slate-100 pt-2 border-t border-slate-800">
              <span>Perkiraan Total</span>
              <span className="font-mono tabular-nums text-cyan-300">{formatIDR(totalAmount)}</span>
            </div>
          </div>

          <button
            type="submit"
            disabled={
              submitting ||
              durationHours <= 0 ||
              !currentSchedule?.is_known ||
              !currentSchedule.is_open ||
              Boolean(overlappingSlot) ||
              Boolean(overlappingBlocked)
            }
            className="w-full py-2.5 px-4 text-sm font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 rounded-lg transition-colors cursor-pointer"
          >
            {submitting
              ? 'Mengirim Permintaan...'
              : currentUser
                ? 'Kirim Permintaan Pemesanan'
                : 'Kirim Pemesanan Tamu'}
          </button>
        </form>
      </div>
    </div>
  );
};
