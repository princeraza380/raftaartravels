import React, { useState, useEffect } from 'react';
import {
  Ticket,
  Calendar,
  Clock,
  Download,
  XCircle,
  CheckCircle2,
  Eye,
  X,
  Car,
  Train,
  Wallet,
  Plus,
  QrCode,
  ExternalLink,
  Mail,
  RefreshCw,
  Navigation,
} from 'lucide-react';
import { bookingsApi, ridesApi, railApi, authApi, getApiBaseUrl, downloadAuthenticatedFile } from '../api';

export default function MyBookings({ currentUser }) {
  const [activeTab, setActiveTab] = useState('rides');
  const [bookings, setBookings] = useState([]);
  const [rides, setRides] = useState([]);
  const [railBookings, setRailBookings] = useState([]);
  const [walletBalance, setWalletBalance] = useState('0.00');
  const [walletTxs, setWalletTxs] = useState([]);
  const [showWalletTxs, setShowWalletTxs] = useState(false);

  // Admin UPI QR Recharge Modal state
  const [showRechargeModal, setShowRechargeModal] = useState(false);
  const [rechargeAmt, setRechargeAmt] = useState('500');
  const [rechargeApp, setRechargeApp] = useState('Google Pay');
  const [qrPayload, setQrPayload] = useState(null);
  const [utrInput, setUtrInput] = useState('');
  const [rechargeSubmitting, setRechargeSubmitting] = useState(false);
  const [rechargeErr, setRechargeErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedTicketModal, setSelectedTicketModal] = useState(null);
  const [qrImageError, setQrImageError] = useState(false);
  const [cancellationModalBooking, setCancellationModalBooking] = useState(null);
  const [cancelReason, setCancelReason] = useState('Change of travel plans');
  const [cancelling, setCancelling] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');

  useEffect(() => {
    loadBookings();
  }, [currentUser]);

  const loadBookings = async () => {
    setLoading(true);
    try {
      const [bRes, rRes, railRes, wRes] = await Promise.all([
        bookingsApi.list(),
        ridesApi.list(),
        railApi.listBookings(),
        authApi.getWallet(),
      ]);
      setBookings(bRes.results || []);
      setRides(rRes.results || []);
      setRailBookings(railRes.results || []);
      setWalletBalance(wRes.wallet_balance || '0.00');
      setWalletTxs(wRes.transactions || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateQr = async (e) => {
    e?.preventDefault();
    setRechargeErr('');
    const num = parseFloat(rechargeAmt);
    if (!num || num <= 0 || num > 50000) {
      setRechargeErr('Enter an amount between ₹1 and ₹50,000');
      return;
    }
    setRechargeSubmitting(true);
    try {
      const res = await authApi.generateWalletQr(num, rechargeApp);
      setQrPayload(res);
      setUtrInput('');
    } catch (err) {
      setRechargeErr(err.message || 'Could not generate Admin UPI QR');
    } finally {
      setRechargeSubmitting(false);
    }
  };

  const handleConfirmQrRecharge = async (e) => {
    e.preventDefault();
    setRechargeErr('');
    if (!utrInput.trim() || utrInput.trim().length < 6) {
      setRechargeErr('Enter a valid UTR / UPI Transaction Reference ID (at least 6 characters).');
      return;
    }
    setRechargeSubmitting(true);
    try {
      const res = await authApi.topupWallet({
        amount: qrPayload.amount,
        payment_app: rechargeApp,
        utr_number: utrInput.trim(),
        reference: qrPayload.reference,
        description: `Wallet Recharge via ${rechargeApp} (UTR ${utrInput.trim()})`,
      });
      setWalletBalance(res.wallet_balance);
      setFeedbackMsg(`₹${qrPayload.amount} added via ${rechargeApp} (UTR: ${utrInput.trim().toUpperCase()})`);
      setShowRechargeModal(false);
      setQrPayload(null);
      setUtrInput('');
      loadBookings();
    } catch (err) {
      setRechargeErr(err.message || 'Recharge verification failed');
    } finally {
      setRechargeSubmitting(false);
    }
  };

  const handleRescheduleBus = async (reference) => {
    try {
      const res = await bookingsApi.reschedule(reference);
      setFeedbackMsg(
        `Ticket ${reference} rescheduled to next departure. Updated E-Ticket sent to ${
          res.sent_to_email || currentUser?.email || 'your registered email'
        }`
      );
      loadBookings();
    } catch (err) {
      setFeedbackMsg(err.message || 'Could not reschedule bus booking');
    }
  };

  const handleCancelRail = async (pnr) => {
    try {
      const res = await railApi.cancel(pnr);
      setFeedbackMsg(`PNR ${pnr} cancelled. Refund ₹${res.refund_amount}`);
      loadBookings();
    } catch (err) {
      setFeedbackMsg(err.message || 'Could not cancel PNR');
    }
  };

  const handleCancelBooking = async () => {
    if (!cancellationModalBooking) return;
    setCancelling(true);
    try {
      const res = await bookingsApi.cancel(cancellationModalBooking.booking_reference, cancelReason);
      setFeedbackMsg(`Booking cancelled. Refund of ₹${res.refund_amount} processed`);
      setCancellationModalBooking(null);
      loadBookings();
    } catch (err) {
      setFeedbackMsg(err.message || 'Failed to cancel booking');
    } finally {
      setCancelling(false);
    }
  };

  const renderStatus = (status) => {
    if (status === 'confirmed') {
      return (
        <span className="text-[#16a34a] text-[12px] font-medium flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
          Confirmed
        </span>
      );
    }
    if (status === 'cancelled') {
      return (
        <span className="text-[#dc2626] text-[12px] font-medium flex items-center gap-1.5">
          <XCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
          Cancelled
        </span>
      );
    }
    return <span className="text-[#4b5565] text-[12px] font-medium capitalize">{status}</span>;
  };

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-6 rt-enter">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#111827]/[0.08]">
        <div>
          <h1 className="text-[28px] font-medium tracking-tight text-[#111827]">
            My bookings &amp; tickets
          </h1>
          <p className="text-[14px] text-[#4b5565]">
            Inspect QR boarding passes, download PDF tickets, or manage cancellations
          </p>
        </div>
        <button
          type="button"
          onClick={loadBookings}
          className="h-9 bg-white hover:bg-[#eceff4] text-[#111827] border border-[#111827]/[0.1] text-[13px] font-medium px-3.5 rounded-lg transition-colors cursor-pointer"
        >
          Refresh
        </button>
      </div>

      {feedbackMsg && (
        <div className="bg-white border border-[#0f766e]/30 text-[#111827] px-4 py-3 rounded-xl text-[13px] flex items-center justify-between">
          <span>{feedbackMsg}</span>
          <button type="button" onClick={() => setFeedbackMsg('')} className="text-[#6b7487] cursor-pointer">
            Close
          </button>
        </div>
      )}

      {/* Raftaar Wallet Card */}
      <div className="bg-[#0b0d14] text-[#eef0f5] rounded-2xl p-5 sm:p-6 border border-white/[0.08] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-11 h-11 rounded-xl bg-[#1a1e28] border border-white/[0.08] flex items-center justify-center">
            <Wallet className="w-5 h-5 text-[#2dd4bf]" strokeWidth={1.5} />
          </div>
          <div>
            <span className="text-[12px] text-[#a3a9b8] block">Raftaar wallet balance</span>
            <span className="text-[24px] font-mono font-medium tabular-nums">
              ₹{Number(walletBalance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowRechargeModal(true);
              setQrPayload(null);
              setRechargeErr('');
            }}
            className="h-9 px-4 rounded-lg bg-[#2dd4bf] hover:bg-[#5eead4] text-[#0b0d14] text-[13px] font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <QrCode className="w-4 h-4" strokeWidth={1.75} />
            <span>Add money (UPI / QR)</span>
          </button>
          <button
            type="button"
            onClick={() => setShowWalletTxs(!showWalletTxs)}
            className="h-9 px-3 rounded-lg bg-[#11141c] border border-white/[0.08] text-[12px] text-[#a3a9b8] hover:text-[#eef0f5] cursor-pointer"
          >
            {showWalletTxs ? 'Hide ledger' : `Ledger (${walletTxs.length})`}
          </button>
        </div>
      </div>

      {/* Admin Receive UPI QR Code Wallet Recharge Modal */}
      {showRechargeModal && (
        <div className="fixed inset-0 bg-[#0b0d14]/75 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-5 border border-[#111827]/[0.08] max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#111827]/[0.08]">
              <div className="flex items-center gap-2">
                <QrCode className="w-5 h-5 text-[#0f766e]" strokeWidth={1.5} />
                <h3 className="text-[17px] font-medium text-[#111827]">
                  Add money to Raftaar Wallet
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowRechargeModal(false);
                  setQrPayload(null);
                }}
                className="text-[#6b7487] hover:text-[#111827] cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            {rechargeErr && (
              <div className="bg-[#dc2626]/10 border border-[#dc2626]/25 text-[#b91c1c] px-3.5 py-2.5 rounded-xl text-[12px] font-medium">
                {rechargeErr}
              </div>
            )}

            {!qrPayload ? (
              <form onSubmit={handleGenerateQr} className="space-y-4">
                <div>
                  <label className="block text-[13px] font-medium text-[#111827] mb-1.5">
                    Select recharge amount (₹)
                  </label>
                  <div className="grid grid-cols-4 gap-2 mb-2.5">
                    {['100', '500', '1000', '2000'].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setRechargeAmt(amt)}
                        className={`h-9 rounded-lg border font-mono text-[13px] cursor-pointer ${
                          rechargeAmt === amt
                            ? 'bg-[#0b0d14] text-[#eef0f5] border-[#0b0d14]'
                            : 'bg-[#f5f7fa] text-[#111827] border-[#111827]/10'
                        }`}
                      >
                        ₹{amt}
                      </button>
                    ))}
                  </div>
                  <input
                    type="number"
                    min="1"
                    max="50000"
                    required
                    value={rechargeAmt}
                    onChange={(e) => setRechargeAmt(e.target.value)}
                    placeholder="Enter custom amount"
                    className="w-full h-10 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-3 text-[14px] font-mono text-[#111827]"
                  />
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-[#111827] mb-1.5">
                    Choose your payment app
                  </label>
                  <div className="grid grid-cols-2 gap-2 text-[12px]">
                    {['Google Pay', 'PhonePe', 'Paytm', 'BHIM / Any UPI'].map((app) => (
                      <button
                        key={app}
                        type="button"
                        onClick={() => setRechargeApp(app)}
                        className={`h-9 rounded-lg border font-medium cursor-pointer ${
                          rechargeApp === app
                            ? 'border-[#0f766e] bg-[#f0fdfa] text-[#0f766e]'
                            : 'border-[#111827]/10 text-[#4b5565]'
                        }`}
                      >
                        {app}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={rechargeSubmitting}
                  className="w-full h-11 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium rounded-lg text-[14px] cursor-pointer disabled:opacity-50"
                >
                  {rechargeSubmitting ? 'Generating Admin QR...' : `Generate Admin QR for ₹${rechargeAmt}`}
                </button>
              </form>
            ) : (
              <form onSubmit={handleConfirmQrRecharge} className="space-y-4">
                <div className="bg-[#f5f7fa] rounded-xl p-4 border border-[#111827]/[0.08] text-center space-y-2.5">
                  <div className="text-[12px] font-medium text-[#0f766e]">
                    Scan using {qrPayload.payment_app} to pay Admin
                  </div>
                  <img
                    src={qrPayload.qr_data_url}
                    alt="Admin Receive UPI QR Code"
                    className="w-48 h-48 mx-auto rounded-lg border border-[#111827]/10 bg-white p-2"
                  />
                  <div className="text-[12px] font-mono text-[#111827] space-y-0.5">
                    <div>
                      Pay To: <strong>{qrPayload.admin_name}</strong>
                    </div>
                    <div>
                      UPI ID: <span className="text-[#0f766e] font-semibold">{qrPayload.admin_upi_id}</span>
                    </div>
                    <div>
                      Amount: <span className="font-semibold">₹{qrPayload.amount}</span> · Ref: {qrPayload.reference}
                    </div>
                  </div>
                  <a
                    href={qrPayload.upi_uri}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[#0b0d14] text-[#eef0f5] text-[12px] font-medium"
                  >
                    <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Open {qrPayload.payment_app} App</span>
                  </a>
                </div>

                <div>
                  <label className="block text-[12px] font-medium text-[#111827] mb-1">
                    Enter 12-Digit UPI UTR / Transaction ID for Automated Verification
                  </label>
                  <input
                    type="text"
                    required
                    value={utrInput}
                    onChange={(e) => setUtrInput(e.target.value.toUpperCase())}
                    placeholder="e.g. 433519820411 (12 digits)"
                    className="w-full h-10 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-3 text-[13px] font-mono text-[#111827] uppercase"
                  />
                </div>

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setQrPayload(null)}
                    className="h-10 px-4 bg-[#eceff4] text-[#111827] font-medium rounded-lg text-[13px] cursor-pointer"
                  >
                    Change Amount
                  </button>
                  <button
                    type="submit"
                    disabled={rechargeSubmitting}
                    className="flex-1 h-10 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium rounded-lg text-[13px] cursor-pointer disabled:opacity-50"
                  >
                    {rechargeSubmitting ? 'Crediting wallet...' : 'Verify Payment & Add Money'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {showWalletTxs && (
        <div className="bg-white rounded-xl border border-[#111827]/[0.08] divide-y divide-[#111827]/[0.06]">
          {walletTxs.length === 0 ? (
            <div className="p-4 text-[13px] text-[#6b7487]">No wallet transactions yet</div>
          ) : (
            walletTxs.map((tx) => (
              <div key={tx.id} className="px-4 py-3 flex items-center justify-between text-[13px]">
                <div>
                  <div className="font-medium text-[#111827]">{tx.description}</div>
                  <div className="text-[12px] font-mono text-[#6b7487]">
                    {tx.reference} · {new Date(tx.created_at).toLocaleString()}
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className={tx.tx_type === 'debit' ? 'text-[#dc2626]' : 'text-[#16a34a]'}>
                    {tx.tx_type === 'debit' ? '-' : '+'}₹{tx.amount}
                  </div>
                  <div className="text-[11px] text-[#6b7487]">Bal ₹{tx.balance_after}</div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Bookings Switcher */}
      <div className="flex flex-wrap bg-[#eceff4] p-1 rounded-xl text-[13px] font-medium max-w-lg gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('rides')}
          className={`flex-1 h-9 px-3 rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer ${
            activeTab === 'rides' ? 'bg-white text-[#111827]' : 'text-[#4b5565]'
          }`}
        >
          <Car className="w-4 h-4" strokeWidth={1.5} />
          <span className="tabular-nums">Rides ({rides.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('coaches')}
          className={`flex-1 h-9 px-3 rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer ${
            activeTab === 'coaches' ? 'bg-white text-[#111827]' : 'text-[#4b5565]'
          }`}
        >
          <Ticket className="w-4 h-4" strokeWidth={1.5} />
          <span className="tabular-nums">Buses ({bookings.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('rail')}
          className={`flex-1 h-9 px-3 rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer ${
            activeTab === 'rail' ? 'bg-white text-[#111827]' : 'text-[#4b5565]'
          }`}
        >
          <Train className="w-4 h-4" strokeWidth={1.5} />
          <span className="tabular-nums">Rail PNR ({railBookings.length})</span>
        </button>
      </div>

      {loading ? (
        <div className="bg-white p-12 text-center rounded-xl border border-[#111827]/[0.08]">
          <div className="inline-block w-6 h-6 border-2 border-[#0f766e] border-t-transparent rounded-full animate-spin"></div>
          <p className="mt-3 text-[13px] text-[#4b5565]">Loading bookings</p>
        </div>
      ) : activeTab === 'rides' ? (
        rides.length === 0 ? (
          <div className="bg-white p-12 text-center rounded-xl border border-[#111827]/[0.08] space-y-2">
            <Car className="w-8 h-8 text-[#94a3b8] mx-auto" strokeWidth={1.5} />
            <h3 className="text-[15px] font-medium text-[#111827]">No rides or trips yet</h3>
            <p className="text-[13px] text-[#6b7487]">
              Book an inside-city, outside-city, airport, rental, or tour trip to see it here
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {rides.map((r) => (
              <div
                key={r.id}
                className="bg-white rounded-xl p-5 border border-[#111827]/[0.08] space-y-3"
                style={{ boxShadow: '0 1px 2px rgba(0,0,0,0.04)' }}
              >
                <div className="flex items-start justify-between pb-3 border-b border-[#111827]/[0.06]">
                  <div>
                    <span className="text-[12px] text-[#0f766e] font-medium">
                      {r.travel_mode_display || 'Local Ride'}
                      {r.trip_sub_option ? ` · ${r.trip_sub_option}` : ''}
                    </span>
                    <div className="font-mono text-[14px] font-medium text-[#111827]">{r.ride_reference}</div>
                  </div>
                  <span className="text-[12px] font-medium text-[#4b5565]">{r.status_display}</span>
                </div>

                <div className="text-[13px] space-y-1.5 text-[#111827]">
                  <div className="flex items-start gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#16a34a] mt-1.5 flex-shrink-0"></span>
                    <span>{r.pickup_address}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#dc2626] mt-1.5 flex-shrink-0"></span>
                    <span>{r.drop_address}</span>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#111827]/[0.06] flex items-center justify-between text-[13px]">
                  <span className="text-[#4b5565]">{r.ride_type_display}</span>
                  <span className="font-mono font-medium text-[#111827] tabular-nums">
                    ₹{Number(r.final_fare || r.quoted_fare).toFixed(2)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )
      ) : activeTab === 'rail' ? (
        railBookings.length === 0 ? (
          <div className="bg-white p-12 text-center rounded-xl border border-[#111827]/[0.08] space-y-2">
            <Train className="w-8 h-8 text-[#94a3b8] mx-auto" strokeWidth={1.5} />
            <h3 className="text-[15px] font-medium text-[#111827]">No rail PNR tickets</h3>
            <p className="text-[13px] text-[#6b7487]">Book Indian Railways trains to view your PNR tickets here</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {railBookings.map((rb) => (
              <div
                key={rb.id}
                className="bg-white rounded-xl p-5 border border-[#111827]/[0.08] space-y-3"
                style={{ boxShadow: '0 1px 2px rgba(0,0,0,0.04)' }}
              >
                <div className="flex items-start justify-between pb-3 border-b border-[#111827]/[0.06]">
                  <div>
                    <span className="text-[12px] text-[#0f766e] font-mono font-medium">
                      PNR {rb.pnr_number}
                    </span>
                    <div className="text-[15px] font-medium text-[#111827]">
                      {rb.train.train_number} {rb.train.name}
                    </div>
                  </div>
                  {renderStatus(rb.status)}
                </div>

                <div className="text-[13px] text-[#4b5565] font-mono tabular-nums">
                  {rb.train.origin_station.code} → {rb.train.destination_station.code} · {rb.travel_date} ·{' '}
                  {rb.class_code} ({rb.quota})
                </div>

                <div className="space-y-1 text-[12px] bg-[#f5f7fa] p-3 rounded-lg border border-[#111827]/[0.06]">
                  {rb.passengers.map((p) => (
                    <div key={p.id} className="flex justify-between font-mono">
                      <span className="text-[#111827]">{p.name}</span>
                      <span className="text-[#4b5565]">
                        {p.current_status} · {p.coach}/{p.berth_number} ({p.berth_type})
                      </span>
                    </div>
                  ))}
                </div>

                <div className="pt-2 border-t border-[#111827]/[0.06] flex flex-wrap items-center justify-between gap-2 text-[13px]">
                  <div>
                    <span className="font-mono font-medium text-[#111827] tabular-nums">
                      ₹{Number(rb.total_amount).toFixed(2)}
                    </span>
                    {rb.status !== 'cancelled' && currentUser?.email && (
                      <span className="ml-2 text-[11px] text-emerald-700 inline-flex items-center gap-1">
                        <Mail className="w-3 h-3" /> Emailed to {currentUser.email}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {rb.status !== 'cancelled' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => downloadAuthenticatedFile(`/api/rail/pnr/${encodeURIComponent(rb.pnr_number)}/pdf/`, `IRCTC_ERS_${rb.pnr_number}.pdf`)}
                          className="h-8 px-2.5 bg-[#111827] hover:bg-[#1f2937] text-white text-[12px] font-medium rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" /> ERS PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCancelRail(rb.pnr_number)}
                          className="text-[#dc2626] hover:underline text-[13px] font-medium cursor-pointer"
                        >
                          Cancel PNR
                        </button>
                      </>
                    ) : (
                      <span className="text-[12px] text-[#dc2626] font-mono">
                        Refund ₹{rb.refund_amount}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : bookings.length === 0 ? (
        <div className="bg-white p-12 text-center rounded-xl border border-[#111827]/[0.08] space-y-2">
          <Ticket className="w-8 h-8 text-[#94a3b8] mx-auto" strokeWidth={1.5} />
          <h3 className="text-[15px] font-medium text-[#111827]">No bookings yet</h3>
          <p className="text-[13px] text-[#6b7487] max-w-sm mx-auto">
            Search intercity departures to reserve a seat and issue your digital pass
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {bookings.map((booking) => {
            const depDate = booking.trip?.departure_datetime
              ? new Date(booking.trip.departure_datetime)
              : null;
            return (
              <div
                key={booking.id}
                className="bg-white rounded-xl p-6 border border-[#111827]/[0.08] flex flex-col justify-between space-y-4"
                style={{ boxShadow: '0 1px 2px rgba(0,0,0,0.04)' }}
              >
                <div>
                  <div className="flex items-start justify-between pb-3 border-b border-[#111827]/[0.06]">
                    <div>
                      <span className="text-[12px] text-[#6b7487] block">Booking reference</span>
                      <div className="font-mono font-medium text-[#111827] text-[14px]">
                        {booking.booking_reference}
                      </div>
                    </div>
                    {renderStatus(booking.status)}
                  </div>

                  <div className="mt-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[15px] font-medium text-[#111827]">
                        {booking.trip?.route?.origin_city} → {booking.trip?.route?.destination_city}
                      </span>
                      <span className="font-mono font-medium text-[#111827] text-[16px] tabular-nums">
                        ₹{Number(booking.total_amount).toFixed(2)}
                      </span>
                    </div>

                    <div className="text-[12px] font-mono text-[#6b7487] flex items-center gap-4 tabular-nums">
                      <span className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} />
                        {depDate
                          ? depDate.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
                          : 'N/A'}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" strokeWidth={1.5} />
                        {depDate
                          ? depDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                          : 'N/A'}
                      </span>
                    </div>

                    <div className="text-[13px] text-[#4b5565] pt-1">
                      Operator: {booking.trip?.operator?.name}
                    </div>

                    <div className="text-[13px] text-[#4b5565]">
                      Passengers: {booking.passenger_summary}
                    </div>

                    {booking.ticket_number && (
                      <div className="text-[12px] text-[#0f766e] font-mono pt-1 flex flex-wrap items-center gap-2">
                        <span>Ticket {booking.ticket_number}</span>
                        {booking.status === 'confirmed' && currentUser?.email && (
                          <span className="text-[11px] text-emerald-700 font-sans inline-flex items-center gap-1 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                            <Mail className="w-3 h-3" /> Sent to {currentUser.email}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#111827]/[0.06] flex flex-wrap gap-2 justify-between items-center">
                  {booking.status === 'confirmed' ? (
                    <>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => { setQrImageError(false); setSelectedTicketModal(booking); }}
                          className="h-9 bg-[#eceff4] hover:bg-[#e2e8f0] text-[#111827] text-[13px] font-medium px-3 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-4 h-4 text-[#4b5565]" strokeWidth={1.5} />
                          <span>QR pass</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => downloadAuthenticatedFile(`/api/tickets/${encodeURIComponent(booking.ticket_number)}/pdf/`, `${booking.ticket_number}.pdf`)}
                          className="h-9 bg-[#111827] hover:bg-[#1f2937] text-white text-[13px] font-medium px-3 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-4 h-4" strokeWidth={1.5} />
                          <span>PDF ticket</span>
                        </button>

                        {booking.trip?.route?.origin_city && booking.trip?.route?.destination_city && (
                          <a
                            href={`https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(
                              booking.trip.route.origin_city
                            )}&destination=${encodeURIComponent(booking.trip.route.destination_city)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="h-9 bg-[#f5f7fa] hover:bg-[#eceff4] border border-[#111827]/10 text-[#0f766e] text-[12px] font-medium px-2.5 rounded-lg inline-flex items-center gap-1"
                          >
                            <Navigation className="w-3.5 h-3.5" />
                            <span>Google Map</span>
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => handleRescheduleBus(booking.booking_reference)}
                          className="h-9 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[12px] font-medium px-2.5 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Reschedule</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setCancellationModalBooking(booking)}
                        className="text-[#dc2626] hover:underline text-[13px] font-medium px-2 py-1 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </>
                  ) : booking.status === 'cancelled' ? (
                    <div className="text-[12px] text-[#dc2626] font-mono">
                      Cancelled {new Date(booking.cancelled_at || booking.updated_at).toLocaleDateString()}
                      {booking.refund_eligible_amount > 0 && ` · Refund ₹${booking.refund_eligible_amount}`}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* QR Boarding Pass Modal */}
      {selectedTicketModal && (
        <div className="fixed inset-0 bg-[#0b0d14]/70 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 text-center space-y-5 border border-[#111827]/[0.08] rt-enter">
            <div className="flex justify-between items-center pb-3 border-b border-[#111827]/[0.08]">
              <span className="text-[13px] font-medium text-[#111827]">Boarding pass</span>
              <button
                type="button"
                onClick={() => setSelectedTicketModal(null)}
                className="text-[#6b7487] hover:text-[#111827] cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="p-4 bg-[#f5f7fa] rounded-xl border border-[#111827]/[0.08] inline-block">
              {qrImageError ? (
                <div className="p-6 text-xs font-mono text-slate-600">
                  QR token:<br />
                  {selectedTicketModal.qr_token?.substring(0, 24)}...
                </div>
              ) : (
                <img
                  src={`${getApiBaseUrl()}/media/qr_codes/qr_${selectedTicketModal.qr_token?.substring(0, 16)}.png`}
                  alt="Ticket QR Code"
                  className="w-44 h-44 mx-auto"
                  onError={() => setQrImageError(true)}
                />
              )}
            </div>

            <div className="space-y-1">
              <div className="font-mono text-[14px] font-medium text-[#111827]">
                {selectedTicketModal.ticket_number}
              </div>
              <div className="text-[13px] text-[#4b5565]">
                {selectedTicketModal.trip?.route?.origin_city} → {selectedTicketModal.trip?.route?.destination_city}
              </div>
              <div className="text-[13px] text-[#111827]">
                {selectedTicketModal.passenger_summary}
              </div>
            </div>

            <button
              type="button"
              onClick={() => downloadAuthenticatedFile(`/api/tickets/${encodeURIComponent(selectedTicketModal.ticket_number)}/pdf/`, `${selectedTicketModal.ticket_number}.pdf`)}
              className="w-full h-10 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium px-4 rounded-lg text-[13px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" strokeWidth={1.5} />
              <span>Download PDF pass</span>
            </button>
          </div>
        </div>
      )}

      {/* Cancellation Modal */}
      {cancellationModalBooking && (
        <div className="fixed inset-0 bg-[#0b0d14]/70 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-[#111827]/[0.08] rt-enter">
            <h3 className="text-[18px] font-medium text-[#111827]">Cancel booking</h3>
            <p className="text-[13px] text-[#4b5565]">
              Cancel reference <span className="font-mono text-[#111827]">{cancellationModalBooking.booking_reference}</span>
            </p>

            <div className="bg-[#f5f7fa] p-4 rounded-xl border border-[#111827]/[0.08] text-[13px] space-y-2">
              <div className="font-medium text-[#111827]">Refund policy</div>
              <ul className="list-disc pl-4 space-y-1 text-[#4b5565] text-[12px]">
                <li>More than 12 hours before departure: 85% refund</li>
                <li>4 to 12 hours before departure: 50% refund</li>
                <li>Under 4 hours before departure: non-refundable</li>
              </ul>
              <div className="pt-2 border-t border-[#111827]/[0.08] flex justify-between font-medium text-[#111827]">
                <span>Estimated refund</span>
                <span className="font-mono text-[#0f766e] tabular-nums">
                  ₹{(cancellationModalBooking.total_amount * 0.85).toFixed(2)}
                </span>
              </div>
            </div>

            <div>
              <label className="text-[12px] text-[#4b5565] mb-1 block">Reason</label>
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                className="w-full h-9 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-3 text-[13px] focus:outline-none focus:border-[#0f766e]"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={cancelling}
                onClick={handleCancelBooking}
                className="flex-1 h-10 bg-[#dc2626] hover:bg-[#b91c1c] text-white font-medium px-4 rounded-lg text-[13px] transition-colors cursor-pointer disabled:opacity-50"
              >
                {cancelling ? 'Processing...' : 'Confirm cancel'}
              </button>
              <button
                type="button"
                onClick={() => setCancellationModalBooking(null)}
                className="flex-1 h-10 bg-[#eceff4] hover:bg-[#e2e8f0] text-[#111827] font-medium px-4 rounded-lg text-[13px] transition-colors cursor-pointer"
              >
                Keep booking
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
