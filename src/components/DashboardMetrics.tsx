import React from 'react';
import { DashboardMetrics as MetricsType, formatIDR, UserRole } from '../types';

interface DashboardMetricsProps {
  metrics: MetricsType | null;
  loading: boolean;
  role: UserRole;
}

export const DashboardMetrics: React.FC<DashboardMetricsProps> = ({ metrics, loading, role }) => {
  const cards = [
    {
      label: role === 'STUDIO_ADMIN' ? 'Studio yang Saya Kelola' : role === 'SUPER_ADMIN' ? 'Total Studio' : 'Studio Aktif Pangkalpinang',
      value: metrics ? String(metrics.total_studios) : '0',
      subtext: role === 'STUDIO_ADMIN' ? 'Lokasi studio milik Anda' : 'Siap menerima pemesanan',
    },
    {
      label: 'Pemesanan Aktif / Mendatang',
      value: metrics ? String(metrics.active_upcoming_bookings) : '0',
      subtext: 'Sesi menunggu & dikonfirmasi',
    },
    {
      label: role === 'USER' ? 'Total Sesi Lunas' : 'Pendapatan Terkonfirmasi',
      value: metrics ? formatIDR(metrics.confirmed_revenue) : formatIDR(0),
      subtext: 'Pemesanan lunas terverifikasi',
    },
    {
      label: 'Menunggu Persetujuan',
      value: metrics ? String(metrics.pending_approvals) : '0',
      subtext: 'Menunggu konfirmasi studio',
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {cards.map((card) => (
        <div
          key={card.label}
          className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-2"
        >
          <span className="text-xs font-medium text-slate-400">{card.label}</span>
          {loading ? (
            <div className="h-8 w-28 bg-slate-800 rounded animate-pulse" />
          ) : (
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-100">
              {card.value}
            </span>
          )}
          <span className="text-xs text-slate-500">{card.subtext}</span>
        </div>
      ))}
    </div>
  );
};
