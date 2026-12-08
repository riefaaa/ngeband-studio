import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  BookingRecord,
  BookingStatus,
  formatIDR,
  formatShortTime,
  PaymentStatus,
  Studio,
  UserRole,
} from '../types';

interface BookingHistoryTableProps {
  bookings: BookingRecord[];
  studios: Studio[];
  loading: boolean;
  role: UserRole;
  token: string;
  search: string;
  onSearchChange: (val: string) => void;
  studioFilter: string;
  onStudioFilterChange: (val: string) => void;
  dateFilter: string;
  onDateFilterChange: (val: string) => void;
  bookingStatusFilter: string;
  onBookingStatusFilterChange: (val: string) => void;
  paymentStatusFilter: string;
  onPaymentStatusFilterChange: (val: string) => void;
  onUpdated: () => void;
}

const BOOKING_STATUS_STYLE: Record<BookingStatus, string> = {
  PENDING: 'text-amber-400',
  CONFIRMED: 'text-cyan-400',
  COMPLETED: 'text-emerald-400',
  CANCELLED: 'text-rose-400',
  REJECTED: 'text-rose-500',
  NO_SHOW: 'text-slate-400',
};

const PAYMENT_STATUS_STYLE: Record<PaymentStatus, string> = {
  UNPAID: 'text-amber-400',
  PAID: 'text-emerald-400',
  REFUNDED: 'text-slate-400',
};

const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  PENDING: 'MENUNGGU',
  CONFIRMED: 'DIKONFIRMASI',
  COMPLETED: 'SELESAI',
  CANCELLED: 'DIBATALKAN',
  REJECTED: 'DITOLAK',
  NO_SHOW: 'TIDAK HADIR',
};

const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  UNPAID: 'BELUM DIBAYAR',
  PAID: 'LUNAS',
  REFUNDED: 'DIKEMBALIKAN',
};

