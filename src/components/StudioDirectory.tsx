import React, { useState } from 'react';
import { CalendarPlus, ExternalLink, MapPin, Music2, Search } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  BookingRecord,
  formatIDR,
  getGoogleMapsUrl,
  formatShortTime,
  formatWeeklyHours,
  getStudioImageUrl,
  HERO_BANNER_IMAGE,
  PANGKALPINANG_DISTRICTS,
  Studio,
  StudioStatus,
} from '../types';
import { PangkalpinangMap } from './PangkalpinangMap';

interface StudioDirectoryProps {
  studios: Studio[];
  loading: boolean;
  search: string;
  onSearchChange: (val: string) => void;
  district: string;
  onDistrictChange: (val: string) => void;
  statusFilter: string;
  onStatusFilterChange: (val: string) => void;
  onBookStudio: (studio: Studio) => void;
}

const STATUS_TEXT_CLASS: Record<StudioStatus, string> = {
  ACTIVE: 'text-emerald-400',
  MAINTENANCE: 'text-amber-400',
  INACTIVE: 'text-rose-400',
  PENDING: 'text-cyan-400',
};

const STATUS_LABEL: Record<StudioStatus, string> = {
  ACTIVE: 'AKTIF',
  MAINTENANCE: 'PEMELIHARAAN',
  INACTIVE: 'NONAKTIF',
  PENDING: 'MENUNGGU PERSETUJUAN',
};

