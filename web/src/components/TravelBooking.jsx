import React, { useState, useEffect, useMemo } from 'react';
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
  Car,
  Bike,
  Plane,
  Timer,
  Map,
  Navigation,
  Radio,
  UserCheck,
  Star,
  Tag,
  Wallet,
  ShieldAlert,
  Share2,
  Plus,
  Trash2,
  LocateFixed,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { tripsApi, bookingsApi, paymentsApi, ridesApi, authApi, downloadAuthenticatedFile } from '../api';
import { openRazorpayCheckout } from '../utils/razorpay';
import CityAutocomplete from './CityAutocomplete';
import GoogleRouteMap, { fetchCurrentGpsLocation } from './GoogleRouteMap';
import VerifiedPaymentSection from './VerifiedPaymentSection';
import PhoneOtpVerification from './PhoneOtpVerification';
import { isFirebaseClientConfigured } from '../firebase';

const TRAVEL_MODES = [
  {
    id: 'inside_city',
    label: 'Inside city',
    icon: Navigation,
    subtitle: 'Point-to-point bikes, autos, and city cabs',
    defaultPickup: 'Connaught Place, New Delhi',
    defaultDrop: 'DLF Cyber City, Gurugram',
  },
  {
    id: 'outside_city',
    label: 'Outside city',
    icon: Compass,
    subtitle: 'Outstation cabs, SUVs, and scheduled express coaches',
    defaultPickup: 'New Delhi',
    defaultDrop: 'Jaipur',
  },
  {
    id: 'airport_transfer',
    label: 'Airport & rail',
    icon: Plane,
    subtitle: 'Terminal and railway station transfers with luggage space',
    defaultPickup: 'Connaught Place, New Delhi',
    defaultDrop: 'Indira Gandhi Airport T3',
  },
  {
    id: 'hourly_rental',
    label: 'Hourly rental',
    icon: Timer,
    subtitle: 'Dedicated car and driver for multi-stop city errands',
    defaultPickup: 'Connaught Place, New Delhi',
    defaultDrop: 'Multiple stops (4 hrs / 40 km)',
  },
  {
    id: 'tour_package',
    label: 'City tours',
    icon: Map,
    subtitle: 'Curated half-day, full-day, and weekend sightseeing',
    defaultPickup: 'New Delhi',
    defaultDrop: 'Agra Taj Mahal Same-Day Tour',
  },
];

const HUB_SUGGESTIONS = [
  { label: 'Connaught Place, New Delhi', sublabel: 'Central Delhi · Inner Circle', badge: 'Hub', lat: 28.6315, lng: 77.2167 },
  { label: 'Indira Gandhi Airport T3', sublabel: 'New Delhi · International Terminal', badge: 'Airport', lat: 28.5562, lng: 77.1000 },
  { label: 'New Delhi Railway Station', sublabel: 'Ajmeri Gate / Paharganj', badge: 'Rail', lat: 28.6429, lng: 77.2191 },
  { label: 'Kashmere Gate ISBT, New Delhi', sublabel: 'North Delhi · Bus Terminal', badge: 'ISBT', lat: 28.6675, lng: 77.2283 },
  { label: 'DLF Cyber City, Gurugram', sublabel: 'Gurugram · Cyber Hub', badge: 'IT Park', lat: 28.4900, lng: 77.0880 },
  { label: 'Noida Sector 18, Noida', sublabel: 'Commercial Hub · Metro', badge: 'Metro', lat: 28.5708, lng: 77.3261 },
  { label: 'Hauz Khas Village, New Delhi', sublabel: 'South Delhi · Metro & Market', badge: 'South', lat: 28.5535, lng: 77.1945 },
  { label: 'Saket Select Citywalk Mall', sublabel: 'South Delhi · District Centre', badge: 'Mall', lat: 28.5284, lng: 77.2195 },
];

const SUB_OPTIONS = {
  outside_city: ['One-way', 'Round trip'],
  hourly_rental: ['2 hrs / 20 km', '4 hrs / 40 km', '8 hrs / 80 km', '12 hrs / 120 km'],
  airport_transfer: ['To airport / station', 'From airport / station'],
  tour_package: ['Half-day city highlights', 'Full-day heritage tour', 'Same-day outstation tour'],
  inside_city: ['Ride now', 'Schedule pickup'],
};

