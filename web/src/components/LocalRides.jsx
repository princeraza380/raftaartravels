import React, { useState, useEffect } from 'react';
import {
  Navigation,
  Star,
  Check,
  AlertCircle,
  ArrowRight,
  Car,
  Bike,
  UserCheck,
  Radio,
} from 'lucide-react';
import { ridesApi, tripsApi } from '../api';
import CityAutocomplete from './CityAutocomplete';

const RIDE_LOCATION_SUGGESTIONS = [
  { label: 'Connaught Place, New Delhi', sublabel: 'Central Delhi · Inner Circle', badge: 'Hub', lat: 28.6315, lng: 77.2167 },
  { label: 'DLF Cyber City, Gurugram', sublabel: 'Gurugram · Building 10 / Cyber Hub', badge: 'IT Park', lat: 28.4900, lng: 77.0880 },
  { label: 'Indira Gandhi Airport T3', sublabel: 'New Delhi · International Terminal', badge: 'Airport', lat: 28.5562, lng: 77.1000 },
  { label: 'Kashmere Gate ISBT, New Delhi', sublabel: 'North Delhi · Bus Terminal Gate 3', badge: 'ISBT', lat: 28.6675, lng: 77.2283 },
  { label: 'New Delhi Railway Station', sublabel: 'Ajmeri Gate / Paharganj', badge: 'Rail', lat: 28.6429, lng: 77.2191 },
  { label: 'Noida Sector 18, Noida', sublabel: 'Commercial Hub · Atta Market', badge: 'Metro', lat: 28.5708, lng: 77.3261 },
  { label: 'Hauz Khas Village, New Delhi', sublabel: 'South Delhi · Metro & Market', badge: 'South', lat: 28.5535, lng: 77.1945 },
  { label: 'Saket Select Citywalk Mall', sublabel: 'South Delhi · District Centre', badge: 'Mall', lat: 28.5284, lng: 77.2195 },
  { label: 'IFFCO Chowk, Gurugram', sublabel: 'NH-48 Boarding Point', badge: 'Transit', lat: 28.4775, lng: 77.0725 },
];

