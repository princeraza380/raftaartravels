import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Plus,
  Trash2,
  RefreshCw,
  ShieldCheck,
  Users,
  BookmarkPlus,
  Check,
  AlertCircle,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { railApi, authApi } from '../api';
import VerifiedPaymentSection from './VerifiedPaymentSection';
import PhoneOtpVerification from './PhoneOtpVerification';
import { isFirebaseClientConfigured } from '../firebase';

const MASTER_PAX_KEY = 'raftaar_irctc_master_pax';

const MEAL_PRICES = {
  'No Food': 0,
  'Veg Meal': 120,
  'Non-Veg Meal': 160,
  'Jain Meal': 120,
};

function generateCaptcha() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 5; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export default function RailReservationModal({
  bookingContext,
  travelDate,
  quota,
  concession = false,
  currentUser,
  walletBalance,
  onClose,
  onSuccess,
  onWalletRefresh,
}) {
  const { train, cls, selectedDate } = bookingContext;
  const effectiveDate = selectedDate || travelDate;
  const [stops, setStops] = useState(() =>
    train.segment?.intermediate_stops?.length
      ? train.segment.intermediate_stops
      : train.route_stops || []
  );

  React.useEffect(() => {
    if (!stops || stops.length <= 1) {
      railApi
        .getSchedule(train.train_number)
        .then((res) => {
          if (res.route_stops?.length) setStops(res.route_stops);
        })
        .catch(() => {});
    }
  }, [train.train_number]);

  const [step, setStep] = useState(1); // 1: Passengers, 2: Review + Captcha, 3: Payment
  const [boardingCode, setBoardingCode] = useState(
    train.segment?.from_code || train.origin_station.code
  );
  const [passengers, setPassengers] = useState([
    {
      name: currentUser?.first_name
        ? `${currentUser.first_name} ${currentUser.last_name || ''}`.trim()
        : 'Aman Sharma',
      age: 28,
      gender: 'male',
      nationality: 'India',
      berth_preference: ['CC', 'EC', '2S'].includes(cls.class_code) ? 'Window Seat' : 'Lower',
      meal_preference: 'No Food',
    },
  ]);
  const [infants, setInfants] = useState([]);
  const [masterList, setMasterList] = useState(() => {
    try {
      const saved = localStorage.getItem(MASTER_PAX_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // IRCTC Preferences
  const [autoUpgrade, setAutoUpgrade] = useState(true);
  const [confirmBerthOnly, setConfirmBerthOnly] = useState(false);
  const [vikalpOpted, setVikalpOpted] = useState(false);
  const [bookingOtpPhone, setBookingOtpPhone] = useState(() => currentUser?.phone || '');
  const [bookingOtpToken, setBookingOtpToken] = useState('');
  const [travelInsurance, setTravelInsurance] = useState(true);
  const [coachPref, setCoachPref] = useState('');
  const [useGst, setUseGst] = useState(false);
  const [gstin, setGstin] = useState('');
  const [gstCompany, setGstCompany] = useState('');

  const overlayRef = useRef(null);
  const cardRef = useRef(null);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    overlayRef.current?.scrollTo(0, 0);
    cardRef.current?.scrollTo(0, 0);
  }, [step, bookingContext?.train?.train_number, bookingContext?.cls?.class_code]);

  // Step 2 Captcha
  const [captchaCode, setCaptchaCode] = useState(() => generateCaptcha());
  const [captchaInput, setCaptchaInput] = useState('');

  // Step 3 Payment
  const [paymentMode, setPaymentMode] = useState('wallet');
  const [paymentVerification, setPaymentVerification] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const maxPax = quota === 'TQ' || quota === 'PT' ? 4 : 6;

  const fareSummary = useMemo(() => {
    const segBase = parseFloat(cls.segment_base_fare || cls.base_fare || 0);
    const baseTatkal = parseFloat(cls.tatkal_surcharge || 0);
    const tatkalAdd = quota === 'TQ' ? baseTatkal : quota === 'PT' ? baseTatkal * 1.5 : 0;
    const perPaxTicket = segBase + tatkalAdd;
    const ticketTotal = perPaxTicket * passengers.length;
    const cateringTotal = passengers.reduce(
      (sum, p) => sum + (MEAL_PRICES[p.meal_preference] || 0),
      0
    );
    const insuranceTotal = travelInsurance ? 0.45 * passengers.length : 0;
    const isAc = ['1A', 'EC', '2A', '3A', '3E', 'CC'].includes(cls.class_code);
    const convFee = isAc ? 35.4 : 17.7;
    const grandTotal = ticketTotal + cateringTotal + insuranceTotal + convFee;
    return {
      perPaxTicket,
      ticketTotal,
      cateringTotal,
      insuranceTotal,
      convFee,
      grandTotal,
    };
  }, [cls, quota, passengers, travelInsurance]);

  React.useEffect(() => {
    authApi
      .getMasterPassengers()
      .then((res) => {
        if (Array.isArray(res?.passengers) && res.passengers.length > 0) {
          setMasterList(res.passengers);
        }
      })
      .catch(() => {});
  }, []);

  const saveToMasterList = (pax) => {
    if (!pax.name.trim()) return;
    const next = [
      ...masterList.filter((m) => m.name.toLowerCase() !== pax.name.trim().toLowerCase()),
      {
        name: pax.name.trim(),
        age: pax.age,
        gender: pax.gender,
        berth_preference: pax.berth_preference,
      },
    ].slice(0, 10);
    setMasterList(next);
    authApi.saveMasterPassengers(next).catch(() => {});
    try {
      localStorage.setItem(MASTER_PAX_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const addFromMaster = (m) => {
    if (passengers.length >= maxPax) return;
    setPassengers([
      ...passengers,
      {
        ...m,
        nationality: 'India',
        meal_preference: 'No Food',
      },
    ]);
  };

  const goToReview = (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (passengers.some((p) => !p.name.trim())) {
      setErrorMsg('Enter full name for every passenger.');
      return;
    }
    if (quota === 'SS') {
      const validSr = passengers.some(
        (p) => (p.gender === 'male' && p.age >= 60) || (p.gender === 'female' && p.age >= 45)
      );
      if (!validSr) {
        setErrorMsg('Senior Citizen (SS) quota requires Male >= 60 yrs or Female >= 45 yrs.');
        return;
      }
    }
    setCaptchaCode(generateCaptcha());
    setCaptchaInput('');
    setStep(2);
  };

  const handleConfirmBooking = async () => {
    setErrorMsg('');
    if (captchaInput.trim().toUpperCase() !== captchaCode) {
      setErrorMsg('Captcha does not match. Enter the 5 characters shown.');
      setCaptchaCode(generateCaptcha());
      setCaptchaInput('');
      return;
    }
    if (submitting) return;
    if (!paymentVerification?.ready) {
      setErrorMsg(
        paymentMode === 'wallet'
          ? 'Insufficient wallet balance. Recharge wallet or switch to UPI QR / Card and verify your UTR.'
          : 'Complete payment and click "Verify UTR" for automated cross-verification before booking.'
      );
      return;
    }
    if (isFirebaseClientConfigured() && !bookingOtpToken) {
      setErrorMsg('Please complete Mobile OTP verification before confirming your ticket booking.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await railApi.book({
        train_number: train.train_number,
        class_code: cls.class_code,
        quota,
        travel_date: effectiveDate,
        from_station_code: train.segment?.from_code || train.origin_station.code,
        to_station_code: train.segment?.to_code || train.destination_station.code,
        boarding_station_code: boardingCode,
        payment_method: paymentMode === 'wallet' ? 'wallet' : paymentVerification.payment_method,
        payment_app: paymentVerification.payment_app,
        utr_number: paymentVerification.utr_number,
        paid_amount: paymentVerification.paid_amount,
        auto_upgrade: autoUpgrade,
        confirm_berth_only: confirmBerthOnly,
        vikalp_opted: vikalpOpted,
        travel_insurance: travelInsurance,
        concession,
        coach_preference: coachPref,
        gst_details: useGst ? { gstin, company: gstCompany } : {},
        infants,
        passengers,
        firebase_id_token: bookingOtpToken,
      });
      confetti({ particleCount: 65, spread: 65, origin: { y: 0.6 } });
      authApi.getWallet().then((w) => onWalletRefresh?.(w.wallet_balance)).catch(() => {});
      onSuccess(res);
    } catch (err) {
      setErrorMsg(err.message || 'Rail booking failed');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      ref={overlayRef}
      className="fixed inset-0 bg-[#0b0d14]/75 z-[100] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-5"
    >
      <div
        ref={cardRef}
        className="bg-white rounded-2xl max-w-2xl w-full p-5 sm:p-7 space-y-5 max-h-[92vh] overflow-y-auto my-auto border border-[#111827]/[0.08] shadow-2xl"
      >
        {/* Header & Stepper */}
        <div className="flex items-start justify-between pb-3 border-b border-[#111827]/[0.08]">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[12px] bg-[#eceff4] px-2 py-0.5 rounded font-medium text-[#111827]">
                {train.train_number}
              </span>
              <h3 className="text-[17px] font-medium text-[#111827]">{train.name}</h3>
            </div>
            <p className="text-[12px] font-mono text-[#6b7487] mt-1">
              {train.segment?.from_code || train.origin_station.code} →{' '}
              {train.segment?.to_code || train.destination_station.code} · {effectiveDate} ·{' '}
              {cls.class_code} · Quota {quota}
            </p>
          </div>
          <button type="button" onClick={onClose} className="cursor-pointer p-1 text-[#6b7487] hover:text-[#111827]">
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* 3-Step Indicator */}
        <div className="grid grid-cols-3 gap-2 text-[12px] font-medium">
          {[
            { n: 1, label: '1. Passenger & Prefs' },
            { n: 2, label: '2. Review & Captcha' },
            { n: 3, label: '3. Payment' },
          ].map((s) => (
            <div
              key={s.n}
              className={`px-3 py-2 rounded-lg text-center border ${
                step === s.n
                  ? 'bg-[#0b0d14] text-[#eef0f5] border-[#0b0d14]'
                  : step > s.n
                  ? 'bg-[#f0fdfa] text-[#0f766e] border-[#0f766e]/30'
                  : 'bg-[#f5f7fa] text-[#6b7487] border-[#111827]/[0.06]'
              }`}
            >
              {s.label}
            </div>
          ))}
        </div>

        {errorMsg && (
          <div className="bg-[#dc2626]/10 border border-[#dc2626]/25 text-[#b91c1c] px-3.5 py-2.5 rounded-xl flex items-center gap-2 text-[13px] font-medium">
            <AlertCircle className="w-4 h-4 flex-shrink-0" strokeWidth={1.5} />
            <span>{errorMsg}</span>
          </div>
        )}

        {step === 1 && (
          <form onSubmit={goToReview} className="space-y-4">
            {/* Boarding Point Selector */}
            <div className="bg-[#f5f7fa] p-3.5 rounded-xl border border-[#111827]/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="text-[12px] font-medium text-[#111827]">Boarding station</div>
                <div className="text-[11px] text-[#6b7487]">Change boarding point along this train route</div>
              </div>
              <select
                value={boardingCode}
                onChange={(e) => setBoardingCode(e.target.value)}
                className="h-9 bg-white border border-[#111827]/15 rounded-lg px-3 text-[13px] font-mono text-[#111827]"
              >
                {stops.slice(0, Math.max(1, stops.length - 1)).map((st) => (
                  <option key={st.code} value={st.code}>
                    {st.name} ({st.code}) · {st.departure}
                  </option>
                ))}
              </select>
            </div>

            {/* Saved Master Passenger List */}
            {masterList.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <span className="flex items-center gap-1 text-[#6b7487] font-medium">
                  <Users className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Master list:
                </span>
                {masterList.map((m, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => addFromMaster(m)}
                    className="px-2.5 py-1 rounded-md bg-[#f5f7fa] hover:bg-[#e2e8f0] border border-[#111827]/10 text-[#111827] cursor-pointer"
                  >
                    + {m.name} ({m.age})
                  </button>
                ))}
              </div>
            )}

            {/* Passengers */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium text-[#111827]">
                  Passengers ({passengers.length}/{maxPax})
                </span>
                {passengers.length < maxPax && (
                  <button
                    type="button"
                    onClick={() =>
                      setPassengers([
                        ...passengers,
                        {
                          name: '',
                          age: 26,
                          gender: 'female',
                          nationality: 'India',
                          berth_preference: 'No Preference',
                          meal_preference: 'No Food',
                        },
                      ])
                    }
                    className="text-[12px] text-[#0f766e] font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Add passenger
                  </button>
                )}
              </div>

              {passengers.map((p, idx) => (
                <div key={idx} className="bg-[#f5f7fa] p-3.5 rounded-xl border border-[#111827]/[0.08] space-y-2.5">
                  <div className="flex justify-between items-center text-[12px] text-[#6b7487]">
                    <span className="font-medium text-[#111827]">Passenger {idx + 1}</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => saveToMasterList(p)}
                        className="text-[#0f766e] hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" strokeWidth={1.5} />
                        Save to Master List
                      </button>
                      {passengers.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setPassengers(passengers.filter((_, i) => i !== idx))}
                          className="text-[#dc2626] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                    <input
                      type="text"
                      required
                      value={p.name}
                      onChange={(e) => {
                        const up = [...passengers];
                        up[idx].name = e.target.value;
                        setPassengers(up);
                      }}
                      placeholder="Full Name (as per ID)"
                      className="col-span-2 h-9 bg-white border border-[#111827]/15 rounded-lg px-2.5 text-[13px]"
                    />
                    <input
                      type="number"
                      min="5"
                      max="110"
                      value={p.age}
                      onChange={(e) => {
                        const up = [...passengers];
                        up[idx].age = parseInt(e.target.value, 10) || 25;
                        setPassengers(up);
                      }}
                      className="h-9 bg-white border border-[#111827]/15 rounded-lg px-2.5 text-[13px] tabular-nums"
                    />
                    <select
                      value={p.gender}
                      onChange={(e) => {
                        const up = [...passengers];
                        up[idx].gender = e.target.value;
                        setPassengers(up);
                      }}
                      className="h-9 bg-white border border-[#111827]/15 rounded-lg px-2 text-[12px]"
                    >
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                      <option value="other">Transgender</option>
                    </select>
                    <select
                      value={p.berth_preference}
                      onChange={(e) => {
                        const up = [...passengers];
                        up[idx].berth_preference = e.target.value;
                        setPassengers(up);
                      }}
                      className="h-9 bg-white border border-[#111827]/15 rounded-lg px-2 text-[12px]"
                    >
                      <option value="No Preference">No Pref</option>
                      <option value="Lower">Lower (LB)</option>
                      <option value="Middle">Middle (MB)</option>
                      <option value="Upper">Upper (UB)</option>
                      <option value="Side Lower">Side Lower (SL)</option>
                      <option value="Side Upper">Side Upper (SU)</option>
                      <option value="Window Seat">Window (WS)</option>
                    </select>
                    <select
                      value={p.meal_preference}
                      onChange={(e) => {
                        const up = [...passengers];
                        up[idx].meal_preference = e.target.value;
                        setPassengers(up);
                      }}
                      className="h-9 bg-white border border-[#111827]/15 rounded-lg px-2 text-[12px]"
                    >
                      <option value="No Food">No Food (₹0)</option>
                      <option value="Veg Meal">Veg (+₹120)</option>
                      <option value="Non-Veg Meal">Non-Veg (+₹160)</option>
                      <option value="Jain Meal">Jain (+₹120)</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>

            {/* Infants Without Berth */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-medium text-[#4b5565]">Infants without berth (Age 0–4 yrs · Free)</span>
                {infants.length < 2 && (
                  <button
                    type="button"
                    onClick={() => setInfants([...infants, { name: '', age: 2, gender: 'male' }])}
                    className="text-[#0f766e] font-medium cursor-pointer"
                  >
                    + Add infant
                  </button>
                )}
              </div>
              {infants.map((inf, idx) => (
                <div key={idx} className="grid grid-cols-4 gap-2 bg-[#f5f7fa] p-2.5 rounded-lg border border-[#111827]/[0.06]">
                  <input
                    type="text"
                    placeholder="Infant name"
                    value={inf.name}
                    onChange={(e) => {
                      const up = [...infants];
                      up[idx].name = e.target.value;
                      setInfants(up);
                    }}
                    className="col-span-2 h-8 bg-white border border-[#111827]/15 rounded px-2 text-[12px]"
                  />
                  <select
                    value={inf.age}
                    onChange={(e) => {
                      const up = [...infants];
                      up[idx].age = parseInt(e.target.value, 10);
                      setInfants(up);
                    }}
                    className="h-8 bg-white border border-[#111827]/15 rounded px-2 text-[12px]"
                  >
                    {[0, 1, 2, 3, 4].map((a) => (
                      <option key={a} value={a}>{a} yr</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setInfants(infants.filter((_, i) => i !== idx))}
                    className="text-[12px] text-[#dc2626] cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            {/* IRCTC Reservation Options */}
            <div className="bg-[#f5f7fa] p-4 rounded-xl border border-[#111827]/[0.08] space-y-2.5 text-[12px]">
              <div className="font-medium text-[#111827] text-[13px]">Reservation preferences</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="flex items-center gap-2 cursor-pointer text-[#374151]">
                  <input type="checkbox" checked={autoUpgrade} onChange={(e) => setAutoUpgrade(e.target.checked)} />
                  <span>Consider for Auto Upgradation</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-[#374151]">
                  <input type="checkbox" checked={confirmBerthOnly} onChange={(e) => setConfirmBerthOnly(e.target.checked)} />
                  <span>Book only if confirm berths allotted</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-[#374151]">
                  <input type="checkbox" checked={vikalpOpted} onChange={(e) => setVikalpOpted(e.target.checked)} />
                  <span>Opt for Vikalp (Alternate Train Scheme)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-[#374151]">
                  <input type="checkbox" checked={travelInsurance} onChange={(e) => setTravelInsurance(e.target.checked)} />
                  <span>IRCTC Travel Insurance (₹0.45 / pax)</span>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <input
                  type="text"
                  value={coachPref}
                  onChange={(e) => setCoachPref(e.target.value.toUpperCase())}
                  placeholder={`Preferred Coach (e.g. ${cls.coach_prefix}2, optional)`}
                  className="h-8 bg-white border border-[#111827]/15 rounded-lg px-2.5 text-[12px] font-mono"
                />
                <label className="flex items-center gap-2 cursor-pointer text-[#374151]">
                  <input type="checkbox" checked={useGst} onChange={(e) => setUseGst(e.target.checked)} />
                  <span>Add Business GSTIN Invoice Details</span>
                </label>
              </div>
              {useGst && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    placeholder="15-digit GSTIN"
                    className="h-8 bg-white border border-[#111827]/15 rounded-lg px-2.5 text-[12px] font-mono"
                  />
                  <input
                    type="text"
                    value={gstCompany}
                    onChange={(e) => setGstCompany(e.target.value)}
                    placeholder="Registered Company Name"
                    className="h-8 bg-white border border-[#111827]/15 rounded-lg px-2.5 text-[12px]"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-1">
              <div className="text-[13px] text-[#4b5565]">
                Estimated total:{' '}
                <span className="font-mono font-semibold text-[#111827]">
                  ₹{fareSummary.grandTotal.toFixed(2)}
                </span>
              </div>
              <button
                type="submit"
                className="h-10 px-6 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium rounded-lg text-[13px] cursor-pointer"
              >
                Continue to review
              </button>
            </div>
          </form>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="bg-[#f5f7fa] p-4 rounded-xl border border-[#111827]/[0.08] space-y-2 text-[13px]">
              <div className="flex justify-between font-medium text-[#111827]">
                <span>Boarding at {boardingCode} on {effectiveDate}</span>
                <span className="font-mono">{passengers.length} Passenger(s)</span>
              </div>
              <div className="text-[12px] text-[#4b5565] space-y-1 border-t border-[#111827]/[0.06] pt-2">
                {passengers.map((p, i) => (
                  <div key={i} className="flex justify-between font-mono">
                    <span>{i + 1}. {p.name} ({p.age}/{p.gender[0].toUpperCase()})</span>
                    <span>{p.berth_preference} · {p.meal_preference}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Detailed Fare Breakup */}
            <div className="border border-[#111827]/[0.08] rounded-xl p-4 space-y-1.5 text-[13px]">
              <div className="flex justify-between text-[#4b5565]">
                <span>Ticket fare ({passengers.length} × ₹{fareSummary.perPaxTicket.toFixed(2)})</span>
                <span className="font-mono">₹{fareSummary.ticketTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-[#4b5565]">
                <span>Catering charges</span>
                <span className="font-mono">₹{fareSummary.cateringTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-[#4b5565]">
                <span>Travel insurance (₹0.45 × {passengers.length})</span>
                <span className="font-mono">₹{fareSummary.insuranceTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-[#4b5565]">
                <span>IRCTC convenience fee (incl. GST)</span>
                <span className="font-mono">₹{fareSummary.convFee.toFixed(2)}</span>
              </div>
              <div className="flex justify-between font-semibold text-[#111827] pt-2 border-t border-[#111827]/[0.08]">
                <span>Total payable</span>
                <span className="font-mono">₹{fareSummary.grandTotal.toFixed(2)}</span>
              </div>
            </div>

            {/* IRCTC Security Captcha */}
            <div className="bg-[#0b0d14] text-[#eef0f5] p-4 rounded-xl space-y-3">
              <div className="flex items-center gap-2 text-[12px] text-[#a3a9b8]">
                <ShieldCheck className="w-4 h-4 text-[#2dd4bf]" strokeWidth={1.5} />
                <span>IRCTC Security Captcha Verification</span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="px-4 py-2 rounded-lg bg-[#1a1e28] border border-white/15 font-mono text-[20px] tracking-[0.35em] select-none text-[#2dd4bf] font-semibold">
                  {captchaCode}
                </div>
                <button
                  type="button"
                  onClick={() => setCaptchaCode(generateCaptcha())}
                  className="h-9 px-3 rounded-lg bg-[#1a1e28] hover:bg-[#242936] text-[12px] flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Refresh
                </button>
                <input
                  type="text"
                  value={captchaInput}
                  onChange={(e) => setCaptchaInput(e.target.value)}
                  placeholder="Enter Captcha"
                  className="flex-1 min-w-[140px] h-10 bg-[#1a1e28] border border-white/15 rounded-lg px-3 text-[14px] font-mono text-[#eef0f5] uppercase focus:outline-none focus:border-[#2dd4bf]"
                />
              </div>
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="flex-1 h-10 bg-[#eceff4] text-[#111827] font-medium rounded-lg text-[13px] cursor-pointer"
              >
                Back to passengers
              </button>
              <button
                type="button"
                onClick={() => {
                  if (captchaInput.trim().toUpperCase() !== captchaCode) {
                    setErrorMsg('Please enter the correct Captcha code to proceed.');
                    return;
                  }
                  setErrorMsg('');
                  setStep(3);
                }}
                className="flex-1 h-10 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium rounded-lg text-[13px] cursor-pointer"
              >
                Proceed to pay
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-[13px] font-medium text-[#111827] block">
                Verified Payment &amp; Automated UTR Cross-Verification
              </label>
            <VerifiedPaymentSection
              amount={fareSummary.grandTotal}
              walletBalance={walletBalance}
              paymentMode={paymentMode}
              onPaymentModeChange={setPaymentMode}
              onVerificationChange={setPaymentVerification}
            />
          </div>

          <PhoneOtpVerification
            phone={bookingOtpPhone}
            onPhoneChange={setBookingOtpPhone}
            readOnlyPhone={Boolean(currentUser?.phone)}
            verifiedToken={bookingOtpToken}
            onVerified={({ idToken }) => setBookingOtpToken(idToken)}
            onResetVerification={() => setBookingOtpToken('')}
            title="Booking Confirmation OTP"
            subtitle={
              isFirebaseClientConfigured()
                ? 'Verify your mobile number via Firebase OTP before final ticket confirmation.'
                : 'Verify your mobile number via localhost SMS OTP before final ticket confirmation.'
            }
            allowLocalFallback
            compact
          />

          <div className="bg-[#f5f7fa] p-4 rounded-xl border border-[#111827]/[0.08] flex justify-between items-center">
            <span className="text-[13px] text-[#4b5565]">Total payable</span>
            <span className="font-mono text-[18px] font-semibold text-[#111827]">
              ₹{fareSummary.grandTotal.toFixed(2)}
            </span>
          </div>

          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="h-11 px-5 bg-[#eceff4] text-[#111827] font-medium rounded-lg text-[13px] cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              disabled={submitting || !paymentVerification?.ready || (isFirebaseClientConfigured() && !bookingOtpToken)}
              onClick={handleConfirmBooking}
                className="flex-1 h-11 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium rounded-lg text-[14px] cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Issuing IRCTC E-Ticket (PNR)...' : `Pay ₹${fareSummary.grandTotal.toFixed(2)} & Issue PNR`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