export const BookingHistoryTable: React.FC<BookingHistoryTableProps> = ({
  bookings,
  studios,
  loading,
  role,
  token,
  search,
  onSearchChange,
  studioFilter,
  onStudioFilterChange,
  dateFilter,
  onDateFilterChange,
  bookingStatusFilter,
  onBookingStatusFilterChange,
  paymentStatusFilter,
  onPaymentStatusFilterChange,
  onUpdated,
}) => {
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const canManage = role === 'STUDIO_ADMIN' || role === 'SUPER_ADMIN';

  const handleUpdate = async (
    bookingId: number,
    payload: { booking_status?: BookingStatus; payment_status?: PaymentStatus }
  ) => {
    setActionError(null);
    setUpdatingId(bookingId);
    try {
      await apiRequest(`/api/bookings/${bookingId}/status`, {
        method: 'PATCH',
        token,
        body: payload,
      });
      onUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Tidak dapat memperbarui pemesanan.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
      <div className="p-5 border-b border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              {canManage ? 'Pemantauan & Riwayat Pemesanan' : 'Riwayat Pemesanan Saya'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {canManage
                ? 'Pantau pemesanan anggota dan tamu, verifikasi pembayaran, serta perbarui status sesi.'
                : 'Lihat jadwal latihan, kode pemesanan, status pembayaran, atau batalkan permintaan mendatang.'}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {bookings.length} pemesanan
          </span>
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Kode, musisi, telepon..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <select
            value={studioFilter}
            onChange={(e) => onStudioFilterChange(e.target.value)}
            aria-label="Filter berdasarkan studio"
            className="px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
          >
            <option value="">Semua Studio</option>
            {studios.map((s) => (
              <option key={s.studio_id} value={String(s.studio_id)}>
                {s.studio_name}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dateFilter}
            onChange={(e) => onDateFilterChange(e.target.value)}
            aria-label="Filter berdasarkan tanggal pemesanan"
            className="px-3 py-2 text-xs font-mono tabular-nums bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
          />

          <select
            value={bookingStatusFilter}
            onChange={(e) => onBookingStatusFilterChange(e.target.value)}
            aria-label="Filter berdasarkan status pemesanan"
            className="px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
          >
            <option value="ALL">Semua Status Pemesanan</option>
            {Object.entries(BOOKING_STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>

          <select
            value={paymentStatusFilter}
            onChange={(e) => onPaymentStatusFilterChange(e.target.value)}
            aria-label="Filter berdasarkan status pembayaran"
            className="px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
          >
            <option value="ALL">Semua Status Pembayaran</option>
            {Object.entries(PAYMENT_STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </div>

        {actionError && (
          <div className="px-3.5 py-2 text-xs text-rose-200 bg-rose-950/60 border border-rose-800/70 rounded-lg">
            {actionError}
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400 bg-slate-950/50">
              <th className="py-3 px-4">Kode</th>
              <th className="py-3 px-4">Studio & Ruangan</th>
              <th className="py-3 px-4">Pelanggan / Kontak</th>
              <th className="py-3 px-4">Jadwal</th>
              <th className="py-3 px-4 text-right">Total</th>
              <th className="py-3 px-4">Pemesanan</th>
              <th className="py-3 px-4">Pembayaran</th>
              <th className="py-3 px-4 text-right">Tindakan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 text-xs">
            {loading ? (
              [1, 2, 3, 4].map((row) => (
                <tr key={row} className="animate-pulse">
                  <td colSpan={8} className="py-3.5 px-4">
                    <div className="h-4 bg-slate-800 rounded w-full" />
                  </td>
                </tr>
              ))
            ) : bookings.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 px-4 text-center text-slate-400">
                  Tidak ada pemesanan yang sesuai dengan filter.
                </td>
              </tr>
            ) : (
              bookings.map((b) => {
                const isBusy = updatingId === b.booking_id;
                const isGuest = b.user_id === null;
                return (
                  <tr key={b.booking_id} className="hover:bg-slate-800/35 transition-colors">
                    <td className="py-3 px-4 font-mono tabular-nums text-cyan-300">
                      {b.booking_code}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-100">{b.studio_name}</div>
                      <div className="text-slate-400">
                        {b.room_name} · {b.district}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-200">
                        {b.full_name}
                        {isGuest ? ' · Tamu' : ''}
                      </div>
                      <div className="font-mono tabular-nums text-slate-400">{b.phone_number}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-mono tabular-nums text-slate-200">{b.booking_date}</div>
                      <div className="font-mono tabular-nums text-slate-400">
                        {formatShortTime(b.start_time)}–{formatShortTime(b.end_time)} ({b.duration_hours}h)
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-100">
                      {formatIDR(b.total_amount)}
                    </td>
                    <td className="py-3 px-4">
                      {canManage ? (
                        <select
                          disabled={isBusy}
                          value={b.booking_status}
                          onChange={(e) =>
                            handleUpdate(b.booking_id, {
                              booking_status: e.target.value as BookingStatus,
                            })
                          }
                          className={`bg-slate-950 border border-slate-800 rounded px-2 py-1 text-xs font-medium focus:outline-none focus:border-cyan-500 ${BOOKING_STATUS_STYLE[b.booking_status]}`}
                        >
                          {Object.entries(BOOKING_STATUS_LABEL).map(([value, label]) => (
                            <option key={value} value={value}>{label}</option>
                          ))}
                        </select>
                      ) : (
                        <span className={`font-semibold ${BOOKING_STATUS_STYLE[b.booking_status]}`}>
                          {BOOKING_STATUS_LABEL[b.booking_status]}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {canManage ? (
                        <select
                          disabled={isBusy}
                          value={b.payment_status}
                          onChange={(e) =>
                            handleUpdate(b.booking_id, {
                              payment_status: e.target.value as PaymentStatus,
                            })
                          }
                          className={`bg-slate-950 border border-slate-800 rounded px-2 py-1 text-xs font-medium focus:outline-none focus:border-cyan-500 ${PAYMENT_STATUS_STYLE[b.payment_status]}`}
                        >
                          {Object.entries(PAYMENT_STATUS_LABEL).map(([value, label]) => (
                            <option key={value} value={value}>{label}</option>
                          ))}
                        </select>
                      ) : (
                        <span className={`font-semibold ${PAYMENT_STATUS_STYLE[b.payment_status]}`}>
                          {PAYMENT_STATUS_LABEL[b.payment_status]}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {canManage ? (
                        <div className="inline-flex items-center gap-1.5">
                          {b.booking_status === 'PENDING' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handleUpdate(b.booking_id, { booking_status: 'CONFIRMED' })
                              }
                              className="px-2.5 py-1 text-xs font-medium bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded transition-colors whitespace-nowrap cursor-pointer"
                            >
                              Konfirmasi
                            </button>
                          )}
                          {b.payment_status === 'UNPAID' &&
                            b.booking_status !== 'CANCELLED' &&
                            b.booking_status !== 'REJECTED' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleUpdate(b.booking_id, { payment_status: 'PAID' })}
                                className="px-2.5 py-1 text-xs font-medium bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-700/60 rounded transition-colors whitespace-nowrap cursor-pointer"
                              >
                                Tandai Lunas
                              </button>
                            )}
                          {b.booking_status === 'CONFIRMED' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handleUpdate(b.booking_id, { booking_status: 'COMPLETED' })
                              }
                              className="px-2.5 py-1 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded transition-colors whitespace-nowrap cursor-pointer"
                            >
                              Selesaikan
                            </button>
                          )}
                        </div>
                      ) : (
                        (b.booking_status === 'PENDING' || b.booking_status === 'CONFIRMED') && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleUpdate(b.booking_id, { booking_status: 'CANCELLED' })
                            }
                            className="px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-rose-950/60 border border-rose-800/60 rounded transition-colors whitespace-nowrap cursor-pointer"
                          >
                            Batalkan
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
