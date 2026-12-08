import React, { useEffect, useState } from 'react';
import { Download, Pencil, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  formatIDR,
  formatShortTime,
  PANGKALPINANG_DISTRICTS,
  Studio,
  StudioStatus,
  User,
  UserRole,
} from '../types';
import { PangkalpinangMap } from './PangkalpinangMap';

interface StudioAdminManagerProps {
  studios: Studio[];
  users: User[];
  token: string;
  role: UserRole;
  onRefresh: () => void;
}

export const StudioAdminManager: React.FC<StudioAdminManagerProps> = ({
  studios,
  users,
  token,
  role,
  onRefresh,
}) => {
  const [editingStudioId, setEditingStudioId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [studioName, setStudioName] = useState('');
  const [district, setDistrict] = useState<string>('Bukit Intan');
  const [address, setAddress] = useState('');
  const [hourlyRate, setHourlyRate] = useState('60000');
  const [equipmentSummary, setEquipmentSummary] = useState('');
  const [description, setDescription] = useState('');
  const [studioStatus, setStudioStatus] = useState<StudioStatus>('ACTIVE');
  const [capacity, setCapacity] = useState('5');
  const [whatsapp, setWhatsapp] = useState('');
  const [openingTime, setOpeningTime] = useState('10:00');
  const [closingTime, setClosingTime] = useState('22:00');
  const [latitude, setLatitude] = useState(-2.1296);
  const [longitude, setLongitude] = useState(106.1132);
  const [ownerId, setOwnerId] = useState('');

  // Single room per studio fields (UNIQUE(studio_id))
  const [roomName, setRoomName] = useState('Ruang Utama');
  const [roomHourlyRate, setRoomHourlyRate] = useState('');
  const [roomCapacity, setRoomCapacity] = useState('5');

  // Blocked slot creation per studio
  const [blockTargetStudioId, setBlockTargetStudioId] = useState<number | null>(null);
  const [blockDate, setBlockDate] = useState(new Date().toISOString().slice(0, 10));
  const [blockStart, setBlockStart] = useState('12:00');
  const [blockEnd, setBlockEnd] = useState('13:00');
  const [blockReason, setBlockReason] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const availableOwners = users.filter((user) => {
    if (user.role !== 'STUDIO_ADMIN' && user.role !== 'SUPER_ADMIN') return false;
    if (!user.is_active && String(user.user_id) !== ownerId) return false;
    if (user.role === 'SUPER_ADMIN') return true;
    return (
      String(user.user_id) === ownerId ||
      !studios.some((studio) => studio.owner_id === user.user_id && studio.studio_id !== editingStudioId)
    );
  });

  useEffect(() => {
    if (role === 'SUPER_ADMIN' && showForm && !ownerId) {
      const defaultOwner = users.find((user) => user.role === 'SUPER_ADMIN');
      if (defaultOwner) setOwnerId(String(defaultOwner.user_id));
    }
  }, [ownerId, role, showForm, users]);

  const openCreateForm = () => {
    setEditingStudioId(null);
    setOwnerId(String(users.find((user) => user.role === 'SUPER_ADMIN')?.user_id ?? ''));
    setStudioName('');
    setDistrict('Bukit Intan');
    setAddress('');
    setHourlyRate('60000');
    setEquipmentSummary('');
    setDescription('');
    setStudioStatus(role === 'SUPER_ADMIN' ? 'ACTIVE' : 'PENDING');
    setCapacity('5');
    setWhatsapp('');
    setOpeningTime('10:00');
    setClosingTime('22:00');
    setLatitude(-2.1296);
    setLongitude(106.1132);
    setRoomName('Ruang Utama');
    setRoomHourlyRate('');
    setRoomCapacity('5');
    setError(null);
    setShowForm(true);
  };

  const openEditForm = (s: Studio) => {
    const r = s.rooms[0];
    setEditingStudioId(s.studio_id);
    setOwnerId(String(s.owner_id));
    setStudioName(s.studio_name);
    setDistrict(s.district);
    setAddress(s.address);
    setHourlyRate(String(s.hourly_rate));
    setEquipmentSummary(s.equipment_summary ?? '');
    setDescription(s.description ?? '');
    setStudioStatus(s.studio_status);
    setCapacity(String(s.capacity));
    setWhatsapp(s.whatsapp ?? '');
    setOpeningTime(formatShortTime(s.opening_time) || '10:00');
    setClosingTime(formatShortTime(s.closing_time) || '22:00');
    setLatitude(s.latitude);
    setLongitude(s.longitude);
    setRoomName(r?.room_name ?? 'Ruang Utama');
    setRoomHourlyRate(r?.hourly_rate !== null && r?.hourly_rate !== undefined ? String(r.hourly_rate) : '');
    setRoomCapacity(String(r?.capacity ?? s.capacity));
    setError(null);
    setShowForm(true);
  };

  const handleSaveStudio = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        studio_name: studioName,
        district,
        address,
        hourly_rate: Number(hourlyRate),
        equipment_summary: equipmentSummary || null,
        description: description || null,
        studio_status: studioStatus,
        capacity: Number(capacity),
        whatsapp: whatsapp || null,
        opening_time: openingTime,
        closing_time: closingTime,
        latitude: Number(latitude),
        longitude: Number(longitude),
        room_name: roomName.trim() || 'Ruang Utama',
        room_hourly_rate: roomHourlyRate.trim() ? Number(roomHourlyRate) : null,
        room_capacity: Number(roomCapacity),
      };
      if (role === 'SUPER_ADMIN') body.owner_id = Number(ownerId);

      if (editingStudioId) {
        await apiRequest(`/api/studios/${editingStudioId}`, {
          method: 'PUT',
          token,
          body,
        });
      } else {
        await apiRequest('/api/studios', {
          method: 'POST',
          token,
          body,
        });
      }
      setShowForm(false);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tidak dapat menyimpan studio.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteStudio = async (studioId: number, name: string) => {
    setError(null);
    try {
      await apiRequest(`/api/studios/${studioId}`, {
        method: 'DELETE',
        token,
      });
      if (editingStudioId === studioId) {
        setShowForm(false);
      }
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Gagal menghapus ${name}.`);
    }
  };

  const handleAddBlockedSlot = async (e: React.FormEvent, studioId: number) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await apiRequest(`/api/studios/${studioId}/blocked-slots`, {
        method: 'POST',
        token,
        body: {
          blocked_date: blockDate,
          start_time: blockStart,
          end_time: blockEnd,
          reason: blockReason.trim() || null,
        },
      });
      setBlockTargetStudioId(null);
      setBlockReason('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memblokir jadwal.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBlockedSlot = async (studioId: number, slotId: number) => {
    setError(null);
    try {
      await apiRequest(`/api/studios/${studioId}/blocked-slots/${slotId}`, {
        method: 'DELETE',
        token,
      });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuka blokir jadwal.');
    }
  };

  const handleExportSql = async () => {
    setError(null);
    try {
      const response = await fetch('/api/dashboard/export-sql', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        throw new Error('Tidak dapat mengekspor berkas MySQL.');
      }
      const sqlText = await response.text();
      const blob = new Blob([sqlText], { type: 'application/sql;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'ngeband_db.sql';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tidak dapat mengekspor berkas MySQL.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            {role === 'SUPER_ADMIN' ? 'Semua Studio Platform' : 'Studio yang Saya Kelola'}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {role === 'SUPER_ADMIN'
              ? 'Admin Utama dapat mengelola semua studio dan menugaskan satu Admin Studio ke tiap studio.'
              : 'Akun Admin Studio hanya dapat mengelola satu studio yang ditugaskan.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportSql}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span>Ekspor MySQL (.sql)</span>
          </button>

          {(role === 'SUPER_ADMIN' || studios.length === 0) && (
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Studio</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 text-xs text-rose-200 bg-rose-950/60 border border-rose-800/70 rounded-lg">
          {error}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSaveStudio}
          className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <h3 className="text-base font-semibold text-slate-100">
              {editingStudioId ? 'Ubah Pengaturan Studio' : 'Daftarkan Studio Baru di Pangkalpinang'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              Batal
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Nama Studio
                </label>
                <input
                  type="text"
                  required
                  value={studioName}
                  onChange={(e) => setStudioName(e.target.value)}
                  placeholder="Contoh: Gerunggang Jam Studio"
                  className="w-full px-3.5 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Kecamatan
                  </label>
                  <select
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                  >
                    {PANGKALPINANG_DISTRICTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Tarif Dasar (Rp/jam)
                  </label>
                  <input
                    type="number"
                    required
                    min={10000}
                    step={5000}
                    value={hourlyRate}
                    onChange={(e) => setHourlyRate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Status
                  </label>
                  <select
                    value={studioStatus}
                    onChange={(e) => setStudioStatus(e.target.value as StudioStatus)}
                    className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                  >
                    <option value="ACTIVE">AKTIF</option>
                    <option value="PENDING">MENUNGGU PERSETUJUAN</option>
                    <option value="MAINTENANCE">PEMELIHARAAN</option>
                    <option value="INACTIVE">NONAKTIF</option>
                  </select>
                </div>
              </div>

              {role === 'SUPER_ADMIN' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Admin Pengelola
                  </label>
                  <select
                    required
                    disabled={availableOwners.length === 0 && !ownerId}
                    value={ownerId}
                    onChange={(e) => setOwnerId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                  >
                    {availableOwners.length === 0 && ownerId && (
                      <option value={ownerId}>Admin pengelola saat ini (ID {ownerId})</option>
                    )}
                    {availableOwners.length === 0 && !ownerId && (
                      <option value="" disabled>
                        Akun admin belum tersedia
                      </option>
                    )}
                    {availableOwners.map((user) => (
                      <option key={user.user_id} value={user.user_id}>
                        {user.role === 'SUPER_ADMIN' ? 'Admin Utama' : 'Admin Studio'} — {user.full_name}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Setiap akun Admin Studio hanya dapat ditugaskan ke satu studio.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Buka
                  </label>
                  <input
                    type="time"
                    required
                    value={openingTime}
                    onChange={(e) => setOpeningTime(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Tutup
                  </label>
                  <input
                    type="time"
                    required
                    value={closingTime}
                    onChange={(e) => setClosingTime(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Kapasitas
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    WhatsApp
                  </label>
                  <input
                    type="text"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="62812..."
                    className="w-full px-2.5 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Alamat</label>
                <input
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Jl. Jendral Sudirman No. 15, Pangkalpinang"
                  className="w-full px-3.5 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Ringkasan Peralatan
                </label>
                <textarea
                  rows={2}
                  value={equipmentSummary}
                  onChange={(e) => setEquipmentSummary(e.target.value)}
                  placeholder="Drum kit, 2 amplifier gitar, amplifier bass, PA & mikrofon"
                  className="w-full px-3.5 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Deskripsi
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Penjelasan singkat tentang akustik dan studio"
                  className="w-full px-3.5 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>

              {/* Single Studio Room Configuration (UNIQUE(studio_id)) */}
              <div className="pt-3 border-t border-slate-800 space-y-2">
                <span className="text-xs font-semibold text-slate-300 block">
                  Ruangan Studio (1 ruangan per studio)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    placeholder="Ruang Utama"
                    className="px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                  <input
                    type="number"
                    min={10000}
                    step={5000}
                    value={roomHourlyRate}
                    onChange={(e) => setRoomHourlyRate(e.target.value)}
                    placeholder="Tarif khusus (opsional)"
                    className="px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={roomCapacity}
                    onChange={(e) => setRoomCapacity(e.target.value)}
                    placeholder="Kapasitas ruangan"
                    className="px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 space-y-4">
              <PangkalpinangMap
                studios={studios}
                pickerMode
                pickedLat={latitude}
                pickedLng={longitude}
                onPickCoordinates={(lat, lng) => {
                  setLatitude(lat);
                  setLongitude(lng);
                }}
              />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Lintang (SRID 4326)
                  </label>
                  <input
                    type="number"
                    step="0.00000001"
                    required
                    value={latitude}
                    onChange={(e) => setLatitude(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Bujur (SRID 4326)
                  </label>
                  <input
                    type="number"
                    step="0.00000001"
                    required
                    value={longitude}
                    onChange={(e) => setLongitude(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-slate-950 border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-400">
                Format lokasi spasial MySQL: POINT({latitude.toFixed(6)} {longitude.toFixed(6)})
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-800 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-slate-100 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 rounded-lg transition-colors cursor-pointer"
            >
              {saving ? 'Menyimpan...' : editingStudioId ? 'Simpan Perubahan' : 'Buat Studio'}
            </button>
          </div>
        </form>
      )}

      {/* Owned Studio List & Blocked Slots Manager */}
      {studios.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-10 text-center space-y-3">
          <h3 className="text-base font-semibold text-slate-200">Belum ada studio terdaftar</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Tambahkan studio musik pertama Anda di Pangkalpinang untuk mulai menerima pemesanan latihan dan rekaman.
          </p>
          <button
            type="button"
            onClick={openCreateForm}
            className="px-4 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded-lg cursor-pointer"
          >
            Tambahkan Studio Pertama
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {studios.map((studio) => {
            const room = studio.rooms[0];
            const blocked = studio.blocked_slots ?? [];

            return (
              <div
                key={studio.studio_id}
                className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-400 flex-wrap">
                      <span>{studio.district}</span>
                      {role === 'SUPER_ADMIN' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Admin: {studio.owner_name}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatIDR(room?.effective_rate ?? studio.hourly_rate)}/jam
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatShortTime(studio.opening_time)}–{formatShortTime(studio.closing_time)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          studio.studio_status === 'ACTIVE'
                            ? 'text-emerald-400 font-semibold'
                            : studio.studio_status === 'PENDING'
                              ? 'text-cyan-400 font-semibold'
                              : studio.studio_status === 'MAINTENANCE'
                                ? 'text-amber-400 font-semibold'
                                : 'text-rose-400 font-semibold'
                        }
                      >
                        {{ ACTIVE: 'AKTIF', PENDING: 'MENUNGGU PERSETUJUAN', MAINTENANCE: 'PEMELIHARAAN', INACTIVE: 'NONAKTIF' }[studio.studio_status]}
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-100 mt-1">
                      {studio.studio_name}
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">{studio.address}</p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditForm(studio)}
                      className="p-2 text-slate-300 hover:text-cyan-300 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                      title="Ubah studio"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteStudio(studio.studio_id, studio.studio_name)}
                      className="p-2 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                      title="Hapus studio"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {room && (
                  <div className="text-xs text-slate-300 flex items-center justify-between pt-2 border-t border-slate-800/70">
                    <span>
                      Ruangan: <span className="font-medium text-slate-100">{room.room_name}</span> (Kapasitas{' '}
                      {room.capacity})
                    </span>
                    <span className="font-mono tabular-nums text-cyan-300">
                      {formatIDR(room.effective_rate)}/jam
                    </span>
                  </div>
                )}

                {/* Blocked Slots Section */}
                <div className="pt-3 border-t border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                      Jadwal Diblokir ({blocked.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setBlockTargetStudioId(
                          blockTargetStudioId === studio.studio_id ? null : studio.studio_id
                        )
                      }
                      className="text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
                    >
                      + Blokir Waktu
                    </button>
                  </div>

                  {blockTargetStudioId === studio.studio_id && (
                    <form
                      onSubmit={(e) => handleAddBlockedSlot(e, studio.studio_id)}
                      className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1"
                    >
                      <input
                        type="date"
                        required
                        value={blockDate}
                        onChange={(e) => setBlockDate(e.target.value)}
                        className="px-2 py-1.5 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-slate-100 focus:outline-none focus:border-cyan-500"
                      />
                      <input
                        type="time"
                        required
                        value={blockStart}
                        onChange={(e) => setBlockStart(e.target.value)}
                        className="px-2 py-1.5 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-slate-100 focus:outline-none focus:border-cyan-500"
                      />
                      <input
                        type="time"
                        required
                        value={blockEnd}
                        onChange={(e) => setBlockEnd(e.target.value)}
                        className="px-2 py-1.5 text-xs font-mono bg-slate-950 border border-slate-800 rounded text-slate-100 focus:outline-none focus:border-cyan-500"
                      />
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={blockReason}
                          onChange={(e) => setBlockReason(e.target.value)}
                          placeholder="Alasan"
                          className="w-full px-2 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded text-slate-100 focus:outline-none focus:border-cyan-500"
                        />
                        <button
                          type="submit"
                          disabled={saving}
                          className="px-2.5 py-1.5 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded cursor-pointer shrink-0"
                        >
                          Simpan
                        </button>
                      </div>
                    </form>
                  )}

                  {blocked.length > 0 && (
                    <div className="divide-y divide-slate-800/70">
                      {blocked.map((bs) => (
                        <div
                          key={bs.blocked_slot_id}
                          className="py-1.5 flex items-center justify-between text-xs"
                        >
                          <div className="font-mono tabular-nums text-slate-300">
                            {bs.blocked_date} · {formatShortTime(bs.start_time)}–
                            {formatShortTime(bs.end_time)}
                            {bs.reason && (
                              <span className="font-sans text-slate-400 ml-2">{bs.reason}</span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleDeleteBlockedSlot(studio.studio_id, bs.blocked_slot_id)
                            }
                            className="text-slate-500 hover:text-rose-400 cursor-pointer"
                            title="Buka blokir jadwal"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
