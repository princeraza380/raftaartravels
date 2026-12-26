import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  MapPin,
  Calendar,
  Clock,
  Shield,
  Check,
  AlertCircle,
  ArrowRight,
  ArrowLeftRight,
  Download,
  Compass,
  X,
  SlidersHorizontal,
  LocateFixed,
  Mail,
  Wallet,
  Sparkles,
  Navigation,
  Tag,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { tripsApi, bookingsApi, paymentsApi, authApi, downloadAuthenticatedFile } from '../api';
import { openRazorpayCheckout } from '../utils/razorpay';
import CityAutocomplete from './CityAutocomplete';
import GoogleRouteMap, { fetchCurrentGpsLocation } from './GoogleRouteMap';
import VerifiedPaymentSection from './VerifiedPaymentSection';
import PhoneOtpVerification from './PhoneOtpVerification';
import { isFirebaseClientConfigured } from '../firebase';

export default function BusBooking({ currentUser, onViewBookings }) {
  const [origin, setOrigin] = useState('New Delhi');
  const [destination, setDestination] = useState('Jaipur');
  const [travelDate, setTravelDate] = useState('');
  const [busType, setBusType] = useState('');
  const [departureWindow, setDepartureWindow] = useState('');
  const [amenityFilter, setAmenityFilter] = useState('');
  const [primoOnly, setPrimoOnly] = useState(false);
  const [sortBy, setSortBy] = useState('departure');
  const [showCorridorMap, setShowCorridorMap] = useState(true);

  const [locations, setLocations] = useState({ origins: [], destinations: [], routes: [], items: [] });
  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(false);

  const [selectedTrip, setSelectedTrip] = useState(null);
  const [tripDetail, setTripDetail] = useState(null);
  const [activeDeck, setActiveDeck] = useState('lower');
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [boardingStop, setBoardingStop] = useState('');
  const [droppingStop, setDroppingStop] = useState('');
  const [sessionId] = useState(() => `sess_${Math.random().toString(36).substring(2, 10)}`);
  const [holdExpiry, setHoldExpiry] = useState(null);
  const [holdTimer, setHoldTimer] = useState(300);

  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [passengers, setPassengers] = useState([]);
  const [paymentMode, setPaymentMode] = useState('wallet');
  const [paymentVerification, setPaymentVerification] = useState(null);
  const [walletBalance, setWalletBalance] = useState(Number(currentUser?.wallet_balance || 0));
  const [promoCode, setPromoCode] = useState('');
  const [travelInsurance, setTravelInsurance] = useState(false);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [bookingOtpPhone, setBookingOtpPhone] = useState(() => currentUser?.phone || '');
  const [bookingOtpToken, setBookingOtpToken] = useState('');
  const [confirmedBookingData, setConfirmedBookingData] = useState(null);
  const [latestTicketOnPage, setLatestTicketOnPage] = useState(null);
  const [scheduleModalTrip, setScheduleModalTrip] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    tripsApi.getLocations({ limit: 20 }).then(setLocations).catch(console.error);
    authApi.getWallet().then((w) => setWalletBalance(Number(w?.wallet_balance || 0))).catch(() => {});
    searchCoaches();
  }, []);

  useEffect(() => {
    if (!holdExpiry) return;
    const interval = setInterval(() => {
      const diffSec = Math.max(0, Math.floor((new Date(holdExpiry).getTime() - Date.now()) / 1000));
      setHoldTimer(diffSec);
      if (diffSec <= 0) {
        clearInterval(interval);
        setSelectedSeats([]);
        setHoldExpiry(null);
        setErrorMsg('Seat hold expired. Re-select your berths to continue');
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [holdExpiry]);

  const checkoutCardRef = useRef(null);

  useEffect(() => {
    const open = isCheckingOut || Boolean(confirmedBookingData);
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    checkoutCardRef.current?.scrollTo(0, 0);
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isCheckingOut, confirmedBookingData]);

  const searchCoaches = async (overrides = {}) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const usePrimo = overrides.primo !== undefined ? overrides.primo : primoOnly;
      const res = await tripsApi.search({
        origin: overrides.origin ?? origin,
        destination: overrides.destination ?? destination,
        date: overrides.date ?? travelDate,
        bus_type: overrides.busType ?? busType,
        departure_window: overrides.departureWindow ?? departureWindow,
        amenity: overrides.amenity ?? amenityFilter,
        primo: usePrimo ? 'true' : '',
        sort_by: overrides.sortBy ?? sortBy,
      });
      setTrips(res.results || []);
      setSelectedTrip(null);
      setTripDetail(null);
      setSelectedSeats([]);
      setHoldExpiry(null);
    } catch {
      setErrorMsg('Failed to search intercity coaches');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectTrip = async (trip) => {
    setSelectedTrip(trip);
    setSelectedSeats([]);
    setHoldExpiry(null);
    try {
      const detail = await tripsApi.getDetail(trip.id);
      setTripDetail(detail);
      const stops = detail.route?.stops || [];
      setBoardingStop(stops[0]?.stop_name || detail.boarding_point);
      setDroppingStop(stops[stops.length - 1]?.stop_name || detail.dropping_point);
    } catch {
      setErrorMsg('Failed to load coach deck layout');
    }
  };

  const toggleSeatSelection = async (seat) => {
    if (seat.status === 'booked') return;
    if (seat.status === 'held' && seat.hold_session_id !== sessionId && !seat.is_available) return;

    const exists = selectedSeats.some((s) => s.id === seat.id);
    let updated;
    if (exists) {
      updated = selectedSeats.filter((s) => s.id !== seat.id);
    } else {
      if (selectedSeats.length >= 6) {
        setErrorMsg('Maximum 6 berths per booking');
        return;
      }
      updated = [...selectedSeats, seat];
    }
    setSelectedSeats(updated);

    if (updated.length > 0) {
      try {
        const res = await tripsApi.holdSeats(
          selectedTrip.id,
          updated.map((s) => s.id),
          sessionId
        );
        setHoldExpiry(res.expires_at);
        setErrorMsg('');
      } catch (err) {
        setErrorMsg(err.message || 'Seat could not be held');
        setSelectedSeats(selectedSeats);
      }
    } else {
      setHoldExpiry(null);
      await tripsApi.releaseSeats(selectedTrip.id, [seat.id], sessionId).catch(() => {});
    }
  };

  const startCheckout = () => {
    if (selectedSeats.length === 0) return;
    authApi.getWallet().then((w) => setWalletBalance(Number(w?.wallet_balance || 0))).catch(() => {});
    setPassengers(
      selectedSeats.map((s, idx) => ({
        seat_id: s.id,
        seat_label: s.seat_label,
        name:
          idx === 0
            ? currentUser?.first_name
              ? `${currentUser.first_name} ${currentUser.last_name || ''}`.trim()
              : 'Aman Sharma'
            : '',
        age: 28,
        gender: 'male',
      }))
    );
    setIsCheckingOut(true);
  };

  const processVerifiedPayment = async () => {
    if (isProcessingPayment) return;
    if (!paymentVerification?.ready) {
      setErrorMsg(
        paymentMode === 'wallet'
          ? 'Insufficient wallet balance. Recharge wallet or switch to UPI QR / Card and cross-verify your UTR.'
          : 'Complete payment and click "Verify UTR" for automated cross-verification before booking.'
      );
      return;
    }
    if (isFirebaseClientConfigured() && !bookingOtpToken) {
      setErrorMsg('Please complete Mobile OTP verification before confirming your ticket booking.');
      return;
    }

    setIsProcessingPayment(true);
    setErrorMsg('');
    try {
      const bookingRes = await bookingsApi.create({
        trip_id: selectedTrip.id,
        session_id: sessionId,
        boarding_stop: boardingStop,
        dropping_stop: droppingStop,
        passengers,
        payment_method: paymentMode === 'wallet' ? 'wallet' : 'razorpay',
        promo_code: promoCode.trim(),
        travel_insurance: travelInsurance,
        firebase_id_token: bookingOtpToken,
      });

      let ticketInfo = bookingRes.ticket;
      let emailNotice = bookingRes.email_notice;
      let sentToEmail = bookingRes.sent_to_email || currentUser?.email;

      if (paymentMode === 'razorpay') {
        const order = await paymentsApi.createOrder({
          purpose: 'bus_booking',
          reference: bookingRes.booking.booking_reference,
        });
        const rzpResponse = await openRazorpayCheckout(order);
        const verifyRes = await paymentsApi.verifyGateway(rzpResponse);
        ticketInfo = {
          ticket_number: verifyRes.ticket_number,
          qr_token: verifyRes.qr_token,
          qr_image_url: verifyRes.qr_image_url,
          pdf_file_path: verifyRes.pdf_file_path,
        };
        emailNotice = verifyRes.email_notice || emailNotice;
        sentToEmail = verifyRes.sent_to_email || sentToEmail;
      } else if (paymentMode !== 'wallet' && bookingRes.razorpay_order?.order_id) {
        const verifyRes = await paymentsApi.verify({
          provider_order_id: bookingRes.razorpay_order.order_id,
          booking_reference: bookingRes.booking.booking_reference,
          payment_method: paymentVerification.payment_method,
          payment_app: paymentVerification.payment_app,
          utr_number: paymentVerification.utr_number,
          paid_amount: paymentVerification.paid_amount,
          provider_signature: paymentVerification.verification_id || '',
        });
        ticketInfo = {
          ticket_number: verifyRes.ticket_number,
          qr_token: verifyRes.qr_token,
          qr_image_url: verifyRes.qr_image_url,
          pdf_file_path: verifyRes.pdf_file_path,
        };
        emailNotice = verifyRes.email_notice || emailNotice;
        sentToEmail = verifyRes.sent_to_email || sentToEmail;
      }

      authApi.getWallet().then((w) => setWalletBalance(Number(w?.wallet_balance || 0))).catch(() => {});
      confetti({ particleCount: 60, spread: 60, origin: { y: 0.6 } });
      const payload = {
        ...bookingRes.booking,
        tripSnapshot: selectedTrip,
        boardingStop,
        droppingStop,
        email_sent: true,
        sent_to_email: sentToEmail || 'your registered email',
        email_notice:
          emailNotice || `Your ticket has been sent to your registered email (${sentToEmail || 'registered email'}).`,
        ticket: ticketInfo,
      };
      setConfirmedBookingData(payload);
      setLatestTicketOnPage(payload);
    } catch (err) {
      setErrorMsg(err.message || 'Payment cross-verification failed');
    } finally {
      setIsProcessingPayment(false);
    }
  };

  const citySuggestions = useMemo(() => locations.items || [], [locations]);
  const baseTotal = selectedSeats.reduce((acc, s) => acc + parseFloat(s.price), 0);
  const promoDiscount = useMemo(() => {
    const code = promoCode.trim().toUpperCase();
    const rate = code === 'RED30' ? 0.3 : code === 'FIRSTBUS' ? 0.2 : code === 'RAFTAAR50' ? 0.25 : 0;
    if (!rate) return 0;
    return Math.min(300, Math.round(baseTotal * rate * 100) / 100);
  }, [promoCode, baseTotal]);
  const paxCount = Math.max(1, selectedSeats.length);
  const insuranceTotal = travelInsurance ? 15 * paxCount : 0;
  const discountedBase = baseTotal > 0 ? Math.max(50, baseTotal - promoDiscount) : 0;
  const gst = Math.round(discountedBase * 0.05 * 100) / 100;
  const grandTotal = Math.round((discountedBase + gst + insuranceTotal) * 100) / 100;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 rt-enter">
      {/* Photo Hero + Bus Search Console */}
      <div className="relative overflow-hidden rounded-2xl bg-[#102A43] text-white border border-[#E2E8F0] shadow-sm">
        <div
          className="relative px-6 sm:px-8 pt-8 pb-6 bg-cover bg-center"
          style={{
            backgroundImage:
              "linear-gradient(95deg, rgba(16,42,67,0.92) 0%, rgba(16,42,67,0.72) 55%, rgba(16,42,67,0.38) 100%), url('/images/hero-bus.jpg')",
          }}
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5 max-w-xl">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold bg-white/15 border border-white/20 px-2.5 py-0.5 rounded-full text-[#38BDF8]">
                Bus Booking · Raftaar Bus Network
              </span>
              <h1 className="text-[26px] sm:text-[32px] font-bold tracking-tight text-white leading-tight">
                Travel by Bus Comfortably
              </h1>
              <p className="text-[14px] text-slate-200">
                Safe · Affordable · On Time — Filter by AC/sleeper class &amp; reserve berths with a 5-minute lock
              </p>
            </div>
          </div>
        </div>

        <div className="p-5 sm:p-6 bg-[#102A43] space-y-4">

        <div className="relative z-20 bg-[#11141c] p-4 sm:p-5 rounded-xl border border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="relative">
            <button
              type="button"
              onClick={async () => {
                try {
                  setErrorMsg('');
                  const loc = await fetchCurrentGpsLocation();
                  const cityName = loc.city || loc.address;
                  setOrigin(cityName);
                  searchCoaches({ origin: cityName });
                } catch (err) {
                  setErrorMsg(err?.message || 'Unable to fetch current GPS location');
                }
              }}
              title="Use current GPS city"
              className="absolute right-0 top-0 text-[12px] font-medium text-[#38BDF8] hover:text-[#5eead4] flex items-center gap-1 cursor-pointer z-10"
            >
              <LocateFixed className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Use GPS</span>
            </button>
            <CityAutocomplete
              theme="dark"
              label="From city"
              icon={<MapPin className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />}
              value={origin}
              onChange={setOrigin}
              onSelect={(item) => {
                setOrigin(item.label);
                searchCoaches({ origin: item.label });
              }}
              suggestions={citySuggestions}
              fetchSuggestions={async (q) => (await tripsApi.getLocations({ q, type: 'origin', limit: 15 })).items || []}
              placeholder="Origin city"
            />
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                const o = destination;
                const d = origin;
                setOrigin(o);
                setDestination(d);
                searchCoaches({ origin: o, destination: d });
              }}
              className="absolute right-0 top-0 text-[12px] font-medium text-[#38BDF8] hover:text-[#5eead4] flex items-center gap-1 cursor-pointer z-10"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Swap</span>
            </button>
            <CityAutocomplete
              theme="dark"
              label="To city"
              icon={<MapPin className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />}
              value={destination}
              onChange={setDestination}
              onSelect={(item) => {
                setDestination(item.label);
                searchCoaches({ destination: item.label });
              }}
              suggestions={citySuggestions}
              fetchSuggestions={async (q) =>
                (await tripsApi.getLocations({ q, type: 'destination', origin, limit: 15 })).items || []
              }
              placeholder="Destination city"
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium text-[#a3a9b8] mb-1.5 flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />
              <span>Journey date (optional)</span>
            </label>
            <input
              type="date"
              value={travelDate}
              onChange={(e) => setTravelDate(e.target.value)}
              className="rt-date-input w-full h-10 bg-[#0f1f24] border border-[#38BDF8]/55 hover:border-[#38BDF8] text-[#F0F9FF] font-medium rounded-lg px-3 text-[14px] focus:outline-none focus:border-[#38BDF8] focus:ring-2 focus:ring-[#38BDF8]/25 tabular-nums cursor-pointer"
            />
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={() => searchCoaches()}
              className="w-full h-10 bg-[#FF8A3D] hover:bg-[#f97316] text-white font-semibold px-4 rounded-xl text-[14px] flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-xs"
            >
              <Search className="w-4 h-4" strokeWidth={2} />
              <span>Search Buses →</span>
            </button>
          </div>
        </div>

        {/* Quick Route Pills */}
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#7a8296]">
          <span>Popular bus corridors:</span>
          {[
            { o: 'New Delhi', d: 'Jaipur' },
            { o: 'New Delhi', d: 'Chandigarh' },
            { o: 'New Delhi', d: 'Agra' },
            { o: '', d: '' },
          ].map((r, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                setOrigin(r.o);
                setDestination(r.d);
                setTravelDate('');
                searchCoaches({ origin: r.o, destination: r.d, date: '' });
              }}
              className="px-2.5 py-1 rounded-md bg-[#11141c] hover:bg-[#163656] text-[#a3a9b8] hover:text-[#eef0f5] border border-white/[0.08] cursor-pointer"
            >
              {r.o ? `${r.o} → ${r.d}` : 'All departures'}
            </button>
          ))}
        </div>
        </div>
      </div>

      {/* Filters & Sort Bar (RedBus Controls + Google Map Route Toggle) */}
      <div className="bg-white rounded-xl p-4 border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
          <span className="flex items-center gap-1.5 text-[#4b5565] font-medium">
            <SlidersHorizontal className="w-4 h-4" strokeWidth={1.5} />
            Filters:
          </span>
          <button
            type="button"
            onClick={() => {
              const next = !primoOnly;
              setPrimoOnly(next);
              searchCoaches({ primo: next });
            }}
            className={`h-9 px-3 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
              primoOnly
                ? 'bg-[#102A43] border-[#102A43] text-white'
                : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#172B4D] hover:bg-[#eceff4]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Primo Top-Rated</span>
          </button>

          <select
            value={busType}
            onChange={(e) => {
              setBusType(e.target.value);
              searchCoaches({ busType: e.target.value });
            }}
            className="h-9 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 text-[13px]"
          >
            <option value="">All bus types</option>
            <option value="ac_sleeper">AC Sleeper (2+1)</option>
            <option value="ac_semi_sleeper">Volvo Semi-Sleeper</option>
            <option value="electric_ac">Electric Luxury AC</option>
          </select>

          <select
            value={departureWindow}
            onChange={(e) => {
              setDepartureWindow(e.target.value);
              searchCoaches({ departureWindow: e.target.value });
            }}
            className="h-9 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 text-[13px]"
          >
            <option value="">Any departure time</option>
            <option value="morning">Morning (05:00 – 12:00)</option>
            <option value="afternoon">Afternoon (12:00 – 17:00)</option>
            <option value="evening">Evening (17:00 – 21:00)</option>
            <option value="night">Night (21:00 – 05:00)</option>
          </select>

          <select
            value={amenityFilter}
            onChange={(e) => {
              setAmenityFilter(e.target.value);
              searchCoaches({ amenity: e.target.value });
            }}
            className="h-9 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 text-[13px]"
          >
            <option value="">All amenities</option>
            <option value="GPS">Live GPS Tracking</option>
            <option value="WiFi">WiFi Onboard</option>
            <option value="Washroom">Washroom Onboard</option>
            <option value="Charging">Charging USB / Point</option>
            <option value="Water">Water Bottle</option>
            <option value="Blanket">Blanket &amp; Linen</option>
          </select>
        </div>

        <div className="flex items-center gap-2 text-[13px]">
          <button
            type="button"
            onClick={() => setShowCorridorMap((v) => !v)}
            className={`h-9 px-3 rounded-lg border text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              showCorridorMap
                ? 'bg-[#172B4D] border-[#172B4D] text-white'
                : 'bg-white border-[#172B4D]/[0.12] text-[#172B4D] hover:bg-[#F8FAFC]'
            }`}
          >
            <Navigation className="w-3.5 h-3.5 text-[#102A43]" />
            <span>{showCorridorMap ? 'Hide Google Map' : 'Corridor Google Map'}</span>
          </button>

          <span className="text-[#6b7487]">Sort by:</span>
          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value);
              searchCoaches({ sortBy: e.target.value });
            }}
            className="h-9 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 text-[13px]"
          >
            <option value="departure">Earliest departure</option>
            <option value="fare_asc">Lowest fare</option>
            <option value="fare_desc">Highest fare</option>
            <option value="rating">Top operator rating</option>
          </select>
        </div>
      </div>

      {showCorridorMap && (origin || destination) && (
        <GoogleRouteMap
          origin={origin}
          destination={destination}
          height={280}
          title={`Google Maps Bus Corridor: ${origin || 'Current City'} → ${destination || 'Destination'}`}
          onGpsLocated={(loc) => {
            const c = loc.city || loc.address;
            setOrigin(c);
            searchCoaches({ origin: c });
          }}
        />
      )}

      {latestTicketOnPage && (
        <div
          id="confirmed-ticket-panel"
          className="bg-emerald-50/90 border border-emerald-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-semibold text-emerald-950">
                  M-Ticket Confirmed &amp; Sent to {latestTicketOnPage.sent_to_email}
                </span>
                <span className="text-[11px] font-mono bg-white border border-emerald-200 text-emerald-800 px-2 py-0.5 rounded">
                  Ref: {latestTicketOnPage.booking_reference}
                </span>
                {latestTicketOnPage.ticket?.ticket_number && (
                  <span className="text-[11px] font-mono bg-white border border-emerald-200 text-emerald-800 px-2 py-0.5 rounded">
                    Ticket: {latestTicketOnPage.ticket.ticket_number}
                  </span>
                )}
              </div>
              <p className="text-[13px] text-emerald-900">
                {latestTicketOnPage.tripSnapshot?.route?.origin_city} →{' '}
                {latestTicketOnPage.tripSnapshot?.route?.destination_city} · Boarding: {latestTicketOnPage.boardingStop}{' '}
                · Passengers: {latestTicketOnPage.passenger_summary}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {latestTicketOnPage.ticket?.qr_image_url && (
              <img
                src={latestTicketOnPage.ticket.qr_image_url}
                alt="Ticket QR"
                className="w-14 h-14 bg-white p-1 rounded border border-emerald-200"
              />
            )}
            <button
              type="button"
              onClick={() => downloadAuthenticatedFile(`/api/tickets/${encodeURIComponent(latestTicketOnPage.ticket?.ticket_number)}/pdf/`, `${latestTicketOnPage.ticket?.ticket_number || 'ticket'}.pdf`)}
              className="h-9 px-3.5 bg-emerald-700 hover:bg-emerald-800 text-white font-medium rounded-lg text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>E-Ticket PDF</span>
            </button>
            {onViewBookings && (
              <button
                type="button"
                onClick={onViewBookings}
                className="h-9 px-3.5 bg-white border border-emerald-300 text-emerald-900 font-medium rounded-lg text-[12px] cursor-pointer"
              >
                My Bookings
              </button>
            )}
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="bg-[#dc2626]/10 border border-[#dc2626]/25 text-[#b91c1c] px-4 py-3 rounded-xl flex items-center gap-2 text-[13px] font-medium">
          <AlertCircle className="w-4 h-4 flex-shrink-0" strokeWidth={1.5} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Results & Deck Seat Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className={`${selectedTrip ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-3`}>
          {loading ? (
            <div className="bg-white p-12 text-center rounded-xl border border-[#E2E8F0] text-[13px] text-[#6b7487]">
              Loading scheduled coaches...
            </div>
          ) : trips.length === 0 ? (
            <div className="bg-white p-8 text-center rounded-xl border border-[#E2E8F0] space-y-2">
              <p className="text-[14px] text-[#4b5565]">No coaches found for these filters</p>
              <button
                type="button"
                onClick={() => {
                  setOrigin('');
                  setDestination('');
                  setTravelDate('');
                  setBusType('');
                  setDepartureWindow('');
                  setAmenityFilter('');
                  setPrimoOnly(false);
                  searchCoaches({
                    origin: '',
                    destination: '',
                    date: '',
                    busType: '',
                    departureWindow: '',
                    amenity: '',
                    primo: false,
                  });
                }}
                className="text-[13px] text-[#102A43] font-medium hover:underline cursor-pointer"
              >
                Show all scheduled departures
              </button>
            </div>
          ) : (
            trips.map((trip) => {
              const isSelected = selectedTrip?.id === trip.id;
              const depDate = new Date(trip.departure_datetime);
              const arrDate = new Date(trip.arrival_datetime);
              const meta = trip.redbus_meta || {};
              const ladiesCount = Array.isArray(meta.ladies_seats)
                ? meta.ladies_seats.length
                : Number(meta.ladies_seats || 0);
              const policyItems = Array.isArray(meta.cancellation_policy)
                ? meta.cancellation_policy
                : typeof meta.cancellation_policy === 'string' && meta.cancellation_policy.trim()
                ? meta.cancellation_policy.split('.').map((s) => s.trim()).filter(Boolean)
                : [];
              return (
                <div
                  key={trip.id}
                  className={`bg-white rounded-xl p-5 border transition-colors ${
                    isSelected ? 'border-[#102A43] bg-[#F0F9FF]/30' : 'border-[#E2E8F0]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 mb-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#172B4D] text-[16px]">{trip.operator.name}</span>
                        {meta.primo_partner && (
                          <span className="text-[11px] font-semibold bg-[#102A43]/10 text-[#102A43] border border-[#102A43]/25 px-2 py-0.5 rounded inline-flex items-center gap-1">
                            <Sparkles className="w-3 h-3" /> Primo
                          </span>
                        )}
                        <span className="text-[12px] font-mono bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded tabular-nums">
                          ★ {trip.operator.rating} ({meta.reviews_count || 180} reviews)
                        </span>
                      </div>
                      <p className="text-[13px] text-[#6b7487]">
                        {trip.bus_type_display} · <span className="font-mono">{trip.bus_registration}</span>
                        {' · '}
                        <span className="text-[#4b5565]">{trip.boarding_point} → {trip.dropping_point}</span>
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
                        {meta.live_tracking && (
                          <span className="bg-sky-50 text-sky-700 border border-sky-200 px-2 py-0.5 rounded font-medium">
                            Live GPS Tracking
                          </span>
                        )}
                        {meta.m_ticket && (
                          <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded font-medium">M-Ticket</span>
                        )}
                        {meta.reschedulable && (
                          <span className="bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded font-medium">
                            Free Date Reschedule
                          </span>
                        )}
                        {ladiesCount > 0 && (
                          <span className="bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded font-medium">
                            {ladiesCount} Ladies/Single Berths
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-[22px] font-mono font-semibold text-[#172B4D] tabular-nums">
                        ₹{Number(trip.base_fare).toFixed(0)}
                      </div>
                      <span className="text-[11px] text-[#6b7487] block">onwards · incl. Free M-Ticket</span>
                    </div>
                  </div>

                  {/* Route Bar */}
                  <div className="bg-[#F8FAFC] rounded-lg p-3.5 mb-3 grid grid-cols-3 gap-2 items-center border border-[#172B4D]/[0.06]">
                    <div>
                      <div className="text-[15px] font-mono font-semibold text-[#172B4D] tabular-nums">
                        {depDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })}
                        <span className="ml-1.5 text-[11px] font-normal text-[#6b7487]">
                          {depDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' })}
                        </span>
                      </div>
                      <div className="text-[13px] text-[#4b5565] font-medium">{trip.route.origin_city}</div>
                      <div className="text-[11px] text-[#6b7487] truncate">{trip.boarding_point}</div>
                    </div>
                    <div className="flex flex-col items-center">
                      <span className="text-[12px] font-mono text-[#6b7487] tabular-nums">
                        {trip.route.estimated_duration_hours}h · {trip.route.distance_km} km
                      </span>
                      <div className="w-full flex items-center my-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#102A43]"></span>
                        <span className="flex-1 h-px bg-[#172B4D]/15"></span>
                        <span className="w-1.5 h-1.5 rounded-full border border-[#102A43] bg-white"></span>
                      </div>
                      <span className="text-[12px] font-mono text-[#102A43] tabular-nums">
                        {trip.available_seats} seats left (L:{meta.lower_available ?? '-'} · U:{meta.upper_available ?? '-'})
                      </span>
                    </div>
                    <div className="text-right">
                      <div className="text-[15px] font-mono font-semibold text-[#172B4D] tabular-nums">
                        {arrDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })}
                        <span className="ml-1.5 text-[11px] font-normal text-[#6b7487]">
                          {arrDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' })}
                        </span>
                      </div>
                      <div className="text-[13px] text-[#4b5565] font-medium">{trip.route.destination_city}</div>
                      <div className="text-[11px] text-[#6b7487] truncate">{trip.dropping_point}</div>
                    </div>
                  </div>

                  {/* Amenities & Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#172B4D]/[0.06] text-[12px]">
                    <div className="flex flex-wrap items-center gap-1.5 text-[#6b7487]">
                      {(trip.amenities || []).slice(0, 4).map((a, idx) => (
                        <span key={idx} className="bg-[#F8FAFC] px-2 py-0.5 rounded border border-[#172B4D]/[0.06]">
                          {a}
                        </span>
                      ))}
                      <button
                        type="button"
                        onClick={() => setScheduleModalTrip(trip)}
                        className="text-[#102A43] hover:underline ml-1 cursor-pointer font-medium inline-flex items-center gap-1"
                      >
                        <Navigation className="w-3 h-3" />
                        Route &amp; Google Map ({trip.route?.stops?.length || 0} stops)
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {policyItems.length > 0 && (
                        <span
                          className="text-[11px] text-[#6b7487] hidden xl:inline"
                          title={policyItems.join(' | ')}
                        >
                          {policyItems[0]}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSelectTrip(trip)}
                        className={`px-4 h-9 rounded-lg text-[13px] font-medium cursor-pointer ${
                          isSelected ? 'bg-[#102A43] text-white' : 'bg-[#172B4D] hover:bg-[#1E3A5F] text-white'
                        }`}
                      >
                        {isSelected ? 'Selecting seats' : 'Select seats'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Interactive Seat Map + Boarding/Dropping Stop Selector */}
        {selectedTrip && (
          <div className="lg:col-span-5">
            <div className="bg-white rounded-2xl p-6 border border-[#E2E8F0] sticky top-24 space-y-5">
              <div className="flex items-start justify-between pb-4 border-b border-[#E2E8F0]">
                <div>
                  <h3 className="font-medium text-[#172B4D] text-[16px]">Select berths &amp; stops</h3>
                  <p className="text-[13px] text-[#6b7487] font-mono">
                    {selectedTrip.operator.name} · {selectedTrip.trip_number}
                  </p>
                </div>
                {holdExpiry && (
                  <div className="bg-[#eceff4] text-[#172B4D] px-2.5 py-1 rounded-md text-[12px] font-mono tabular-nums flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#102A43]" strokeWidth={1.5} />
                    <span>
                      Hold {Math.floor(holdTimer / 60)}:{(holdTimer % 60).toString().padStart(2, '0')}
                    </span>
                  </div>
                )}
              </div>

              {/* Boarding & Dropping Point Selection */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
                <div>
                  <label className="text-[#4b5565] block mb-1">Boarding point</label>
                  <select
                    value={boardingStop}
                    onChange={(e) => setBoardingStop(e.target.value)}
                    className="w-full h-9 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[12px]"
                  >
                    {(tripDetail?.route?.stops || []).map((st) => (
                      <option key={st.id} value={st.stop_name}>
                        {st.stop_name}
                      </option>
                    ))}
                    {!(tripDetail?.route?.stops || []).length && (
                      <option value={selectedTrip.boarding_point}>{selectedTrip.boarding_point}</option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="text-[#4b5565] block mb-1">Dropping point</label>
                  <select
                    value={droppingStop}
                    onChange={(e) => setDroppingStop(e.target.value)}
                    className="w-full h-9 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[12px]"
                  >
                    {(tripDetail?.route?.stops || []).map((st) => (
                      <option key={st.id} value={st.stop_name}>
                        {st.stop_name}
                      </option>
                    ))}
                    {!(tripDetail?.route?.stops || []).length && (
                      <option value={selectedTrip.dropping_point}>{selectedTrip.dropping_point}</option>
                    )}
                  </select>
                </div>
              </div>

              <div className="flex bg-[#eceff4] p-1 rounded-lg text-[13px] font-medium">
                <button
                  type="button"
                  onClick={() => setActiveDeck('lower')}
                  className={`flex-1 h-8 rounded-md cursor-pointer ${
                    activeDeck === 'lower' ? 'bg-white text-[#172B4D]' : 'text-[#4b5565]'
                  }`}
                >
                  Lower deck
                </button>
                <button
                  type="button"
                  onClick={() => setActiveDeck('upper')}
                  className={`flex-1 h-8 rounded-md cursor-pointer ${
                    activeDeck === 'upper' ? 'bg-white text-[#172B4D]' : 'text-[#4b5565]'
                  }`}
                >
                  Upper deck
                </button>
              </div>

              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4">
                <div className="flex items-center justify-end gap-1.5 pb-3 mb-3 border-b border-[#E2E8F0] text-[12px] text-[#6b7487]">
                  <Compass className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Driver front</span>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  {tripDetail?.seats
                    ?.filter((s) => s.deck === activeDeck)
                    .map((seat) => {
                      const isSelected = selectedSeats.some((s) => s.id === seat.id);
                      const isBooked = seat.status === 'booked';
                      const isHeldByOther = seat.status === 'held' && !isSelected && !seat.is_available;

                      return (
                        <button
                          key={seat.id}
                          type="button"
                          disabled={isBooked || isHeldByOther}
                          onClick={() => toggleSeatSelection(seat)}
                          className={`relative p-3 rounded-lg border text-center transition-colors flex flex-col items-center justify-center h-16 cursor-pointer ${
                            isSelected
                              ? 'bg-[#102A43] text-white border-[#102A43]'
                              : isBooked
                              ? 'bg-[#e2e8f0] text-[#94a3b8] border-transparent cursor-not-allowed'
                              : isHeldByOther
                              ? 'bg-amber-50 text-amber-800 border-amber-300 cursor-not-allowed'
                              : 'bg-white hover:bg-[#F0F9FF] text-[#172B4D] border-[#E2E8F0]'
                          }`}
                        >
                          <span className="text-[13px] font-mono font-medium">{seat.seat_label}</span>
                          <span className="text-[11px] font-mono tabular-nums opacity-80">
                            ₹{Number(seat.price).toFixed(0)}
                          </span>
                          {isSelected && <Check className="w-3 h-3 absolute top-1.5 right-1.5" strokeWidth={2} />}
                        </button>
                      );
                    })}
                </div>
              </div>

              {selectedSeats.length > 0 && (
                <div className="space-y-3 pt-3 border-t border-[#E2E8F0]">
                  <div className="flex justify-between text-[13px]">
                    <span className="text-[#4b5565]">Berths</span>
                    <span className="font-mono font-medium text-[#172B4D]">
                      {selectedSeats.map((s) => s.seat_label).join(', ')}
                    </span>
                  </div>
                  <div className="flex justify-between text-[14px]">
                    <span className="text-[#4b5565]">Total with 5% GST</span>
                    <span className="font-mono font-medium text-[#172B4D] tabular-nums">
                      ₹{grandTotal.toFixed(2)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={startCheckout}
                    className="w-full h-11 bg-[#102A43] hover:bg-[#163656] text-white font-medium px-4 rounded-lg text-[14px] flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Continue to passenger details</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Route Stops & Google Maps Modal */}
      {scheduleModalTrip && (
        <div className="fixed inset-0 bg-[#102A43]/70 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-4 border border-[#E2E8F0] max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <div>
                <h3 className="text-[16px] font-semibold text-[#172B4D]">
                  {scheduleModalTrip.route.origin_city} → {scheduleModalTrip.route.destination_city} · Route &amp; Map
                </h3>
                <p className="text-[12px] text-[#6b7487]">
                  {scheduleModalTrip.operator?.name} · {scheduleModalTrip.bus_type_display}
                </p>
              </div>
              <button type="button" onClick={() => setScheduleModalTrip(null)} className="cursor-pointer">
                <X className="w-4 h-4 text-[#6b7487]" strokeWidth={1.5} />
              </button>
            </div>

            <GoogleRouteMap
              origin={scheduleModalTrip.boarding_point || scheduleModalTrip.route.origin_city}
              destination={scheduleModalTrip.dropping_point || scheduleModalTrip.route.destination_city}
              waypoints={(scheduleModalTrip.route?.stops || []).slice(1, -1).map((s) => s.location_ref || s.stop_name)}
              distanceKm={scheduleModalTrip.route?.distance_km}
              durationText={`${scheduleModalTrip.route?.estimated_duration_hours} hrs`}
              height={260}
              title="Google Maps Boarding-to-Dropping Directions"
            />

            {scheduleModalTrip.redbus_meta?.cancellation_policy && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[12px] text-amber-900 space-y-1">
                <div className="font-semibold">Cancellation Policy:</div>
                {Array.isArray(scheduleModalTrip.redbus_meta.cancellation_policy) ? (
                  <ul className="list-disc pl-4 space-y-0.5">
                    {scheduleModalTrip.redbus_meta.cancellation_policy.map((rule, idx) => (
                      <li key={idx}>{rule}</li>
                    ))}
                  </ul>
                ) : (
                  <div>{String(scheduleModalTrip.redbus_meta.cancellation_policy)}</div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <div className="text-[12px] font-semibold text-[#4b5565] uppercase tracking-wider">
                Boarding &amp; Dropping Schedule
              </div>
              {(scheduleModalTrip.route?.stops || []).map((st) => (
                <div key={st.id} className="flex items-center justify-between text-[13px] py-1.5 border-b border-[#172B4D]/[0.06]">
                  <div>
                    <div className="font-medium text-[#172B4D]">{st.stop_name}</div>
                    <div className="text-[12px] text-[#6b7487]">{st.location_ref}</div>
                  </div>
                  <span className="font-mono text-[12px] text-[#4b5565] tabular-nums">
                    +{st.departure_offset_mins} min
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Passenger Checkout Modal */}
      {isCheckingOut && !confirmedBookingData && createPortal(
        <div className="fixed inset-0 bg-[#102A43]/70 z-[100] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-5">
          <div
            ref={checkoutCardRef}
            className="bg-white rounded-2xl max-w-xl w-full p-6 sm:p-8 space-y-5 max-h-[92vh] overflow-y-auto my-auto border border-[#E2E8F0] shadow-2xl"
          >
            <div className="flex items-start justify-between pb-3 border-b border-[#E2E8F0]">
              <div>
                <h3 className="text-[18px] font-medium text-[#172B4D]">Passenger &amp; payment details</h3>
                <p className="text-[12px] text-[#6b7487]">
                  {boardingStop} → {droppingStop} · E-ticket will be emailed to{' '}
                  <span className="font-medium text-[#172B4D]">{currentUser?.email || 'your registered email'}</span>
                </p>
              </div>
              <button type="button" onClick={() => setIsCheckingOut(false)} className="cursor-pointer">
                <X className="w-4 h-4 text-[#6b7487]" strokeWidth={1.5} />
              </button>
            </div>

            <div className="space-y-3">
              {passengers.map((p, idx) => (
                <div key={idx} className="bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0] space-y-3">
                  <div className="text-[12px] font-mono text-[#102A43]">Seat {p.seat_label}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      value={p.name}
                      onChange={(e) => {
                        const up = [...passengers];
                        up[idx].name = e.target.value;
                        setPassengers(up);
                      }}
                      placeholder="Full name"
                      className="sm:col-span-2 h-9 bg-white border border-[#E2E8F0] rounded-lg px-3 text-[13px]"
                      required
                    />
                    <input
                      type="number"
                      value={p.age}
                      onChange={(e) => {
                        const up = [...passengers];
                        up[idx].age = parseInt(e.target.value, 10) || 25;
                        setPassengers(up);
                      }}
                      className="h-9 bg-white border border-[#E2E8F0] rounded-lg px-3 text-[13px] tabular-nums"
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* RedBus Promo Code & Trip Shield Insurance */}
            <div className="bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#172B4D]">
                  <Tag className="w-3.5 h-3.5 text-[#102A43]" />
                  <span>Apply Bus Offer / Promo Code</span>
                </div>
                <div className="flex gap-1.5">
                  {['RED30', 'FIRSTBUS', 'RAFTAAR50'].map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setPromoCode(promoCode === code ? '' : code)}
                      className={`text-[11px] font-mono px-2 py-0.5 rounded border cursor-pointer ${
                        promoCode.toUpperCase() === code
                          ? 'bg-[#102A43] text-white border-[#102A43]'
                          : 'bg-white text-[#4b5565] border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {code}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="text"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder="Enter promo code (RED30, FIRSTBUS, RAFTAAR50)"
                className="w-full h-9 bg-white border border-[#E2E8F0] rounded-lg px-3 text-[13px] font-mono"
              />

              <label className="flex items-center justify-between pt-2 border-t border-slate-200 text-[13px] cursor-pointer">
                <span className="flex items-center gap-2 text-[#172B4D]">
                  <input
                    type="checkbox"
                    checked={travelInsurance}
                    onChange={(e) => setTravelInsurance(e.target.checked)}
                    className="rounded accent-[#102A43]"
                  />
                  <span>Add Travel Insurance (Medical &amp; Baggage Cover up to ₹5L)</span>
                </span>
                <span className="font-mono font-medium text-[#102A43]">+₹15/pax</span>
              </label>
            </div>

            <VerifiedPaymentSection
              amount={grandTotal}
              walletBalance={walletBalance}
              paymentMode={paymentMode}
              onPaymentModeChange={setPaymentMode}
              onVerificationChange={setPaymentVerification}
            />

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

            <div className="space-y-1 text-[13px] pt-2 border-t border-[#E2E8F0]">
              <div className="flex justify-between text-[#6b7487]">
                <span>Base berth fare</span>
                <span className="font-mono tabular-nums">₹{baseTotal.toFixed(2)}</span>
              </div>
              {promoDiscount > 0 && (
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>Promo ({promoCode})</span>
                  <span className="font-mono tabular-nums">-₹{promoDiscount.toFixed(2)}</span>
                </div>
              )}
              {travelInsurance && (
                <div className="flex justify-between text-[#6b7487]">
                  <span>Travel Insurance ({paxCount} pax)</span>
                  <span className="font-mono tabular-nums">₹{insuranceTotal.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between text-[#6b7487]">
                <span>Taxes (5% GST)</span>
                <span className="font-mono tabular-nums">₹{gst.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-[15px] font-semibold text-[#172B4D] pt-1">
                <span>Total payable</span>
                <span className="font-mono tabular-nums">₹{grandTotal.toFixed(2)}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={isProcessingPayment || !paymentVerification?.ready || (isFirebaseClientConfigured() && !bookingOtpToken)}
              onClick={processVerifiedPayment}
              className="w-full h-11 bg-[#172B4D] hover:bg-[#1E3A5F] text-white font-medium px-4 rounded-lg text-[14px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Shield className="w-4 h-4 text-[#38BDF8]" strokeWidth={1.5} />
              <span>
                {isProcessingPayment
                  ? 'Confirming verified payment & emailing ticket...'
                  : paymentMode === 'wallet'
                  ? `Pay ₹${grandTotal.toFixed(2)} from Verified Wallet`
                  : `Confirm & Issue Ticket (₹${grandTotal.toFixed(2)})`}
              </span>
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* Confirmed Digital Ticket Popup Modal */}
      {confirmedBookingData && createPortal(
        <div className="fixed inset-0 bg-[#102A43]/70 z-[100] overflow-y-auto flex items-start sm:items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-4 my-auto border border-[#E2E8F0] shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <Check className="w-6 h-6 text-[#16a34a]" strokeWidth={2} />
                <div>
                  <h3 className="text-[18px] font-semibold text-[#172B4D]">Bus Ticket Confirmed!</h3>
                  <p className="text-[13px] text-[#6b7487]">
                    Ref {confirmedBookingData.booking_reference} · Ticket {confirmedBookingData.ticket?.ticket_number}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setConfirmedBookingData(null);
                  setIsCheckingOut(false);
                }}
                className="cursor-pointer text-[#6b7487]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Email Sent Popup Notice */}
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 flex items-center gap-3 text-emerald-900">
              <Mail className="w-5 h-5 text-emerald-700 shrink-0" />
              <div className="text-[13px]">
                <div className="font-semibold">Your ticket has been sent to your registered email!</div>
                <div className="text-[12px] text-emerald-800">
                  Dispatched to <span className="font-mono font-medium">{confirmedBookingData.sent_to_email}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0]">
              <div className="text-[13px] space-y-1 text-[#4b5565]">
                <div className="font-semibold text-[#172B4D]">
                  {selectedTrip.route.origin_city} → {selectedTrip.route.destination_city}
                </div>
                <div>Boarding: {boardingStop}</div>
                <div>Dropping: {droppingStop}</div>
                <div>Passengers: {confirmedBookingData.passenger_summary}</div>
              </div>
              {confirmedBookingData.ticket?.qr_image_url && (
                <img src={confirmedBookingData.ticket.qr_image_url} alt="QR" className="w-20 h-20 bg-white p-1 rounded" />
              )}
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => downloadAuthenticatedFile(`/api/tickets/${encodeURIComponent(confirmedBookingData.ticket?.ticket_number)}/pdf/`, `${confirmedBookingData.ticket?.ticket_number || 'ticket'}.pdf`)}
                className="flex-1 h-10 bg-[#102A43] text-white font-medium rounded-lg text-[13px] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" strokeWidth={1.5} />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmedBookingData(null);
                  setIsCheckingOut(false);
                }}
                className="flex-1 h-10 bg-white border border-[#E2E8F0] text-[#172B4D] font-medium rounded-lg text-[13px] cursor-pointer"
              >
                Keep viewing on page
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmedBookingData(null);
                  setIsCheckingOut(false);
                  setSelectedSeats([]);
                  setSelectedTrip(null);
                  if (onViewBookings) onViewBookings();
                }}
                className="w-full h-10 bg-[#eceff4] text-[#172B4D] font-medium rounded-lg text-[13px] cursor-pointer"
              >
                Go to My Bookings
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
