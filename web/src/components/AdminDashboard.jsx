import React, { useState, useEffect } from 'react';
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
  Wallet,
  Search,
  Users,
  BarChart3,
} from 'lucide-react';
import { adminApi, bookingsApi, paymentsApi } from '../api';
import AdminAnalyticsCharts from './AdminAnalyticsCharts';

export default function AdminDashboard({ currentUser }) {
  const [stats, setStats] = useState(null);
  const [activeTab, setActiveTab] = useState('analytics');
  const [allTransactions, setAllTransactions] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [txSearch, setTxSearch] = useState('');
  const [txCategoryFilter, setTxCategoryFilter] = useState('ALL');
  const [bookings, setBookings] = useState([]);
  const [rides, setRides] = useState([]);
  const [railBookings, setRailBookings] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [users, setUsers] = useState([]);
  const [payments, setPayments] = useState([]);
  const [supportCases, setSupportCases] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [upiSettlements, setUpiSettlements] = useState([]);
  const [merchantUpiId, setMerchantUpiId] = useState('6202126937@mbk');
  const [newUtr, setNewUtr] = useState('');
  const [newAmt, setNewAmt] = useState('');
  const [newChannel, setNewChannel] = useState('Google Pay UPI');
  const [recordingSettlement, setRecordingSettlement] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [actionMsg, setActionMsg] = useState('');

  useEffect(() => {
    loadDashboardData();
  }, []);

  const loadDashboardData = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [sRes, txRes, bRes, rRes, railRes, dRes, uRes, pRes, cRes, aRes, nRes, upiRes] = await Promise.all([
        adminApi.getStats(),
        adminApi.getTransactions(),
        bookingsApi.list(),
        adminApi.getRides(),
        adminApi.getRailBookings(),
        adminApi.getDrivers(),
        adminApi.getUsers(),
        paymentsApi.list(),
        adminApi.getCases(),
        adminApi.getAuditLogs(),
        adminApi.getNotifications(),
        adminApi.getUpiSettlements(),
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
      setSupportCases(cRes.results || []);
      setAuditLogs(aRes.results || []);
      setNotifications(nRes.results || []);
      setUpiSettlements(upiRes.results || []);
      if (upiRes.merchant_upi_id) setMerchantUpiId(upiRes.merchant_upi_id);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to load protected admin dashboard');
    } finally {
      setLoading(false);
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
      setActionMsg(err.message || 'Failed to resolve case');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-6 rt-enter">
      {/* Calm Admin Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#111827]/[0.08]">
        <div>
          <div className="flex items-center gap-2 text-[12px] text-[#0f766e] font-medium mb-1">
            <ShieldCheck className="w-4 h-4" strokeWidth={1.5} />
            <span>Protected operations console</span>
          </div>
          <h1 className="text-[28px] font-medium tracking-tight text-[#111827]">
            Operations &amp; fleet overview
          </h1>
          <p className="text-[13px] text-[#6b7487]">
            Signed in as {currentUser?.first_name || currentUser?.username} ({currentUser?.email})
          </p>
        </div>

        <button
          type="button"
          onClick={loadDashboardData}
          className="h-9 bg-white hover:bg-[#eceff4] text-[#111827] text-[13px] font-medium px-3.5 rounded-lg border border-[#111827]/[0.1] flex items-center gap-2 transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 text-[#4b5565] ${loading ? 'animate-spin' : ''}`} strokeWidth={1.5} />
          <span>Refresh data</span>
        </button>
      </div>

      {errorMsg && (
        <div className="bg-[#dc2626]/10 border border-[#dc2626]/25 text-[#b91c1c] px-4 py-3 rounded-xl text-[13px] font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" strokeWidth={1.5} />
          <span>{errorMsg}</span>
        </div>
      )}

      {actionMsg && (
        <div className="bg-white border border-[#0f766e]/30 text-[#111827] px-4 py-3 rounded-xl text-[13px] flex items-center justify-between">
          <span>{actionMsg}</span>
          <button type="button" onClick={() => setActionMsg('')} className="text-[#6b7487] cursor-pointer">
            Close
          </button>
        </div>
      )}

      {/* KPI Row (4 Clean Stat Cards + Operational Mix Bar) */}
      {stats && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-xl border border-[#111827]/[0.08]">
              <div className="text-[13px] text-[#6b7487]">Gross revenue</div>
              <div className="text-[28px] font-mono font-medium text-[#111827] tabular-nums mt-2 leading-none">
                ₹{Number(stats.total_revenue).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </div>
              <div className="text-[12px] text-[#4b5565] mt-2 font-mono tabular-nums">
                Net ₹{Number(stats.net_revenue).toLocaleString('en-IN', { maximumFractionDigits: 0 })} after refunds
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-[#111827]/[0.08]">
              <div className="text-[13px] text-[#6b7487]">Bookings &amp; conversion</div>
              <div className="text-[28px] font-mono font-medium text-[#111827] tabular-nums mt-2 leading-none">
                {stats.total_bookings}
              </div>
              <div className="text-[12px] text-[#0f766e] mt-2 font-mono tabular-nums">
                {stats.confirmed_bookings} confirmed · {stats.ticket_conversion_rate}% conversion
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-[#111827]/[0.08]">
              <div className="text-[13px] text-[#6b7487]">Rides &amp; active fleet</div>
              <div className="text-[28px] font-mono font-medium text-[#111827] tabular-nums mt-2 leading-none">
                {stats.active_rides}
              </div>
              <div className="text-[12px] text-[#4b5565] mt-2 font-mono tabular-nums">
                {stats.completed_rides} completed · {stats.available_drivers}/{stats.total_drivers} drivers online
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-[#111827]/[0.08]">
              <div className="text-[13px] text-[#6b7487]">Support &amp; outbox</div>
              <div className="text-[28px] font-mono font-medium text-[#111827] tabular-nums mt-2 leading-none">
                {stats.open_support_cases}
              </div>
              <div className="text-[12px] text-[#4b5565] mt-2 font-mono tabular-nums">
                Open cases · {stats.notifications_delivered} messages delivered
              </div>
            </div>
          </div>

          {/* Operational Health Bar */}
          <div className="bg-white p-5 rounded-xl border border-[#111827]/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-[13px] font-medium text-[#111827]">Payment-to-ticket issuance rate</div>
              <div className="text-[12px] text-[#6b7487]">
                Tracks verified Razorpay orders successfully converted into QR and PDF tickets
              </div>
            </div>
            <div className="flex items-center gap-4 min-w-[240px]">
              <div className="flex-1 h-2 bg-[#eceff4] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#0f766e] rounded-full"
                  style={{ width: `${Math.min(100, stats.ticket_conversion_rate)}%` }}
                ></div>
              </div>
              <span className="font-mono text-[14px] font-medium text-[#111827] tabular-nums">
                {stats.ticket_conversion_rate}%
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Separated Section Tabs */}
      <div className="flex flex-wrap bg-[#eceff4] p-1 rounded-xl text-[13px] font-medium gap-1">
        {[
          { id: 'analytics', label: 'Analytics Graphs', icon: BarChart3 },
          { id: 'transactions', label: `All Transactions (${allTransactions.length})`, icon: Wallet },
          { id: 'upi_settlements', label: `UPI Ledger · ${merchantUpiId} (${upiSettlements.length})`, icon: ShieldCheck },
          { id: 'bookings', label: `Bus Bookings (${bookings.length})`, icon: Ticket },
          { id: 'rides', label: `Rides (${rides.length})`, icon: Car },
          { id: 'drivers', label: `Drivers Fleet (${drivers.length})`, icon: Car },
          { id: 'rail', label: `Rail PNR (${railBookings.length})`, icon: Train },
          { id: 'users', label: `Users (${users.length})`, icon: Users },
          { id: 'payments', label: `Razorpay (${payments.length})`, icon: CreditCard },
          { id: 'support', label: `Support (${supportCases.length})`, icon: LifeBuoy },
          { id: 'audit', label: `Audit Logs (${auditLogs.length})`, icon: FileText },
          { id: 'notifications', label: `Outbox (${notifications.length})`, icon: Bell },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 h-9 rounded-lg transition-colors flex items-center gap-2 cursor-pointer ${
                activeTab === tab.id ? 'bg-white text-[#111827]' : 'text-[#4b5565] hover:text-[#111827]'
              }`}
            >
              <Icon className="w-4 h-4 text-[#6b7487]" strokeWidth={1.5} />
              <span className="tabular-nums">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab: Analytics Graphs (All Datasets) */}
      {activeTab === 'analytics' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-[#111827]/[0.08] px-5 py-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-medium text-[#111827]">Platform Data Visualizations</h2>
              <p className="text-[12px] text-[#6b7487]">
                Separated interactive graphs for Revenue, Bus Coaches, Rides &amp; Fleet, Rail PNRs, Merchant UPI Ledger, Users, and Support
              </p>
            </div>
            <span className="font-mono text-[11px] text-[#0f766e] bg-[#0f766e]/10 px-2.5 py-1 rounded-md">
              Live operations metrics
            </span>
          </div>
          <AdminAnalyticsCharts analytics={analytics} datasetFilter="all" />
        </div>
      )}

      {/* Tab 0: All Transactions (Separate Columns & Rows Ledger) */}
      {activeTab === 'transactions' && (() => {
        const filteredTxs = allTransactions.filter((t) => {
          if (txCategoryFilter !== 'ALL' && t.category !== txCategoryFilter) return false;
          if (txSearch.trim()) {
            const q = txSearch.trim().toLowerCase();
            return (
              (t.tx_ref || '').toLowerCase().includes(q) ||
              (t.user_name || '').toLowerCase().includes(q) ||
              (t.user_email || '').toLowerCase().includes(q) ||
              (t.utr_or_ref || '').toLowerCase().includes(q) ||
              (t.payment_method || '').toLowerCase().includes(q)
            );
          }
          return true;
        });
        return (
          <div className="bg-white rounded-xl border border-[#111827]/[0.08] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#111827]/[0.08] flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-medium text-[14px] text-[#111827]">
                  All Platform Transactions Ledger ({filteredTxs.length})
                </div>
                <div className="text-[12px] text-[#6b7487]">
                  Wallet UPI QR recharges, bus coaches, local/outstation rides, and IRCTC rail PNRs
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#6b7487] absolute left-2.5 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                  <input
                    type="text"
                    value={txSearch}
                    onChange={(e) => setTxSearch(e.target.value)}
                    placeholder="Search ref, user, UTR..."
                    className="h-9 bg-[#f5f7fa] border border-[#111827]/10 rounded-lg pl-8 pr-3 text-[12px] text-[#111827] w-48"
                  />
                </div>
                <select
                  value={txCategoryFilter}
                  onChange={(e) => setTxCategoryFilter(e.target.value)}
                  className="h-9 bg-[#f5f7fa] border border-[#111827]/10 rounded-lg px-2.5 text-[12px] text-[#111827]"
                >
                  <option value="ALL">All Categories</option>
                  <option value="Wallet Recharge">Wallet Recharge (QR)</option>
                  <option value="Bus Booking">Bus Booking</option>
                  <option value="Ride-Hailing">Ride-Hailing</option>
                  <option value="Rail PNR">Rail PNR</option>
                  <option value="Wallet Spend">Wallet Spend</option>
                  <option value="Refund Credit">Refund Credit</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px] border-collapse">
                <thead className="bg-[#f5f7fa] text-[#6b7487] text-[11.5px] border-b border-[#111827]/[0.08]">
                  <tr>
                    <th className="px-3.5 py-3 font-medium border-r border-[#111827]/[0.05]">Date &amp; Time</th>
                    <th className="px-3.5 py-3 font-medium border-r border-[#111827]/[0.05]">Transaction Ref</th>
                    <th className="px-3.5 py-3 font-medium border-r border-[#111827]/[0.05]">Customer / User</th>
                    <th className="px-3.5 py-3 font-medium border-r border-[#111827]/[0.05]">Category</th>
                    <th className="px-3.5 py-3 font-medium border-r border-[#111827]/[0.05]">Type</th>
                    <th className="px-3.5 py-3 font-medium border-r border-[#111827]/[0.05]">Payment App / Method</th>
                    <th className="px-3.5 py-3 font-medium border-r border-[#111827]/[0.05]">UTR / Gateway ID</th>
                    <th className="px-3.5 py-3 font-medium text-right border-r border-[#111827]/[0.05]">Amount (₹)</th>
                    <th className="px-3.5 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#111827]/[0.06]">
                  {filteredTxs.map((t) => (
                    <tr key={t.id} className="hover:bg-[#f5f7fa]/80">
                      <td className="px-3.5 py-2.5 font-mono text-[11.5px] text-[#6b7487] whitespace-nowrap border-r border-[#111827]/[0.04]">
                        {new Date(t.created_at).toLocaleString()}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono font-medium text-[#0f766e] whitespace-nowrap border-r border-[#111827]/[0.04]">
                        {t.tx_ref}
                      </td>
                      <td className="px-3.5 py-2.5 border-r border-[#111827]/[0.04]">
                        <div className="font-medium text-[#111827]">{t.user_name}</div>
                        <div className="text-[11px] font-mono text-[#6b7487]">{t.user_email}</div>
                      </td>
                      <td className="px-3.5 py-2.5 text-[#111827] whitespace-nowrap border-r border-[#111827]/[0.04]">
                        {t.category}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono uppercase text-[11px] border-r border-[#111827]/[0.04]">
                        <span
                          className={`px-2 py-0.5 rounded ${
                            t.tx_type === 'credit'
                              ? 'bg-[#dcfce7] text-[#15803d]'
                              : t.tx_type === 'refund'
                              ? 'bg-[#fef3c7] text-[#b45309]'
                              : 'bg-[#eceff4] text-[#4b5565]'
                          }`}
                        >
                          {t.tx_type}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-[#4b5565] whitespace-nowrap border-r border-[#111827]/[0.04]">
                        {t.payment_method}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-[11.5px] text-[#4b5565] whitespace-nowrap border-r border-[#111827]/[0.04]">
                        {t.utr_or_ref || '—'}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono font-semibold text-right tabular-nums text-[#111827] whitespace-nowrap border-r border-[#111827]/[0.04]">
                        ₹{Number(t.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-3.5 py-2.5 text-[12px] capitalize font-medium text-[#16a34a] whitespace-nowrap">
                        {t.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* Tab 1: Bookings */}
      {activeTab === 'bookings' && (
        <div className="space-y-5">
          <AdminAnalyticsCharts analytics={analytics} datasetFilter="bus" />
          <div className="bg-white rounded-xl border border-[#111827]/[0.08] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#111827]/[0.08] font-medium text-[14px] text-[#111827] flex justify-between">
            <span>Customer bookings</span>
            <span className="text-[12px] text-[#6b7487] font-normal">All states</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-[#f5f7fa] text-[#6b7487] text-[12px] border-b border-[#111827]/[0.08]">
                <tr>
                  <th className="px-4 py-3 font-medium">Reference</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Route</th>
                  <th className="px-4 py-3 font-medium text-right">Amount</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Ticket</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111827]/[0.06]">
                {bookings.map((b) => (
                  <tr key={b.id} className="hover:bg-[#f5f7fa]/70">
                    <td className="px-4 py-3 font-mono font-medium text-[#0f766e]">{b.booking_reference}</td>
                    <td className="px-4 py-3 text-[#111827]">{b.customer?.first_name || b.customer?.username}</td>
                    <td className="px-4 py-3 text-[#4b5565]">
                      {b.trip?.route?.origin_city} → {b.trip?.route?.destination_city} ({b.trip?.trip_number})
                    </td>
                    <td className="px-4 py-3 font-mono font-medium text-[#111827] text-right tabular-nums">
                      ₹{Number(b.total_amount).toFixed(2)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-[12px] font-medium capitalize ${
                          b.status === 'confirmed'
                            ? 'text-[#16a34a]'
                            : b.status === 'cancelled'
                            ? 'text-[#dc2626]'
                            : 'text-[#4b5565]'
                        }`}
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[12px] text-[#4b5565]">{b.ticket_number || '—'}</td>
                    <td className="px-4 py-3 text-[#6b7487] font-mono text-[12px] tabular-nums">
                      {new Date(b.created_at).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </div>
        </div>
      )}

      {/* Tab 2: Rides (Separated from Drivers Fleet) */}
      {activeTab === 'rides' && (
        <div className="space-y-5">
          <AdminAnalyticsCharts analytics={analytics} datasetFilter="rides" />
          <div className="bg-white rounded-xl border border-[#111827]/[0.08] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#111827]/[0.08] font-medium text-[14px] text-[#111827]">
              Local rides ledger
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-[#f5f7fa] text-[#6b7487] text-[12px] border-b border-[#111827]/[0.08]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Ride ref</th>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Driver</th>
                    <th className="px-4 py-3 font-medium">Category</th>
                    <th className="px-4 py-3 font-medium">Route</th>
                    <th className="px-4 py-3 font-medium text-right">Fare</th>
                    <th className="px-4 py-3 font-medium">Stage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#111827]/[0.06]">
                  {rides.map((r) => (
                    <tr key={r.id} className="hover:bg-[#f5f7fa]/70">
                      <td className="px-4 py-3 font-mono font-medium text-[#0f766e]">{r.ride_reference}</td>
                      <td className="px-4 py-3 text-[#111827]">{r.customer?.first_name || r.customer?.username}</td>
                      <td className="px-4 py-3 text-[#4b5565]">
                        {r.driver ? r.driver.first_name || r.driver.username : 'Unassigned'}
                      </td>
                      <td className="px-4 py-3 text-[#4b5565]">{r.ride_type_display}</td>
                      <td className="px-4 py-3 text-[#4b5565] max-w-xs truncate">
                        {r.pickup_address} → {r.drop_address}
                      </td>
                      <td className="px-4 py-3 font-mono font-medium text-[#111827] text-right tabular-nums">
                        ₹{Number(r.quoted_fare).toFixed(0)}
                      </td>
                      <td className="px-4 py-3 text-[12px] text-[#4b5565]">{r.status_display}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2a: Drivers Fleet (Separated) */}
      {activeTab === 'drivers' && (
        <div className="space-y-5">
          <AdminAnalyticsCharts analytics={analytics} datasetFilter="drivers" />
          <div className="bg-white rounded-xl border border-[#111827]/[0.08] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#111827]/[0.08] font-medium text-[14px] text-[#111827]">
              Registered driver fleet ({drivers.length})
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-5">
              {drivers.map((d) => (
                <div key={d.id} className="p-4 rounded-xl border border-[#111827]/[0.08] bg-[#f5f7fa] space-y-2 text-[13px]">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#111827]">
                      {d.user?.first_name} {d.user?.last_name}
                    </span>
                    <span className="flex items-center gap-1.5 text-[12px] text-[#4b5565]">
                      <span className={`w-2 h-2 rounded-full ${d.is_available ? 'bg-[#16a34a]' : 'bg-[#94a3b8]'}`}></span>
                      {d.is_available ? 'Online' : 'Offline'}
                    </span>
                  </div>
                  <div className="text-[#4b5565] text-[12px]">
                    {d.vehicle?.model_name} · <span className="font-mono">{d.vehicle?.registration_reference}</span>
                  </div>
                  <div className="flex justify-between text-[#6b7487] text-[12px] pt-2 border-t border-[#111827]/[0.06] font-mono tabular-nums">
                    <span>{d.service_region}</span>
                    <span>
                      {d.rating_summary} rating · {d.total_trips} trips
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2b: Rail PNR Bookings */}
      {activeTab === 'rail' && (
        <div className="space-y-5">
          <AdminAnalyticsCharts analytics={analytics} datasetFilter="rail" />
          <div className="bg-white rounded-xl border border-[#111827]/[0.08] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#111827]/[0.08] font-medium text-[14px] text-[#111827]">
            Indian Railways PNR bookings
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-[#f5f7fa] text-[#6b7487] text-[12px] border-b border-[#111827]/[0.08]">
                <tr>
                  <th className="px-4 py-3 font-medium">PNR</th>
                  <th className="px-4 py-3 font-medium">Train</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Class / Quota</th>
                  <th className="px-4 py-3 font-medium text-right">Amount</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111827]/[0.06]">
                {railBookings.map((rb) => (
                  <tr key={rb.id} className="hover:bg-[#f5f7fa]/70">
                    <td className="px-4 py-3 font-mono font-medium text-[#0f766e]">{rb.pnr_number}</td>
                    <td className="px-4 py-3 text-[#111827]">
                      {rb.train.train_number} {rb.train.name}
                    </td>
                    <td className="px-4 py-3 text-[#4b5565]">{rb.customer?.first_name || rb.customer?.username}</td>
                    <td className="px-4 py-3 font-mono text-[12px]">
                      {rb.class_code} · {rb.quota}
                    </td>
                    <td className="px-4 py-3 font-mono text-right tabular-nums">₹{rb.total_amount}</td>
                    <td className="px-4 py-3 text-[12px] capitalize text-[#16a34a]">{rb.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </div>
        </div>
      )}

      {/* Tab 2c: Users Directory (Separated) */}
      {activeTab === 'users' && (
        <div className="space-y-5">
          <AdminAnalyticsCharts analytics={analytics} datasetFilter="users" />
          <div className="bg-white rounded-xl border border-[#111827]/[0.08] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#111827]/[0.08] font-medium text-[14px] text-[#111827]">
              Registered platform users ({users.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-[#f5f7fa] text-[#6b7487] text-[12px] border-b border-[#111827]/[0.08]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Username / ID</th>
                    <th className="px-4 py-3 font-medium">Name</th>
                    <th className="px-4 py-3 font-medium">Email / Phone</th>
                    <th className="px-4 py-3 font-medium">Role</th>
                    <th className="px-4 py-3 font-medium text-right">Wallet (₹)</th>
                    <th className="px-4 py-3 font-medium">IRCTC Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#111827]/[0.06]">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-[#f5f7fa]/70">
                      <td className="px-4 py-3 font-mono font-medium text-[#0f766e]">{u.username}</td>
                      <td className="px-4 py-3 text-[#111827]">
                        {[u.first_name, u.last_name].filter(Boolean).join(' ') || '—'}
                      </td>
                      <td className="px-4 py-3 text-[#4b5565] text-[12px]">
                        <div>{u.email}</div>
                        <div className="font-mono text-[#6b7487]">{u.phone || '—'}</div>
                      </td>
                      <td className="px-4 py-3 text-[12px] font-mono capitalize text-[#111827]">{u.role}</td>
                      <td className="px-4 py-3 font-mono font-medium text-right tabular-nums">
                        ₹{Number(u.wallet_balance || 0).toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-[12px]">
                        {u.irctc_verified ? (
                          <span className="text-[#16a34a] font-mono">Verified ({u.irctc_user_id})</span>
                        ) : (
                          <span className="text-[#6b7487]">Pending</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Payments */}
      {activeTab === 'payments' && (
        <div className="bg-white rounded-xl border border-[#111827]/[0.08] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#111827]/[0.08] font-medium text-[14px] text-[#111827]">
            Razorpay transactions &amp; refunds
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-[#f5f7fa] text-[#6b7487] text-[12px] border-b border-[#111827]/[0.08]">
                <tr>
                  <th className="px-4 py-3 font-medium">Order ID</th>
                  <th className="px-4 py-3 font-medium">Payment ID</th>
                  <th className="px-4 py-3 font-medium">Booking ref</th>
                  <th className="px-4 py-3 font-medium text-right">Amount</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Refunds</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111827]/[0.06]">
                {payments.map((p) => (
                  <tr key={p.id} className="hover:bg-[#f5f7fa]/70">
                    <td className="px-4 py-3 font-mono text-[12px] text-[#111827]">{p.provider_order_id}</td>
                    <td className="px-4 py-3 font-mono text-[12px] text-[#4b5565]">{p.provider_payment_id || '—'}</td>
                    <td className="px-4 py-3 font-mono text-[12px] text-[#0f766e]">{p.booking_reference || '—'}</td>
                    <td className="px-4 py-3 font-mono font-medium text-[#111827] text-right tabular-nums">
                      ₹{Number(p.amount).toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-[12px] text-[#16a34a] capitalize">{p.status}</td>
                    <td className="px-4 py-3 text-[12px] text-[#6b7487]">
                      {p.refunds?.length ? `${p.refunds.length} refund` : 'None'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Support */}
      {activeTab === 'support' && (
        <div className="space-y-5">
          <AdminAnalyticsCharts analytics={analytics} datasetFilter="support" />
          <div className="bg-white rounded-xl border border-[#111827]/[0.08] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#111827]/[0.08] font-medium text-[14px] text-[#111827]">
            Support queue
          </div>
          <div className="divide-y divide-[#111827]/[0.06]">
            {supportCases.map((c) => (
              <div key={c.id} className="p-5 flex flex-wrap items-start justify-between gap-4 hover:bg-[#f5f7fa]/50">
                <div className="space-y-1 max-w-2xl">
                  <div className="flex items-center gap-3 text-[12px]">
                    <span className="font-mono font-medium text-[#111827]">{c.case_number}</span>
                    <span className={c.status === 'resolved' ? 'text-[#16a34a]' : 'text-amber-700'}>
                      {c.status}
                    </span>
                    <span className="text-[#6b7487] capitalize">{c.priority} priority</span>
                  </div>
                  <h4 className="text-[14px] font-medium text-[#111827]">{c.subject}</h4>
                  <p className="text-[13px] text-[#4b5565]">{c.description}</p>
                  {c.resolution_notes && (
                    <p className="text-[12px] text-[#0f766e] pt-1">Resolution: {c.resolution_notes}</p>
                  )}
                </div>

                {c.status !== 'resolved' && (
                  <button
                    type="button"
                    onClick={() => resolveCase(c.case_number)}
                    className="h-9 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium px-3.5 rounded-lg text-[13px] transition-colors cursor-pointer"
                  >
                    Mark resolved
                  </button>
                )}
              </div>
            ))}
          </div>
          </div>
        </div>
      )}

      {/* Tab 5: Audit Logs */}
      {activeTab === 'audit' && (
        <div className="bg-white rounded-xl border border-[#111827]/[0.08] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#111827]/[0.08] font-medium text-[14px] text-[#111827]">
            Platform audit trail
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-[#f5f7fa] text-[#6b7487] text-[12px] border-b border-[#111827]/[0.08]">
                <tr>
                  <th className="px-4 py-3 font-medium">Time</th>
                  <th className="px-4 py-3 font-medium">Actor</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Resource</th>
                  <th className="px-4 py-3 font-medium">Metadata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111827]/[0.06]">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#f5f7fa]/70">
                    <td className="px-4 py-3 text-[#6b7487] font-mono text-[12px] tabular-nums whitespace-nowrap">
                      {new Date(log.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </td>
                    <td className="px-4 py-3 text-[#111827]">{log.actor_name}</td>
                    <td className="px-4 py-3 font-mono text-[12px] text-[#0f766e]">{log.action}</td>
                    <td className="px-4 py-3 text-[#4b5565] font-mono text-[12px]">
                      {log.resource_type}:{log.resource_id}
                    </td>
                    <td className="px-4 py-3 text-[#6b7487] font-mono text-[12px] truncate max-w-xs">
                      {JSON.stringify(log.details)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 6: UPI Settlements Ledger */}
      {activeTab === 'upi_settlements' && (
        <div className="space-y-5">
          <AdminAnalyticsCharts analytics={analytics} datasetFilter="upi" />
          <div className="bg-white rounded-xl border border-[#111827]/[0.08] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#111827]/[0.08] flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="font-semibold text-[15px] text-[#111827]">
                Merchant UPI Settlement Database ({merchantUpiId})
              </div>
              <div className="text-[12px] text-[#6b7487]">
                Only settled UTRs recorded here or via signed gateway webhooks are accepted at checkout (random 12-digit numbers fail).
              </div>
            </div>
            <form onSubmit={handleRecordUpiSettlement} className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                required
                value={newUtr}
                onChange={(e) => setNewUtr(e.target.value.toUpperCase())}
                placeholder="12-digit Settled UTR"
                className="h-9 bg-[#f5f7fa] border border-slate-300 rounded-lg px-2.5 text-[12px] font-mono uppercase w-44"
              />
              <input
                type="number"
                step="0.01"
                required
                value={newAmt}
                onChange={(e) => setNewAmt(e.target.value)}
                placeholder="Amount ₹"
                className="h-9 bg-[#f5f7fa] border border-slate-300 rounded-lg px-2.5 text-[12px] font-mono w-28"
              />
              <select
                value={newChannel}
                onChange={(e) => setNewChannel(e.target.value)}
                className="h-9 bg-[#f5f7fa] border border-slate-300 rounded-lg px-2.5 text-[12px]"
              >
                <option value="Google Pay UPI">Google Pay</option>
                <option value="PhonePe UPI">PhonePe</option>
                <option value="Paytm UPI">Paytm</option>
                <option value="BHIM UPI">BHIM UPI</option>
              </select>
              <button
                type="submit"
                disabled={recordingSettlement}
                className="h-9 px-3.5 bg-[#0f766e] hover:bg-[#115e59] text-white text-[12px] font-semibold rounded-lg cursor-pointer disabled:opacity-50"
              >
                {recordingSettlement ? 'Saving...' : 'Record Received UTR'}
              </button>
            </form>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="bg-[#f5f7fa] text-[#6b7487] text-[11.5px] border-b border-[#111827]/[0.08]">
                <tr>
                  <th className="px-4 py-3 font-medium">UTR Number</th>
                  <th className="px-4 py-3 font-medium">Receiver UPI</th>
                  <th className="px-4 py-3 font-medium">Channel</th>
                  <th className="px-4 py-3 font-medium text-right">Amount (₹)</th>
                  <th className="px-4 py-3 font-medium">Source</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Claimed Ref / User</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111827]/[0.06]">
                {upiSettlements.map((s) => (
                  <tr key={s.id} className="hover:bg-[#f5f7fa]/80">
                    <td className="px-4 py-2.5 font-mono font-semibold text-[#111827]">{s.utr_number}</td>
                    <td className="px-4 py-2.5 font-mono text-[#0f766e]">{s.receiver_upi}</td>
                    <td className="px-4 py-2.5 text-[#4b5565]">{s.payment_channel}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-right tabular-nums">
                      ₹{Number(s.amount).toFixed(2)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-[#6b7487]">{s.verification_source}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-mono ${
                          s.status === 'unclaimed'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11.5px] text-[#4b5565]">
                      {s.claimed_reference || '—'} {s.claimed_by_email ? `(${s.claimed_by_email})` : ''}
                    </td>
                  </tr>
                ))}
                {upiSettlements.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-[#6b7487] text-[13px]">
                      No UPI settlement records recorded yet for {merchantUpiId}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          </div>
        </div>
      )}

      {activeTab === 'notifications' && (
        <div className="space-y-5">
          <AdminAnalyticsCharts analytics={analytics} datasetFilter="notifications" />
          <div className="bg-white rounded-xl border border-[#111827]/[0.08] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#111827]/[0.08] font-medium text-[14px] text-[#111827]">
            Notification outbox
          </div>
          <div className="divide-y divide-[#111827]/[0.06]">
            {notifications.map((n) => (
              <div key={n.id} className="px-5 py-4 flex items-center justify-between gap-4 text-[13px]">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[12px] text-[#4b5565] bg-[#eceff4] px-2 py-0.5 rounded">
                      {n.channel}
                    </span>
                    <span className="font-medium text-[#111827]">{n.title}</span>
                  </div>
                  <p className="text-[#4b5565] text-[12px]">{n.body}</p>
                  <div className="text-[12px] font-mono text-[#6b7487]">{n.recipient}</div>
                </div>
                <span className="text-[#16a34a] text-[12px] font-medium flex items-center gap-1 flex-shrink-0">
                  <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                  {n.status}
                </span>
              </div>
            ))}
          </div>
          </div>
        </div>
      )}
    </div>
  );
}
