import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Train as TrainIcon,
  Search,
  Calendar,
  ArrowLeftRight,
  Check,
  AlertCircle,
  X,
  Utensils,
  FileText,
  Printer,
  Radio,
  LayoutGrid,
  Filter,
  Mail,
  Download,
  ShieldCheck,
  Clock,
} from 'lucide-react';
import { railApi, authApi, downloadAuthenticatedFile } from '../api';
import CityAutocomplete from './CityAutocomplete';
import RailReservationModal from './RailReservationModal';
import IrctcVerifyModal from './IrctcVerifyModal';
import VerifiedPaymentSection from './VerifiedPaymentSection';
import {
  LiveStationPanel,
  RetiringRoomPanel,
  RefundAndMadadPanel,
} from './RailServicesPanels';

const QUOTAS = [
  { code: 'GN', label: 'General (GN)' },
  { code: 'TQ', label: 'Tatkal (TQ)' },
  { code: 'PT', label: 'Premium Tatkal (PT)' },
  { code: 'LD', label: 'Ladies (LD)' },
  { code: 'SS', label: 'Lower Berth / Sr. Citizen (SS)' },
  { code: 'DP', label: 'Duty Pass / Defence (DP)' },
  { code: 'HP', label: 'Divyaangjan (HP)' },
  { code: 'FT', label: 'Foreign Tourist (FT)' },
];

const WEEK_DAYS = [
  { key: 'Mon', short: 'M' },
  { key: 'Tue', short: 'T' },
  { key: 'Wed', short: 'W' },
  { key: 'Thu', short: 'T' },
  { key: 'Fri', short: 'F' },
  { key: 'Sat', short: 'S' },
  { key: 'Sun', short: 'S' },
];

const ALL_CLASSES = ['ALL', '1A', 'EC', '2A', '3A', '3E', 'CC', 'FC', 'SL', '2S'];

