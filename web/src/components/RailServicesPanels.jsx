import React, { useState, useEffect } from 'react';
import { Radio, BedDouble, Calculator, ShieldAlert, Check } from 'lucide-react';
import { railApi, authApi } from '../api';
import CityAutocomplete from './CityAutocomplete';
import VerifiedPaymentSection from './VerifiedPaymentSection';

export function LiveStationPanel({ stations, onOpenTrainSchedule, onError }) {
  const [stationQuery, setStationQuery] = useState('New Delhi (NDLS)');
  const [board, setBoard] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadBoard = async (rawCode) => {
    const code = (rawCode || stationQuery).split('(').pop().replace(')', '').trim().toUpperCase();
    if (!code) return;
    setLoading(true);
    try {
      const res = await railApi.getLiveStationBoard(code);
      setBoard(res);
    } catch (err) {
      onError?.(err.message || 'Failed to load live station board');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBoard('NDLS');
  }, []);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl p-5 border border-[#111827]/[0.08] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
        <div className="sm:col-span-3">
          <CityAutocomplete
            theme="light"
            label="Select any of 8,988 railway stations"
            icon={<Radio className="w-4 h-4 text-[#0f766e]" strokeWidth={1.5} />}
            value={stationQuery}
            onChange={setStationQuery}
            onSelect={(it) => loadBoard(it.code)}
            suggestions={stations}
            fetchSuggestions={async (q) => (await railApi.searchStations(q)).items || []}
            placeholder="Station code or name (NDLS, BDHL, CSMT, KYN...)"
          />
        </div>
        <button
          type="button"
          onClick={() => loadBoard(stationQuery)}
          className="h-10 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium rounded-lg text-[13px] cursor-pointer"
        >
          Show Live Station
        </button>
      </div>

      {loading ? (
        <div className="bg-white p-10 text-center rounded-2xl border border-[#111827]/[0.08] text-[13px] text-[#6b7487]">
          Loading arriving &amp; departing trains...
        </div>
      ) : board ? (
        <div className="bg-white rounded-2xl p-6 border border-[#111827]/[0.08] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#111827]/[0.08]">
            <div>
              <h3 className="text-[17px] font-medium text-[#111827]">
                {board.station.name} ({board.station.code})
              </h3>
              <p className="text-[12px] font-mono text-[#6b7487]">
                {board.station.city}, {board.station.state} {board.station.zone ? `· Zone ${board.station.zone}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {board.source === 'railradar' && (
                <span className="font-medium text-[11px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-lg">
                  Live Arrivals &amp; Departures
                </span>
              )}
              <span className="font-mono text-[12px] bg-[#f0fdfa] text-[#0f766e] px-3 py-1 rounded-lg border border-[#0f766e]/25">
                {board.count} trains stopping
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-[#f5f7fa] text-[#6b7487] text-[12px] border-b border-[#111827]/[0.08]">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Train</th>
                  <th className="px-3 py-2.5 font-medium">Route</th>
                  <th className="px-3 py-2.5 font-medium">Arr / Dep</th>
                  <th className="px-3 py-2.5 font-medium">PF</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111827]/[0.06]">
                {board.trains.map((tr, idx) => (
                  <tr key={idx}>
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => onOpenTrainSchedule?.(tr.train_number)}
                        className="text-left hover:underline cursor-pointer"
                      >
                        <span className="font-mono font-semibold text-[#0f766e] mr-1.5">{tr.train_number}</span>
                        <span className="font-medium text-[#111827]">{tr.train_name}</span>
                      </button>
                    </td>
                    <td className="px-3 py-2.5 text-[12px] text-[#4b5565]">
                      {tr.from} → {tr.to}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[12px]">
                      {tr.arrival} / {tr.departure}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[12px]">PF {tr.platform}</td>
                    <td className="px-3 py-2.5 font-mono text-[12px]">
                      <span className={tr.delay_min === 0 ? 'text-[#16a34a]' : 'text-[#d97706]'}>
                        {tr.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function RetiringRoomPanel({ myRailBookings, walletBalance, onWalletRefresh, onSuccess, onError }) {
  const [roomTypes, setRoomTypes] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [pnr, setPnr] = useState(myRailBookings?.[0]?.pnr_number || '4829103847');
  const [stationCode, setStationCode] = useState('NDLS');
  const [roomType, setRoomType] = useState('AC Deluxe Double Room');
  const [hours, setHours] = useState(12);
  const [payMode, setPayMode] = useState('wallet');
  const [payVerification, setPayVerification] = useState(null);

  const selectedRoomObj = roomTypes.find((r) => r.type === roomType) || roomTypes[0] || {};
  const roomFare =
    hours >= 48
      ? Number(selectedRoomObj.rate_48h || 2850)
      : hours >= 24
      ? Number(selectedRoomObj.rate_24h || 1550)
      : Number(selectedRoomObj.rate_12h || 950);

  const loadData = () => {
    railApi
      .getRetiringRooms()
      .then((res) => {
        setRoomTypes(res.room_types || []);
        setBookings(res.bookings || []);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleBook = async (e) => {
    e.preventDefault();
    try {
      const res = await railApi.bookRetiringRoom({
        pnr_number: pnr,
        station_code: stationCode,
        room_type: roomType,
        duration_hours: hours,
        payment_method: payMode === 'wallet' ? 'wallet' : payVerification?.payment_method || 'upi',
        payment_app: payVerification?.payment_app,
        utr_number: payVerification?.utr_number,
        paid_amount: payVerification?.paid_amount,
      });
      onSuccess?.(`Retiring Room ${res.booking_ref} confirmed at ${res.station_name}!`);
      loadData();
      authApi.getWallet().then((w) => onWalletRefresh?.(w.wallet_balance)).catch(() => {});
    } catch (err) {
      onError?.(err.message || 'Retiring Room booking failed');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form onSubmit={handleBook} className="lg:col-span-6 bg-white rounded-2xl p-6 border border-[#111827]/[0.08] space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-[#111827]/[0.08]">
          <BedDouble className="w-4 h-4 text-[#0f766e]" strokeWidth={1.5} />
          <h3 className="text-[17px] font-medium text-[#111827]">IRCTC Retiring Room &amp; Lounge Booking</h3>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] text-[#6b7487] mb-1">PNR Number</label>
            <input
              type="text"
              value={pnr}
              onChange={(e) => setPnr(e.target.value)}
              className="w-full h-9 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-3 text-[13px] font-mono"
            />
          </div>
          <div>
            <label className="block text-[12px] text-[#6b7487] mb-1">Station Code</label>
            <input
              type="text"
              value={stationCode}
              onChange={(e) => setStationCode(e.target.value.toUpperCase())}
              className="w-full h-9 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-3 text-[13px] font-mono uppercase"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] text-[#6b7487] mb-1">Room Category</label>
            <select
              value={roomType}
              onChange={(e) => setRoomType(e.target.value)}
              className="w-full h-9 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-2.5 text-[12px]"
            >
              {roomTypes.map((r) => (
                <option key={r.type} value={r.type}>
                  {r.type} (12h ₹{r.rate_12h} / 24h ₹{r.rate_24h})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] text-[#6b7487] mb-1">Slot Duration</label>
            <select
              value={hours}
              onChange={(e) => setHours(parseInt(e.target.value, 10))}
              className="w-full h-9 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-2.5 text-[12px]"
            >
              <option value={12}>12 Hours</option>
              <option value={24}>24 Hours</option>
              <option value={48}>48 Hours</option>
            </select>
          </div>
        </div>
        <VerifiedPaymentSection
          amount={roomFare}
          walletBalance={walletBalance}
          paymentMode={payMode}
          onPaymentModeChange={setPayMode}
          onVerificationChange={setPayVerification}
        />
        <button
          type="submit"
          disabled={!payVerification?.ready}
          className="w-full h-10 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium rounded-lg text-[13px] cursor-pointer disabled:opacity-50"
        >
          Book Station Retiring Room (₹{roomFare.toFixed(2)})
        </button>
      </form>

      <div className="lg:col-span-6 bg-white rounded-2xl p-6 border border-[#111827]/[0.08] space-y-3">
        <h4 className="text-[15px] font-medium text-[#111827]">Your Retiring Room Bookings</h4>
        {bookings.length === 0 ? (
          <p className="text-[13px] text-[#6b7487]">No retiring room bookings yet.</p>
        ) : (
          bookings.map((b) => (
            <div key={b.id} className="p-3.5 bg-[#f5f7fa] rounded-xl border border-[#111827]/[0.06] text-[12px] space-y-1">
              <div className="flex justify-between font-mono font-medium text-[#111827]">
                <span>{b.booking_ref} · {b.station_code}</span>
                <span className="text-[#16a34a]">₹{b.total_amount}</span>
              </div>
              <div className="text-[#4b5565]">
                {b.room_type} ({b.duration_hours}h) · PNR {b.pnr_number} · {b.check_in_date}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function RefundAndMadadPanel({ myRailBookings, onSuccess, onError }) {
  const [cls, setCls] = useState('3A');
  const [fare, setFare] = useState('1850');
  const [hours, setHours] = useState('36');
  const [tStatus, setTStatus] = useState('CNF');
  const [calcResult, setCalcResult] = useState(null);

  const [madadPnr, setMadadPnr] = useState(myRailBookings?.[0]?.pnr_number || '4829103847');
  const [issueType, setIssueType] = useState('Coach Cleanliness / Water');
  const [description, setDescription] = useState('');
  const [complaints, setComplaints] = useState([]);

  const runCalc = () => {
    railApi
      .getRefundCalculator({ class_code: cls, fare, hours_before: hours, status: tStatus })
      .then(setCalcResult)
      .catch(() => {});
  };

  const loadComplaints = () => {
    railApi.getRailMadad().then((res) => setComplaints(res.complaints || [])).catch(() => {});
  };

  useEffect(() => {
    runCalc();
    loadComplaints();
  }, []);

  const handleMadadSubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await railApi.submitRailMadad({ pnr_number: madadPnr, issue_type: issueType, description });
      setDescription('');
      onSuccess?.(res.message);
      loadComplaints();
    } catch (err) {
      onError?.(err.message || 'Failed to register Rail Madad complaint');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Official IRCTC Cancellation & Refund Calculator */}
      <div className="lg:col-span-6 bg-white rounded-2xl p-6 border border-[#111827]/[0.08] space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-[#111827]/[0.08]">
          <Calculator className="w-4 h-4 text-[#0f766e]" strokeWidth={1.5} />
          <h3 className="text-[17px] font-medium text-[#111827]">IRCTC Refund &amp; TDR Rules Calculator</h3>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[12px]">
          <select value={cls} onChange={(e) => setCls(e.target.value)} className="h-9 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-2">
            {['1A', 'EC', '2A', '3A', '3E', 'CC', 'SL', '2S'].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input type="number" value={fare} onChange={(e) => setFare(e.target.value)} placeholder="Fare ₹" className="h-9 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-2.5 font-mono" />
          <select value={hours} onChange={(e) => setHours(e.target.value)} className="h-9 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-2">
            <option value="72">&gt; 48 hrs before</option>
            <option value="24">12–48 hrs before</option>
            <option value="8">4–12 hrs before</option>
            <option value="2">&lt; 4 hrs before</option>
          </select>
          <select value={tStatus} onChange={(e) => setTStatus(e.target.value)} className="h-9 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-2">
            <option value="CNF">Confirmed</option>
            <option value="RAC">RAC / WL</option>
          </select>
        </div>
        <button type="button" onClick={runCalc} className="w-full h-9 bg-[#111827] text-white text-[12px] font-medium rounded-lg cursor-pointer">
          Calculate Exact IRCTC Refund
        </button>
        {calcResult && (
          <div className="bg-[#f5f7fa] p-4 rounded-xl border border-[#111827]/[0.08] space-y-2 text-[13px]">
            <div className="flex justify-between">
              <span className="text-[#4b5565]">Cancellation deduction</span>
              <span className="font-mono text-[#dc2626]">₹{calcResult.cancellation_charge}</span>
            </div>
            <div className="flex justify-between font-semibold text-[#111827]">
              <span>Estimated refund</span>
              <span className="font-mono text-[#16a34a]">₹{calcResult.estimated_refund}</span>
            </div>
            <div className="text-[11px] text-[#6b7487] pt-1 border-t border-[#111827]/[0.06]">{calcResult.rule}</div>
          </div>
        )}
      </div>

      {/* IRCTC Rail Madad 139 */}
      <div className="lg:col-span-6 bg-white rounded-2xl p-6 border border-[#111827]/[0.08] space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-[#111827]/[0.08]">
          <ShieldAlert className="w-4 h-4 text-[#dc2626]" strokeWidth={1.5} />
          <h3 className="text-[17px] font-medium text-[#111827]">Rail Madad (139 Grievance &amp; Assistance)</h3>
        </div>
        <form onSubmit={handleMadadSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="text"
              value={madadPnr}
              onChange={(e) => setMadadPnr(e.target.value)}
              placeholder="PNR Number"
              className="h-9 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-3 text-[12px] font-mono"
            />
            <select value={issueType} onChange={(e) => setIssueType(e.target.value)} className="h-9 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-2.5 text-[12px]">
              <option>Coach Cleanliness / Water</option>
              <option>AC / Electrical Issue</option>
              <option>Medical Assistance (139)</option>
              <option>Security / RPF (182)</option>
              <option>Catering / Overcharging</option>
            </select>
          </div>
          <textarea
            rows={2}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe coach/berth issue or assistance needed..."
            className="w-full bg-[#f5f7fa] border border-[#111827]/15 rounded-lg p-3 text-[13px]"
          />
          <button type="submit" className="w-full h-9 bg-[#0f766e] text-white font-medium rounded-lg text-[13px] cursor-pointer">
            Submit to Rail Madad 139
          </button>
        </form>
        {complaints.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-[#111827]/[0.08]">
            {complaints.slice(0, 4).map((c) => (
              <div key={c.case_number} className="text-[12px] p-2.5 bg-[#f5f7fa] rounded-lg flex justify-between items-center">
                <span><span className="font-mono font-medium">{c.case_number}</span> · {c.subject}</span>
                <span className="font-mono text-[#0f766e] uppercase">{c.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