export const StudioDirectory: React.FC<StudioDirectoryProps> = ({
  studios,
  loading,
  search,
  onSearchChange,
  district,
  onDistrictChange,
  statusFilter,
  onStatusFilterChange,
  onBookStudio,
}) => {
  const [selectedMapStudioId, setSelectedMapStudioId] = useState<number | null>(null);
  const [showMap, setShowMap] = useState(true);
  const [showLookup, setShowLookup] = useState(false);
  const [lookupCode, setLookupCode] = useState('');
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupResult, setLookupResult] = useState<BookingRecord | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);

  const [brokenImages, setBrokenImages] = useState<Record<number, boolean>>({});
  const [heroBroken, setHeroBroken] = useState(false);

  const selectedStudio = studios.find((s) => s.studio_id === selectedMapStudioId) ?? null;

  const canBookStudio = (studio: Studio) =>
    studio.studio_status === 'ACTIVE' &&
    Object.values(studio.weekly_hours).some((day) => day.is_known && day.is_open);

  const getWhatsAppUrl = (phone: string) => {
    const digits = phone.replace(/\D/g, '');
    const international = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
    return `https://wa.me/${international}`;
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError(null);
    setLookupResult(null);
    setLookupLoading(true);
    try {
      const params = new URLSearchParams({
        booking_code: lookupCode.trim(),
        phone: lookupPhone.trim(),
      });
      const res = await apiRequest<{ booking: BookingRecord }>(
        `/api/bookings/lookup?${params.toString()}`
      );
      setLookupResult(res.booking);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Pemesanan tidak ditemukan.');
    } finally {
      setLookupLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Editorial Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="lg:col-span-7 p-6 lg:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <p className="text-xs font-medium text-cyan-400">
              Direktori Musik Pangkalpinang · 7 Kecamatan
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-100 leading-tight [text-wrap:balance]">
              Temukan dan pesan studio latihan musik di Pangkalpinang dengan pengecekan jadwal langsung.
            </h1>
            <p className="text-sm text-slate-400 max-w-2xl leading-relaxed">
              Lihat tarif, jam operasional, dan peralatan studio di Pangkalpinang. Pesan sebagai musisi terdaftar atau buat pemesanan tamu.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowMap((v) => !v)}
              className="px-4 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {showMap ? 'Sembunyikan Peta Kecamatan' : 'Tampilkan Peta Kecamatan'}
            </button>
            <button
              type="button"
              onClick={() => setShowLookup((v) => !v)}
              className="px-4 py-2 text-xs font-medium bg-slate-950 hover:bg-slate-800 text-cyan-300 border border-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {showLookup ? 'Sembunyikan Pelacakan' : 'Lacak Pemesanan Tamu'}
            </button>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {studios.filter((s) => s.studio_status === 'ACTIVE').length} studio aktif
            </span>
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[220px] bg-slate-950">
          {!heroBroken ? (
            <img
              src={HERO_BANNER_IMAGE}
              alt="Grup musik berlatih di studio musik Pangkalpinang"
              referrerPolicy="no-referrer"
              onError={() => setHeroBroken(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-900 to-slate-950 p-6 text-center">
              <Music2 className="w-8 h-8 text-cyan-400 mb-2" />
              <span className="text-sm font-medium text-slate-200">Ngeband Pangkalpinang</span>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent pointer-events-none" />
        </div>
      </section>

      {/* Guest Booking Code Lookup */}
      {showLookup && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Lacak Pemesanan dengan Kode</h2>
              <p className="text-xs text-slate-400">
                Masukkan kode pemesanan (contoh: NGB-20261208-1002) dan nomor telepon.
              </p>
            </div>
          </div>

          <form onSubmit={handleLookup} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={lookupCode}
              onChange={(e) => setLookupCode(e.target.value)}
              placeholder="Kode pemesanan (NGB-...)"
              className="px-3.5 py-2 text-xs font-mono uppercase bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
            <input
              type="tel"
              required
              value={lookupPhone}
              onChange={(e) => setLookupPhone(e.target.value)}
              placeholder="Nomor telepon (08...)"
              className="px-3.5 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={lookupLoading}
              className="px-4 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded-lg cursor-pointer"
            >
              {lookupLoading ? 'Memeriksa...' : 'Cek Status'}
            </button>
          </form>

          {lookupError && (
            <div className="px-3.5 py-2 text-xs text-rose-200 bg-rose-950/60 border border-rose-800/70 rounded-lg">
              {lookupError}
            </div>
          )}

          {lookupResult && (
            <div className="p-4 bg-slate-950 border border-slate-800 rounded-lg grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-slate-400 block">Studio</span>
                <span className="font-medium text-slate-100">{lookupResult.studio_name}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Jadwal</span>
                <span className="font-mono tabular-nums text-slate-100">
                  {lookupResult.booking_date} · {formatShortTime(lookupResult.start_time)}–
                  {formatShortTime(lookupResult.end_time)}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Total</span>
                <span className="font-mono tabular-nums text-cyan-300">
                  {formatIDR(lookupResult.total_amount)}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Status</span>
                <span className="font-semibold text-slate-100">
                  {{ PENDING: 'MENUNGGU', CONFIRMED: 'DIKONFIRMASI', COMPLETED: 'SELESAI', CANCELLED: 'DIBATALKAN', REJECTED: 'DITOLAK', NO_SHOW: 'TIDAK HADIR' }[lookupResult.booking_status]} · {{ UNPAID: 'BELUM DIBAYAR', PAID: 'LUNAS', REFUNDED: 'DIKEMBALIKAN' }[lookupResult.payment_status]}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Cari nama studio, peralatan, deskripsi, atau alamat..."
              className="w-full pl-10 pr-4 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={district}
              onChange={(e) => onDistrictChange(e.target.value)}
              aria-label="Filter berdasarkan kecamatan"
              className="w-full px-3.5 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              <option value="ALL">Semua Kecamatan (7)</option>
              {PANGKALPINANG_DISTRICTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
              aria-label="Filter berdasarkan status studio"
              className="w-full px-3.5 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              <option value="ALL">Semua Status</option>
              <option value="ACTIVE">Hanya yang Aktif</option>
              <option value="PENDING">Menunggu Persetujuan</option>
              <option value="MAINTENANCE">Pemeliharaan</option>
              <option value="INACTIVE">Nonaktif</option>
            </select>
          </div>
        </div>

        {/* Interactive District Segmented Buttons */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => onDistrictChange('ALL')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              district === 'ALL'
                ? 'bg-cyan-400 text-slate-950'
                : 'bg-slate-950 text-slate-400 hover:text-slate-100 border border-slate-800'
            }`}
          >
            Seluruh Pangkalpinang
          </button>
          {PANGKALPINANG_DISTRICTS.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => onDistrictChange(d)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                district === d
                  ? 'bg-cyan-400 text-slate-950'
                  : 'bg-slate-950 text-slate-400 hover:text-slate-100 border border-slate-800'
              }`}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      {/* Optional Interactive Map */}
      {showMap && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className={selectedStudio ? 'lg:col-span-8' : 'lg:col-span-12'}>
            <PangkalpinangMap
              studios={studios}
              selectedStudioId={selectedMapStudioId}
              onSelectStudio={(studio) => setSelectedMapStudioId(studio.studio_id)}
            />
          </div>

          {selectedStudio && (
            <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs text-cyan-400 font-medium">{selectedStudio.district}</span>
                  <h3 className="text-base font-semibold text-slate-100 mt-0.5">
                    {selectedStudio.studio_name}
                  </h3>
                </div>
                <span className={`text-xs font-medium ${STATUS_TEXT_CLASS[selectedStudio.studio_status]}`}>
                  {STATUS_LABEL[selectedStudio.studio_status]}
                </span>
              </div>

              <p className="text-xs text-slate-400 leading-relaxed">{selectedStudio.address}</p>

              <div className="pt-3 border-t border-slate-800 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Tarif</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-100">
                    {formatIDR(selectedStudio.rooms[0]?.effective_rate ?? selectedStudio.hourly_rate)} / jam
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Jam Operasional</span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {formatWeeklyHours(selectedStudio.weekly_hours)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">SRID 4326</span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {selectedStudio.latitude.toFixed(4)}, {selectedStudio.longitude.toFixed(4)}
                  </span>
                </div>
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={!canBookStudio(selectedStudio) && !selectedStudio.whatsapp}
                  onClick={() => {
                    if (canBookStudio(selectedStudio)) {
                      onBookStudio(selectedStudio);
                    } else if (selectedStudio.whatsapp) {
                      window.open(getWhatsAppUrl(selectedStudio.whatsapp), '_blank', 'noopener,noreferrer');
                    }
                  }}
                  className="flex-1 py-2 px-3 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 rounded-lg transition-colors cursor-pointer"
                >
                  {canBookStudio(selectedStudio)
                    ? 'Pesan Sesi'
                    : selectedStudio.whatsapp
                      ? 'Hubungi Studio'
                      : 'Info Belum Tersedia'}
                </button>
                {selectedStudio.whatsapp && (
                  <a
                    href={getWhatsAppUrl(selectedStudio.whatsapp)}
                    target="_blank"
                    rel="noreferrer"
                    className="p-2 bg-slate-800 hover:bg-slate-700 text-emerald-300 rounded-lg transition-colors"
                    title={`Hubungi ${selectedStudio.studio_name} melalui WhatsApp`}
                  >
                    WhatsApp
                  </a>
                )}
                <a
                  href={getGoogleMapsUrl(selectedStudio)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg transition-colors"
                  title={`Cari info ${selectedStudio.studio_name} di Google Maps`}
                >
                  <ExternalLink className="w-4 h-4" />
                  Google Maps
                </a>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Studio Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden animate-pulse"
            >
              <div className="aspect-[4/3] bg-slate-800" />
              <div className="p-5 space-y-3">
                <div className="h-4 w-2/3 bg-slate-800 rounded" />
                <div className="h-3 w-full bg-slate-800 rounded" />
                <div className="h-8 w-full bg-slate-800 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : studios.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-10 text-center space-y-3">
          <Music2 className="w-8 h-8 text-slate-500 mx-auto" />
          <h3 className="text-base font-semibold text-slate-200">Tidak ada studio yang sesuai dengan filter</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Hapus kata kunci pencarian peralatan atau pilih semua kecamatan di Pangkalpinang.
          </p>
          <button
            type="button"
            onClick={() => {
              onSearchChange('');
              onDistrictChange('ALL');
              onStatusFilterChange('ALL');
            }}
            className="px-4 py-2 text-xs font-medium bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded-lg transition-colors cursor-pointer"
          >
            Atur Ulang Filter Studio
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {studios.map((studio) => {
            const isBroken = brokenImages[studio.studio_id];
            const room = studio.rooms[0];
            const effectiveRate = room ? room.effective_rate : studio.hourly_rate;
            const canBook = canBookStudio(studio);
            const capacity = room?.capacity ?? studio.capacity;

            return (
              <article
                key={studio.studio_id}
                className={`bg-slate-900 border rounded-xl overflow-hidden flex flex-col justify-between transition-colors ${
                  selectedMapStudioId === studio.studio_id
                    ? 'border-cyan-500'
                    : 'border-slate-800 hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="aspect-[4/3] relative bg-slate-950 overflow-hidden">
                    {!isBroken ? (
                      <img
                        src={getStudioImageUrl(studio)}
                        alt={studio.studio_name}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [studio.studio_id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-800 to-slate-950 p-4 text-center">
                        <Music2 className="w-7 h-7 text-cyan-400 mb-2" />
                        <span className="text-xs font-medium text-slate-300">{studio.studio_name}</span>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-transparent pointer-events-none" />
                    <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between text-xs">
                      <span className="font-mono tabular-nums font-semibold text-slate-100">
                        {formatIDR(effectiveRate)}/jam
                      </span>
                      <span className={`font-semibold ${STATUS_TEXT_CLASS[studio.studio_status]}`}>
                        {STATUS_LABEL[studio.studio_status]}
                      </span>
                    </div>
                  </div>

                  <div className="p-5 space-y-3">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs text-slate-400 flex-wrap">
                        <span>{studio.district}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatWeeklyHours(studio.weekly_hours)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {capacity > 0 ? `Kapasitas ${capacity}` : 'Kapasitas belum diinformasikan'}
                        </span>
                      </div>
                      <h3 className="text-base font-semibold text-slate-100 mt-1">
                        {studio.studio_name}
                      </h3>
                    </div>

                    <p className="text-xs text-slate-400 flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                      <span>{studio.address}</span>
                    </p>

                    {studio.description && (
                      <p className="text-xs text-slate-400 leading-relaxed">{studio.description}</p>
                    )}

                    {studio.equipment_summary ? (
                      <p className="text-xs text-slate-300 leading-relaxed pt-2 border-t border-slate-800/80">
                        {studio.equipment_summary}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-400">Informasi peralatan belum tersedia.</p>
                    )}

                    {studio.whatsapp && (
                      <a
                        href={getWhatsAppUrl(studio.whatsapp)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex text-xs text-emerald-300 hover:text-emerald-200"
                      >
                        WhatsApp: {studio.whatsapp}
                      </a>
                    )}

                    {room && (
                      <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-300">
                        <span>{room.room_name}</span>
                        <span className="font-mono tabular-nums text-cyan-300">
                          {formatIDR(room.effective_rate)}/jam
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="px-5 py-3.5 border-t border-slate-800 flex items-center justify-between gap-2 bg-slate-900/60">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMapStudioId(studio.studio_id);
                      setShowMap(true);
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-slate-100 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Lihat di Peta
                  </button>

                  <button
                    type="button"
                    disabled={!canBook && !studio.whatsapp}
                    onClick={() => {
                      if (canBook) onBookStudio(studio);
                      else if (studio.whatsapp) window.open(getWhatsAppUrl(studio.whatsapp), '_blank', 'noopener,noreferrer');
                    }}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      canBook
                        ? 'bg-cyan-400 hover:bg-cyan-300 text-slate-950'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                    }`}
                  >
                    <CalendarPlus className="w-3.5 h-3.5" />
                    <span>
                      {canBook
                        ? 'Pesan Jadwal'
                        : studio.whatsapp
                          ? 'Hubungi Studio'
                          : 'Info Belum Tersedia'}
                    </span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