export default function TravelBooking({
  currentUser,
  initialMode = 'inside_city',
  onBookingConfirmed,
  onViewBookings,
}) {
  const [travelMode, setTravelMode] = useState(initialMode);
  const [subOption, setSubOption] = useState(SUB_OPTIONS[initialMode]?.[0] || 'Ride now');

  const [pickup, setPickup] = useState(
    TRAVEL_MODES.find((m) => m.id === initialMode)?.defaultPickup || 'Connaught Place, New Delhi'
  );
  const [destination, setDestination] = useState(
    TRAVEL_MODES.find((m) => m.id === initialMode)?.defaultDrop || 'DLF Cyber City, Gurugram'
  );
  const [pickupCoords, setPickupCoords] = useState(null);
  const [dropCoords, setDropCoords] = useState(null);
  const [journeyDate, setJourneyDate] = useState(new Date().toISOString().split('T')[0]);
  const [passengersCount, setPassengersCount] = useState(1);
  const [bookingOtpPhone, setBookingOtpPhone] = useState(() => currentUser?.phone || '');
  const [bookingOtpToken, setBookingOtpToken] = useState('');

  const [locations, setLocations] = useState({ origins: [], destinations: [], routes: [], items: [] });

  // Unified estimates & scheduled coaches
  const [estimates, setEstimates] = useState([]);
  const [selectedRideType, setSelectedRideType] = useState('cab_economy');
  const [tripMeta, setTripMeta] = useState({ distance_km: 12.4, duration_mins: 28 });
  const [loadingFares, setLoadingFares] = useState(false);

  // Active requested vehicle trip
  const [activeRide, setActiveRide] = useState(null);
  const [requestingRide, setRequestingRide] = useState(false);
  const [progressPercent, setProgressPercent] = useState(15);
  const [rating, setRating] = useState(5);
  const [feedback, setFeedback] = useState('');
  const [rated, setRated] = useState(false);
  const [waypoints, setWaypoints] = useState([]);
  const [newStopInput, setNewStopInput] = useState('');
  const [showStopInput, setShowStopInput] = useState(false);
  const [promoCode, setPromoCode] = useState('');
  const [availablePromos, setAvailablePromos] = useState([]);
  const [appliedPromo, setAppliedPromo] = useState(null);
  const [paymentMode, setPaymentMode] = useState('wallet');
  const [ridePayVerification, setRidePayVerification] = useState(null);
  const [busPayMode, setBusPayMode] = useState('wallet');
  const [busPayVerification, setBusPayVerification] = useState(null);
  const [walletBalance, setWalletBalance] = useState(null);
  const [sosNotice, setSosNotice] = useState('');
  const [shareCopied, setShareCopied] = useState(false);

  // Express Coach / Bus booking state (shown when Outside City)
  const [coaches, setCoaches] = useState([]);
  const [selectedTrip, setSelectedTrip] = useState(null);
  const [tripDetail, setTripDetail] = useState(null);
  const [activeDeck, setActiveDeck] = useState('lower');
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [sessionId] = useState(() => `sess_${Math.random().toString(36).substring(2, 10)}`);
  const [holdExpiry, setHoldExpiry] = useState(null);
  const [holdTimer, setHoldTimer] = useState(300);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [passengers, setPassengers] = useState([]);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [confirmedBookingData, setConfirmedBookingData] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setTravelMode(initialMode);
    setSubOption(SUB_OPTIONS[initialMode]?.[0] || '');
  }, [initialMode]);

  useEffect(() => {
    tripsApi.getLocations({ limit: 20 }).then(setLocations).catch(console.error);
    ridesApi.getPromos().then((res) => setAvailablePromos(res.results || [])).catch(() => {});
    authApi.getWallet().then((res) => setWalletBalance(res.wallet_balance)).catch(() => {});
    runSearch();
  }, []);

  // Live poll active ride every 3s
  useEffect(() => {
    if (!activeRide || activeRide.status === 'completed' || activeRide.status === 'cancelled') {
      return;
    }
    const interval = setInterval(async () => {
      try {
        const updated = await ridesApi.getDetail(activeRide.ride_reference);
        setActiveRide(updated);
        if (updated.status === 'matching') setProgressPercent(15);
        if (updated.status === 'assigned') setProgressPercent(35);
        if (updated.status === 'driver_arriving') setProgressPercent(55);
        if (updated.status === 'in_progress') setProgressPercent(78);
        if (updated.status === 'completed') setProgressPercent(90);
      } catch (err) {
        console.error(err);
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [activeRide?.ride_reference, activeRide?.status]);

  // Seat hold timer
  useEffect(() => {
    if (!holdExpiry) return;
    const interval = setInterval(() => {
      const now = new Date().getTime();
      const expiry = new Date(holdExpiry).getTime();
      const diffSec = Math.max(0, Math.floor((expiry - now) / 1000));
      setHoldTimer(diffSec);
      if (diffSec <= 0) {
        clearInterval(interval);
        setSelectedSeats([]);
        setHoldExpiry(null);
        setErrorMsg('Seat hold expired. Re-select your seats to continue');
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [holdExpiry]);

  const handleModeSwitch = (modeId) => {
    const modeObj = TRAVEL_MODES.find((m) => m.id === modeId);
    const nextSub = SUB_OPTIONS[modeId]?.[0] || '';
    const nextPickup = modeObj?.defaultPickup || pickup;
    const nextDrop = modeObj?.defaultDrop || destination;

    setTravelMode(modeId);
    setSubOption(nextSub);
    setPickup(nextPickup);
    setDestination(nextDrop);
    setPickupCoords(null);
    setDropCoords(null);
    setSelectedTrip(null);
    setSelectedSeats([]);
    setHoldExpiry(null);

    runSearch({
      mode: modeId,
      sub: nextSub,
      pAddr: nextPickup,
      dAddr: nextDrop,
      pCoords: null,
      dCoords: null,
    });
  };

  const runSearch = async (overrides = {}) => {
    const mode = overrides.mode ?? travelMode;
    const sub = overrides.sub ?? subOption;
    const pAddr = overrides.pAddr ?? pickup;
    const dAddr = overrides.dAddr ?? destination;
    const pCoords = overrides.pCoords !== undefined ? overrides.pCoords : pickupCoords;
    const dCoords = overrides.dCoords !== undefined ? overrides.dCoords : dropCoords;

    setLoadingFares(true);
    setErrorMsg('');
    try {
      const estRes = await ridesApi.estimate({
        travel_mode: mode,
        trip_sub_option: sub,
        pickup_address: pAddr,
        drop_address: dAddr,
        ...(pCoords ? { pickup_lat: pCoords.lat, pickup_lng: pCoords.lng } : {}),
        ...(dCoords ? { drop_lat: dCoords.lat, drop_lng: dCoords.lng } : {}),
      });

      const list = estRes.estimates || [];
      setEstimates(list);
      if (list.length > 0 && !list.some((e) => e.ride_type === selectedRideType)) {
        setSelectedRideType(list[0].ride_type);
      }
      setTripMeta({
        distance_km: estRes.distance_km,
        duration_mins: estRes.duration_mins,
      });

      if (mode === 'outside_city') {
        const originCity = pAddr.split(',').pop().trim();
        const destCity = dAddr.split(',').pop().trim();
        const coachRes = await tripsApi.search({ origin: originCity, destination: destCity });
        if (coachRes.results?.length) {
          setCoaches(coachRes.results);
        } else {
          setCoaches(estRes.matching_coaches || []);
        }
      } else {
        setCoaches([]);
        setSelectedTrip(null);
      }
    } catch {
      setErrorMsg('Unable to load travel options right now. Please try again.');
    } finally {
      setLoadingFares(false);
    }
  };

  const handleSwapLocations = () => {
    const nextP = destination;
    const nextD = pickup;
    const nextPCoords = dropCoords;
    const nextDCoords = pickupCoords;
    setPickup(nextP);
    setDestination(nextD);
    setPickupCoords(nextPCoords);
    setDropCoords(nextDCoords);
    runSearch({ pAddr: nextP, dAddr: nextD, pCoords: nextPCoords, dCoords: nextDCoords });
  };

  const pickupSuggestions = useMemo(() => {
    const remote = locations.items || [];
    return travelMode === 'inside_city' || travelMode === 'airport_transfer' || travelMode === 'hourly_rental'
      ? [...HUB_SUGGESTIONS, ...remote]
      : [...remote, ...HUB_SUGGESTIONS];
  }, [locations, travelMode]);

  const destinationSuggestions = useMemo(() => {
    const remote = locations.items || [];
    if (travelMode === 'hourly_rental') {
      return [
        { label: 'Multiple stops (4 hrs / 40 km)', sublabel: 'City errands & meetings', badge: 'Package' },
        { label: 'Multiple stops (8 hrs / 80 km)', sublabel: 'Full-day city coverage', badge: 'Package' },
        ...HUB_SUGGESTIONS,
      ];
    }
    if (travelMode === 'tour_package') {
      return [
        { label: 'Agra Taj Mahal Same-Day Tour', sublabel: 'Round trip via Yamuna Expressway', badge: 'Tour' },
        { label: 'Delhi Heritage Full-Day Tour', sublabel: 'Red Fort, Qutub Minar, India Gate', badge: 'Tour' },
        { label: 'Jaipur Pink City Day Tour', sublabel: 'Amber Fort, Hawa Mahal, City Palace', badge: 'Tour' },
        ...remote,
      ];
    }
    return travelMode === 'inside_city' || travelMode === 'airport_transfer'
      ? [...HUB_SUGGESTIONS, ...remote]
      : [...remote, ...HUB_SUGGESTIONS];
  }, [locations, travelMode]);

  const handleApplyPromo = async (codeOverride = null) => {
    const code = (codeOverride ?? promoCode).trim().toUpperCase();
    if (!code) return;
    const selectedOption = estimates.find((e) => e.ride_type === selectedRideType) || estimates[0];
    const baseFare = Number(selectedOption?.fare || 0) + waypoints.length * 30;
    try {
      const res = await ridesApi.validatePromo(code, baseFare, travelMode);
      setAppliedPromo(res);
      setPromoCode(res.code);
      setErrorMsg('');
    } catch (err) {
      setAppliedPromo(null);
      setErrorMsg(err.message || 'Promo code invalid');
    }
  };

  const handleRequestVehicle = async () => {
    if (!ridePayVerification?.ready) {
      setErrorMsg(
        paymentMode === 'wallet'
          ? 'Insufficient wallet balance. Recharge wallet or switch to UPI QR / Card or Pay Cash.'
          : 'Complete payment and click "Verify UTR" for automated cross-verification before booking.'
      );
      return;
    }
    setRequestingRide(true);
    setErrorMsg('');
    setRated(false);
    setSosNotice('');
    try {
      const selectedOption = estimates.find((e) => e.ride_type === selectedRideType) || estimates[0];
      const chosenMethod =
        paymentMode === 'wallet' ? 'wallet' : paymentMode === 'cash' ? 'cash' : ridePayVerification.payment_method;
      const res = await ridesApi.request({
        travel_mode: travelMode,
        trip_sub_option: subOption,
        passengers_count: passengersCount,
        ride_type: selectedOption?.ride_type || 'cab_economy',
        pickup_address: pickup,
        drop_address: destination,
        waypoints,
        promo_code: appliedPromo?.code || '',
        payment_method: chosenMethod,
        payment_app: ridePayVerification.payment_app,
        utr_number: ridePayVerification.utr_number,
        paid_amount: ridePayVerification.paid_amount,
        ...(pickupCoords ? { pickup_lat: pickupCoords.lat, pickup_lng: pickupCoords.lng } : {}),
        ...(dropCoords ? { drop_lat: dropCoords.lat, drop_lng: dropCoords.lng } : {}),
        distance_km: selectedOption?.distance_km || tripMeta.distance_km,
        duration_mins: selectedOption?.duration_mins || tripMeta.duration_mins,
        quoted_fare: selectedOption?.fare || 249.0,
        auto_assign: false,
      });

      setActiveRide(res);
      setProgressPercent(15);
      if (chosenMethod === 'wallet') {
        authApi.getWallet().then((w) => setWalletBalance(w.wallet_balance)).catch(() => {});
      }
    } catch (err) {
      setErrorMsg(err.message || 'Failed to request travel booking');
    } finally {
      setRequestingRide(false);
    }
  };

  const handleTriggerSos = async () => {
    if (!activeRide) return;
    try {
      const res = await ridesApi.triggerSos(activeRide.ride_reference, 'Emergency SOS triggered by passenger');
      setSosNotice(`Safety alert sent (Case ${res.case_number})`);
      setActiveRide(res.ride);
    } catch (err) {
      setErrorMsg(err.message || 'Could not trigger SOS');
    }
  };

  const handleCopyShareLink = () => {
    if (!activeRide?.share_token) return;
    const url = `${window.location.origin}/track/${activeRide.share_token}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setShareCopied(true);
    setTimeout(() => setShareCopied(false), 2500);
  };

  const handleCancelRide = async () => {
    if (!activeRide) return;
    try {
      await ridesApi.cancel(activeRide.ride_reference, 'Cancelled by customer');
      setActiveRide(null);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to cancel ride');
    }
  };

  const submitRating = async () => {
    if (!activeRide) return;
    try {
      await ridesApi.rate(activeRide.ride_reference, rating, feedback);
      setRated(true);
    } catch (err) {
      setErrorMsg(err.message || 'Rating failed');
    }
  };

  // Coach / Bus Seat Booking Handlers
  const handleSelectCoach = async (trip) => {
    setSelectedTrip(trip);
    setSelectedSeats([]);
    setHoldExpiry(null);
    try {
      const detail = await tripsApi.getDetail(trip.id);
      setTripDetail(detail);
    } catch {
      setErrorMsg('Failed to load coach seat layout');
    }
  };

  const toggleSeatSelection = async (seat) => {
    if (seat.status === 'booked') return;
    if (seat.status === 'held' && seat.hold_session_id !== sessionId && !seat.is_available) return;

    const alreadySelected = selectedSeats.some((s) => s.id === seat.id);
    let updated;
    if (alreadySelected) {
      updated = selectedSeats.filter((s) => s.id !== seat.id);
    } else {
      if (selectedSeats.length >= 6) {
        setErrorMsg('Maximum 6 seats per booking');
        return;
      }
      updated = [...selectedSeats, seat];
    }
    setSelectedSeats(updated);

    if (updated.length > 0) {
      try {
        const holdRes = await tripsApi.holdSeats(
          selectedTrip.id,
          updated.map((s) => s.id),
          sessionId
        );
        setHoldExpiry(holdRes.expires_at);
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
    const initialPassengers = selectedSeats.map((seat, index) => ({
      seat_id: seat.id,
      seat_label: seat.seat_label,
      name:
        index === 0
          ? currentUser?.first_name
            ? `${currentUser.first_name} ${currentUser.last_name || ''}`.trim()
            : 'Aman Sharma'
          : '',
      age: 28,
      gender: 'male',
    }));
    setPassengers(initialPassengers);
    setIsCheckingOut(true);
  };

  const handlePassengerChange = (index, field, value) => {
    const updated = [...passengers];
    updated[index][field] = value;
    setPassengers(updated);
  };

  const processSandboxPayment = async () => {
    if (isProcessingPayment) return;
    if (!busPayVerification?.ready) {
      setErrorMsg(
        busPayMode === 'wallet'
          ? 'Insufficient wallet balance. Recharge wallet or pay via UPI QR / Card with verified UTR.'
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
        passengers,
        payment_method: busPayMode === 'wallet' ? 'wallet' : 'razorpay',
        firebase_id_token: bookingOtpToken,
      });

      let ticketInfo = bookingRes.ticket;
      if (busPayMode === 'razorpay') {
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
      } else if (busPayMode !== 'wallet' && bookingRes.razorpay_order?.order_id) {
        const verifyRes = await paymentsApi.verify({
          provider_order_id: bookingRes.razorpay_order.order_id,
          booking_reference: bookingRes.booking.booking_reference,
          payment_method: busPayVerification.payment_method,
          payment_app: busPayVerification.payment_app,
          utr_number: busPayVerification.utr_number,
          paid_amount: busPayVerification.paid_amount,
          provider_signature: busPayVerification.verification_id || '',
        });
        ticketInfo = {
          ticket_number: verifyRes.ticket_number,
          qr_token: verifyRes.qr_token,
          qr_image_url: verifyRes.qr_image_url,
          pdf_file_path: verifyRes.pdf_file_path,
        };
      }

      authApi.getWallet().then((w) => setWalletBalance(w.wallet_balance)).catch(() => {});
      confetti({ particleCount: 60, spread: 60, origin: { y: 0.6 } });

      setConfirmedBookingData({
        ...bookingRes.booking,
        ticket: ticketInfo,
      });

      if (onBookingConfirmed) onBookingConfirmed();
    } catch (err) {
      setErrorMsg(err.message || 'Payment verification failed');
    } finally {
      setIsProcessingPayment(false);
    }
  };

  const renderVehicleIcon = (type) => {
    if (type === 'bike') return <Bike className="w-4 h-4 text-[#4b5565]" strokeWidth={1.5} />;
    return <Car className="w-4 h-4 text-[#4b5565]" strokeWidth={1.5} />;
  };

  const currentModeObj = TRAVEL_MODES.find((m) => m.id === travelMode) || TRAVEL_MODES[0];
  const baseTotal = selectedSeats.reduce((acc, s) => acc + parseFloat(s.price), 0);
  const gst = baseTotal * 0.05;
  const grandTotal = baseTotal + gst;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8 rt-enter">
      {/* Photo Hero + Unified Pickup & Destination Console */}
      <div className="relative overflow-hidden rounded-2xl bg-[#102A43] text-[#eef0f5] border border-[#E2E8F0] shadow-sm">
        <div
          className="relative px-6 sm:px-8 pt-8 pb-6 bg-cover bg-center"
          style={{
            backgroundImage:
              "linear-gradient(95deg, rgba(16,42,67,0.93) 0%, rgba(16,42,67,0.74) 55%, rgba(16,42,67,0.35) 100%), url('/images/hero-bike.jpg')",
          }}
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1.5 max-w-xl">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold bg-white/15 border border-white/20 px-2.5 py-0.5 rounded-full text-[#38BDF8]">
                Bike Taxi &amp; City Rides · Pickup → Destination
              </span>
              <h1 className="text-[26px] sm:text-[32px] font-bold tracking-tight text-white leading-tight">
                Ride Smart, Reach Faster
              </h1>
              <p className="text-[14px] text-slate-200">
                {currentModeObj.subtitle}
              </p>
            </div>
          </div>
        </div>

        <div className="p-5 sm:p-6 bg-[#102A43] space-y-5">

        {/* 5 Travel Mode Options */}
        <div className="flex flex-wrap gap-2">
          {TRAVEL_MODES.map((m) => {
            const Icon = m.icon;
            const active = travelMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => handleModeSwitch(m.id)}
                className={`h-9 px-3.5 rounded-lg text-[13px] font-medium flex items-center gap-2 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#163656] text-[#eef0f5] border-[#38BDF8]/60'
                    : 'bg-[#11141c] text-[#a3a9b8] border-white/[0.08] hover:text-[#eef0f5] hover:border-white/[0.16]'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-[#38BDF8]' : 'text-[#7a8296]'}`} strokeWidth={1.5} />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>

        {/* Pickup & Destination Search Grid */}
        <div className="relative z-20 bg-[#11141c] p-4 sm:p-5 rounded-xl border border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="relative">
            <button
              type="button"
              onClick={async () => {
                try {
                  setErrorMsg('');
                  const loc = await fetchCurrentGpsLocation();
                  const coords = { lat: loc.lat, lng: loc.lng };
                  setPickup(loc.address);
                  setPickupCoords(coords);
                  runSearch({ pAddr: loc.address, pCoords: coords });
                } catch (err) {
                  setErrorMsg(err?.message || 'Unable to fetch GPS location.');
                }
              }}
              title="Use current GPS location"
              className="absolute right-0 top-0 text-[12px] font-medium text-[#38BDF8] hover:text-[#5eead4] flex items-center gap-1 transition-colors cursor-pointer z-10"
            >
              <LocateFixed className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Use GPS</span>
            </button>
            <CityAutocomplete
              theme="dark"
              label="Pickup location"
              icon={<span className="w-2 h-2 rounded-full bg-[#4cc38a] inline-block"></span>}
              value={pickup}
              onChange={(val) => {
                setPickup(val);
                setPickupCoords(null);
              }}
              onSelect={(item) => {
                const coords = item.lat && item.lng ? { lat: item.lat, lng: item.lng } : null;
                setPickup(item.label);
                setPickupCoords(coords);
                runSearch({ pAddr: item.label, pCoords: coords });
              }}
              suggestions={pickupSuggestions}
              fetchSuggestions={async (q) => {
                const res = await tripsApi.getLocations({ q, limit: 15 });
                return res.items || [];
              }}
              placeholder="City, hub, or address"
              emptyMessage="No matching pickup location"
            />
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={handleSwapLocations}
              title="Swap pickup & destination"
              className="absolute right-0 top-0 text-[12px] font-medium text-[#38BDF8] hover:text-[#5eead4] flex items-center gap-1 transition-colors cursor-pointer z-10"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Swap</span>
            </button>
            <CityAutocomplete
              theme="dark"
              label="Destination"
              icon={<span className="w-2 h-2 rounded-full bg-[#e5484d] inline-block"></span>}
              value={destination}
              onChange={(val) => {
                setDestination(val);
                setDropCoords(null);
              }}
              onSelect={(item) => {
                const coords = item.lat && item.lng ? { lat: item.lat, lng: item.lng } : null;
                setDestination(item.label);
                setDropCoords(coords);
                runSearch({ dAddr: item.label, dCoords: coords });
              }}
              suggestions={destinationSuggestions}
              fetchSuggestions={async (q) => {
                const res = await tripsApi.getLocations({
                  q,
                  origin: pickup,
                  limit: 15,
                });
                return res.items || [];
              }}
              placeholder="Destination city or landmark"
              emptyMessage="No matching destination"
            />
          </div>

          {/* Mode-aware 3rd control */}
          <div>
            <label className="block text-[13px] font-medium text-[#a3a9b8] mb-1.5 flex items-center gap-1.5">
              {travelMode === 'hourly_rental' ? (
                <Timer className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />
              ) : (
                <Calendar className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />
              )}
              <span>
                {travelMode === 'hourly_rental'
                  ? 'Rental package'
                  : travelMode === 'outside_city'
                  ? 'Trip option'
                  : travelMode === 'tour_package'
                  ? 'Tour package'
                  : travelMode === 'airport_transfer'
                  ? 'Transfer type'
                  : 'Timing'}
              </span>
            </label>
            <select
              value={subOption}
              onChange={(e) => {
                const nextSub = e.target.value;
                setSubOption(nextSub);
                if (travelMode === 'hourly_rental') {
                  const nextD = `Multiple stops (${nextSub})`;
                  setDestination(nextD);
                  runSearch({ sub: nextSub, dAddr: nextD });
                } else {
                  runSearch({ sub: nextSub });
                }
              }}
              className="w-full h-10 bg-[#163656] border border-white/[0.08] text-[#eef0f5] rounded-lg px-3 text-[14px] focus:outline-none focus:border-[#38BDF8]"
            >
              {(SUB_OPTIONS[travelMode] || ['Standard']).map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={() => runSearch()}
              className="w-full h-10 bg-[#FF8A3D] hover:bg-[#f97316] text-white font-semibold px-4 rounded-xl text-[14px] flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.98]"
            >
              <Search className="w-4 h-4" strokeWidth={1.5} />
              <span>Check fares</span>
            </button>
          </div>
        </div>

        {/* Date & Passenger strip */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 text-[12px] text-[#a3a9b8]">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2">
              <span className="text-[#38BDF8] font-medium">Date</span>
              <input
                type="date"
                value={journeyDate}
                onChange={(e) => setJourneyDate(e.target.value)}
                className="rt-date-input bg-[#0f1f24] border border-[#38BDF8]/55 hover:border-[#38BDF8] rounded-md px-2.5 py-1 text-[12.5px] text-[#F0F9FF] font-mono font-medium focus:outline-none focus:border-[#38BDF8] focus:ring-2 focus:ring-[#38BDF8]/25 tabular-nums cursor-pointer"
              />
            </label>

            <label className="flex items-center gap-2">
              <span className="text-[#7a8296]">Passengers</span>
              <select
                value={passengersCount}
                onChange={(e) => setPassengersCount(parseInt(e.target.value, 10))}
                className="bg-[#11141c] border border-white/[0.08] rounded-md px-2.5 py-1 text-[12px] text-[#eef0f5] font-mono tabular-nums"
              >
                {[1, 2, 3, 4, 6, 10].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[#7a8296]">Quick routes:</span>
            {[
              { mode: 'inside_city', p: 'Connaught Place, New Delhi', d: 'DLF Cyber City, Gurugram', label: 'CP → Cyber City' },
              { mode: 'outside_city', p: 'New Delhi', d: 'Jaipur', label: 'New Delhi → Jaipur' },
              { mode: 'airport_transfer', p: 'Connaught Place, New Delhi', d: 'Indira Gandhi Airport T3', label: 'City → Airport T3' },
            ].map((q, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setTravelMode(q.mode);
                  const nextSub = SUB_OPTIONS[q.mode]?.[0] || '';
                  setSubOption(nextSub);
                  setPickup(q.p);
                  setDestination(q.d);
                  setPickupCoords(null);
                  setDropCoords(null);
                  runSearch({ mode: q.mode, sub: nextSub, pAddr: q.p, dAddr: q.d, pCoords: null, dCoords: null });
                }}
                className="px-2.5 py-1 rounded-md bg-[#11141c] hover:bg-[#163656] text-[#a3a9b8] hover:text-[#eef0f5] border border-white/[0.08] transition-colors cursor-pointer"
              >
                {q.label}
              </button>
            ))}
          </div>
        </div>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-[#dc2626]/10 border border-[#dc2626]/25 text-[#b91c1c] px-4 py-3 rounded-xl flex items-center gap-2.5 text-[13px] font-medium">
          <AlertCircle className="w-4 h-4 flex-shrink-0" strokeWidth={1.5} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Booking Split: Vehicle Options + Live Route Dispatch */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Available Vehicles for Selected Travel Mode */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white rounded-2xl p-6 border border-[#E2E8F0] space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <div>
                <h2 className="text-[16px] font-medium text-[#172B4D]">
                  {currentModeObj.label} options
                </h2>
                <p className="text-[12px] text-[#6b7487] font-mono tabular-nums">
                  {tripMeta.distance_km} km · ~{tripMeta.duration_mins} min · {subOption}
                </p>
              </div>
              <span className="text-[12px] font-mono text-[#102A43]">Driver dispatch</span>
            </div>

            {loadingFares ? (
              <div className="py-10 text-center text-[13px] text-[#6b7487]">Calculating fares...</div>
            ) : (
              <div className="space-y-2.5">
                {estimates.map((opt) => {
                  const isSelected = selectedRideType === opt.ride_type;
                  return (
                    <button
                      key={opt.ride_type}
                      type="button"
                      onClick={() => setSelectedRideType(opt.ride_type)}
                      className={`w-full p-3.5 rounded-xl border flex items-center justify-between text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#102A43] bg-[#F0F9FF]/60'
                          : 'border-[#E2E8F0] hover:border-[#172B4D]/20 bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-[#F8FAFC] border border-[#172B4D]/[0.06] flex items-center justify-center flex-shrink-0">
                          {renderVehicleIcon(opt.ride_type)}
                        </div>
                        <div className="min-w-0">
                          <div className="font-medium text-[#172B4D] text-[14px] truncate">{opt.name}</div>
                          <div className="text-[12px] text-[#6b7487] truncate">
                            {opt.note || `${opt.eta_pickup_mins} min pickup`}
                          </div>
                        </div>
                      </div>

                      <div className="text-right pl-2 flex-shrink-0">
                        <div className="font-mono font-medium text-[#172B4D] text-[16px] tabular-nums">
                          ₹{Number(opt.fare).toFixed(0)}
                        </div>
                        <div className="text-[11px] font-mono text-[#6b7487] tabular-nums">
                          {opt.eta_pickup_mins} min ETA
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {!activeRide && (
              <div className="space-y-4 pt-3 border-t border-[#E2E8F0]">
                {/* Multi-stop intermediate stops */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-[#4b5565] font-medium">
                      Intermediate stops ({waypoints.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowStopInput(!showStopInput)}
                      className="text-[#102A43] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Add stop (+₹30)
                    </button>
                  </div>
                  {waypoints.map((wp, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between bg-[#F8FAFC] px-3 py-1.5 rounded-lg text-[12px] border border-[#172B4D]/[0.06]"
                    >
                      <span className="truncate text-[#172B4D]">
                        Stop {idx + 1}: {wp}
                      </span>
                      <button
                        type="button"
                        onClick={() => setWaypoints(waypoints.filter((_, i) => i !== idx))}
                        className="text-[#dc2626] cursor-pointer ml-2"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  ))}
                  {showStopInput && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newStopInput}
                        onChange={(e) => setNewStopInput(e.target.value)}
                        placeholder="Add stop address"
                        className="flex-1 h-8 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[12px]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (newStopInput.trim()) {
                            setWaypoints([...waypoints, newStopInput.trim()]);
                            setNewStopInput('');
                            setShowStopInput(false);
                          }
                        }}
                        className="h-8 px-3 bg-[#172B4D] text-white text-[12px] rounded-lg cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                  )}
                </div>

                {/* Promo code */}
                <div className="space-y-1.5">
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Tag className="w-3.5 h-3.5 text-[#6b7487] absolute left-2.5 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                      <input
                        type="text"
                        value={promoCode}
                        onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                        placeholder="Promo code (e.g. RAFTAAR50)"
                        className="w-full h-9 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg pl-8 pr-2.5 text-[12px] font-mono"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleApplyPromo()}
                      className="h-9 px-3 bg-[#eceff4] hover:bg-[#e2e8f0] text-[#172B4D] text-[12px] font-medium rounded-lg cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                  {availablePromos.length > 0 && !appliedPromo && (
                    <div className="flex flex-wrap gap-1.5">
                      {availablePromos.slice(0, 3).map((pr) => (
                        <button
                          key={pr.code}
                          type="button"
                          onClick={() => handleApplyPromo(pr.code)}
                          className="text-[11px] font-mono bg-[#F8FAFC] hover:bg-[#F0F9FF] text-[#102A43] px-2 py-0.5 rounded border border-[#E2E8F0] cursor-pointer"
                        >
                          {pr.code}
                        </button>
                      ))}
                    </div>
                  )}
                  {appliedPromo && (
                    <div className="text-[12px] text-[#16a34a] flex items-center justify-between">
                      <span>
                        {appliedPromo.code} applied (-₹{appliedPromo.discount_amount})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedPromo(null);
                          setPromoCode('');
                        }}
                        className="text-[#6b7487] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>

                {/* Verified Payment Method & Automated UTR Verification */}
                <div className="space-y-1.5">
                  <div className="text-[12px] text-[#4b5565] font-medium flex items-center gap-1.5">
                    <Wallet className="w-3.5 h-3.5 text-[#6b7487]" strokeWidth={1.5} />
                    <span>Payment verification</span>
                  </div>
                  <VerifiedPaymentSection
                    amount={Math.max(
                      0,
                      Number((estimates.find((e) => e.ride_type === selectedRideType) || estimates[0])?.fare || 0) +
                        waypoints.length * 30 -
                        Number(appliedPromo?.discount_amount || 0)
                    )}
                    walletBalance={walletBalance}
                    paymentMode={paymentMode}
                    onPaymentModeChange={setPaymentMode}
                    onVerificationChange={setRidePayVerification}
                    allowCash
                  />
                </div>

                <button
                  type="button"
                  disabled={requestingRide || estimates.length === 0 || !ridePayVerification?.ready}
                  onClick={handleRequestVehicle}
                  className="w-full h-11 bg-[#102A43] hover:bg-[#163656] text-white font-medium px-4 rounded-lg text-[14px] flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-50"
                >
                  <span>
                    {requestingRide ? 'Sending request to drivers...' : `Book ${currentModeObj.label.toLowerCase()}`}
                  </span>
                  <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Real Google Maps Live Route & Dispatch Status */}
        <div className="lg:col-span-7">
          <div className="bg-white rounded-2xl border border-[#E2E8F0] overflow-hidden">
            <GoogleRouteMap
              origin={pickup}
              destination={destination}
              waypoints={waypoints}
              distanceKm={tripMeta.distance_km}
              durationText={`~${tripMeta.duration_mins} min`}
              dark
              height={285}
              title={`Google Maps Route · ${currentModeObj.label}`}
              onGpsLocated={(loc) => {
                const coords = { lat: loc.lat, lng: loc.lng };
                setPickup(loc.address);
                setPickupCoords(coords);
                runSearch({ pAddr: loc.address, pCoords: coords });
              }}
            />

            {activeRide && (
              <div className="bg-[#102A43] text-[#eef0f5] px-5 py-2.5 flex items-center justify-between text-[12px] border-t border-white/[0.08]">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#4cc38a] ring-2 ring-[#4cc38a]/25"></span>
                  <span className="font-mono font-medium">{activeRide.status_display}</span>
                </div>
                <span className="font-mono text-[#38BDF8]">{progressPercent}% trip progress</span>
              </div>
            )}

            {activeRide ? (
              <div className="p-6 space-y-5 bg-[#F8FAFC] border-t border-[#E2E8F0]">
                <div className="flex items-center justify-between pb-4 border-b border-[#E2E8F0]">
                  <div>
                    <span className="text-[12px] text-[#6b7487] block">Booking reference</span>
                    <div className="font-mono font-medium text-[#172B4D] text-[15px]">
                      {activeRide.ride_reference}
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[12px] text-[#6b7487] block">
                      {activeRide.travel_mode_display}
                      {activeRide.trip_sub_option ? ` · ${activeRide.trip_sub_option}` : ''}
                    </span>
                    <div className="font-medium text-[#102A43] text-[14px]">{activeRide.status_display}</div>
                  </div>
                </div>

                {activeRide.driver && (
                  <div className="bg-white p-4 rounded-xl border border-[#E2E8F0] flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-[#eceff4] text-[#172B4D] flex items-center justify-center">
                        <UserCheck className="w-5 h-5" strokeWidth={1.5} />
                      </div>
                      <div>
                        <div className="font-medium text-[#172B4D] text-[14px]">
                          {activeRide.driver.first_name || activeRide.driver.username}
                        </div>
                        <div className="text-[12px] text-[#6b7487] font-mono">
                          {activeRide.driver_vehicle?.model_name || 'Assigned vehicle'} ·{' '}
                          {activeRide.driver_vehicle?.registration || 'DL-01-CZ-4921'}
                        </div>
                      </div>
                    </div>

                    <div className="text-right">
                      <span className="text-[12px] text-[#6b7487] block">Start OTP</span>
                      <div className="text-[16px] font-mono font-medium text-[#172B4D] tabular-nums">
                        {activeRide.start_otp || '----'}
                      </div>
                    </div>
                  </div>
                )}

                {sosNotice && (
                  <div className="bg-[#dc2626]/10 border border-[#dc2626]/30 text-[#b91c1c] px-4 py-2.5 rounded-xl text-[12px] font-medium">
                    {sosNotice}
                  </div>
                )}

                {activeRide.status !== 'completed' && activeRide.status !== 'cancelled' && (
                  <div className="bg-white p-4 rounded-xl border border-[#E2E8F0] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="text-[13px] font-medium text-[#172B4D] flex items-center gap-2">
                          <Radio className="w-4 h-4 text-[#102A43]" strokeWidth={1.5} />
                          <span>
                            {activeRide.status === 'matching'
                              ? 'Sent to all online drivers'
                              : `Share PIN ${activeRide.start_otp} to start trip`}
                          </span>
                        </div>
                        <p className="text-[12px] text-[#6b7487]">
                          {activeRide.payment_method?.toUpperCase()} · Final ₹
                          {Number(activeRide.final_fare || activeRide.quoted_fare).toFixed(0)}
                          {activeRide.discount_amount > 0 ? ` (Saved ₹${activeRide.discount_amount})` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {activeRide.share_token && (
                          <button
                            type="button"
                            onClick={handleCopyShareLink}
                            className="h-8 px-2.5 rounded-lg bg-[#eceff4] hover:bg-[#e2e8f0] text-[#172B4D] text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>{shareCopied ? 'Link copied' : 'Share trip'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleTriggerSos}
                          className="h-8 px-2.5 rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>SOS</span>
                        </button>
                        {activeRide.status !== 'in_progress' && (
                          <button
                            type="button"
                            onClick={handleCancelRide}
                            className="h-8 px-2.5 rounded-lg border border-[#dc2626]/30 text-[#dc2626] hover:bg-[#dc2626]/10 text-[12px] font-medium cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {activeRide.status === 'completed' && (
                  <div className="bg-white p-5 rounded-xl border border-[#E2E8F0] space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-[#16a34a] font-medium text-[14px]">
                        <Check className="w-4 h-4" strokeWidth={1.75} />
                        <span>Trip completed</span>
                      </div>
                      <span className="text-[14px] font-mono font-medium text-[#172B4D] tabular-nums">
                        ₹{activeRide.final_fare}
                      </span>
                    </div>

                    {!rated ? (
                      <div className="space-y-3 pt-3 border-t border-[#E2E8F0]">
                        <label className="text-[13px] text-[#4b5565] block">Rate your driver</label>
                        <div className="flex items-center gap-1.5">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button key={star} type="button" onClick={() => setRating(star)} className="p-1 cursor-pointer">
                              <Star
                                className={`w-5 h-5 ${
                                  rating >= star ? 'text-amber-500 fill-amber-500' : 'text-[#cbd5e1]'
                                }`}
                                strokeWidth={1.5}
                              />
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          value={feedback}
                          onChange={(e) => setFeedback(e.target.value)}
                          placeholder="Optional feedback"
                          className="w-full h-9 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 text-[13px] focus:outline-none focus:border-[#102A43]"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={submitRating}
                            className="h-9 bg-[#102A43] hover:bg-[#163656] text-white text-[13px] font-medium px-4 rounded-lg cursor-pointer"
                          >
                            Submit rating
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveRide(null)}
                            className="h-9 bg-[#eceff4] hover:bg-[#e2e8f0] text-[#172B4D] text-[13px] font-medium px-4 rounded-lg cursor-pointer"
                          >
                            Book another trip
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-[13px] text-[#4b5565] flex items-center justify-between pt-2 border-t border-[#E2E8F0]">
                        <span>Rating recorded ({rating}/5)</span>
                        <button
                          type="button"
                          onClick={() => setActiveRide(null)}
                          className="h-8 bg-[#172B4D] text-white text-[12px] font-medium px-3 rounded-lg cursor-pointer"
                        >
                          Book another trip
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="p-6 text-center text-[#6b7487] text-[13px]">
                Select a vehicle tier on the left to send your {currentModeObj.label.toLowerCase()} request to drivers
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Scheduled Express Coaches (shown when Outside City is selected) */}
      {travelMode === 'outside_city' && coaches.length > 0 && (
        <div className="space-y-4 pt-4 border-t border-[#E2E8F0]">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[18px] font-medium text-[#172B4D]">
                Scheduled express coaches ({coaches.length})
              </h2>
              <p className="text-[13px] text-[#6b7487]">
                Or reserve individual sleeper berths on scheduled Raftaar bus departures
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className={`${selectedTrip ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-3`}>
              {coaches.map((trip) => {
                const isSelected = selectedTrip?.id === trip.id;
                const depDate = new Date(trip.departure_datetime);
                const arrDate = new Date(trip.arrival_datetime);

                return (
                  <div
                    key={trip.id}
                    className={`bg-white rounded-xl p-5 border transition-colors ${
                      isSelected
                        ? 'border-[#102A43] bg-[#F0F9FF]/30'
                        : 'border-[#E2E8F0] hover:border-[#172B4D]/20'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4 mb-3">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <span className="font-medium text-[#172B4D] text-[15px]">{trip.operator.name}</span>
                          <span className="text-[12px] font-mono text-[#4b5565] bg-[#eceff4] px-2 py-0.5 rounded tabular-nums">
                            {trip.operator.rating} rating
                          </span>
                        </div>
                        <p className="text-[12px] text-[#6b7487] mt-0.5">
                          {trip.bus_type_display} · <span className="font-mono">{trip.bus_registration}</span>
                        </p>
                      </div>

                      <div className="text-right">
                        <div className="text-[20px] font-mono font-medium text-[#172B4D] tabular-nums">
                          ₹{Number(trip.base_fare).toFixed(0)}
                        </div>
                        <span className="text-[12px] text-[#6b7487]">per berth</span>
                      </div>
                    </div>

                    <div className="bg-[#F8FAFC] rounded-lg p-3 mb-3 grid grid-cols-3 gap-2 items-center border border-[#172B4D]/[0.06]">
                      <div>
                        <div className="text-[14px] font-mono font-medium text-[#172B4D] tabular-nums">
                          {depDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <div className="text-[12px] text-[#4b5565] truncate">{trip.route.origin_city}</div>
                      </div>

                      <div className="flex flex-col items-center px-2">
                        <span className="text-[11px] font-mono text-[#6b7487] tabular-nums">
                          {trip.route.estimated_duration_hours}h
                        </span>
                        <div className="w-full flex items-center my-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#102A43]"></span>
                          <span className="flex-1 h-px bg-[#172B4D]/15"></span>
                          <span className="w-1.5 h-1.5 rounded-full border border-[#102A43] bg-white"></span>
                        </div>
                        <span className="text-[11px] font-mono text-[#102A43] tabular-nums">
                          {trip.available_seats} seats
                        </span>
                      </div>

                      <div className="text-right">
                        <div className="text-[14px] font-mono font-medium text-[#172B4D] tabular-nums">
                          {arrDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <div className="text-[12px] text-[#4b5565] truncate">{trip.route.destination_city}</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between text-[12px] text-[#6b7487] pt-2 border-t border-[#172B4D]/[0.06] gap-3">
                      <div className="truncate max-w-md">Boarding: {trip.boarding_point}</div>
                      <button
                        type="button"
                        onClick={() => handleSelectCoach(trip)}
                        className={`px-4 h-8 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                          isSelected ? 'bg-[#102A43] text-white' : 'bg-[#172B4D] hover:bg-[#1E3A5F] text-white'
                        }`}
                      >
                        {isSelected ? 'Selecting seats' : 'Select coach seats'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {selectedTrip && (
              <div className="lg:col-span-5">
                <div className="bg-white rounded-2xl p-6 border border-[#E2E8F0] sticky top-24 space-y-5">
                  <div className="flex items-start justify-between pb-4 border-b border-[#E2E8F0]">
                    <div>
                      <h3 className="font-medium text-[#172B4D] text-[16px]">Select berths</h3>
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

                  <div className="flex bg-[#eceff4] p-1 rounded-lg text-[13px] font-medium">
                    <button
                      type="button"
                      onClick={() => setActiveDeck('lower')}
                      className={`flex-1 h-8 rounded-md transition-colors cursor-pointer ${
                        activeDeck === 'lower' ? 'bg-white text-[#172B4D]' : 'text-[#4b5565]'
                      }`}
                    >
                      Lower deck
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveDeck('upper')}
                      className={`flex-1 h-8 rounded-md transition-colors cursor-pointer ${
                        activeDeck === 'upper' ? 'bg-white text-[#172B4D]' : 'text-[#4b5565]'
                      }`}
                    >
                      Upper deck
                    </button>
                  </div>

                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4">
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
                        className="w-full h-10 bg-[#102A43] hover:bg-[#163656] text-white font-medium px-4 rounded-lg text-[13px] flex items-center justify-center gap-2 cursor-pointer"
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
        </div>
      )}

      {/* Passenger Checkout Modal */}
      {isCheckingOut && !confirmedBookingData && (
        <div className="fixed inset-0 bg-[#102A43]/70 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 sm:p-8 space-y-6 max-h-[90vh] overflow-y-auto border border-[#E2E8F0]">
            <div className="flex items-start justify-between pb-4 border-b border-[#E2E8F0]">
              <div>
                <h3 className="text-[18px] font-medium text-[#172B4D]">Passenger details</h3>
                <p className="text-[13px] text-[#6b7487]">Required for boarding verification</p>
              </div>
              <button
                type="button"
                onClick={() => setIsCheckingOut(false)}
                className="text-[#6b7487] hover:text-[#172B4D] p-1 cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="space-y-4">
              {passengers.map((p, idx) => (
                <div key={idx} className="bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0] space-y-3">
                  <div className="text-[12px] font-mono text-[#102A43] font-medium">
                    Seat {p.seat_label} · Passenger {idx + 1}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[12px] text-[#4b5565] mb-1">Full name</label>
                      <input
                        type="text"
                        value={p.name}
                        onChange={(e) => handlePassengerChange(idx, 'name', e.target.value)}
                        className="w-full h-9 bg-white border border-[#E2E8F0] rounded-lg px-3 text-[13px]"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] text-[#4b5565] mb-1">Age</label>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        value={p.age}
                        onChange={(e) => handlePassengerChange(idx, 'age', parseInt(e.target.value, 10) || 25)}
                        className="w-full h-9 bg-white border border-[#E2E8F0] rounded-lg px-3 text-[13px] tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <VerifiedPaymentSection
              amount={grandTotal}
              walletBalance={walletBalance}
              paymentMode={busPayMode}
              onPaymentModeChange={setBusPayMode}
              onVerificationChange={setBusPayVerification}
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

            <div className="bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0] space-y-2 text-[13px]">
              <div className="flex justify-between font-medium text-[#172B4D]">
                <span>Total payable</span>
                <span className="font-mono tabular-nums">₹{grandTotal.toFixed(2)}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={isProcessingPayment || !busPayVerification?.ready || (isFirebaseClientConfigured() && !bookingOtpToken)}
              onClick={processSandboxPayment}
              className="w-full h-11 bg-[#172B4D] hover:bg-[#1E3A5F] text-white font-medium px-4 rounded-lg text-[14px] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Shield className="w-4 h-4 text-[#38BDF8]" strokeWidth={1.5} />
              <span>
                {isProcessingPayment
                  ? 'Confirming verified payment...'
                  : busPayMode === 'wallet'
                  ? `Pay ₹${grandTotal.toFixed(2)} from Verified Wallet`
                  : `Confirm & Issue Ticket (₹${grandTotal.toFixed(2)})`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Confirmed Digital Ticket Modal */}
      {confirmedBookingData && (
        <div className="fixed inset-0 bg-[#102A43]/70 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 sm:p-8 space-y-6 border border-[#E2E8F0]">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-[#16a34a]/10 text-[#16a34a] flex items-center justify-center">
                <Check className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="text-[20px] font-medium text-[#172B4D]">Booking confirmed</h3>
                <p className="text-[13px] text-[#6b7487]">Digital boarding pass and PDF ticket ready</p>
              </div>
            </div>

            <div className="border border-[#E2E8F0] rounded-xl p-5 bg-[#F8FAFC] space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
                <div>
                  <span className="text-[12px] text-[#6b7487] block">Booking reference</span>
                  <span className="font-mono font-medium text-[#102A43]">
                    {confirmedBookingData.booking_reference}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[12px] text-[#6b7487] block">Ticket number</span>
                  <span className="font-mono font-medium text-[#172B4D] text-[13px]">
                    {confirmedBookingData.ticket?.ticket_number}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4">
                <div className="space-y-1 text-[13px] text-[#4b5565]">
                  <div className="text-[15px] font-medium text-[#172B4D]">
                    {selectedTrip.route.origin_city} → {selectedTrip.route.destination_city}
                  </div>
                  <div>Passengers: {confirmedBookingData.passenger_summary}</div>
                </div>
                {confirmedBookingData.ticket?.qr_image_url && (
                  <img
                    src={confirmedBookingData.ticket.qr_image_url}
                    alt="Ticket QR"
                    className="w-20 h-20 bg-white p-1.5 rounded border border-[#E2E8F0]"
                  />
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => downloadAuthenticatedFile(`/api/tickets/${encodeURIComponent(confirmedBookingData.ticket?.ticket_number)}/pdf/`, `${confirmedBookingData.ticket?.ticket_number || 'ticket'}.pdf`)}
                className="flex-1 h-10 bg-[#102A43] hover:bg-[#163656] text-white font-medium px-4 rounded-lg text-[13px] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" strokeWidth={1.5} />
                <span>Download PDF ticket</span>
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
                className="flex-1 h-10 bg-[#eceff4] hover:bg-[#e2e8f0] text-[#172B4D] font-medium px-4 rounded-lg text-[13px] cursor-pointer"
              >
                View in bookings
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