export default function LocalRides() {
  const [pickup, setPickup] = useState('Connaught Place, New Delhi');
  const [drop, setDrop] = useState('DLF Cyber City, Gurugram');
  const [pickupCoords, setPickupCoords] = useState({ lat: 28.6315, lng: 77.2167 });
  const [dropCoords, setDropCoords] = useState({ lat: 28.4900, lng: 77.0880 });

  const [estimates, setEstimates] = useState([]);
  const [selectedRideType, setSelectedRideType] = useState('cab_economy');
  const [loadingEstimates, setLoadingEstimates] = useState(false);

  const [activeRide, setActiveRide] = useState(null);
  const [loadingRide, setLoadingRide] = useState(false);
  const [progressPercent, setProgressPercent] = useState(15);
  const [rating, setRating] = useState(5);
  const [feedback, setFeedback] = useState('');
  const [rated, setRated] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    fetchEstimates();
  }, []);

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

  const fetchEstimates = async () => {
    setLoadingEstimates(true);
    try {
      const res = await ridesApi.estimate({
        pickup_address: pickup,
        pickup_lat: pickupCoords.lat,
        pickup_lng: pickupCoords.lng,
        drop_address: drop,
        drop_lat: dropCoords.lat,
        drop_lng: dropCoords.lng,
      });
      setEstimates(res.estimates || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingEstimates(false);
    }
  };

  const handleRequestRide = async () => {
    setLoadingRide(true);
    setErrorMsg('');
    setRated(false);
    try {
      const selectedOption = estimates.find((e) => e.ride_type === selectedRideType);
      const res = await ridesApi.request({
        ride_type: selectedRideType,
        pickup_address: pickup,
        pickup_lat: pickupCoords.lat,
        pickup_lng: pickupCoords.lng,
        drop_address: drop,
        drop_lat: dropCoords.lat,
        drop_lng: dropCoords.lng,
        quoted_fare: selectedOption ? selectedOption.fare : 249.0,
        auto_assign: false,
      });

      setActiveRide(res);
      setProgressPercent(15);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to request ride');
    } finally {
      setLoadingRide(false);
    }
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

  const renderVehicleIcon = (type) => {
    if (type === 'bike') return <Bike className="w-4 h-4 text-[#4b5565]" strokeWidth={1.5} />;
    return <Car className="w-4 h-4 text-[#4b5565]" strokeWidth={1.5} />;
  };

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-6 rt-enter">
      {/* Calm Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#111827]/[0.08]">
        <div>
          <h1 className="text-[28px] font-medium tracking-tight text-[#111827]">
            Local on-demand rides
          </h1>
          <p className="text-[14px] text-[#4b5565]">
            Compare fares across bike, auto, and cab tiers with live driver matching
          </p>
        </div>
        <span className="text-[13px] font-mono text-[#6b7487]">Delhi NCR service zone</span>
      </div>

      {errorMsg && (
        <div className="bg-[#dc2626]/10 border border-[#dc2626]/25 text-[#b91c1c] px-4 py-3 rounded-xl flex items-center gap-2.5 text-[13px] font-medium">
          <AlertCircle className="w-4 h-4 flex-shrink-0" strokeWidth={1.5} />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Request Form */}
        <div className="lg:col-span-5">
          <div
            className="bg-white rounded-2xl p-6 border border-[#111827]/[0.08] space-y-5"
            style={{ boxShadow: '0 1px 2px rgba(0,0,0,0.04)' }}
          >
            <h2 className="text-[16px] font-medium text-[#111827] flex items-center gap-2">
              <Navigation className="w-4 h-4 text-[#0f766e]" strokeWidth={1.5} />
              <span>Route &amp; fare estimate</span>
            </h2>

            <div className="space-y-3">
              <CityAutocomplete
                theme="light"
                label="Pickup location"
                icon={<span className="w-2 h-2 rounded-full bg-[#16a34a] inline-block"></span>}
                value={pickup}
                onChange={setPickup}
                onSelect={(item) => {
                  if (item.lat && item.lng) {
                    const nextCoords = { lat: item.lat, lng: item.lng };
                    setPickupCoords(nextCoords);
                    ridesApi
                      .estimate({
                        pickup_address: item.label,
                        pickup_lat: nextCoords.lat,
                        pickup_lng: nextCoords.lng,
                        drop_address: drop,
                        drop_lat: dropCoords.lat,
                        drop_lng: dropCoords.lng,
                      })
                      .then((res) => setEstimates(res.estimates || []))
                      .catch(console.error);
                  }
                }}
                suggestions={RIDE_LOCATION_SUGGESTIONS}
                fetchSuggestions={async (q) => {
                  const res = await tripsApi.getLocations({ q, limit: 10 });
                  return res.items || [];
                }}
                placeholder="Pickup address"
                emptyMessage="Type any address or pick a hub"
              />

              <CityAutocomplete
                theme="light"
                label="Drop-off destination"
                icon={<span className="w-2 h-2 rounded-full bg-[#dc2626] inline-block"></span>}
                value={drop}
                onChange={setDrop}
                onSelect={(item) => {
                  if (item.lat && item.lng) {
                    const nextCoords = { lat: item.lat, lng: item.lng };
                    setDropCoords(nextCoords);
                    ridesApi
                      .estimate({
                        pickup_address: pickup,
                        pickup_lat: pickupCoords.lat,
                        pickup_lng: pickupCoords.lng,
                        drop_address: item.label,
                        drop_lat: nextCoords.lat,
                        drop_lng: nextCoords.lng,
                      })
                      .then((res) => setEstimates(res.estimates || []))
                      .catch(console.error);
                  }
                }}
                suggestions={RIDE_LOCATION_SUGGESTIONS}
                fetchSuggestions={async (q) => {
                  const res = await tripsApi.getLocations({ q, limit: 10 });
                  return res.items || [];
                }}
                placeholder="Destination address"
                emptyMessage="Type any address or pick a hub"
              />
            </div>

            {/* Categories */}
            <div className="space-y-2.5 pt-2 border-t border-[#111827]/[0.08]">
              <div className="flex items-center justify-between text-[12px] text-[#6b7487]">
                <span>Select vehicle tier</span>
                <span>Estimated fare</span>
              </div>

              {loadingEstimates ? (
                <div className="py-6 text-center text-[13px] text-[#6b7487]">Calculating fares...</div>
              ) : (
                <div className="space-y-2">
                  {estimates.map((opt) => {
                    const isSelected = selectedRideType === opt.ride_type;
                    return (
                      <button
                        key={opt.ride_type}
                        type="button"
                        onClick={() => setSelectedRideType(opt.ride_type)}
                        className={`w-full p-3.5 rounded-xl border flex items-center justify-between text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-[#0f766e] bg-[#f0fdfa]/50'
                            : 'border-[#111827]/[0.08] hover:border-[#111827]/20 bg-white'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-lg bg-[#f5f7fa] border border-[#111827]/[0.06] flex items-center justify-center">
                            {renderVehicleIcon(opt.ride_type)}
                          </div>
                          <div>
                            <div className="font-medium text-[#111827] text-[14px]">{opt.name}</div>
                            <div className="text-[12px] text-[#6b7487] font-mono tabular-nums">
                              {opt.eta_pickup_mins} min pickup · {opt.distance_km} km
                            </div>
                          </div>
                        </div>

                        <div className="font-mono font-medium text-[#111827] text-[16px] tabular-nums">
                          ₹{Number(opt.fare).toFixed(0)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {!activeRide && (
              <button
                type="button"
                disabled={loadingRide || estimates.length === 0}
                onClick={handleRequestRide}
                className="w-full h-11 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium px-4 rounded-lg text-[14px] flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-50"
              >
                <span>{loadingRide ? 'Sending request...' : 'Request ride'}</span>
                <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
              </button>
            )}
          </div>
        </div>

        {/* Right: Transit Vector Route Moment & Live Sync */}
        <div className="lg:col-span-7">
          <div className="bg-white rounded-2xl border border-[#111827]/[0.08] overflow-hidden">
            <div className="bg-[#0b0d14] text-[#eef0f5] px-5 h-12 flex items-center justify-between text-[13px] border-b border-white/[0.08]">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#4cc38a] animate-pulse"></span>
                <span className="font-medium">Live route dispatch</span>
              </div>
              <span className="text-[#7a8296] font-mono text-[12px]">NCR grid</span>
            </div>

            {/* Clean Vector Map Surface */}
            <div className="relative h-72 bg-[#11141c] overflow-hidden flex items-center justify-center">
              <div
                className="absolute inset-0 opacity-20"
                style={{
                  backgroundImage: 'radial-gradient(rgba(163, 169, 184, 0.35) 1px, transparent 1px)',
                  backgroundSize: '24px 24px',
                }}
              ></div>

              <svg className="absolute inset-0 w-full h-full" viewBox="0 0 640 280" fill="none">
                <path
                  d="M 80 190 Q 240 80 380 140 T 560 90"
                  stroke="#2dd4bf"
                  strokeWidth="2.5"
                  strokeDasharray="6 4"
                  strokeOpacity="0.7"
                />
              </svg>

              {/* Pickup Point */}
              <div className="absolute left-12 bottom-16 flex flex-col items-center">
                <div className="w-6 h-6 rounded-full bg-[#4cc38a] text-[#0b0d14] flex items-center justify-center font-mono font-medium text-[12px]">
                  A
                </div>
                <span className="mt-1.5 text-[11px] font-mono text-[#eef0f5] bg-[#0b0d14]/90 px-2 py-0.5 rounded border border-white/[0.08]">
                  Pickup
                </span>
              </div>

              {/* Active Vehicle Indicator */}
              {activeRide && (
                <div
                  className="absolute transition-[left,top] duration-700 flex flex-col items-center z-20"
                  style={{
                    left: `${progressPercent}%`,
                    top: `${145 - Math.sin((progressPercent / 100) * Math.PI) * 45}px`,
                  }}
                >
                  <div className="w-8 h-8 rounded-full bg-[#eef0f5] text-[#0b0d14] flex items-center justify-center border border-white">
                    <Car className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                  <span className="text-[11px] font-mono text-[#eef0f5] bg-[#0b0d14] px-2 py-0.5 rounded border border-white/[0.12] mt-1">
                    {activeRide.status_display}
                  </span>
                </div>
              )}

              {/* Drop Point */}
              <div className="absolute right-12 top-16 flex flex-col items-center">
                <div className="w-6 h-6 rounded-full bg-[#e5484d] text-white flex items-center justify-center font-mono font-medium text-[12px]">
                  B
                </div>
                <span className="mt-1.5 text-[11px] font-mono text-[#eef0f5] bg-[#0b0d14]/90 px-2 py-0.5 rounded border border-white/[0.08]">
                  Drop
                </span>
              </div>
            </div>

            {activeRide ? (
              <div className="p-6 space-y-5 bg-[#f5f7fa] border-t border-[#111827]/[0.08]">
                <div className="flex items-center justify-between pb-4 border-b border-[#111827]/[0.08]">
                  <div>
                    <span className="text-[12px] text-[#6b7487] block">Ride reference</span>
                    <div className="font-mono font-medium text-[#111827] text-[15px]">
                      {activeRide.ride_reference}
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[12px] text-[#6b7487] block">Stage</span>
                    <div className="font-medium text-[#0f766e] text-[14px]">
                      {activeRide.status_display}
                    </div>
                  </div>
                </div>

                {activeRide.driver && (
                  <div className="bg-white p-4 rounded-xl border border-[#111827]/[0.08] flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-[#eceff4] text-[#111827] flex items-center justify-center">
                        <UserCheck className="w-5 h-5" strokeWidth={1.5} />
                      </div>
                      <div>
                        <div className="font-medium text-[#111827] text-[14px]">
                          {activeRide.driver.first_name || activeRide.driver.username}
                        </div>
                        <div className="text-[12px] text-[#6b7487] font-mono">
                          {activeRide.driver_vehicle?.model_name || 'Maruti Dzire'} ·{' '}
                          {activeRide.driver_vehicle?.registration || 'DL-01-CZ-4921'}
                        </div>
                      </div>
                    </div>

                    <div className="text-right">
                      <span className="text-[12px] text-[#6b7487] block">Start OTP</span>
                      <div className="text-[16px] font-mono font-medium text-[#111827] tabular-nums">
                        4912
                      </div>
                    </div>
                  </div>
                )}

                {activeRide.status !== 'completed' && activeRide.status !== 'cancelled' && (
                  <div className="bg-white p-4 rounded-xl border border-[#111827]/[0.08] flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="text-[13px] font-medium text-[#111827] flex items-center gap-2">
                        <Radio className="w-4 h-4 text-[#0f766e]" strokeWidth={1.5} />
                        <span>
                          {activeRide.status === 'matching'
                            ? 'Waiting for a driver to accept'
                            : 'Live ride sync active'}
                        </span>
                      </div>
                      <p className="text-[12px] text-[#6b7487]">
                        {activeRide.status === 'matching'
                          ? 'Your request is open in the Driver portal and updates automatically'
                          : 'Updates automatically as your driver progresses'}
                      </p>
                    </div>
                    {activeRide.status !== 'in_progress' && (
                      <button
                        type="button"
                        onClick={handleCancelRide}
                        className="h-9 px-3 rounded-lg border border-[#dc2626]/30 text-[#dc2626] hover:bg-[#dc2626]/10 text-[13px] font-medium transition-colors cursor-pointer"
                      >
                        Cancel ride
                      </button>
                    )}
                  </div>
                )}

                {activeRide.status === 'completed' && (
                  <div className="bg-white p-5 rounded-xl border border-[#111827]/[0.08] space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-[#16a34a] font-medium text-[14px]">
                        <Check className="w-4 h-4" strokeWidth={1.75} />
                        <span>Trip completed</span>
                      </div>
                      <span className="text-[14px] font-mono font-medium text-[#111827] tabular-nums">
                        ₹{activeRide.final_fare}
                      </span>
                    </div>

                    {!rated ? (
                      <div className="space-y-3 pt-3 border-t border-[#111827]/[0.08]">
                        <label className="text-[13px] text-[#4b5565] block">Rate your trip</label>
                        <div className="flex items-center gap-1.5">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              onClick={() => setRating(star)}
                              className="p-1 cursor-pointer"
                            >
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
                          placeholder="Optional trip feedback"
                          className="w-full h-9 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-3 text-[13px] focus:outline-none focus:border-[#0f766e]"
                        />

                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={submitRating}
                            className="h-9 bg-[#0f766e] hover:bg-[#115e59] text-white text-[13px] font-medium px-4 rounded-lg cursor-pointer"
                          >
                            Submit rating
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveRide(null)}
                            className="h-9 bg-[#eceff4] hover:bg-[#e2e8f0] text-[#111827] text-[13px] font-medium px-4 rounded-lg cursor-pointer"
                          >
                            New ride
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-[13px] text-[#4b5565] flex items-center justify-between pt-2 border-t border-[#111827]/[0.08]">
                        <span>Rating recorded ({rating}/5)</span>
                        <button
                          type="button"
                          onClick={() => setActiveRide(null)}
                          className="h-8 bg-[#111827] text-white text-[12px] font-medium px-3 rounded-lg cursor-pointer"
                        >
                          Book another ride
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="p-6 text-center text-[#6b7487] text-[13px]">
                Choose pickup and destination on the left to request a ride
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