export default function RailBooking({ currentUser, onUserUpdate, onViewBookings }) {
  const [subTab, setSubTab] = useState('search');
  const [showIrctcVerifyModal, setShowIrctcVerifyModal] = useState(false);
  const [pendingBookContext, setPendingBookContext] = useState(null);
  const [stations, setStations] = useState([]);
  const [totalStationsCount, setTotalStationsCount] = useState(8988);
  const [totalTrainsCount, setTotalTrainsCount] = useState(5215);
  const [trainSearchSource, setTrainSearchSource] = useState('local_schedule');

  // Search form state
  const [fromStation, setFromStation] = useState('New Delhi (NDLS)');
  const [toStation, setToStation] = useState('Mumbai Central (MMCT)');
  const [travelDate, setTravelDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().split('T')[0];
  });
  const [flexibleDate, setFlexibleDate] = useState(true);
  const [concession, setConcession] = useState(false);
  const [currentAvail, setCurrentAvail] = useState(false);
  const [quota, setQuota] = useState('GN');

  // Filter & Sort state
  const [classFilter, setClassFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [depWindow, setDepWindow] = useState('ALL');
  const [sortBy, setSortBy] = useState('departure');

  const [trains, setTrains] = useState([]);
  const [totalMatched, setTotalMatched] = useState(0);
  const [connectingOptions, setConnectingOptions] = useState([]);
  const [trainSuggestions, setTrainSuggestions] = useState([]);
  const [loading, setLoading] = useState(false);

  const [expandedClassMap, setExpandedClassMap] = useState({});
  const [bookingContext, setBookingContext] = useState(null);
  const [confirmedPnr, setConfirmedPnr] = useState(null);
  const [latestRailTicketOnPage, setLatestRailTicketOnPage] = useState(null);

  // Schedule Modal & NTES Tab
  const [scheduleTrain, setScheduleTrain] = useState(null);
  const [scheduleScope, setScheduleScope] = useState('journey'); // 'journey' | 'full'
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleSearchQuery, setScheduleSearchQuery] = useState('12952 — Mumbai Central Tejas Rajdhani Express');
  const [liveStatusData, setLiveStatusData] = useState(null);
  const [liveLoading, setLiveLoading] = useState(false);

  // Chart / Vacant Berth Map
  const [chartTrainQuery, setChartTrainQuery] = useState('12952 — Mumbai Central Tejas Rajdhani Express');
  const [chartTrainNum, setChartTrainNum] = useState('12952');
  const [chartClassCode, setChartClassCode] = useState('3A');
  const [chartCoach, setChartCoach] = useState('');
  const [chartData, setChartData] = useState(null);
  const [chartLoading, setChartLoading] = useState(false);

  // PNR & Ticket Actions
  const [pnrInput, setPnrInput] = useState('4829103847');
  const [pnrResult, setPnrResult] = useState(null);
  const [pnrLoading, setPnrLoading] = useState(false);
  const [myRailBookings, setMyRailBookings] = useState([]);
  const [selectedCancelPaxIds, setSelectedCancelPaxIds] = useState([]);
  const [newBoardingCode, setNewBoardingCode] = useState('');
  const [vikalpInput, setVikalpInput] = useState('12954, 12926');
  const [tdrReason, setTdrReason] = useState('Train Late More Than 3 Hours and Passenger Not Travelled');
  const [tdrReasonsList, setTdrReasonsList] = useState([]);
  const [actionMsg, setActionMsg] = useState('');

  // E-Catering
  const [cateringMenu, setCateringMenu] = useState([]);
  const [cateringOrders, setCateringOrders] = useState([]);
  const [cateringPnr, setCateringPnr] = useState('4829103847');
  const [cateringStation, setCateringStation] = useState('');
  const [cartQty, setCartQty] = useState({});
  const [cateringPayMethod, setCateringPayMethod] = useState('wallet');
  const [cateringVerification, setCateringVerification] = useState(null);

  const [walletBalance, setWalletBalance] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    railApi
      .searchStations('')
      .then((res) => {
        setStations(res.items || []);
        if (res.total_stations) setTotalStationsCount(res.total_stations);
      })
      .catch(console.error);
    railApi
      .autocompleteTrains('')
      .then((res) => {
        setTrainSuggestions(res.items || []);
        if (res.total_trains) setTotalTrainsCount(res.total_trains);
      })
      .catch(() => {});
    authApi.getWallet().then((res) => setWalletBalance(res.wallet_balance)).catch(() => {});
    refreshMyBookings();
    loadCateringData();
    searchTrains();
  }, []);

  const refreshMyBookings = () => {
    railApi
      .listBookings()
      .then((res) => {
        const list = res.results || [];
        setMyRailBookings(list);
      })
      .catch(() => {});
  };

  const loadCateringData = () => {
    railApi
      .getCatering()
      .then((res) => {
        setCateringMenu(res.menu || []);
        setCateringOrders(res.orders || []);
        if (res.tdr_reasons?.length) {
          setTdrReasonsList(res.tdr_reasons);
          setTdrReason(res.tdr_reasons[0]);
        }
      })
      .catch(() => {});
  };

  const searchTrains = async (overrides = {}) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const f = overrides.from ?? fromStation;
      const t = overrides.to ?? toStation;
      const q = overrides.quota ?? quota;
      const d = overrides.date ?? travelDate;
      const conc = overrides.concession ?? concession;
      const curr = overrides.currentAvail ?? currentAvail;
      const res = await railApi.searchTrains({
        from: f,
        to: t,
        quota: q,
        date: d,
        ...(conc ? { concession: '1' } : {}),
        ...(curr ? { current_avail: '1' } : {}),
      });
      setTrains(res.results || []);
      setTrainSearchSource(res.source || 'local_schedule');
      setTotalMatched(res.total_matched || (res.results || []).length);
      setConnectingOptions(res.connecting_options || []);
      if (res.total_trains) setTotalTrainsCount(res.total_trains);
      if (res.total_stations) setTotalStationsCount(res.total_stations);
      setExpandedClassMap({});
    } catch {
      setErrorMsg('Failed to search trains');
    } finally {
      setLoading(false);
    }
  };

  const handleSwapStations = () => {
    const f = toStation;
    const t = fromStation;
    setFromStation(f);
    setToStation(t);
    searchTrains({ from: f, to: t });
  };

  const filteredTrains = useMemo(() => {
    let list = [...trains];
    if (classFilter !== 'ALL') {
      list = list.filter((tr) => tr.classes.some((c) => c.class_code === classFilter));
    }
    if (typeFilter !== 'ALL') {
      list = list.filter((tr) => tr.train_type === typeFilter);
    }
    if (depWindow !== 'ALL') {
      list = list.filter((tr) => {
        const dep = tr.segment?.departure_time || tr.departure_time || '00:00';
        const hr = parseInt(dep.split(':')[0], 10);
        if (depWindow === 'night') return hr >= 0 && hr < 6;
        if (depWindow === 'morning') return hr >= 6 && hr < 12;
        if (depWindow === 'afternoon') return hr >= 12 && hr < 18;
        if (depWindow === 'evening') return hr >= 18 && hr <= 23;
        return true;
      });
    }
    list.sort((a, b) => {
      if (sortBy === 'duration') {
        const da = a.segment?.duration_hours ?? parseFloat(a.duration_hours);
        const db = b.segment?.duration_hours ?? parseFloat(b.duration_hours);
        return da - db;
      }
      if (sortBy === 'number') return a.train_number.localeCompare(b.train_number);
      const sa = a.segment?.departure_time || a.departure_time;
      const sb = b.segment?.departure_time || b.departure_time;
      return sa.localeCompare(sb);
    });
    return list;
  }, [trains, classFilter, typeFilter, depWindow, sortBy]);

  const checkPnrStatus = async (overridePnr = null) => {
    const target = (overridePnr ?? pnrInput).trim();
    if (!target) return;
    setPnrLoading(true);
    setErrorMsg('');
    setActionMsg('');
    try {
      const res = await railApi.getPnrStatus(target);
      setPnrResult(res);
      setNewBoardingCode(res.boarding_station_code || res.train?.origin_station?.code || '');
      setSelectedCancelPaxIds([]);
    } catch (err) {
      setPnrResult(null);
      setErrorMsg(err.message || 'PNR not found');
    } finally {
      setPnrLoading(false);
    }
  };

  const openScheduleModal = async (trainNumber, seg = null) => {
    setScheduleLoading(true);
    setScheduleScope(seg?.from_code && seg?.to_code ? 'journey' : 'full');
    try {
      const full = await railApi.getSchedule(trainNumber, {
        from: seg?.from_code || '',
        to: seg?.to_code || '',
      });
      setScheduleTrain(full);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to fetch full schedule');
    } finally {
      setScheduleLoading(false);
    }
  };

  const extractTrainNum = (val) => (val || '').split('—')[0].trim().split(' ')[0].trim();

  const loadLiveStatus = async (rawQuery) => {
    const target = extractTrainNum(rawQuery || scheduleSearchQuery);
    if (!target) return;
    setLiveLoading(true);
    setErrorMsg('');
    try {
      const res = await railApi.getLiveStatus(target);
      setLiveStatusData(res);
    } catch (err) {
      setErrorMsg(err.message || 'Train not found');
      setLiveStatusData(null);
    } finally {
      setLiveLoading(false);
    }
  };

  const loadCoachChart = async (tNum = chartTrainNum, cCode = chartClassCode, coach = chartCoach) => {
    const cleanNum = extractTrainNum(tNum);
    if (!cleanNum) return;
    setChartLoading(true);
    setErrorMsg('');
    try {
      const res = await railApi.getCoachChart(cleanNum, {
        ...(cCode ? { class_code: cCode } : {}),
        ...(coach ? { coach } : {}),
      });
      setChartTrainNum(res.train_number);
      setChartData(res);
      setChartClassCode(res.class_code);
      setChartCoach(res.coach);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to load coach chart');
      setChartData(null);
    } finally {
      setChartLoading(false);
    }
  };

  const handleUpdateBoardingPoint = async () => {
    if (!pnrResult || !newBoardingCode) return;
    setErrorMsg('');
    setActionMsg('');
    try {
      const res = await railApi.changeBoardingPoint(pnrResult.pnr_number, newBoardingCode);
      setPnrResult(res.booking);
      setActionMsg(res.message);
      refreshMyBookings();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to update boarding point');
    }
  };

  const handleOptVikalp = async () => {
    if (!pnrResult) return;
    const trainsArr = vikalpInput.split(',').map((s) => s.trim()).filter(Boolean);
    setErrorMsg('');
    setActionMsg('');
    try {
      const res = await railApi.optVikalp(pnrResult.pnr_number, trainsArr);
      setPnrResult(res.booking);
      setActionMsg(res.message);
      refreshMyBookings();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to opt for Vikalp');
    }
  };

  const handlePartialCancel = async () => {
    if (!pnrResult) return;
    setErrorMsg('');
    setActionMsg('');
    try {
      const res = await railApi.partialCancel(pnrResult.pnr_number, selectedCancelPaxIds);
      setPnrResult(res.booking);
      setActionMsg(res.message);
      setSelectedCancelPaxIds([]);
      authApi.getWallet().then((w) => setWalletBalance(w.wallet_balance)).catch(() => {});
      refreshMyBookings();
    } catch (err) {
      setErrorMsg(err.message || 'Cancellation failed');
    }
  };

  const handleFileTdr = async () => {
    if (!pnrResult) return;
    setErrorMsg('');
    setActionMsg('');
    try {
      const res = await railApi.fileTdr(pnrResult.pnr_number, tdrReason);
      setPnrResult(res.booking);
      setActionMsg(res.message);
      refreshMyBookings();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to file TDR');
    }
  };

  const activeCateringBooking = useMemo(
    () => myRailBookings.find((b) => b.pnr_number === cateringPnr) || myRailBookings[0] || null,
    [myRailBookings, cateringPnr]
  );

  const cateringTotal = useMemo(
    () => cateringMenu.reduce((sum, item) => sum + item.price * (cartQty[item.id] || 0), 0),
    [cateringMenu, cartQty]
  );

  const handlePlaceCateringOrder = async () => {
    if (!activeCateringBooking) {
      setErrorMsg('Book a train ticket first or pick an active PNR to order E-Catering.');
      return;
    }
    const items = cateringMenu
      .filter((it) => (cartQty[it.id] || 0) > 0)
      .map((it) => ({ id: it.id, name: it.name, qty: cartQty[it.id], price: it.price }));
    if (items.length === 0) {
      setErrorMsg('Select at least one meal item from the menu.');
      return;
    }
    const stops = activeCateringBooking.train.route_stops || [];
    const stObj = stops.find((s) => s.code === (cateringStation || stops[0]?.code));
    setErrorMsg('');
    setActionMsg('');
    try {
      const res = await railApi.orderCatering({
        pnr_number: activeCateringBooking.pnr_number,
        station_code: stObj?.code || activeCateringBooking.train.origin_station.code,
        station_name: stObj?.name || activeCateringBooking.train.origin_station.name,
        items,
        payment_method: cateringPayMethod === 'wallet' ? 'wallet' : cateringVerification?.payment_method || 'upi',
        payment_app: cateringVerification?.payment_app,
        utr_number: cateringVerification?.utr_number,
        paid_amount: cateringVerification?.paid_amount,
      });
      setCartQty({});
      setActionMsg(`E-Catering order ${res.order_reference} confirmed for station ${res.station_code}!`);
      loadCateringData();
      authApi.getWallet().then((w) => setWalletBalance(w.wallet_balance)).catch(() => {});
    } catch (err) {
      setErrorMsg(err.message || 'Failed to place catering order');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 rt-enter">
      {/* Photo Hero + IRCTC Rail Command Header */}
      <div className="relative overflow-hidden rounded-2xl bg-[#102A43] text-[#eef0f5] border border-[#E2E8F0] shadow-sm">
        <div
          className="relative px-5 sm:px-8 pt-7 pb-6 bg-cover bg-center"
          style={{
            backgroundImage:
              "linear-gradient(95deg, rgba(16,42,67,0.94) 0%, rgba(16,42,67,0.78) 55%, rgba(16,42,67,0.42) 100%), url('/images/hero-train.jpg')",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2 text-[12px] font-mono text-[#38BDF8]">
                <span>RAFTAAR RAIL CONNECT</span>
                <span>·</span>
                <span>{totalStationsCount.toLocaleString()} STATIONS</span>
                <span>·</span>
                <span>{totalTrainsCount.toLocaleString()} TRAINS</span>
                <span>·</span>
                {currentUser?.irctc_verified ? (
                  <span className="bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 px-2 py-0.5 rounded inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    IRCTC ID Verified: {currentUser.irctc_user_id}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowIrctcVerifyModal(true)}
                    className="bg-[#FF8A3D]/20 hover:bg-[#FF8A3D]/30 border border-[#FF8A3D]/60 text-amber-100 px-2.5 py-0.5 rounded inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[#FF8A3D]" />
                    Verify IRCTC ID Before Booking
                  </button>
                )}
              </div>
              <h1 className="text-[26px] sm:text-[32px] font-bold tracking-tight text-white leading-tight">
                Book Train Tickets in Seconds
              </h1>
              <p className="text-[13px] sm:text-[14px] text-slate-200">
                Travel further, stress less — General/Tatkal quotas, PNR, Live NTES Train &amp; Station status, Coach Charts, E-Catering &amp; Rail Madad.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-mono text-slate-200">
                <span className="inline-flex items-center gap-1 bg-[#102A43]/80 border border-white/15 px-2.5 py-1 rounded-md">
                  <Clock className="w-3 h-3 text-[#38BDF8]" />
                  Tatkal Window: AC 10:00 AM IST · Non-AC 11:00 AM IST (Current IST:{' '}
                  {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="p-5 sm:p-6 bg-[#102A43] space-y-5">
          <div className="flex flex-wrap bg-[#0D2236] p-1 rounded-xl border border-white/10 text-[12px] font-medium gap-1">
            {[
              { id: 'search', label: 'Book Ticket' },
              { id: 'pnr', label: 'PNR & Actions', onClick: () => checkPnrStatus() },
              { id: 'schedule', label: 'Schedule & Live Status', onClick: () => loadLiveStatus(scheduleSearchQuery) },
              { id: 'live_station', label: 'Live Station' },
              { id: 'chart', label: 'Coach Chart', onClick: () => loadCoachChart(chartTrainNum, chartClassCode, '') },
              { id: 'catering', label: 'E-Catering', onClick: () => loadCateringData() },
              { id: 'retiring', label: 'Retiring Room' },
              { id: 'refund_madad', label: 'Refunds & Madad' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSubTab(t.id);
                  setErrorMsg('');
                  setActionMsg('');
                  t.onClick?.();
                }}
                className={`px-3 h-8 rounded-lg cursor-pointer transition-colors ${
                  subTab === t.id
                    ? 'bg-[#163656] text-[#eef0f5] border border-[#38BDF8]/40'
                    : 'text-[#7a8296] hover:text-[#eef0f5]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* SubTab 1 Search Box */}
        {subTab === 'search' && (
          <>
            <div className="relative z-20 bg-[#11141c] p-4 sm:p-5 rounded-xl border border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <CityAutocomplete
                theme="dark"
                label="From station (any small/big)"
                icon={<TrainIcon className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />}
                value={fromStation}
                onChange={setFromStation}
                onSelect={(item) => {
                  setFromStation(item.label);
                  searchTrains({ from: item.label });
                }}
                suggestions={stations}
                fetchSuggestions={async (q) => (await railApi.searchStations(q)).items || []}
                placeholder="NDLS, Badhal, Kalyan, Patna..."
              />

              <div className="relative">
                <button
                  type="button"
                  onClick={handleSwapStations}
                  className="absolute right-0 top-0 text-[12px] font-medium text-[#38BDF8] hover:text-[#5eead4] flex items-center gap-1 cursor-pointer z-10"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Swap</span>
                </button>
                <CityAutocomplete
                  theme="dark"
                  label="To station (any small/big)"
                  icon={<TrainIcon className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />}
                  value={toStation}
                  onChange={setToStation}
                  onSelect={(item) => {
                    setToStation(item.label);
                    searchTrains({ to: item.label });
                  }}
                  suggestions={stations}
                  fetchSuggestions={async (q) => (await railApi.searchStations(q)).items || []}
                  placeholder="MMCT, Howrah, Kota, Any Halt..."
                />
              </div>

              <div>
                <label className="block text-[13px] font-medium text-[#a3a9b8] mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />
                    <span>Journey date</span>
                  </span>
                  <label className="flex items-center gap-1 text-[11px] font-normal cursor-pointer">
                    <input
                      type="checkbox"
                      checked={flexibleDate}
                      onChange={(e) => setFlexibleDate(e.target.checked)}
                    />
                    <span>±3 days</span>
                  </label>
                </label>
                <input
                  type="date"
                  value={travelDate}
                  onChange={(e) => {
                    setTravelDate(e.target.value);
                    searchTrains({ date: e.target.value });
                  }}
                  className="rt-date-input w-full h-10 bg-[#0f1f24] border border-[#38BDF8]/55 hover:border-[#38BDF8] text-[#F0F9FF] font-medium rounded-lg px-3 text-[14px] focus:outline-none focus:border-[#38BDF8] focus:ring-2 focus:ring-[#38BDF8]/25 tabular-nums cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-[13px] font-medium text-[#a3a9b8] mb-1.5">Quota</label>
                <select
                  value={quota}
                  onChange={(e) => {
                    setQuota(e.target.value);
                    searchTrains({ quota: e.target.value });
                  }}
                  className="w-full h-10 bg-[#163656] border border-white/[0.08] text-[#eef0f5] rounded-lg px-3 text-[13px]"
                >
                  {QUOTAS.map((q) => (
                    <option key={q.code} value={q.code}>
                      {q.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => searchTrains()}
                  className="w-full h-10 bg-[#FF8A3D] hover:bg-[#f97316] text-white font-semibold px-4 rounded-xl text-[14px] flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-xs"
                >
                  <Search className="w-4 h-4" strokeWidth={2} />
                  <span>Search Trains →</span>
                </button>
              </div>
            </div>

            {/* IRCTC Concession & Current Availability Toggles */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
              <div className="flex flex-wrap items-center gap-4 text-[#a3a9b8]">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={concession}
                    onChange={(e) => {
                      setConcession(e.target.checked);
                      searchTrains({ concession: e.target.checked });
                    }}
                  />
                  <span>Person with Disability / Railway Pass Concession (50%)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={currentAvail}
                    onChange={(e) => {
                      setCurrentAvail(e.target.checked);
                      searchTrains({ currentAvail: e.target.checked });
                    }}
                  />
                  <span>Current Reservation (CURR_AVBL)</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[#7a8296]">
                <span>Quick pairs:</span>
                {[
                  { f: 'New Delhi (NDLS)', t: 'Mumbai Central (MMCT)', label: 'NDLS → MMCT' },
                  { f: 'New Delhi (NDLS)', t: 'Howrah Junction (HWH)', label: 'NDLS → HWH' },
                  { f: 'Kanpur Central (CNB)', t: 'Varanasi Junction (BSB)', label: 'CNB → BSB' },
                  { f: 'Jaipur Junction (JP)', t: 'Ringas Jn (RGS)', label: 'JP → RGS' },
                  { f: 'Kalyan Junction (KYN)', t: 'Pune Junction (PUNE)', label: 'KYN → PUNE' },
                ].map((r, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setFromStation(r.f);
                      setToStation(r.t);
                      searchTrains({ from: r.f, to: r.t });
                    }}
                    className="px-2 py-1 rounded bg-[#11141c] hover:bg-[#163656] text-[#a3a9b8] border border-white/[0.08] cursor-pointer"
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* SubTab 2 PNR Input Bar */}
        {subTab === 'pnr' && (
          <div className="space-y-3">
            <div className="bg-[#11141c] p-5 rounded-xl border border-white/[0.08] flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
              <div className="flex-1">
                <label className="block text-[13px] font-medium text-[#a3a9b8] mb-1.5">
                  10-digit IRCTC PNR number
                </label>
                <input
                  type="text"
                  value={pnrInput}
                  onChange={(e) => setPnrInput(e.target.value)}
                  placeholder="4829103847"
                  className="w-full h-10 bg-[#163656] border border-white/[0.08] text-[#eef0f5] rounded-lg px-3.5 text-[14px] font-mono tabular-nums"
                />
              </div>
              <button
                type="button"
                onClick={() => checkPnrStatus()}
                disabled={pnrLoading}
                className="h-10 bg-[#eef0f5] hover:bg-white text-[#102A43] font-medium px-5 rounded-lg text-[14px] cursor-pointer"
              >
                {pnrLoading ? 'Fetching...' : 'Get PNR status'}
              </button>
            </div>
            {myRailBookings.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <span className="text-[#7a8296]">Your PNRs:</span>
                {myRailBookings.slice(0, 6).map((bk) => (
                  <button
                    key={bk.pnr_number}
                    type="button"
                    onClick={() => {
                      setPnrInput(bk.pnr_number);
                      checkPnrStatus(bk.pnr_number);
                    }}
                    className="px-2.5 py-1 rounded-md bg-[#11141c] hover:bg-[#163656] border border-white/[0.08] font-mono text-[#a3a9b8] hover:text-[#38BDF8] cursor-pointer"
                  >
                    {bk.pnr_number} ({bk.train.train_number})
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SubTab 3 Schedule & NTES Live Autocomplete */}
        {subTab === 'schedule' && (
          <div className="relative z-20 bg-[#11141c] p-5 rounded-xl border border-white/[0.08] flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
            <div className="flex-1">
              <CityAutocomplete
                theme="dark"
                label={`Search any of ${totalTrainsCount.toLocaleString()} trains by Number or Name`}
                icon={<TrainIcon className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />}
                value={scheduleSearchQuery}
                onChange={setScheduleSearchQuery}
                onSelect={(it) => loadLiveStatus(it.train_number || it.badge)}
                suggestions={trainSuggestions}
                fetchSuggestions={async (q) => (await railApi.autocompleteTrains(q)).items || []}
                placeholder="Type train # or name (e.g. 12952, 12301, Rajdhani, Passenger...)"
              />
            </div>
            <button
              type="button"
              onClick={() => loadLiveStatus(scheduleSearchQuery)}
              className="h-10 bg-[#eef0f5] hover:bg-white text-[#102A43] font-medium px-5 rounded-lg text-[14px] cursor-pointer"
            >
              Check Live Status
            </button>
          </div>
        )}

        {/* SubTab 4 Coach Chart Selector */}
        {subTab === 'chart' && (
          <div className="relative z-20 bg-[#11141c] p-5 rounded-xl border border-white/[0.08] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div className="sm:col-span-2">
              <CityAutocomplete
                theme="dark"
                label="Search Train # or Name"
                icon={<TrainIcon className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />}
                value={chartTrainQuery}
                onChange={setChartTrainQuery}
                onSelect={(it) => {
                  const num = it.train_number || it.badge;
                  setChartTrainNum(num);
                  loadCoachChart(num, it.classes?.[0] || '', '');
                }}
                suggestions={trainSuggestions}
                fetchSuggestions={async (q) => (await railApi.autocompleteTrains(q)).items || []}
                placeholder="Train # or Name (e.g. 12952, 12302...)"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#a3a9b8] mb-1.5">Class</label>
              <select
                value={chartClassCode}
                onChange={(e) => {
                  setChartClassCode(e.target.value);
                  loadCoachChart(chartTrainNum, e.target.value, '');
                }}
                className="w-full h-10 bg-[#163656] border border-white/[0.08] text-[#eef0f5] rounded-lg px-3 text-[13px]"
              >
                {['1A', 'EC', '2A', '3A', '3E', 'CC', 'FC', 'SL', '2S'].map((cc) => (
                  <option key={cc} value={cc}>
                    {cc}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => loadCoachChart(chartTrainNum || chartTrainQuery, chartClassCode, '')}
              className="h-10 bg-[#eef0f5] hover:bg-white text-[#102A43] font-medium px-5 rounded-lg text-[14px] cursor-pointer"
            >
              View Berth Map
            </button>
          </div>
        )}
      </div>

      {/* Feedback / Error Banners */}
      {errorMsg && (
        <div className="bg-[#dc2626]/10 border border-[#dc2626]/25 text-[#b91c1c] px-4 py-3 rounded-xl flex items-center gap-2 text-[13px] font-medium">
          <AlertCircle className="w-4 h-4 flex-shrink-0" strokeWidth={1.5} />
          <span>{errorMsg}</span>
        </div>
      )}
      {actionMsg && (
        <div className="bg-[#16a34a]/10 border border-[#16a34a]/25 text-[#15803d] px-4 py-3 rounded-xl flex items-center gap-2 text-[13px] font-medium">
          <Check className="w-4 h-4 flex-shrink-0" strokeWidth={1.75} />
          <span>{actionMsg}</span>
        </div>
      )}

      {latestRailTicketOnPage && (
        <div
          id="rail-confirmed-ticket-panel"
          className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[14px] font-semibold text-emerald-950">
                  IRCTC E-Ticket Confirmed &amp; Sent to{' '}
                  {latestRailTicketOnPage.sent_to_email || currentUser?.email || 'your registered email'}
                </span>
                <span className="text-[11px] font-mono bg-white border border-emerald-200 text-emerald-800 px-2 py-0.5 rounded">
                  PNR: {latestRailTicketOnPage.pnr_number}
                </span>
              </div>
              <p className="text-[12px] text-emerald-900 font-mono">
                {latestRailTicketOnPage.train?.train_number} {latestRailTicketOnPage.train?.name} ·{' '}
                {latestRailTicketOnPage.from_station_code || latestRailTicketOnPage.train?.origin_station?.code} →{' '}
                {latestRailTicketOnPage.to_station_code || latestRailTicketOnPage.train?.destination_station?.code} ·{' '}
                {latestRailTicketOnPage.travel_date} ({latestRailTicketOnPage.class_code}) · ₹
                {latestRailTicketOnPage.total_amount}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadAuthenticatedFile(`/api/rail/pnr/${encodeURIComponent(latestRailTicketOnPage.pnr_number)}/pdf/`, `IRCTC_ERS_${latestRailTicketOnPage.pnr_number}.pdf`)}
              className="h-9 px-3 bg-emerald-700 text-white text-[12px] font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> ERS PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-3 bg-white border border-emerald-300 text-emerald-900 text-[12px] font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            <button
              type="button"
              onClick={() => setConfirmedPnr(latestRailTicketOnPage)}
              className="h-9 px-3 bg-white border border-emerald-300 text-emerald-900 text-[12px] font-medium rounded-lg cursor-pointer"
            >
              View Ticket Details
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: SEARCH RESULTS WITH IRCTC FILTERS & 6-DAY AVAILABILITY */}
      {subTab === 'search' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl p-4 border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <Filter className="w-4 h-4 text-[#6b7487] mr-1" strokeWidth={1.5} />
              {ALL_CLASSES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setClassFilter(c)}
                  className={`px-2.5 h-7 rounded-md text-[12px] font-mono cursor-pointer border ${
                    classFilter === c
                      ? 'bg-[#102A43] text-[#eef0f5] border-[#102A43]'
                      : 'bg-[#F8FAFC] text-[#4b5565] border-[#E2E8F0] hover:text-[#172B4D]'
                  }`}
                >
                  {c}
                </button>
              ))}
              {totalMatched > 0 && (
                <span className="ml-2 text-[11px] font-mono text-[#6b7487]">
                  Showing {filteredTrains.length} of {totalMatched} matched
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="h-8 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[#172B4D]"
              >
                <option value="ALL">All Train Types</option>
                <option value="Vande Bharat">Vande Bharat</option>
                <option value="Rajdhani">Rajdhani</option>
                <option value="Shatabdi">Shatabdi</option>
                <option value="Duronto">Duronto</option>
                <option value="Garib Rath">Garib Rath</option>
                <option value="Jan Shatabdi">Jan Shatabdi</option>
                <option value="Tejas">Tejas</option>
                <option value="Superfast">Superfast</option>
                <option value="Express">Mail / Express</option>
                <option value="Passenger">Passenger / MEMU / DEMU</option>
              </select>

              <select
                value={depWindow}
                onChange={(e) => setDepWindow(e.target.value)}
                className="h-8 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[#172B4D]"
              >
                <option value="ALL">Any Departure</option>
                <option value="night">00:00 – 06:00</option>
                <option value="morning">06:00 – 12:00</option>
                <option value="afternoon">12:00 – 18:00</option>
                <option value="evening">18:00 – 24:00</option>
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="h-8 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[#172B4D]"
              >
                <option value="departure">Sort: Departure</option>
                <option value="duration">Sort: Fastest Duration</option>
                <option value="number">Sort: Train #</option>
              </select>

              {trainSearchSource === 'railradar' && (
                <span className="h-8 px-2.5 rounded-lg font-medium text-[11px] flex items-center bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Live Status
                </span>
              )}
            </div>
          </div>

          {loading ? (
            <div className="bg-white p-12 text-center rounded-xl border border-[#E2E8F0] text-[13px] text-[#6b7487]">
              Querying all {totalTrainsCount.toLocaleString()} Indian Railways trains...
            </div>
          ) : filteredTrains.length === 0 ? (
            <div className="bg-white p-8 text-center rounded-xl border border-[#E2E8F0] space-y-4">
              <p className="text-[14px] text-[#4b5565]">
                No direct trains found for this station pair / filter combination.
              </p>
              {connectingOptions.length > 0 && (
                <div className="max-w-xl mx-auto text-left bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0] space-y-2">
                  <div className="text-[12px] font-medium text-[#102A43]">
                    Connecting Train Options via Major Railway Junctions:
                  </div>
                  {connectingOptions.map((c, idx) => (
                    <div key={idx} className="text-[12px] font-mono text-[#172B4D]">
                      Via <strong>{c.via_code}</strong>: {c.leg1.train_number} {c.leg1.name} → {c.leg2.train_number} {c.leg2.name}
                    </div>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setFromStation('');
                  setToStation('');
                  setClassFilter('ALL');
                  setTypeFilter('ALL');
                  setDepWindow('ALL');
                  searchTrains({ from: '', to: '' });
                }}
                className="text-[13px] text-[#102A43] font-medium hover:underline cursor-pointer"
              >
                Reset filters &amp; browse featured trains
              </button>
            </div>
          ) : (
            filteredTrains.map((train) => {
              const seg = train.segment || {};
              const expandedCls = expandedClassMap[train.train_number];

              return (
                <div key={train.id} className="bg-white rounded-xl p-5 sm:p-6 border border-[#E2E8F0] space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[13px] bg-[#eceff4] text-[#172B4D] px-2 py-0.5 rounded font-medium">
                          {train.train_number}
                        </span>
                        <span className="text-[17px] font-medium text-[#172B4D]">{train.name}</span>
                        <span className="text-[12px] text-[#102A43] font-medium">{train.train_type}</span>
                        {train.zone && <span className="text-[11px] font-mono text-[#6b7487]">({train.zone})</span>}
                        {train.live_status && train.live_status.type && train.live_status.type !== 'not-running' && (
                          <span
                            className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                              train.live_status.delay_minutes > 0
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            }`}
                          >
                            {train.live_status.delay_minutes > 0
                              ? `Late ${train.live_status.delay_minutes}m`
                              : 'On Time'}
                            {train.live_status.platform ? ` · PF ${train.live_status.platform}` : ''}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 mt-2">
                        <span className="text-[11px] text-[#6b7487] mr-1">Runs on:</span>
                        {WEEK_DAYS.map((wd, idx) => {
                          const active = (train.running_days || []).includes(wd.key);
                          return (
                            <span
                              key={idx}
                              className={`w-5 h-5 rounded text-[11px] font-mono flex items-center justify-center ${
                                active
                                  ? 'bg-[#F0F9FF] text-[#102A43] font-semibold border border-[#102A43]/30'
                                  : 'bg-[#F8FAFC] text-[#9ca3af]'
                              }`}
                            >
                              {wd.short}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={scheduleLoading}
                        onClick={() => openScheduleModal(train.train_number, seg)}
                        className="h-8 px-3 rounded-lg bg-[#F8FAFC] hover:bg-[#eceff4] border border-[#E2E8F0] text-[12px] font-medium text-[#172B4D] cursor-pointer disabled:opacity-50"
                      >
                        {scheduleLoading ? 'Loading...' : 'Full Schedule'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setChartTrainNum(train.train_number);
                          setChartTrainQuery(`${train.train_number} — ${train.name}`);
                          setChartClassCode(train.classes[0]?.class_code || 'SL');
                          setSubTab('chart');
                          loadCoachChart(train.train_number, train.classes[0]?.class_code || '', '');
                        }}
                        className="h-8 px-3 rounded-lg bg-[#F8FAFC] hover:bg-[#eceff4] border border-[#E2E8F0] text-[12px] font-medium text-[#172B4D] cursor-pointer"
                      >
                        Coach Chart
                      </button>
                    </div>
                  </div>

                  {/* Segment Departure -> Arrival */}
                  <div className="bg-[#F8FAFC] rounded-lg p-3.5 grid grid-cols-3 gap-2 items-center border border-[#172B4D]/[0.06]">
                    <div>
                      <div className="text-[16px] font-mono font-medium text-[#172B4D] tabular-nums">
                        {seg.departure_time || train.departure_time}
                      </div>
                      <div className="text-[13px] text-[#4b5565]">
                        {seg.from_name || train.origin_station.name} ({seg.from_code || train.origin_station.code})
                      </div>
                    </div>
                    <div className="flex flex-col items-center">
                      <span className="text-[12px] font-mono text-[#6b7487] tabular-nums">
                        {seg.duration_hours || train.duration_hours}h · {seg.distance_km || train.distance_km} km
                      </span>
                      <div className="w-full flex items-center my-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#102A43]"></span>
                        <span className="flex-1 h-px bg-[#172B4D]/15"></span>
                        <span className="w-1.5 h-1.5 rounded-full border border-[#102A43] bg-white"></span>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[16px] font-mono font-medium text-[#172B4D] tabular-nums">
                        {seg.arrival_time || train.arrival_time}
                        {seg.day_diff > 0 && (
                          <span className="ml-1 text-[11px] font-normal text-[#102A43]">+{seg.day_diff}d</span>
                        )}
                      </div>
                      <div className="text-[13px] text-[#4b5565]">
                        {seg.to_name || train.destination_station.name} ({seg.to_code || train.destination_station.code})
                      </div>
                    </div>
                  </div>

                  {/* Interactive Class Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {train.classes.map((cls) => {
                      const base = parseFloat(cls.segment_base_fare || cls.base_fare);
                      const tatkalAdd =
                        quota === 'TQ'
                          ? parseFloat(cls.tatkal_surcharge)
                          : quota === 'PT'
                          ? parseFloat(cls.tatkal_surcharge) * 1.5
                          : 0;
                      const displayFare = base + tatkalAdd;
                      const isExpanded = expandedCls?.class_code === cls.class_code;
                      return (
                        <button
                          key={cls.class_code}
                          type="button"
                          onClick={() =>
                            setExpandedClassMap((prev) => ({
                              ...prev,
                              [train.train_number]: isExpanded ? null : cls,
                            }))
                          }
                          className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer space-y-1.5 ${
                            isExpanded
                              ? 'border-[#102A43] bg-[#F0F9FF]'
                              : 'border-[#E2E8F0] hover:border-[#102A43] hover:bg-[#F0F9FF]/40'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-medium text-[14px] text-[#172B4D]">
                              {cls.class_code}
                            </span>
                            <span className="font-mono text-[14px] font-medium text-[#172B4D] tabular-nums">
                              ₹{displayFare.toFixed(0)}
                            </span>
                          </div>
                          <div className="text-[12px] text-[#6b7487] truncate">{cls.class_name}</div>
                          <div
                            className={`text-[12px] font-mono tabular-nums ${
                              cls.available_seats > 0 ? 'text-[#16a34a]' : 'text-[#d97706]'
                            }`}
                          >
                            {currentAvail
                              ? `CURR ${Math.max(2, Math.floor(cls.available_seats / 4))}`
                              : cls.available_seats > 0
                              ? `AVL ${cls.available_seats}`
                              : cls.rac_count < 10
                              ? `RAC ${cls.rac_count + 1}`
                              : `WL ${cls.wl_count + 1}`}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Expanded 6-Day IRCTC Availability Strip + Fare Breakup */}
                  {expandedCls && (
                    <div className="bg-[#F8FAFC] rounded-xl p-4 border border-[#E2E8F0] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                        <span className="font-medium text-[#172B4D]">
                          {expandedCls.class_name} ({expandedCls.class_code}) · 6-Day Availability ({quota})
                        </span>
                        {expandedCls.fare_breakup && (
                          <span className="font-mono text-[#6b7487]">
                            Base ₹{expandedCls.fare_breakup.base_fare} + Res ₹{expandedCls.fare_breakup.reservation_charge} + SF ₹{expandedCls.fare_breakup.superfast_charge} + GST ₹{expandedCls.fare_breakup.gst}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                        {(expandedCls.days_availability || []).map((d) => (
                          <div
                            key={d.date}
                            className="bg-white rounded-lg p-2.5 border border-[#E2E8F0] flex flex-col justify-between space-y-2"
                          >
                            <div>
                              <div className="text-[11px] font-mono text-[#6b7487]">{d.label}</div>
                              <div
                                className={`text-[12px] font-mono font-semibold mt-0.5 ${
                                  d.state === 'AVL'
                                    ? 'text-[#16a34a]'
                                    : d.state === 'RAC'
                                    ? 'text-[#d97706]'
                                    : d.state === 'WL'
                                    ? 'text-[#dc2626]'
                                    : 'text-[#9ca3af]'
                                }`}
                              >
                                {d.status_text}
                              </div>
                              {d.state !== 'NA' && (
                                <div className="text-[10px] text-[#6b7487]">
                                  {d.confirm_chance}% confirm chance
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={d.state === 'NA'}
                              onClick={() => {
                                const ctx = {
                                  train,
                                  cls: expandedCls,
                                  selectedDate: d.date,
                                };
                                if (!currentUser?.irctc_verified) {
                                  setPendingBookContext(ctx);
                                  setShowIrctcVerifyModal(true);
                                  return;
                                }
                                setBookingContext(ctx);
                              }}
                              className="w-full h-7 rounded bg-[#102A43] hover:bg-[#163656] text-white text-[11px] font-medium cursor-pointer disabled:opacity-40"
                            >
                              Book Now
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: PNR STATUS + BOARDING CHANGE + PARTIAL CANCEL + FILE TDR + VIKALP */}
      {subTab === 'pnr' && pnrResult && (
        <div className="bg-white rounded-2xl p-6 border border-[#E2E8F0] space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E2E8F0]">
            <div>
              <span className="text-[12px] text-[#6b7487] block">PNR number</span>
              <div className="font-mono text-[22px] font-medium text-[#172B4D]">{pnrResult.pnr_number}</div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <span className="text-[12px] text-[#6b7487] block">Chart &amp; status</span>
                <div className="text-[14px] font-medium text-[#102A43]">
                  {pnrResult.chart_prepared ? 'Chart prepared' : 'Chart not prepared'} · {pnrResult.status_display}
                </div>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-9 px-3 rounded-lg bg-[#F8FAFC] hover:bg-[#eceff4] border border-[#E2E8F0] text-[12px] font-medium text-[#172B4D] flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" strokeWidth={1.5} />
                Print ERS
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-[13px] bg-[#F8FAFC] p-4 rounded-xl border border-[#172B4D]/[0.06]">
            <div>
              <span className="text-[#6b7487] block text-[12px]">Train</span>
              <span className="font-medium text-[#172B4D]">
                {pnrResult.train.train_number} {pnrResult.train.name}
              </span>
            </div>
            <div>
              <span className="text-[#6b7487] block text-[12px]">Journey</span>
              <span className="font-mono text-[#172B4D]">
                {pnrResult.from_station_code || pnrResult.train.origin_station.code} →{' '}
                {pnrResult.to_station_code || pnrResult.train.destination_station.code}
              </span>
            </div>
            <div>
              <span className="text-[#6b7487] block text-[12px]">Date &amp; Boarding</span>
              <span className="font-mono text-[#172B4D]">
                {pnrResult.travel_date} · {pnrResult.boarding_station_code}
              </span>
            </div>
            <div>
              <span className="text-[#6b7487] block text-[12px]">Class &amp; Quota</span>
              <span className="font-mono text-[#172B4D]">
                {pnrResult.class_code} · {pnrResult.quota_display}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-[#F8FAFC] text-[#6b7487] text-[12px] border-b border-[#E2E8F0]">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Select</th>
                  <th className="px-3 py-2.5 font-medium">Passenger</th>
                  <th className="px-3 py-2.5 font-medium">Booking Status</th>
                  <th className="px-3 py-2.5 font-medium">Current Status</th>
                  <th className="px-3 py-2.5 font-medium">Coach / Berth</th>
                  <th className="px-3 py-2.5 font-medium">Meal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#172B4D]/[0.06]">
                {pnrResult.passengers.map((p) => {
                  const isCancelled = p.current_status === 'CAN';
                  return (
                    <tr key={p.id}>
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          disabled={isCancelled || pnrResult.status === 'cancelled'}
                          checked={selectedCancelPaxIds.includes(p.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedCancelPaxIds([...selectedCancelPaxIds, p.id]);
                            } else {
                              setSelectedCancelPaxIds(selectedCancelPaxIds.filter((id) => id !== p.id));
                            }
                          }}
                        />
                      </td>
                      <td className="px-3 py-3 font-medium text-[#172B4D]">
                        {p.name} ({p.age}/{p.gender[0].toUpperCase()})
                      </td>
                      <td className="px-3 py-3 font-mono text-[#4b5565]">{p.booking_status || 'CNF'}</td>
                      <td
                        className={`px-3 py-3 font-mono font-medium ${
                          isCancelled ? 'text-[#dc2626]' : 'text-[#16a34a]'
                        }`}
                      >
                        {p.current_status}
                      </td>
                      <td className="px-3 py-3 font-mono text-[#172B4D]">
                        {p.coach}/{p.berth_number} ({p.berth_type})
                      </td>
                      <td className="px-3 py-3 text-[#4b5565]">{p.meal_preference || 'No Food'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {pnrResult.status !== 'cancelled' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-[#E2E8F0]">
              {/* 1. Change Boarding Point */}
              <div className="bg-[#F8FAFC] p-4 rounded-xl border border-[#172B4D]/[0.06] space-y-2.5">
                <div className="text-[13px] font-medium text-[#172B4D]">Change boarding station</div>
                <select
                  value={newBoardingCode}
                  onChange={(e) => setNewBoardingCode(e.target.value)}
                  className="w-full h-9 bg-white border border-[#E2E8F0] rounded-lg px-2.5 text-[12px] font-mono"
                >
                  {(pnrResult.train.route_stops || []).slice(0, -1).map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleUpdateBoardingPoint}
                  className="w-full h-9 bg-[#172B4D] hover:bg-[#1E3A5F] text-white text-[12px] font-medium rounded-lg cursor-pointer"
                >
                  Update boarding point
                </button>
              </div>

              {/* 2. Vikalp Alternate Trains */}
              <div className="bg-[#F8FAFC] p-4 rounded-xl border border-[#172B4D]/[0.06] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-medium text-[#172B4D]">Vikalp (ATAS)</span>
                  {pnrResult.vikalp_opted && <span className="text-[11px] font-mono text-[#102A43]">OPTED</span>}
                </div>
                <input
                  type="text"
                  value={vikalpInput}
                  onChange={(e) => setVikalpInput(e.target.value)}
                  placeholder="12954, 12926"
                  className="w-full h-9 bg-white border border-[#E2E8F0] rounded-lg px-2.5 text-[12px] font-mono"
                />
                <button
                  type="button"
                  onClick={handleOptVikalp}
                  className="w-full h-9 bg-[#102A43] hover:bg-[#163656] text-white text-[12px] font-medium rounded-lg cursor-pointer"
                >
                  Opt Vikalp Alternates
                </button>
              </div>

              {/* 3. Partial / Full Cancellation */}
              <div className="bg-[#F8FAFC] p-4 rounded-xl border border-[#172B4D]/[0.06] space-y-2.5 flex flex-col justify-between">
                <div>
                  <div className="text-[13px] font-medium text-[#172B4D]">Cancel ticket / pax</div>
                  <p className="text-[11px] text-[#6b7487] mt-0.5">
                    {selectedCancelPaxIds.length > 0
                      ? `${selectedCancelPaxIds.length} pax selected`
                      : 'Check pax for partial, or cancel all'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handlePartialCancel}
                  className="w-full h-9 bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[12px] font-medium rounded-lg cursor-pointer"
                >
                  {selectedCancelPaxIds.length > 0
                    ? `Cancel ${selectedCancelPaxIds.length} selected`
                    : 'Cancel full ticket'}
                </button>
              </div>

              {/* 4. File TDR */}
              <div className="bg-[#F8FAFC] p-4 rounded-xl border border-[#172B4D]/[0.06] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-medium text-[#172B4D]">File TDR Claim</span>
                  {pnrResult.tdr_filed && <span className="text-[11px] font-mono text-[#102A43]">FILED</span>}
                </div>
                {pnrResult.tdr_filed ? (
                  <div className="text-[11px] text-[#4b5565]">
                    {pnrResult.tdr_status} ({pnrResult.tdr_reason})
                  </div>
                ) : (
                  <>
                    <select
                      value={tdrReason}
                      onChange={(e) => setTdrReason(e.target.value)}
                      className="w-full h-9 bg-white border border-[#E2E8F0] rounded-lg px-2 text-[11px]"
                    >
                      {(tdrReasonsList.length
                        ? tdrReasonsList
                        : [
                            'Train Late More Than 3 Hours and Passenger Not Travelled',
                            'AC Failure in Coach',
                            'Coach Not Attached / Lower Class Provided',
                            'Train Cancelled / Diverted / Short Terminated',
                          ]
                      ).map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleFileTdr}
                      className="w-full h-9 bg-[#102A43] hover:bg-[#163656] text-white text-[12px] font-medium rounded-lg cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5" strokeWidth={1.5} />
                      File IRCTC TDR
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: NTES LIVE RUNNING STATUS & TIMETABLE */}
      {subTab === 'schedule' && (
        <div className="bg-white rounded-2xl p-6 border border-[#E2E8F0] space-y-5">
          {liveLoading ? (
            <div className="py-10 text-center text-[13px] text-[#6b7487]">Checking live train running status...</div>
          ) : liveStatusData ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E2E8F0]">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[13px] bg-[#eceff4] px-2 py-0.5 rounded font-medium">
                      {liveStatusData.train.train_number}
                    </span>
                    <h3 className="text-[18px] font-medium text-[#172B4D]">{liveStatusData.train.name}</h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[13px] text-[#102A43] mt-1 font-medium">
                    <Radio className="w-4 h-4" strokeWidth={1.5} />
                    <span>{liveStatusData.status_banner}</span>
                    {liveStatusData.source === 'railradar' && (
                      <span className="font-mono text-[11px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded">
                        Live Tracking
                        {liveStatusData.telemetry?.speed_kmh != null ? ` · ${liveStatusData.telemetry.speed_kmh} km/h` : ''}
                      </span>
                    )}
                  </div>
                </div>
                <span className="font-mono text-[12px] bg-[#F8FAFC] px-3 py-1.5 rounded-lg border border-[#E2E8F0]">
                  Runs: {(liveStatusData.train.running_days || []).join(' · ')}
                </span>
              </div>

              <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-[#F8FAFC] text-[#6b7487] text-[12px] border-b border-[#E2E8F0] sticky top-0">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Station</th>
                      <th className="px-3 py-2.5 font-medium">Day / Dist</th>
                      <th className="px-3 py-2.5 font-medium">Arrival</th>
                      <th className="px-3 py-2.5 font-medium">Departure</th>
                      <th className="px-3 py-2.5 font-medium">Halt / PF</th>
                      <th className="px-3 py-2.5 font-medium">Live Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#172B4D]/[0.06]">
                    {liveStatusData.timeline.map((st, idx) => (
                      <tr key={idx} className={st.run_state === 'At Station' ? 'bg-[#F0F9FF]' : ''}>
                        <td className="px-3 py-2.5 font-medium text-[#172B4D]">
                          {st.name} <span className="font-mono text-[#6b7487]">({st.code})</span>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[#6b7487]">
                          Day {st.day} · {st.distance_km} km
                        </td>
                        <td className="px-3 py-2.5 font-mono">{st.arrival}</td>
                        <td className="px-3 py-2.5 font-mono">{st.departure}</td>
                        <td className="px-3 py-2.5 font-mono text-[#6b7487]">
                          {st.halt_min}m · PF {st.platform}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[12px]">
                          <span
                            className={`px-2 py-0.5 rounded ${
                              st.run_state === 'At Station'
                                ? 'bg-[#102A43] text-white'
                                : st.run_state === 'Departed'
                                ? 'bg-[#eceff4] text-[#4b5565]'
                                : 'bg-[#F8FAFC] text-[#6b7487]'
                            }`}
                          >
                            {st.run_state} {st.delay_min > 0 ? `(+${st.delay_min}m)` : '(On Time)'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* TAB 4: LIVE STATION BOARD */}
      {subTab === 'live_station' && (
        <LiveStationPanel
          stations={stations}
          onError={(m) => setErrorMsg(m)}
          onOpenTrainSchedule={(num) => {
            setScheduleSearchQuery(num);
            setSubTab('schedule');
            loadLiveStatus(num);
          }}
        />
      )}

      {/* TAB 5: COACH VACANCY & BERTH LAYOUT CHART */}
      {subTab === 'chart' && (
        <div className="bg-white rounded-2xl p-6 border border-[#E2E8F0] space-y-5">
          {chartLoading ? (
            <div className="py-10 text-center text-[13px] text-[#6b7487]">Loading coach vacancy chart...</div>
          ) : chartData ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E2E8F0]">
                <div>
                  <div className="flex items-center gap-2">
                    <LayoutGrid className="w-4 h-4 text-[#102A43]" strokeWidth={1.5} />
                    <h3 className="text-[17px] font-medium text-[#172B4D]">
                      {chartData.train_number} {chartData.train_name} — Coach {chartData.coach} ({chartData.class_code})
                    </h3>
                  </div>
                  <p className="text-[12px] font-mono text-[#6b7487] mt-1">
                    {chartData.vacant_count} vacant / {chartData.total_berths} total berths in {chartData.coach}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {chartData.coaches.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setChartCoach(c);
                        loadCoachChart(chartData.train_number, chartData.class_code, c);
                      }}
                      className={`px-3 h-8 rounded-lg font-mono text-[12px] border cursor-pointer ${
                        chartData.coach === c
                          ? 'bg-[#102A43] text-[#eef0f5] border-[#102A43]'
                          : 'bg-[#F8FAFC] text-[#4b5565] border-[#E2E8F0]'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-4 text-[12px]">
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-[#dcfce7] border border-[#16a34a]"></span>
                  Vacant Berth
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-[#f1f5f9] border border-[#cbd5e1]"></span>
                  Booked / Occupied
                </span>
              </div>

              <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                {chartData.berths.map((b) => (
                  <div
                    key={b.number}
                    className={`p-2 rounded-lg border text-center font-mono ${
                      b.status === 'VACANT'
                        ? 'bg-[#dcfce7]/70 border-[#16a34a]/50 text-[#15803d]'
                        : 'bg-[#f1f5f9] border-[#cbd5e1] text-[#64748b]'
                    }`}
                  >
                    <div className="text-[13px] font-semibold">#{b.number}</div>
                    <div className="text-[10px]">
                      {b.berth_type} · {b.status === 'VACANT' ? 'AVL' : 'BKD'}
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* TAB 6: IRCTC E-CATERING */}
      {subTab === 'catering' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white rounded-2xl p-6 border border-[#E2E8F0] space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-[#E2E8F0]">
              <Utensils className="w-4 h-4 text-[#102A43]" strokeWidth={1.5} />
              <h3 className="text-[17px] font-medium text-[#172B4D]">IRCTC E-Catering Station Delivery</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#F8FAFC] p-4 rounded-xl border border-[#172B4D]/[0.06]">
              <div>
                <label className="block text-[12px] text-[#6b7487] mb-1">Select PNR</label>
                <select
                  value={activeCateringBooking?.pnr_number || ''}
                  onChange={(e) => {
                    setCateringPnr(e.target.value);
                    setCateringStation('');
                  }}
                  className="w-full h-9 bg-white border border-[#E2E8F0] rounded-lg px-2.5 text-[12px] font-mono"
                >
                  {myRailBookings
                    .filter((b) => b.status !== 'cancelled')
                    .map((b) => (
                      <option key={b.pnr_number} value={b.pnr_number}>
                        {b.pnr_number} ({b.train.train_number})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-[12px] text-[#6b7487] mb-1">Delivery Station</label>
                <select
                  value={cateringStation}
                  onChange={(e) => setCateringStation(e.target.value)}
                  className="w-full h-9 bg-white border border-[#E2E8F0] rounded-lg px-2.5 text-[12px] font-mono"
                >
                  {(activeCateringBooking?.train?.route_stops || []).map((st) => (
                    <option key={st.code} value={st.code}>
                      {st.name} ({st.code}) · {st.arrival === 'Source' ? st.departure : st.arrival}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2.5">
              {cateringMenu.map((item) => {
                const qty = cartQty[item.id] || 0;
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between p-3.5 rounded-xl border border-[#E2E8F0]"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2.5 h-2.5 rounded-sm border ${
                            item.veg ? 'bg-[#16a34a] border-[#16a34a]' : 'bg-[#dc2626] border-[#dc2626]'
                          }`}
                        />
                        <span className="text-[14px] font-medium text-[#172B4D]">{item.name}</span>
                      </div>
                      <div className="text-[12px] font-mono text-[#6b7487] mt-0.5">
                        {item.category} · ₹{item.price}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCartQty({ ...cartQty, [item.id]: Math.max(0, qty - 1) })}
                        className="w-7 h-7 rounded bg-[#eceff4] text-[#172B4D] font-medium cursor-pointer"
                      >
                        -
                      </button>
                      <span className="font-mono text-[13px] w-5 text-center">{qty}</span>
                      <button
                        type="button"
                        onClick={() => setCartQty({ ...cartQty, [item.id]: qty + 1 })}
                        className="w-7 h-7 rounded bg-[#102A43] text-white font-medium cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white rounded-2xl p-6 border border-[#E2E8F0] space-y-4">
              <h4 className="text-[16px] font-medium text-[#172B4D]">Order Summary</h4>
              <div className="flex justify-between text-[14px] font-medium">
                <span>Cart Total</span>
                <span className="font-mono">₹{cateringTotal.toFixed(2)}</span>
              </div>
              <VerifiedPaymentSection
                amount={cateringTotal}
                walletBalance={walletBalance}
                paymentMode={cateringPayMethod === 'wallet' ? 'wallet' : 'digital'}
                onPaymentModeChange={(m) => setCateringPayMethod(m === 'wallet' ? 'wallet' : 'digital')}
                onVerificationChange={setCateringVerification}
              />
              <button
                type="button"
                disabled={!cateringVerification?.ready || cateringTotal <= 0}
                onClick={handlePlaceCateringOrder}
                className="w-full h-10 bg-[#102A43] hover:bg-[#163656] text-white font-medium rounded-lg text-[13px] cursor-pointer disabled:opacity-50"
              >
                Place E-Catering Order (₹{cateringTotal.toFixed(2)})
              </button>
            </div>

            {cateringOrders.length > 0 && (
              <div className="bg-white rounded-2xl p-5 border border-[#E2E8F0] space-y-3">
                <h4 className="text-[14px] font-medium text-[#172B4D]">Recent Food Orders</h4>
                {cateringOrders.map((ord) => (
                  <div key={ord.id} className="text-[12px] p-3 bg-[#F8FAFC] rounded-lg border border-[#172B4D]/[0.06]">
                    <div className="flex justify-between font-mono font-medium text-[#172B4D]">
                      <span>{ord.order_reference}</span>
                      <span>₹{ord.total_amount}</span>
                    </div>
                    <div className="text-[#4b5565] mt-0.5">
                      PNR {ord.pnr_number} · Delivery @ {ord.station_name} ({ord.station_code})
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 7: RETIRING ROOM & EXECUTIVE LOUNGE */}
      {subTab === 'retiring' && (
        <RetiringRoomPanel
          myRailBookings={myRailBookings}
          walletBalance={walletBalance}
          onWalletRefresh={(bal) => setWalletBalance(bal)}
          onSuccess={(m) => setActionMsg(m)}
          onError={(m) => setErrorMsg(m)}
        />
      )}

      {/* TAB 8: REFUND CALCULATOR & RAIL MADAD 139 */}
      {subTab === 'refund_madad' && (
        <RefundAndMadadPanel
          myRailBookings={myRailBookings}
          onSuccess={(m) => setActionMsg(m)}
          onError={(m) => setErrorMsg(m)}
        />
      )}

      {/* Quick Schedule Modal */}
      {scheduleTrain && (
        <div className="fixed inset-0 bg-[#102A43]/70 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-4 border border-[#E2E8F0] max-h-[85vh] overflow-y-auto shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <div>
                <h3 className="text-[16px] font-semibold text-[#172B4D]">
                  {scheduleTrain.train_number} {scheduleTrain.name}
                </h3>
                <p className="text-[12px] text-slate-500">
                  Source: {scheduleTrain.source === 'railradar' ? 'RailRadar Live Timetable' : 'Local Timetable'} ·{' '}
                  {(scheduleTrain.route_stops || []).length} total stops
                </p>
              </div>
              <button type="button" onClick={() => setScheduleTrain(null)} className="cursor-pointer p-1">
                <X className="w-4 h-4 text-[#6b7487]" strokeWidth={1.5} />
              </button>
            </div>

            {Array.isArray(scheduleTrain.journey_stops) &&
              scheduleTrain.journey_stops.length > 0 &&
              scheduleTrain.journey_stops.length < (scheduleTrain.route_stops || []).length && (
                <div className="flex items-center gap-2 text-[12px]">
                  <button
                    type="button"
                    onClick={() => setScheduleScope('journey')}
                    className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer ${
                      scheduleScope === 'journey'
                        ? 'bg-[#102A43] border-[#102A43] text-white'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] text-slate-600'
                    }`}
                  >
                    Journey Stations ({scheduleTrain.journey_stops.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleScope('full')}
                    className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer ${
                      scheduleScope === 'full'
                        ? 'bg-[#102A43] border-[#102A43] text-white'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] text-slate-600'
                    }`}
                  >
                    Full Route ({(scheduleTrain.route_stops || []).length})
                  </button>
                </div>
              )}

            <div className="space-y-2">
              {(scheduleScope === 'journey' && scheduleTrain.journey_stops?.length
                ? scheduleTrain.journey_stops
                : scheduleTrain.route_stops || []
              ).map((st, i) => (
                <div key={i} className="flex items-center justify-between text-[13px] py-2 border-b border-[#E2E8F0]">
                  <div className="flex items-start gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] font-mono font-semibold text-[#102A43] flex items-center justify-center shrink-0 mt-0.5">
                      {st.sequence || i + 1}
                    </span>
                    <div>
                      <div className="font-medium text-[#172B4D]">
                        {st.name} <span className="font-mono text-slate-500">({st.code})</span>
                      </div>
                      <div className="text-[12px] text-slate-500 font-mono">
                        Day {st.day} · {st.distance_km} km · Halt {st.halt_min ?? 0}m · PF {st.platform ?? '—'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono text-[12px] text-[#172B4D] tabular-nums shrink-0 pl-2">
                    <div>Arr: {st.arrival}</div>
                    <div>Dep: {st.departure}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* IRCTC ID Verification Modal Gate */}
      {showIrctcVerifyModal && (
        <IrctcVerifyModal
          currentUser={currentUser}
          onClose={() => {
            setShowIrctcVerifyModal(false);
            setPendingBookContext(null);
          }}
          onVerified={(updatedUser) => {
            if (updatedUser && onUserUpdate) {
              onUserUpdate(updatedUser);
            }
            setShowIrctcVerifyModal(false);
            if (pendingBookContext) {
              setBookingContext(pendingBookContext);
              setPendingBookContext(null);
            }
          }}
        />
      )}

      {/* Multi-Step IRCTC Reservation Modal */}
      {bookingContext && (
        <RailReservationModal
          bookingContext={bookingContext}
          travelDate={travelDate}
          quota={quota}
          concession={concession}
          currentUser={currentUser}
          walletBalance={walletBalance}
          onClose={() => setBookingContext(null)}
          onWalletRefresh={(bal) => setWalletBalance(bal)}
          onSuccess={(res) => {
            setConfirmedPnr(res);
            setLatestRailTicketOnPage(res);
            setBookingContext(null);
            refreshMyBookings();
          }}
        />
      )}

      {/* IRCTC E-Ticket (ERS) Confirmation Popup Modal */}
      {confirmedPnr && createPortal(
        <div className="fixed inset-0 bg-[#102A43]/70 z-[100] overflow-y-auto flex items-start sm:items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 my-auto border border-[#E2E8F0] shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Check className="w-6 h-6 text-[#16a34a]" strokeWidth={1.75} />
                <div>
                  <h3 className="text-[18px] font-medium text-[#172B4D]">IRCTC E-Ticket (ERS) Confirmed</h3>
                  <p className="text-[13px] font-mono text-[#102A43]">PNR: {confirmedPnr.pnr_number}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadAuthenticatedFile(`/api/rail/pnr/${encodeURIComponent(confirmedPnr.pnr_number)}/pdf/`, `IRCTC_ERS_${confirmedPnr.pnr_number}.pdf`)}
                  className="h-8 px-3 rounded-lg bg-[#102A43] text-white text-[12px] font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                  ERS PDF
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="h-8 px-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[12px] flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Print
                </button>
              </div>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-center gap-3 text-emerald-900">
              <Mail className="w-5 h-5 text-emerald-700 shrink-0" />
              <div className="text-[13px]">
                <div className="font-semibold">Your ticket has been sent to your registered email!</div>
                <div className="text-[12px] text-emerald-800 font-mono">
                  {confirmedPnr.sent_to_email || currentUser?.email || 'your registered email'}
                </div>
              </div>
            </div>

            <div className="bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0] space-y-2 text-[13px]">
              <div className="font-medium text-[#172B4D]">
                {confirmedPnr.train.train_number} {confirmedPnr.train.name}
              </div>
              <div className="text-[#4b5565] font-mono text-[12px]">
                {confirmedPnr.from_station_code || confirmedPnr.train.origin_station.code} →{' '}
                {confirmedPnr.to_station_code || confirmedPnr.train.destination_station.code} · Boarding:{' '}
                {confirmedPnr.boarding_station_code}
              </div>
              <div className="text-[#4b5565] font-mono text-[12px]">
                {confirmedPnr.travel_date} · {confirmedPnr.class_code} · {confirmedPnr.quota} · ₹{confirmedPnr.total_amount}
              </div>
              <div className="pt-2 border-t border-[#E2E8F0] space-y-1">
                {confirmedPnr.passengers.map((p) => (
                  <div key={p.id} className="flex justify-between font-mono text-[12px]">
                    <span>{p.name}</span>
                    <span className="text-[#16a34a]">
                      {p.current_status} · {p.coach}/{p.berth_number} ({p.berth_type})
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const p = confirmedPnr.pnr_number;
                  setConfirmedPnr(null);
                  setPnrInput(p);
                  setSubTab('pnr');
                  checkPnrStatus(p);
                }}
                className="flex-1 h-10 bg-[#172B4D] text-white font-medium rounded-lg text-[13px] cursor-pointer"
              >
                Manage PNR / Food
              </button>
              <button
                type="button"
                onClick={() => setConfirmedPnr(null)}
                className="flex-1 h-10 bg-white border border-[#E2E8F0] text-[#172B4D] font-medium rounded-lg text-[13px] cursor-pointer"
              >
                Keep viewing on page
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmedPnr(null);
                  if (onViewBookings) onViewBookings();
                }}
                className="w-full h-10 bg-[#eceff4] text-[#172B4D] font-medium rounded-lg text-[13px] cursor-pointer"
              >
                View in bookings
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
