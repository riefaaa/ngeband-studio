import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CalendarClock,
  Compass,
  LogOut,
  Menu,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { BookingDrawer } from './components/BookingDrawer';
import { BookingHistoryTable } from './components/BookingHistoryTable';
import { DashboardMetrics } from './components/DashboardMetrics';
import { StudioAdminManager } from './components/StudioAdminManager';
import { StudioDirectory } from './components/StudioDirectory';
import { apiRequest } from './lib/api';
import { BookingRecord, DashboardMetrics as MetricsType, Studio, User } from './types';

type ActiveTab = 'discover' | 'bookings' | 'manage' | 'users';

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('discover');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');

  // Public studio catalog state
  const [studios, setStudios] = useState<Studio[]>([]);
  const [studiosLoading, setStudiosLoading] = useState(true);
  const [studioSearch, setStudioSearch] = useState('');
  const [studioDistrict, setStudioDistrict] = useState('ALL');
  const [studioStatusFilter, setStudioStatusFilter] = useState('ACTIVE');

  // Admin owned studios state
  const [ownedStudios, setOwnedStudios] = useState<Studio[]>([]);

  // Dashboard metrics & riwayat_booking state
  const [metrics, setMetrics] = useState<MetricsType | null>(null);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [dashboardLoading, setDashboardLoading] = useState(false);

  // Booking table filters
  const [bookingSearch, setBookingSearch] = useState('');
  const [bookingStudioFilter, setBookingStudioFilter] = useState('');
  const [bookingDateFilter, setBookingDateFilter] = useState('');
  const [bookingStatusFilter, setBookingStatusFilter] = useState('ALL');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('ALL');

  // Super Admin Users
  const [platformUsers, setPlatformUsers] = useState<User[]>([]);

  // Booking drawer
  const [bookingTargetStudio, setBookingTargetStudio] = useState<Studio | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 5500);
  };

  const fetchStudios = useCallback(async () => {
    setStudiosLoading(true);
    setGlobalError(null);
    try {
      const params = new URLSearchParams();
      if (studioSearch.trim()) params.set('search', studioSearch.trim());
      if (studioDistrict !== 'ALL') params.set('district', studioDistrict);
      if (studioStatusFilter !== 'ALL') params.set('studio_status', studioStatusFilter);

      const res = await apiRequest<{ studios: Studio[] }>(`/api/studios?${params.toString()}`, {
        token,
      });
      setStudios(res.studios);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Tidak dapat memuat studio.');
    } finally {
      setStudiosLoading(false);
    }
  }, [studioSearch, studioDistrict, studioStatusFilter, token]);

  const fetchOwnedStudios = useCallback(async () => {
    if (!token || !currentUser || (currentUser.role !== 'STUDIO_ADMIN' && currentUser.role !== 'SUPER_ADMIN')) {
      setOwnedStudios([]);
      return;
    }
    try {
      const res = await apiRequest<{ studios: Studio[] }>('/api/studios?mine=true', { token });
      setOwnedStudios(res.studios);
    } catch {
      setOwnedStudios([]);
    }
  }, [token, currentUser]);

  const fetchDashboard = useCallback(async () => {
    if (!token || !currentUser) {
      setMetrics(null);
      setBookings([]);
      return;
    }
    setDashboardLoading(true);
    try {
      const params = new URLSearchParams();
      if (bookingSearch.trim()) params.set('search', bookingSearch.trim());
      if (bookingStudioFilter) params.set('studio_id', bookingStudioFilter);
      if (bookingDateFilter) params.set('booking_date', bookingDateFilter);
      if (bookingStatusFilter !== 'ALL') params.set('booking_status', bookingStatusFilter);
      if (paymentStatusFilter !== 'ALL') params.set('payment_status', paymentStatusFilter);

      const res = await apiRequest<{
        metrics: MetricsType;
        riwayat_booking: BookingRecord[];
      }>(`/api/dashboard/summary?${params.toString()}`, { token });

      setMetrics(res.metrics);
      setBookings(res.riwayat_booking);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Gagal memuat dasbor.');
    } finally {
      setDashboardLoading(false);
    }
  }, [
    token,
    currentUser,
    bookingSearch,
    bookingStudioFilter,
    bookingDateFilter,
    bookingStatusFilter,
    paymentStatusFilter,
  ]);

  const fetchPlatformUsers = useCallback(async () => {
    if (!token || currentUser?.role !== 'SUPER_ADMIN') {
      setPlatformUsers([]);
      return;
    }
    try {
      const res = await apiRequest<{ users: User[] }>('/api/dashboard/users', { token });
      setPlatformUsers(res.users);
    } catch (err) {
      setPlatformUsers([]);
      setGlobalError(err instanceof Error ? err.message : 'Tidak dapat memuat akun pengelola studio.');
    }
  }, [token, currentUser]);

  useEffect(() => {
    fetchStudios();
  }, [fetchStudios]);

  useEffect(() => {
    fetchOwnedStudios();
    fetchDashboard();
    fetchPlatformUsers();
  }, [fetchOwnedStudios, fetchDashboard, fetchPlatformUsers]);

  const handleAuthSuccess = (newToken: string, user: User) => {
    setToken(newToken);
    setCurrentUser(user);
    if (user.role === 'STUDIO_ADMIN' || user.role === 'SUPER_ADMIN') {
      setActiveTab('bookings');
    }
    showToast(`Berhasil masuk sebagai ${user.full_name}`);
  };

  const handleSignOut = () => {
    setToken(null);
    setCurrentUser(null);
    setActiveTab('discover');
    showToast('Berhasil keluar');
  };

  const handleToggleUserActive = async (targetUser: User) => {
    if (!token) return;
    try {
      const nextActive = targetUser.is_active ? 0 : 1;
      await apiRequest(`/api/dashboard/users/${targetUser.user_id}/status`, {
        method: 'PATCH',
        token,
        body: { is_active: nextActive },
      });
      fetchPlatformUsers();
      showToast(`${targetUser.full_name} ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}`);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Tidak dapat memperbarui status pengguna.');
    }
  };

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode; visible: boolean }> = [
    {
      id: 'discover',
      label: 'Jelajahi Studio',
      icon: <Compass className="w-4 h-4" />,
      visible: true,
    },
    {
      id: 'bookings',
      label: currentUser?.role === 'USER' ? 'Pemesanan Saya' : 'Pantau Pemesanan',
      icon: <CalendarClock className="w-4 h-4" />,
      visible: Boolean(currentUser),
    },
    {
      id: 'manage',
      label: 'Kelola Studio',
      icon: <Building2 className="w-4 h-4" />,
      visible: currentUser?.role === 'STUDIO_ADMIN' || currentUser?.role === 'SUPER_ADMIN',
    },
    {
      id: 'users',
      label: 'Pengguna Platform',
      icon: <Users className="w-4 h-4" />,
      visible: currentUser?.role === 'SUPER_ADMIN',
    },
  ];

  const activeBreadcrumb =
    activeTab === 'discover'
      ? 'Pangkalpinang / Daftar Studio'
      : activeTab === 'bookings'
        ? 'Operasional / Riwayat Pemesanan'
        : activeTab === 'manage'
          ? 'Administrasi / Studio & Jadwal Blokir'
          : 'Platform / Akun Pengguna';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      {/* Desktop Sidebar (240px) */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col justify-between bg-slate-900 border-r border-slate-800 sticky top-0 h-screen">
        <div>
          <div className="h-16 px-5 flex items-center border-b border-slate-800">
            <span className="text-lg font-bold tracking-tight text-slate-100 font-display whitespace-nowrap">
              Ngeband
            </span>
          </div>

          <nav className="p-3 space-y-1">
            {navItems
              .filter((item) => item.visible)
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === item.id
                      ? 'bg-cyan-500/10 text-cyan-300 border border-cyan-500/30'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-800">
          {currentUser ? (
            <div className="space-y-3">
              <div>
                <div className="text-sm font-medium text-slate-100 truncate">
                  {currentUser.full_name}
                </div>
                <div className="text-xs text-slate-400 truncate">
                  {{ USER: 'Musisi', STUDIO_ADMIN: 'Admin Studio', SUPER_ADMIN: 'Super Admin' }[currentUser.role]} · {currentUser.phone_number}
                </div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 hover:text-slate-100 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Keluar</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAuthModalMode('login');
                setAuthModalOpen(true);
              }}
              className="w-full py-2 px-3 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded-lg transition-colors cursor-pointer"
            >
              Masuk / Daftar
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex bg-slate-950/80 backdrop-blur-sm">
          <div className="w-64 bg-slate-900 border-r border-slate-800 h-full flex flex-col justify-between p-4">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-lg font-bold text-slate-100 font-display">Ngeband</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="space-y-1">
                {navItems
                  .filter((item) => item.visible)
                  .map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-lg ${
                        activeTab === item.id
                          ? 'bg-cyan-500/10 text-cyan-300'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  ))}
              </nav>
            </div>
            {currentUser && (
              <button
                type="button"
                onClick={() => {
                  handleSignOut();
                  setMobileMenuOpen(false);
                }}
                className="w-full py-2 text-xs font-medium text-slate-300 bg-slate-950 border border-slate-800 rounded-lg"
              >
                Keluar ({currentUser.full_name})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-4 sm:px-6 border-b border-slate-800 bg-slate-900/80 backdrop-blur-sm flex items-center justify-between gap-8 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-xs sm:text-sm font-medium text-slate-300 truncate">
              {activeBreadcrumb}
            </span>
          </div>

          <div className="shrink-0">
            {currentUser ? (
              activeTab !== 'discover' ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('discover')}
                  className="px-4 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Jelajahi Studio
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveTab('bookings')}
                  className="px-4 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {currentUser.role === 'USER' ? 'Pemesanan Saya' : 'Buka Pemantauan'}
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthModalMode('login');
                  setAuthModalOpen(true);
                }}
                className="px-4 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Masuk
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {globalError && (
            <div className="px-4 py-3 text-xs text-rose-200 bg-rose-950/60 border border-rose-800/70 rounded-xl flex items-center justify-between gap-3">
              <span>{globalError}</span>
              <button
                type="button"
                onClick={() => setGlobalError(null)}
                className="text-rose-300 hover:text-rose-100"
              >
                Tutup
              </button>
            </div>
          )}

          {toastMessage && (
            <div className="fixed bottom-5 right-5 z-50 px-4 py-3 text-xs font-medium bg-slate-900 text-cyan-200 border border-cyan-500/50 rounded-lg shadow-lg">
              {toastMessage}
            </div>
          )}

          {activeTab === 'discover' && (
            <StudioDirectory
              studios={studios}
              loading={studiosLoading}
              search={studioSearch}
              onSearchChange={setStudioSearch}
              district={studioDistrict}
              onDistrictChange={setStudioDistrict}
              statusFilter={studioStatusFilter}
              onStatusFilterChange={setStudioStatusFilter}
              onBookStudio={(studio) => setBookingTargetStudio(studio)}
            />
          )}

          {activeTab === 'bookings' && currentUser && token && (
            <div className="space-y-6">
              <DashboardMetrics
                metrics={metrics}
                loading={dashboardLoading}
                role={currentUser.role}
              />
              <BookingHistoryTable
                bookings={bookings}
                studios={currentUser.role === 'STUDIO_ADMIN' ? ownedStudios : studios}
                loading={dashboardLoading}
                role={currentUser.role}
                token={token}
                search={bookingSearch}
                onSearchChange={setBookingSearch}
                studioFilter={bookingStudioFilter}
                onStudioFilterChange={setBookingStudioFilter}
                dateFilter={bookingDateFilter}
                onDateFilterChange={setBookingDateFilter}
                bookingStatusFilter={bookingStatusFilter}
                onBookingStatusFilterChange={setBookingStatusFilter}
                paymentStatusFilter={paymentStatusFilter}
                onPaymentStatusFilterChange={setPaymentStatusFilter}
                onUpdated={() => {
                  fetchDashboard();
                  showToast('Status pemesanan diperbarui');
                }}
              />
            </div>
          )}

          {activeTab === 'manage' &&
            currentUser &&
            token &&
            (currentUser.role === 'STUDIO_ADMIN' || currentUser.role === 'SUPER_ADMIN') && (
              <div className="space-y-6">
                <DashboardMetrics
                  metrics={metrics}
                  loading={dashboardLoading}
                  role={currentUser.role}
                />
                <StudioAdminManager
                  studios={currentUser.role === 'SUPER_ADMIN' ? studios : ownedStudios}
                  users={platformUsers}
                  token={token}
                  role={currentUser.role}
                  onRefresh={() => {
                    fetchStudios();
                    fetchOwnedStudios();
                    fetchDashboard();
                    showToast('Pengaturan studio tersimpan');
                  }}
                />
              </div>
            )}

          {activeTab === 'users' && currentUser?.role === 'SUPER_ADMIN' && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <div className="p-5 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-cyan-400" />
                  <h2 className="text-base font-semibold text-slate-100">
                    Akun Pengguna Terdaftar
                  </h2>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {platformUsers.length} pengguna
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 bg-slate-950/50">
                      <th className="py-3 px-4">ID</th>
                      <th className="py-3 px-4">Nama Lengkap</th>
                      <th className="py-3 px-4">Email</th>
                      <th className="py-3 px-4">Telepon</th>
                      <th className="py-3 px-4">Peran</th>
                      <th className="py-3 px-4">Studio yang Dikelola</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Tindakan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {platformUsers.map((u) => (
                      <tr key={u.user_id} className="hover:bg-slate-800/30">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-400">
                          #{u.user_id}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-100">{u.full_name}</td>
                        <td className="py-3 px-4 text-slate-300">{u.email}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-300">
                          {u.phone_number}
                        </td>
                        <td className="py-3 px-4 font-semibold text-cyan-300">
                          {{ USER: 'Musisi', STUDIO_ADMIN: 'Admin Studio', SUPER_ADMIN: 'Super Admin' }[u.role]}
                        </td>
                        <td className="py-3 px-4 text-slate-300">
                          {u.role === 'SUPER_ADMIN'
                            ? 'Semua studio'
                            : u.role === 'STUDIO_ADMIN'
                              ? studios.find((studio) => studio.owner_id === u.user_id)?.studio_name ?? 'Belum ditugaskan'
                              : '—'}
                        </td>
                        <td className="py-3 px-4">
                          <span className={u.is_active ? 'text-emerald-400' : 'text-rose-400'}>
                            {u.is_active ? 'AKTIF' : 'NONAKTIF'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {u.user_id !== currentUser.user_id && (
                            <button
                              type="button"
                              onClick={() => handleToggleUserActive(u)}
                              className="px-2.5 py-1 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded cursor-pointer"
                            >
                              {u.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
        initialMode={authModalMode}
      />

      <BookingDrawer
        studio={bookingTargetStudio}
        currentUser={currentUser}
        token={token}
        onClose={() => setBookingTargetStudio(null)}
        onRequireAuth={() => {
          setAuthModalMode('login');
          setAuthModalOpen(true);
        }}
        onBookingCreated={(created) => {
          fetchDashboard();
          if (currentUser) {
            setActiveTab('bookings');
          }
          showToast(`Pemesanan ${created.booking_code} dikirim (MENUNGGU / BELUM DIBAYAR)`);
        }}
      />
    </div>
  );
}
