import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  RefreshCw,
  AlertCircle,
  Car,
  CreditCard,
  LifeBuoy,
  FileText,
  Bell,
  Ticket,
  Check,
  Train,
  Bus,
  Wallet,
  Search,
  Users,
  BarChart3,
  Menu,
  Languages,
  Sun,
  Moon,
  Clock,
  Eye,
  Unlock,
  Ban,
  CheckCircle2,
  RotateCcw,
  X,
  IndianRupee,
} from 'lucide-react';
import { adminApi, bookingsApi, paymentsApi } from '../api';
import { useI18n } from '../i18n/I18nContext';
import AdminSidebar from './admin/AdminSidebar';
import { RevenueDonutChart, RevenueTrendAreaChart, PopularRoutesCard } from './admin/AdminCharts';
import AdminAnalyticsCharts from './AdminAnalyticsCharts';
import MyProfilePage from './MyProfilePage';
import { SUPPORTED_LANGUAGES } from '../i18n/languages';
import LanguageSelectorModal from './LanguageSelectorModal';

export default function AdminDashboard({ currentUser, onLogout, navigate, onUserUpdate }) {
  const { lang, setLang, currentLanguage, selectorOpen, setSelectorOpen } = useI18n();
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('raftaar_admin_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeSection, setActiveSection] = useState('dashboard');
  const [dateRange, setDateRange] = useState('all'); // '7d' | '30d' | 'all'

  const [stats, setStats] = useState(null);
  const [allTransactions, setAllTransactions] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [rides, setRides] = useState([]);
  const [railBookings, setRailBookings] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [users, setUsers] = useState([]);
  const [payments, setPayments] = useState([]);
  const [refunds, setRefunds] = useState([]);
  const [supportCases, setSupportCases] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [upiSettlements, setUpiSettlements] = useState([]);
  const [merchantUpiId, setMerchantUpiId] = useState('6202126937@mbk');
  const [railInventory, setRailInventory] = useState(null);
  const [busInventory, setBusInventory] = useState(null);

  // Filters & Modals
  const [bookingFilterTab, setBookingFilterTab] = useState('all'); // 'all' | 'train' | 'bus' | 'ride'
  const [bookingSearch, setBookingSearch] = useState('');
  const [bookingStatusFilter, setBookingStatusFilter] = useState('ALL');
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [inspectedUser, setInspectedUser] = useState(null);
  const [inspectedUserHistory, setInspectedUserHistory] = useState(null);
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('ALL');
  const [railInvSearch, setRailInvSearch] = useState('');

  // UPI Settlement Form
  const [newUtr, setNewUtr] = useState('');
  const [newAmt, setNewAmt] = useState('');
  const [newChannel, setNewChannel] = useState('Google Pay UPI');
  const [recordingSettlement, setRecordingSettlement] = useState(false);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [actionMsg, setActionMsg] = useState('');

  const isSuperAdmin = currentUser?.role === 'admin';

  useEffect(() => {
    try {
      localStorage.setItem('raftaar_admin_theme', dark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [dark]);

  useEffect(() => {
    loadDashboardData();
  }, []);

  const loadDashboardData = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [
        sRes,
        txRes,
        bRes,
        rRes,
        railRes,
        dRes,
        uRes,
        pRes,
        refRes,
        cRes,
        aRes,
        nRes,
        upiRes,
        railInvRes,
        busInvRes,
      ] = await Promise.all([
        adminApi.getStats(),
        adminApi.getTransactions(),
        bookingsApi.list(),
        adminApi.getRides(),
        adminApi.getRailBookings(),
        adminApi.getDrivers(),
        adminApi.getUsers(),
        paymentsApi.list(),
        adminApi.getRefunds(),
        adminApi.getCases(),
        adminApi.getAuditLogs(),
        adminApi.getNotifications(),
        adminApi.getUpiSettlements(),
        adminApi.getRailInventory(),
        adminApi.getBusInventory(),
      ]);
      setStats(sRes.stats);
      setAllTransactions(txRes.results || []);
      setAnalytics(txRes.analytics || null);
      setBookings(bRes.results || []);
      setRides(rRes.results || []);
      setRailBookings(railRes.results || []);
      setDrivers(dRes.results || []);
      setUsers(uRes.results || []);
      setPayments(pRes.results || []);
      setRefunds(refRes.results || []);
      setSupportCases(cRes.results || []);
      setAuditLogs(aRes.results || []);
      setNotifications(nRes.results || []);
      setUpiSettlements(upiRes.results || []);
      if (upiRes.merchant_upi_id) setMerchantUpiId(upiRes.merchant_upi_id);
      setRailInventory(railInvRes);
      setBusInventory(busInvRes);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to load protected admin dashboard');
    } finally {
      setLoading(false);
    }
  };

  // Unified bookings list across Train, Bus, and Ride for Dashboard & Booking Management
  const unifiedBookings = useMemo(() => {
    const rows = [];
    for (const rb of railBookings) {
      rows.push({
        id: `rail-${rb.pnr_number}`,
        kind: 'train',
        serviceLabel: 'Train',
        ref: rb.pnr_number,
        customerName: rb.customer_name || rb.passenger_summary || 'Rail Passenger',
        customerEmail: rb.customer_email || '',
        route: `${rb.from_station_code || rb.train?.origin_station?.code || ''} → ${rb.to_station_code || rb.train?.destination_station?.code || ''}`,
        detail: `${rb.train?.train_number || ''} (${rb.class_code})`,
        date: rb.travel_date || (rb.created_at || '').slice(0, 10),
        amount: Number(rb.total_amount || 0),
        status: rb.status,
        createdAt: rb.created_at || '',
      });
    }
    for (const b of bookings) {
      rows.push({
        id: `bus-${b.booking_reference}`,
        kind: 'bus',
        serviceLabel: 'Bus',
        ref: b.booking_reference,
        customerName: b.customer_name || b.passenger_summary || 'Bus Passenger',
        customerEmail: b.customer_email || '',
        route: b.trip?.route ? `${b.trip.route.origin_city} → ${b.trip.route.destination_city}` : 'Bus Coach',
        detail: b.trip?.operator?.name || b.trip?.trip_number || '',
        date: (b.trip?.departure_datetime || b.created_at || '').slice(0, 10),
        amount: Number(b.total_amount || 0),
        status: b.status,
        createdAt: b.created_at || '',
      });
    }
    for (const r of rides) {
      rows.push({
        id: `ride-${r.ride_reference}`,
        kind: 'ride',
        serviceLabel: 'Ride',
        ref: r.ride_reference,
        customerName: r.customer_name || 'City Rider',
        customerEmail: '',
        route: `${r.pickup_address} → ${r.drop_address}`,
        detail: (r.ride_type || '').replace('_', ' '),
        date: (r.created_at || '').slice(0, 10),
        amount: Number(r.final_fare || r.quoted_fare || 0),
        status: r.status,
        createdAt: r.created_at || '',
      });
    }
    rows.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return rows;
  }, [railBookings, bookings, rides]);

  const filteredBookings = useMemo(() => {
    const q = bookingSearch.trim().toLowerCase();
    const now = Date.now();
    const maxAgeMs =
      dateRange === '7d' ? 7 * 86400000 : dateRange === '30d' ? 30 * 86400000 : Infinity;
    const effectiveService =
      activeSection === 'bookings_train'
        ? 'train'
        : activeSection === 'bookings_bus'
        ? 'bus'
        : activeSection === 'bookings_ride'
        ? 'ride'
        : bookingFilterTab;

    return unifiedBookings.filter((row) => {
      if (effectiveService !== 'all' && row.kind !== effectiveService) return false;
      if (bookingStatusFilter !== 'ALL' && row.status !== bookingStatusFilter) return false;
      if (maxAgeMs < Infinity && row.createdAt) {
        const age = now - new Date(row.createdAt).getTime();
        if (age > maxAgeMs) return false;
      }
      if (!q) return true;
      return `${row.ref} ${row.customerName} ${row.customerEmail} ${row.route} ${row.detail}`
        .toLowerCase()
        .includes(q);
    });
  }, [unifiedBookings, bookingFilterTab, activeSection, bookingStatusFilter, bookingSearch, dateRange]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (userRoleFilter !== 'ALL' && u.role !== userRoleFilter) return false;
      if (!q) return true;
      return `${u.username} ${u.email} ${u.first_name} ${u.last_name} ${u.phone || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [users, userSearch, userRoleFilter]);

  const filteredPayments = useMemo(() => {
    return payments.filter((p) => {
      if (paymentStatusFilter === 'ALL') return true;
      return p.status === paymentStatusFilter;
    });
  }, [payments, paymentStatusFilter]);

  // Actions
  const handleInspectUser = async (userObj) => {
    setInspectedUser(userObj);
    setInspectedUserHistory(null);
    try {
      const res = await adminApi.getUserBookings(userObj.id);
      setInspectedUserHistory(res);
    } catch (err) {
      setErrorMsg(err.message || 'Unable to load user booking history');
    }
  };

  const handleUserMutation = async (userId, payload) => {
    setErrorMsg('');
    try {
      const res = await adminApi.updateUser(userId, payload);
      setActionMsg(res.message);
      loadDashboardData();
    } catch (err) {
      setErrorMsg(err.message || 'Action failed');
    }
  };

  const handleBookingStatusChange = async (kind, ref, nextStatus) => {
    setErrorMsg('');
    try {
      const apiKind = kind === 'train' ? 'rail' : 'bus';
      const res = await adminApi.updateBookingStatus(apiKind, ref, nextStatus);
      setActionMsg(res.message);
      loadDashboardData();
    } catch (err) {
      setErrorMsg(err.message || 'Could not update booking status');
    }
  };

  const handleProcessRefund = async (payment) => {
    setErrorMsg('');
    try {
      const res = await adminApi.processRefund(payment.id, {
        reason: 'Admin processed refund from Payment Management',
        credit_wallet: true,
      });
      setActionMsg(res.message);
      loadDashboardData();
    } catch (err) {
      setErrorMsg(err.message || 'Refund failed');
    }
  };

  const handleRecordUpiSettlement = async (e) => {
    e.preventDefault();
    setRecordingSettlement(true);
    setErrorMsg('');
    try {
      const res = await adminApi.recordUpiSettlement({
        utr_number: newUtr.trim(),
        amount: newAmt,
        payment_channel: newChannel,
      });
      setActionMsg(res.message);
      setNewUtr('');
      setNewAmt('');
      loadDashboardData();
    } catch (err) {
      setErrorMsg(err.message || 'Could not record UPI settlement');
    } finally {
      setRecordingSettlement(false);
    }
  };

  const resolveCase = async (caseNumber) => {
    try {
      await adminApi.resolveCase(caseNumber, 'Resolved by admin supervisor');
      setActionMsg(`Resolved ${caseNumber}`);
      loadDashboardData();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to resolve case');
    }
  };

  const handleSearchRailInventory = async (q) => {
    setRailInvSearch(q);
    try {
      const res = await adminApi.getRailInventory(q);
      setRailInventory(res);
    } catch {
      // ignore
    }
  };

  const cardClass = dark
    ? 'bg-[#111827] border-white/10 text-white'
    : 'bg-white border-[#E2E8F0] text-[#172B4D]';
  const subSurfaceClass = dark ? 'bg-white/5 border-white/10' : 'bg-[#F4F7FB] border-[#E2E8F0]';
  const mutedText = dark ? 'text-slate-400' : 'text-slate-500';

  const statusBadge = (statusVal) => {
    const s = String(statusVal || '').toLowerCase();
    if (['confirmed', 'completed', 'captured', 'resolved', 'active', 'processed'].includes(s)) {
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
    if (['cancelled', 'failed', 'suspended', 'rejected'].includes(s)) {
      return 'bg-red-50 text-red-700 border-red-200';
    }
    return 'bg-amber-50 text-amber-800 border-amber-200';
  };

  return (
    <div
      className={`min-h-screen flex transition-colors ${
        dark ? 'bg-[#0b0d14] text-white' : 'bg-[#F4F7FB] text-[#172B4D]'
      }`}
    >
      <AdminSidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        onLogout={onLogout}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        openCasesCount={stats?.open_support_cases || 0}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top SaaS Header Bar */}
        <header
          className={`sticky top-0 z-40 border-b px-4 sm:px-6 h-16 flex items-center justify-between gap-3 ${
            dark ? 'bg-[#111827]/95 border-white/10' : 'bg-white/95 border-[#E2E8F0]'
          } backdrop-blur-xs`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open admin sidebar"
              className="lg:hidden w-9 h-9 rounded-xl bg-[#102A43] text-white flex items-center justify-center cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-[15px] sm:text-[17px] font-semibold truncate">
                Welcome to Raftaar Travel Admin Portal
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            {/* Date Range Filter */}
            <select
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value)}
              aria-label="Date range filter"
              className={`hidden sm:block h-9 rounded-xl border px-3 text-[12px] font-medium cursor-pointer ${
                dark ? 'bg-[#1f2937] border-white/10 text-white' : 'bg-[#F4F7FB] border-[#E2E8F0] text-[#172B4D]'
              }`}
            >
              <option value="all">All Time</option>
              <option value="30d">Last 30 Days</option>
              <option value="7d">Last 7 Days</option>
            </select>

            {/* Language Selector */}
            <button
              type="button"
              onClick={() => setSelectorOpen(true)}
              className={`h-9 px-2.5 rounded-xl border text-[12px] font-medium flex items-center gap-1.5 cursor-pointer ${
                dark ? 'bg-white/5 border-white/10 text-white' : 'bg-[#F4F7FB] border-[#E2E8F0] text-[#172B4D]'
              }`}
            >
              <Languages className="w-4 h-4 text-[#38BDF8]" />
              <span data-no-translate className="hidden md:inline">{currentLanguage.nativeName}</span>
            </button>

            {/* Dark / Light Mode Toggle */}
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              title={dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label="Toggle theme"
              className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer ${
                dark ? 'bg-white/5 border-white/10 text-[#FF8A3D]' : 'bg-[#F4F7FB] border-[#E2E8F0] text-[#102A43]'
              }`}
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Notifications Bell */}
            <button
              type="button"
              onClick={() => setActiveSection('notifications')}
              aria-label="Notifications"
              className={`relative w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer ${
                dark ? 'bg-white/5 border-white/10 text-white' : 'bg-[#F4F7FB] border-[#E2E8F0] text-[#102A43]'
              }`}
            >
              <Bell className="w-4 h-4" />
              {notifications.length > 0 && (
                <span className="absolute -top-1 -right-1 px-1.5 min-w-[18px] h-[18px] rounded-full bg-[#FF8A3D] text-[#102A43] text-[10px] font-bold flex items-center justify-center">
                  {Math.min(99, notifications.length)}
                </span>
              )}
            </button>

            {/* Refresh */}
            <button
              type="button"
              onClick={loadDashboardData}
              title="Refresh live data"
              className="w-9 h-9 rounded-xl bg-[#102A43] hover:bg-[#163656] text-white flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {/* Admin Pill */}
            <button
              type="button"
              onClick={() => setActiveSection('profile')}
              className={`hidden sm:flex items-center gap-2 pl-2 pr-3 h-9 rounded-xl border cursor-pointer ${
                dark ? 'bg-white/5 border-white/10' : 'bg-[#F4F7FB] border-[#E2E8F0]'
              }`}
            >
              <span className="w-6 h-6 rounded-full bg-[#102A43] text-white text-[10px] font-bold flex items-center justify-center">
                {(currentUser?.first_name || 'A').slice(0, 1).toUpperCase()}
              </span>
              <div className="text-left leading-none">
                <div className="text-[11px] font-semibold">{currentUser?.first_name || 'Admin'}</div>
                <div className="text-[10px] text-[#38BDF8]">{isSuperAdmin ? 'Super Admin' : 'Operations'}</div>
              </div>
            </button>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="p-4 sm:p-6 space-y-6 max-w-[1440px] w-full mx-auto">
          {errorMsg && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl flex items-center justify-between gap-2 text-[13px]">
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </span>
              <button type="button" onClick={() => setErrorMsg('')} className="text-xs underline cursor-pointer">
                Dismiss
              </button>
            </div>
          )}

          {actionMsg && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl flex items-center justify-between gap-2 text-[13px]">
              <span className="flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span>{actionMsg}</span>
              </span>
              <button type="button" onClick={() => setActionMsg('')} className="text-xs underline cursor-pointer">
                Dismiss
              </button>
            </div>
          )}

          {/* 1. DASHBOARD OVERVIEW */}
          {activeSection === 'dashboard' && stats && (
            <div className="space-y-6">
              {/* Top 4 KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className={`rounded-2xl border p-5 flex items-center gap-4 shadow-xs ${cardClass}`}>
                  <div className="w-12 h-12 rounded-xl bg-[#0066CC] text-white flex items-center justify-center shrink-0">
                    <Ticket className="w-6 h-6" strokeWidth={1.75} />
                  </div>
                  <div>
                    <div className={`text-[12px] font-medium ${mutedText}`}>Total Bookings</div>
                    <div className="text-[24px] font-mono font-bold tabular-nums">{stats.total_all_bookings}</div>
                    <div className="text-[11px] text-emerald-600 font-medium">
                      {stats.total_rail_bookings} Train · {stats.total_bus_bookings} Bus · {stats.total_ride_bookings} Ride
                    </div>
                  </div>
                </div>

                <div className={`rounded-2xl border p-5 flex items-center gap-4 shadow-xs ${cardClass}`}>
                  <div className="w-12 h-12 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <IndianRupee className="w-6 h-6" strokeWidth={1.75} />
                  </div>
                  <div>
                    <div className={`text-[12px] font-medium ${mutedText}`}>Total Revenue</div>
                    <div className="text-[24px] font-mono font-bold tabular-nums">
                      ₹{Number(stats.total_revenue || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Net: ₹{Number(stats.net_revenue || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </div>
                  </div>
                </div>

                <div className={`rounded-2xl border p-5 flex items-center gap-4 shadow-xs ${cardClass}`}>
                  <div className="w-12 h-12 rounded-xl bg-[#6366F1] text-white flex items-center justify-center shrink-0">
                    <Clock className="w-6 h-6" strokeWidth={1.75} />
                  </div>
                  <div>
                    <div className={`text-[12px] font-medium ${mutedText}`}>Pending / Active</div>
                    <div className="text-[24px] font-mono font-bold tabular-nums">{stats.pending_bookings}</div>
                    <div className="text-[11px] text-amber-600 font-medium">
                      {stats.open_support_cases} open support cases
                    </div>
                  </div>
                </div>

                <div className={`rounded-2xl border p-5 flex items-center gap-4 shadow-xs ${cardClass}`}>
                  <div className="w-12 h-12 rounded-xl bg-[#FF8A3D] text-white flex items-center justify-center shrink-0">
                    <Users className="w-6 h-6" strokeWidth={1.75} />
                  </div>
                  <div>
                    <div className={`text-[12px] font-medium ${mutedText}`}>Total Users</div>
                    <div className="text-[24px] font-mono font-bold tabular-nums">{stats.total_users}</div>
                    <div className="text-[11px] text-slate-500">
                      {stats.total_customers} Customers · {stats.total_drivers} Drivers
                    </div>
                  </div>
                </div>
              </div>

              {/* Middle Split: Recent Bookings Table (Left 8) + Charts (Right 4) */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                <div className={`xl:col-span-8 rounded-2xl border p-5 space-y-4 shadow-xs ${cardClass}`}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-[16px] font-semibold">Recent Bookings</h2>
                    <div className="flex flex-wrap gap-1.5 text-[12px]">
                      {[
                        { id: 'all', label: 'All Bookings' },
                        { id: 'train', label: 'Train' },
                        { id: 'bus', label: 'Bus' },
                        { id: 'ride', label: 'Ride' },
                      ].map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setBookingFilterTab(t.id)}
                          className={`px-3 py-1 rounded-lg border font-medium cursor-pointer ${
                            bookingFilterTab === t.id
                              ? 'bg-[#102A43] border-[#102A43] text-white'
                              : `${subSurfaceClass}`
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={bookingSearch}
                        onChange={(e) => setBookingSearch(e.target.value)}
                        placeholder="Search by PNR / Ref / Customer..."
                        className={`w-full h-9 rounded-xl border pl-9 pr-3 text-[13px] ${subSurfaceClass}`}
                      />
                    </div>
                    <select
                      value={bookingStatusFilter}
                      onChange={(e) => setBookingStatusFilter(e.target.value)}
                      className={`h-9 rounded-xl border px-3 text-[12.5px] ${subSurfaceClass}`}
                    >
                      <option value="ALL">All Status</option>
                      <option value="confirmed">Confirmed</option>
                      <option value="completed">Completed</option>
                      <option value="pending_payment">Pending</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[12.5px]">
                      <thead className={`border-b ${dark ? 'border-white/10 text-slate-400' : 'border-[#E2E8F0] text-slate-500'}`}>
                        <tr>
                          <th className="py-2.5 px-2 font-semibold">Ref / PNR</th>
                          <th className="py-2.5 px-2 font-semibold">Customer</th>
                          <th className="py-2.5 px-2 font-semibold">Service</th>
                          <th className="py-2.5 px-2 font-semibold">Date</th>
                          <th className="py-2.5 px-2 font-semibold">Amount</th>
                          <th className="py-2.5 px-2 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${dark ? 'divide-white/10' : 'divide-[#E2E8F0]'}`}>
                        {filteredBookings.slice(0, 8).map((row) => (
                          <tr key={row.id} className={dark ? 'hover:bg-white/5' : 'hover:bg-[#F8FAFC]'}>
                            <td className="py-2.5 px-2 font-mono font-semibold">{row.ref}</td>
                            <td className="py-2.5 px-2">
                              <div className="font-medium truncate max-w-[140px]">{row.customerName}</div>
                              <div className={`text-[11px] truncate max-w-[140px] ${mutedText}`}>{row.customerEmail}</div>
                            </td>
                            <td className="py-2.5 px-2">
                              <div className="font-medium">{row.serviceLabel}</div>
                              <div className={`text-[11px] truncate max-w-[160px] ${mutedText}`}>{row.route}</div>
                            </td>
                            <td className="py-2.5 px-2 font-mono text-[11.5px]">{row.date}</td>
                            <td className="py-2.5 px-2 font-mono font-semibold tabular-nums">₹{row.amount.toFixed(0)}</td>
                            <td className="py-2.5 px-2">
                              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border capitalize ${statusBadge(row.status)}`}>
                                {row.status.replace('_', ' ')}
                              </span>
                            </td>
                          </tr>
                        ))}
                        {filteredBookings.length === 0 && (
                          <tr>
                            <td colSpan={6} className="py-8 text-center text-slate-500">
                              No bookings match the current filter.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="xl:col-span-4 space-y-6">
                  <RevenueDonutChart serviceRevenue={analytics?.service_revenue || []} dark={dark} />
                  <RevenueTrendAreaChart
                    dailySeries={analytics?.daily_series || []}
                    monthlySeries={analytics?.monthly_series || []}
                    dark={dark}
                  />
                </div>
              </div>

              {/* Bottom Row: Bookings by Service + Popular Routes */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className={`lg:col-span-6 rounded-2xl border p-5 space-y-4 shadow-xs ${cardClass}`}>
                  <h3 className="text-[15px] font-semibold">Bookings by Service</h3>
                  <div className="grid grid-cols-3 gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveSection('bookings_train')}
                      className={`p-4 rounded-xl border text-center cursor-pointer transition-colors ${subSurfaceClass}`}
                    >
                      <Train className="w-6 h-6 text-[#0066CC] mx-auto mb-1.5" />
                      <div className="text-[12px] font-medium">Trains</div>
                      <div className="text-[22px] font-mono font-bold text-[#0066CC]">{stats.total_rail_bookings}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSection('bookings_bus')}
                      className={`p-4 rounded-xl border text-center cursor-pointer transition-colors ${subSurfaceClass}`}
                    >
                      <Bus className="w-6 h-6 text-[#FF8A3D] mx-auto mb-1.5" />
                      <div className="text-[12px] font-medium">Buses</div>
                      <div className="text-[22px] font-mono font-bold text-[#FF8A3D]">{stats.total_bus_bookings}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSection('bookings_ride')}
                      className={`p-4 rounded-xl border text-center cursor-pointer transition-colors ${subSurfaceClass}`}
                    >
                      <Car className="w-6 h-6 text-emerald-600 mx-auto mb-1.5" />
                      <div className="text-[12px] font-medium">Rides</div>
                      <div className="text-[22px] font-mono font-bold text-emerald-600">{stats.total_ride_bookings}</div>
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-6">
                  <PopularRoutesCard routes={stats.popular_routes || []} dark={dark} />
                </div>
              </div>
            </div>
          )}

          {/* 2. USER MANAGEMENT */}
          {activeSection === 'users' && (
            <div className={`rounded-2xl border p-5 space-y-4 shadow-xs ${cardClass}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-[18px] font-semibold">User Management ({filteredUsers.length})</h2>
                  <p className={`text-[12px] ${mutedText}`}>
                    Search users, inspect booking history, verify accounts, manage status, and unlock lockouts
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search name, email, phone..."
                    className={`h-9 rounded-xl border px-3 text-[13px] ${subSurfaceClass}`}
                  />
                  <select
                    value={userRoleFilter}
                    onChange={(e) => setUserRoleFilter(e.target.value)}
                    className={`h-9 rounded-xl border px-3 text-[13px] ${subSurfaceClass}`}
                  >
                    <option value="ALL">All Roles</option>
                    <option value="customer">Customer</option>
                    <option value="driver">Driver</option>
                    <option value="operations_agent">Operations</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12.5px]">
                  <thead className={`border-b ${dark ? 'border-white/10 text-slate-400' : 'border-[#E2E8F0] text-slate-500'}`}>
                    <tr>
                      <th className="py-2.5 px-2">User</th>
                      <th className="py-2.5 px-2">Role</th>
                      <th className="py-2.5 px-2">Phone</th>
                      <th className="py-2.5 px-2">Verified</th>
                      <th className="py-2.5 px-2">Status</th>
                      <th className="py-2.5 px-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? 'divide-white/10' : 'divide-[#E2E8F0]'}`}>
                    {filteredUsers.map((u) => (
                      <tr key={u.id}>
                        <td className="py-2.5 px-2">
                          <div className="font-semibold">{`${u.first_name || ''} ${u.last_name || ''}`.trim() || u.username}</div>
                          <div className={`text-[11px] font-mono ${mutedText}`}>{u.email}</div>
                        </td>
                        <td className="py-2.5 px-2 capitalize font-mono text-[11px]">{u.role.replace('_', ' ')}</td>
                        <td className="py-2.5 px-2 font-mono">{u.phone || '—'}</td>
                        <td className="py-2.5 px-2">
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${u.is_verified ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                            {u.is_verified ? 'Verified' : 'Unverified'}
                          </span>
                        </td>
                        <td className="py-2.5 px-2">
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border capitalize ${statusBadge(u.status)}`}>
                            {u.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleInspectUser(u)}
                              className="px-2.5 py-1 rounded-lg bg-[#102A43] text-white text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" /> History
                            </button>
                            {isSuperAdmin && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleUserMutation(u.id, { is_verified: !u.is_verified })}
                                  className="px-2.5 py-1 rounded-lg bg-sky-50 text-[#102A43] border border-sky-200 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3 h-3" /> {u.is_verified ? 'Unverify' : 'Verify'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUserMutation(u.id, { status: u.status === 'active' ? 'suspended' : 'active' })}
                                  className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                                >
                                  <Ban className="w-3 h-3" /> {u.status === 'active' ? 'Suspend' : 'Activate'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUserMutation(u.id, { unlock: true })}
                                  className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 text-[11px] cursor-pointer"
                                  title="Clear 3-hour login lock"
                                >
                                  <Unlock className="w-3 h-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 3. BOOKING MANAGEMENT */}
          {activeSection.startsWith('bookings') && (
            <div className={`rounded-2xl border p-5 space-y-4 shadow-xs ${cardClass}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[18px] font-semibold">
                  Booking Management ({filteredBookings.length})
                </h2>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={bookingSearch}
                    onChange={(e) => setBookingSearch(e.target.value)}
                    placeholder="Search PNR, ref, route..."
                    className={`h-9 rounded-xl border px-3 text-[13px] ${subSurfaceClass}`}
                  />
                  <select
                    value={bookingStatusFilter}
                    onChange={(e) => setBookingStatusFilter(e.target.value)}
                    className={`h-9 rounded-xl border px-3 text-[13px] ${subSurfaceClass}`}
                  >
                    <option value="ALL">All Status</option>
                    <option value="confirmed">Confirmed</option>
                    <option value="pending_payment">Pending Payment</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12.5px]">
                  <thead className={`border-b ${dark ? 'border-white/10 text-slate-400' : 'border-[#E2E8F0] text-slate-500'}`}>
                    <tr>
                      <th className="py-2.5 px-2">Ref / PNR</th>
                      <th className="py-2.5 px-2">Service &amp; Route</th>
                      <th className="py-2.5 px-2">Customer</th>
                      <th className="py-2.5 px-2">Amount</th>
                      <th className="py-2.5 px-2">Status</th>
                      <th className="py-2.5 px-2">Manage</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${dark ? 'divide-white/10' : 'divide-[#E2E8F0]'}`}>
                    {filteredBookings.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2.5 px-2 font-mono font-semibold">{row.ref}</td>
                        <td className="py-2.5 px-2">
                          <div className="font-semibold">{row.serviceLabel} · {row.detail}</div>
                          <div className={`text-[11px] ${mutedText}`}>{row.route}</div>
                        </td>
                        <td className="py-2.5 px-2">{row.customerName}</td>
                        <td className="py-2.5 px-2 font-mono font-semibold">₹{row.amount.toFixed(2)}</td>
                        <td className="py-2.5 px-2">
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border capitalize ${statusBadge(row.status)}`}>
                            {row.status.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-2.5 px-2">
                          {row.kind !== 'ride' && (
                            <div className="flex gap-1.5">
                              {row.status !== 'confirmed' && (
                                <button
                                  type="button"
                                  onClick={() => handleBookingStatusChange(row.kind, row.ref, 'confirmed')}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-medium cursor-pointer"
                                >
                                  Confirm
                                </button>
                              )}
                              {row.status !== 'cancelled' && (
                                <button
                                  type="button"
                                  onClick={() => handleBookingStatusChange(row.kind, row.ref, 'cancelled')}
                                  className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-medium cursor-pointer"
                                >
                                  Cancel
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 4. PAYMENT & REFUND MANAGEMENT */}
          {activeSection === 'payments' && (
            <div className="space-y-6">
              <div className={`rounded-2xl border p-5 space-y-4 shadow-xs ${cardClass}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[18px] font-semibold">Payment Management ({filteredPayments.length})</h2>
                    <p className={`text-[12px] ${mutedText}`}>Successful, pending, failed, and refunded transactions</p>
                  </div>
                  <select
                    value={paymentStatusFilter}
                    onChange={(e) => setPaymentStatusFilter(e.target.value)}
                    className={`h-9 rounded-xl border px-3 text-[13px] ${subSurfaceClass}`}
                  >
                    <option value="ALL">All Status</option>
                    <option value="captured">Captured (Success)</option>
                    <option value="pending">Pending</option>
                    <option value="failed">Failed</option>
                    <option value="refunded">Refunded</option>
                  </select>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[12.5px]">
                    <thead className={`border-b ${dark ? 'border-white/10 text-slate-400' : 'border-[#E2E8F0] text-slate-500'}`}>
                      <tr>
                        <th className="py-2.5 px-2">Order ID</th>
                        <th className="py-2.5 px-2">Provider / Payment ID</th>
                        <th className="py-2.5 px-2">Amount</th>
                        <th className="py-2.5 px-2">Status</th>
                        <th className="py-2.5 px-2">Action</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${dark ? 'divide-white/10' : 'divide-[#E2E8F0]'}`}>
                      {filteredPayments.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2.5 px-2 font-mono font-semibold">{p.provider_order_id}</td>
                          <td className="py-2.5 px-2 font-mono text-[11px]">{p.provider} · {p.provider_payment_id || '—'}</td>
                          <td className="py-2.5 px-2 font-mono font-semibold">₹{Number(p.amount).toFixed(2)}</td>
                          <td className="py-2.5 px-2">
                            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border capitalize ${statusBadge(p.status)}`}>
                              {p.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-2">
                            {isSuperAdmin && p.status === 'captured' && (
                              <button
                                type="button"
                                onClick={() => handleProcessRefund(p)}
                                className="px-2.5 py-1 rounded-lg bg-[#FF8A3D] text-[#102A43] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" /> Issue Refund
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Refunds + Merchant UPI Settlement */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className={`rounded-2xl border p-5 space-y-3 shadow-xs ${cardClass}`}>
                  <h3 className="text-[15px] font-semibold">Refund Ledger ({refunds.length})</h3>
                  {refunds.length === 0 ? (
                    <div className="py-6 text-center text-[13px] text-slate-500">No refunds issued yet.</div>
                  ) : (
                    <div className="space-y-2">
                      {refunds.map((rf) => (
                        <div key={rf.id} className={`p-3 rounded-xl border text-[12px] flex justify-between ${subSurfaceClass}`}>
                          <div>
                            <div className="font-mono font-semibold">{rf.provider_refund_id}</div>
                            <div className={mutedText}>{rf.reason}</div>
                          </div>
                          <div className="text-right font-mono font-bold">₹{rf.amount.toFixed(2)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className={`rounded-2xl border p-5 space-y-3 shadow-xs ${cardClass}`}>
                  <h3 className="text-[15px] font-semibold">Merchant UPI Settlement ({merchantUpiId})</h3>
                  <form onSubmit={handleRecordUpiSettlement} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      value={newUtr}
                      onChange={(e) => setNewUtr(e.target.value)}
                      placeholder="12-digit UTR"
                      className={`h-9 rounded-xl border px-3 text-[12px] font-mono ${subSurfaceClass}`}
                    />
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={newAmt}
                      onChange={(e) => setNewAmt(e.target.value)}
                      placeholder="Amount ₹"
                      className={`h-9 rounded-xl border px-3 text-[12px] font-mono ${subSurfaceClass}`}
                    />
                    <button
                      type="submit"
                      disabled={recordingSettlement}
                      className="h-9 rounded-xl bg-[#102A43] text-white text-[12px] font-semibold cursor-pointer"
                    >
                      {recordingSettlement ? 'Saving...' : 'Record UTR'}
                    </button>
                  </form>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {upiSettlements.slice(0, 8).map((u) => (
                      <div key={u.id} className={`px-3 py-2 rounded-lg border text-[12px] flex justify-between ${subSurfaceClass}`}>
                        <span className="font-mono">{u.utr_number}</span>
                        <span className="font-mono font-semibold">₹{u.amount.toFixed(2)} · {u.status}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 5. TRAIN MANAGEMENT */}
          {activeSection === 'trains' && railInventory && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className={`rounded-2xl border p-4 ${cardClass}`}>
                  <div className={`text-[12px] ${mutedText}`}>Active Trains</div>
                  <div className="text-[22px] font-mono font-bold">{railInventory.summary.total_trains}</div>
                </div>
                <div className={`rounded-2xl border p-4 ${cardClass}`}>
                  <div className={`text-[12px] ${mutedText}`}>Railway Stations</div>
                  <div className="text-[22px] font-mono font-bold">{railInventory.summary.total_stations}</div>
                </div>
                <div className={`rounded-2xl border p-4 ${cardClass}`}>
                  <div className={`text-[12px] ${mutedText}`}>Rail Bookings</div>
                  <div className="text-[22px] font-mono font-bold">{railInventory.summary.rail_bookings_count}</div>
                </div>
                <div className={`rounded-2xl border p-4 ${cardClass}`}>
                  <div className={`text-[12px] ${mutedText}`}>RailRadar API Status</div>
                  <div className={`text-[14px] font-semibold mt-1 ${railInventory.summary.railradar_configured ? 'text-emerald-600' : 'text-amber-600'}`}>
                    {railInventory.summary.railradar_configured ? 'Connected (Live Key)' : 'Not Configured'}
                  </div>
                </div>
              </div>

              <div className={`rounded-2xl border p-5 space-y-4 ${cardClass}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-[17px] font-semibold">Trains &amp; Class Availability</h2>
                  <input
                    type="text"
                    value={railInvSearch}
                    onChange={(e) => handleSearchRailInventory(e.target.value)}
                    placeholder="Filter train number or name..."
                    className={`h-9 rounded-xl border px-3 text-[13px] ${subSurfaceClass}`}
                  />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[12.5px]">
                    <thead className={`border-b ${dark ? 'border-white/10 text-slate-400' : 'border-[#E2E8F0] text-slate-500'}`}>
                      <tr>
                        <th className="py-2 px-2">Train</th>
                        <th className="py-2 px-2">Route</th>
                        <th className="py-2 px-2">Timing</th>
                        <th className="py-2 px-2">Class Availability &amp; Fare</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${dark ? 'divide-white/10' : 'divide-[#E2E8F0]'}`}>
                      {railInventory.trains.map((tr) => (
                        <tr key={tr.id}>
                          <td className="py-2.5 px-2 font-mono font-semibold">{tr.train_number} · {tr.name}</td>
                          <td className="py-2.5 px-2">{tr.origin} → {tr.destination}</td>
                          <td className="py-2.5 px-2 font-mono">{tr.departure_time} - {tr.arrival_time} ({tr.duration_hours}h)</td>
                          <td className="py-2.5 px-2">
                            <div className="flex flex-wrap gap-1.5">
                              {tr.classes.map((c) => (
                                <span key={c.class_code} className={`text-[11px] font-mono px-2 py-0.5 rounded border ${subSurfaceClass}`}>
                                  {c.class_code}: {c.available_seats} (₹{c.base_fare})
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 6. BUS MANAGEMENT */}
          {activeSection === 'buses' && busInventory && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className={`rounded-2xl border p-4 ${cardClass}`}>
                  <div className={`text-[12px] ${mutedText}`}>Bus Operators</div>
                  <div className="text-[22px] font-mono font-bold">{busInventory.summary.total_operators}</div>
                </div>
                <div className={`rounded-2xl border p-4 ${cardClass}`}>
                  <div className={`text-[12px] ${mutedText}`}>Active Routes</div>
                  <div className="text-[22px] font-mono font-bold">{busInventory.summary.total_routes}</div>
                </div>
                <div className={`rounded-2xl border p-4 ${cardClass}`}>
                  <div className={`text-[12px] ${mutedText}`}>Trip Schedules</div>
                  <div className="text-[22px] font-mono font-bold">{busInventory.summary.total_trips}</div>
                </div>
                <div className={`rounded-2xl border p-4 ${cardClass}`}>
                  <div className={`text-[12px] ${mutedText}`}>Available / Booked Seats</div>
                  <div className="text-[22px] font-mono font-bold">
                    {busInventory.summary.available_seats} / {busInventory.summary.booked_seats}
                  </div>
                </div>
              </div>

              <div className={`rounded-2xl border p-5 space-y-4 ${cardClass}`}>
                <h2 className="text-[17px] font-semibold">Scheduled Bus Trips &amp; Seat Availability</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[12.5px]">
                    <thead className={`border-b ${dark ? 'border-white/10 text-slate-400' : 'border-[#E2E8F0] text-slate-500'}`}>
                      <tr>
                        <th className="py-2 px-2">Trip</th>
                        <th className="py-2 px-2">Operator</th>
                        <th className="py-2 px-2">Route</th>
                        <th className="py-2 px-2">Fare</th>
                        <th className="py-2 px-2">Seats</th>
                        <th className="py-2 px-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${dark ? 'divide-white/10' : 'divide-[#E2E8F0]'}`}>
                      {busInventory.trips.map((tr) => (
                        <tr key={tr.id}>
                          <td className="py-2.5 px-2 font-mono font-semibold">{tr.trip_number}</td>
                          <td className="py-2.5 px-2">{tr.operator_name}</td>
                          <td className="py-2.5 px-2">{tr.route}</td>
                          <td className="py-2.5 px-2 font-mono">₹{tr.base_fare.toFixed(0)}</td>
                          <td className="py-2.5 px-2 font-mono">{tr.available_seats}/{tr.total_seats}</td>
                          <td className="py-2.5 px-2 capitalize">{tr.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 7. RIDE MANAGEMENT */}
          {activeSection === 'rides' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className={`rounded-2xl border p-5 space-y-3 ${cardClass}`}>
                <h2 className="text-[17px] font-semibold">Ride Requests &amp; Active Rides ({rides.length})</h2>
                <div className="space-y-2.5 max-h-[480px] overflow-y-auto">
                  {rides.map((r) => (
                    <div key={r.id} className={`p-3.5 rounded-xl border text-[12.5px] space-y-1 ${subSurfaceClass}`}>
                      <div className="flex justify-between font-semibold">
                        <span className="font-mono">{r.ride_reference}</span>
                        <span className="font-mono">₹{Number(r.final_fare || r.quoted_fare).toFixed(0)} · {r.status}</span>
                      </div>
                      <div className={mutedText}>{r.pickup_address} → {r.drop_address}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className={`rounded-2xl border p-5 space-y-3 ${cardClass}`}>
                <h2 className="text-[17px] font-semibold">Driver Fleet ({drivers.length})</h2>
                <div className="space-y-2.5 max-h-[480px] overflow-y-auto">
                  {drivers.map((d) => (
                    <div key={d.id} className={`p-3.5 rounded-xl border text-[12.5px] flex justify-between items-center ${subSurfaceClass}`}>
                      <div>
                        <div className="font-semibold">{d.user?.first_name} {d.user?.last_name}</div>
                        <div className={`font-mono text-[11px] ${mutedText}`}>
                          {d.vehicle?.model_name} ({d.vehicle?.registration_reference}) · ★ {d.rating_summary}
                        </div>
                      </div>
                      <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${d.is_available ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                        {d.is_available ? 'Online' : 'Offline'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 8. REPORTS & ANALYTICS */}
          {activeSection === 'reports' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <RevenueDonutChart serviceRevenue={analytics?.service_revenue || []} dark={dark} />
                <RevenueTrendAreaChart
                  dailySeries={analytics?.daily_series || []}
                  monthlySeries={analytics?.monthly_series || []}
                  dark={dark}
                />
              </div>
              <PopularRoutesCard routes={stats?.popular_routes || []} dark={dark} />
              <AdminAnalyticsCharts analytics={analytics} datasetFilter="all" />
            </div>
          )}

          {/* 9. NOTIFICATIONS */}
          {activeSection === 'notifications' && (
            <div className={`rounded-2xl border p-5 space-y-3 ${cardClass}`}>
              <h2 className="text-[17px] font-semibold">Platform Notifications Outbox ({notifications.length})</h2>
              <div className="space-y-2">
                {notifications.map((n) => (
                  <div key={n.id} className={`p-3.5 rounded-xl border text-[12.5px] space-y-1 ${subSurfaceClass}`}>
                    <div className="flex justify-between font-semibold">
                      <span>[{n.channel?.toUpperCase()}] {n.title}</span>
                      <span className="font-mono text-[11px]">{n.status}</span>
                    </div>
                    <div className={mutedText}>To: {n.recipient} · {n.delivery_result}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* CUSTOMER SUPPORT */}
          {activeSection === 'support' && (
            <div className={`rounded-2xl border p-5 space-y-3 ${cardClass}`}>
              <h2 className="text-[17px] font-semibold">Customer Support Cases ({supportCases.length})</h2>
              <div className="space-y-2.5">
                {supportCases.map((c) => (
                  <div key={c.case_number} className={`p-4 rounded-xl border flex flex-wrap justify-between items-center gap-3 ${subSurfaceClass}`}>
                    <div>
                      <div className="font-semibold text-[14px]">{c.case_number} — {c.subject}</div>
                      <div className={`text-[12px] ${mutedText}`}>{c.description}</div>
                    </div>
                    {c.status !== 'resolved' ? (
                      <button
                        type="button"
                        onClick={() => resolveCase(c.case_number)}
                        className="px-3.5 py-1.5 rounded-xl bg-[#102A43] text-white text-[12px] font-semibold cursor-pointer"
                      >
                        Resolve Case
                      </button>
                    ) : (
                      <span className="text-[12px] font-semibold text-emerald-600">Resolved</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* AUDIT LOGS */}
          {activeSection === 'audit' && (
            <div className={`rounded-2xl border p-5 space-y-3 ${cardClass}`}>
              <h2 className="text-[17px] font-semibold">Security &amp; Operations Audit Logs ({auditLogs.length})</h2>
              <div className="space-y-2 max-h-[520px] overflow-y-auto">
                {auditLogs.map((log) => (
                  <div key={log.id} className={`p-3 rounded-xl border text-[12px] flex flex-wrap justify-between gap-2 ${subSurfaceClass}`}>
                    <div>
                      <span className="font-mono font-semibold text-[#38BDF8]">{log.action}</span> · {log.resource_type} #{log.resource_id}
                      <div className={mutedText}>{log.actor_email || 'System'}</div>
                    </div>
                    <span className="font-mono text-[11px]">{new Date(log.created_at).toLocaleString('en-IN')}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ADMIN PROFILE */}
          {activeSection === 'profile' && (
            <MyProfilePage
              currentUser={currentUser}
              initialSection="overview"
              navigate={navigate}
              onUserUpdate={onUserUpdate}
              onLogout={onLogout}
            />
          )}

          {/* SETTINGS */}
          {activeSection === 'settings' && (
            <div className={`rounded-2xl border p-6 space-y-6 ${cardClass}`}>
              <h2 className="text-[18px] font-semibold">Admin Portal Settings</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className={`p-4 rounded-xl border space-y-3 ${subSurfaceClass}`}>
                  <div className="font-semibold text-[14px]">Appearance Mode</div>
                  <p className={`text-[12px] ${mutedText}`}>Switch between Light SaaS view and Dark console view.</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setDark(false)}
                      className={`px-4 h-9 rounded-xl border text-[12px] font-semibold cursor-pointer ${!dark ? 'bg-[#102A43] text-white border-[#102A43]' : ''}`}
                    >
                      Light Mode
                    </button>
                    <button
                      type="button"
                      onClick={() => setDark(true)}
                      className={`px-4 h-9 rounded-xl border text-[12px] font-semibold cursor-pointer ${dark ? 'bg-[#FF8A3D] text-[#102A43] border-[#FF8A3D]' : ''}`}
                    >
                      Dark Mode
                    </button>
                  </div>
                </div>

                <div className={`p-4 rounded-xl border space-y-3 ${subSurfaceClass}`}>
                  <div className="font-semibold text-[14px]">Language Preference</div>
                  <p className={`text-[12px] ${mutedText}`}>Current: {currentLanguage.name} ({currentLanguage.nativeName})</p>
                  <div className="flex flex-wrap gap-1.5">
                    {SUPPORTED_LANGUAGES.slice(0, 6).map((l) => (
                      <button
                        key={l.code}
                        type="button"
                        onClick={() => setLang(l.code)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${lang === l.code ? 'bg-[#102A43] text-white border-[#102A43]' : ''}`}
                      >
                        {l.nativeName}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setSelectorOpen(true)}
                      className="px-2.5 py-1 rounded-lg bg-[#FF8A3D] text-[#102A43] text-[11px] font-semibold cursor-pointer"
                    >
                      All 12 Languages...
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* User Booking History Modal */}
      {inspectedUser && (
        <div className="fixed inset-0 bg-[#102A43]/65 z-[110] flex items-center justify-center p-4" onClick={() => setInspectedUser(null)}>
          <div className="bg-white text-[#172B4D] rounded-2xl max-w-2xl w-full p-6 space-y-4 max-h-[85vh] overflow-y-auto shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <div>
                <h3 className="text-[16px] font-bold">{inspectedUser.first_name} {inspectedUser.last_name} ({inspectedUser.email})</h3>
                <p className="text-[12px] text-slate-500">Role: {inspectedUser.role} · Wallet: ₹{inspectedUser.wallet_balance}</p>
              </div>
              <button type="button" onClick={() => setInspectedUser(null)} className="cursor-pointer p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            {!inspectedUserHistory ? (
              <div className="py-6 text-center text-[13px] text-slate-500">Loading booking history...</div>
            ) : (
              <div className="space-y-3 text-[12.5px]">
                <div className="font-semibold">Train Bookings ({inspectedUserHistory.rail_bookings?.length || 0})</div>
                {(inspectedUserHistory.rail_bookings || []).map((rb) => (
                  <div key={rb.id} className="p-2.5 rounded-lg bg-[#F4F7FB] border border-[#E2E8F0] flex justify-between">
                    <span className="font-mono">{rb.pnr_number}</span>
                    <span>₹{rb.total_amount} · {rb.status}</span>
                  </div>
                ))}
                <div className="font-semibold pt-2">Bus Bookings ({inspectedUserHistory.bus_bookings?.length || 0})</div>
                {(inspectedUserHistory.bus_bookings || []).map((b) => (
                  <div key={b.id} className="p-2.5 rounded-lg bg-[#F4F7FB] border border-[#E2E8F0] flex justify-between">
                    <span className="font-mono">{b.booking_reference}</span>
                    <span>₹{b.total_amount} · {b.status}</span>
                  </div>
                ))}
                <div className="font-semibold pt-2">Rides ({inspectedUserHistory.rides?.length || 0})</div>
                {(inspectedUserHistory.rides || []).map((r) => (
                  <div key={r.id} className="p-2.5 rounded-lg bg-[#F4F7FB] border border-[#E2E8F0] flex justify-between">
                    <span className="font-mono">{r.ride_reference}</span>
                    <span>₹{r.final_fare || r.quoted_fare} · {r.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <LanguageSelectorModal isOpen={selectorOpen} onClose={() => setSelectorOpen(false)} />
    </div>
  );
}
