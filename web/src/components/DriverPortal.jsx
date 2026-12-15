import React, { useState, useEffect } from 'react';
import { RefreshCw, Phone, User, Radio, ArrowRight } from 'lucide-react';
import { driverApi } from '../api';

export default function DriverPortal({ currentUser }) {
  const [driverProfile, setDriverProfile] = useState(null);
  const [earnings, setEarnings] = useState({ total_earned: 0, today_earned: 0, completed_count: 0 });
  const [isAvailable, setIsAvailable] = useState(true);
  const [offers, setOffers] = useState({ pending_offers: [], active_assigned: [], completed_rides: [] });
  const [otpInputs, setOtpInputs] = useState({});
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    loadDriverData();
    const interval = setInterval(loadDriverData, 4000);
    return () => clearInterval(interval);
  }, [currentUser]);

  const loadDriverData = async () => {
    try {
      const res = await driverApi.getOffers();
      setOffers({
        pending_offers: res.pending_offers || [],
        active_assigned: res.active_assigned || [],
        completed_rides: res.completed_rides || [],
      });
      if (res.driver_earnings) {
        setEarnings(res.driver_earnings);
      }
      if (res.driver_profile) {
        setDriverProfile(res.driver_profile);
        setIsAvailable(res.driver_profile.is_available);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const toggleAvailability = async () => {
    try {
      const next = !isAvailable;
      const res = await driverApi.toggleAvailability(next);
      setIsAvailable(res.is_available);
      setMsg(res.is_available ? 'Status set to online and receiving requests' : 'Status set to offline');
    } catch (err) {
      setMsg(err.message || 'Failed to update availability');
    }
  };

  const acceptRide = async (rideRef) => {
    try {
      await driverApi.acceptRide(rideRef);
      setMsg(`Accepted ${rideRef}. Proceed to pickup`);
      loadDriverData();
    } catch (err) {
      setMsg(err.message || 'Could not accept ride');
    }
  };

  const advanceStage = async (rideRef, nextStage) => {
    try {
      const otpVal = nextStage === 'in_progress' ? (otpInputs[rideRef] || '').trim() : '';
      await driverApi.updateStage(rideRef, nextStage, otpVal);
      setMsg(`Updated ${rideRef} to ${nextStage.replace('_', ' ')}`);
      loadDriverData();
    } catch (err) {
      setMsg(err.message || 'Stage update failed');
    }
  };

  const broadcastGps = async (ride) => {
    try {
      const lat = (ride.latest_location?.latitude || ride.pickup_lat || 28.61) + 0.004;
      const lng = (ride.latest_location?.longitude || ride.pickup_lng || 77.21) - 0.004;
      await driverApi.updateLocation(ride.ride_reference, lat, lng);
      setMsg(`GPS ping recorded for ${ride.ride_reference}`);
      loadDriverData();
    } catch (err) {
      setMsg(err.message || 'GPS update failed');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-6 rt-enter">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#111827]/[0.08]">
        <div>
          <h1 className="text-[28px] font-medium tracking-tight text-[#111827]">
            Driver dispatch console
          </h1>
          <p className="text-[13px] text-[#4b5565] font-mono">
            {currentUser?.first_name || currentUser?.username} {currentUser?.last_name || ''} · License{' '}
            {driverProfile?.license_number || 'Verified'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={loadDriverData}
            className="h-9 bg-white hover:bg-[#eceff4] text-[#111827] px-3 rounded-lg border border-[#111827]/[0.1] text-[13px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 text-[#4b5565] ${loading ? 'animate-spin' : ''}`} strokeWidth={1.5} />
            <span>Sync</span>
          </button>

          <div className="flex items-center gap-3 bg-white px-3 h-9 rounded-lg border border-[#111827]/[0.1]">
            <span className="flex items-center gap-1.5 text-[13px] font-medium text-[#111827]">
              <span className={`w-2 h-2 rounded-full ${isAvailable ? 'bg-[#16a34a]' : 'bg-[#94a3b8]'}`}></span>
              {isAvailable ? 'Online' : 'Offline'}
            </span>
            <button
              type="button"
              onClick={toggleAvailability}
              aria-label="Toggle availability"
              className={`w-10 h-5 flex items-center rounded-full p-0.5 cursor-pointer transition-colors ${
                isAvailable ? 'bg-[#0f766e] justify-end' : 'bg-[#cbd5e1] justify-start'
              }`}
            >
              <span className="bg-white w-4 h-4 rounded-full"></span>
            </button>
          </div>
        </div>
      </div>

      {msg && (
        <div className="bg-white border border-[#0f766e]/30 text-[#111827] px-4 py-3 rounded-xl text-[13px] flex items-center justify-between">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg('')} className="text-[#6b7487] hover:text-[#111827] cursor-pointer">
            Close
          </button>
        </div>
      )}

      {/* Real Driver Stats + Earnings */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        <div className="bg-white p-5 rounded-xl border border-[#111827]/[0.08]">
          <div className="text-[12px] text-[#6b7487]">Today earnings</div>
          <div className="text-[22px] font-mono font-medium text-[#0f766e] tabular-nums mt-1">
            ₹{Number(earnings.today_earned).toFixed(0)}
          </div>
        </div>
        <div className="bg-white p-5 rounded-xl border border-[#111827]/[0.08]">
          <div className="text-[12px] text-[#6b7487]">Total earnings</div>
          <div className="text-[22px] font-mono font-medium text-[#111827] tabular-nums mt-1">
            ₹{Number(earnings.total_earned).toFixed(0)}
          </div>
        </div>
        <div className="bg-white p-5 rounded-xl border border-[#111827]/[0.08]">
          <div className="text-[12px] text-[#6b7487]">Driver rating</div>
          <div className="text-[22px] font-mono font-medium text-[#111827] tabular-nums mt-1">
            {driverProfile?.rating_summary || '4.85'}
          </div>
        </div>
        <div className="bg-white p-5 rounded-xl border border-[#111827]/[0.08]">
          <div className="text-[12px] text-[#6b7487]">Completed trips</div>
          <div className="text-[22px] font-mono font-medium text-[#111827] tabular-nums mt-1">
            {driverProfile?.total_trips ?? 0}
          </div>
        </div>
        <div className="bg-white p-5 rounded-xl border border-[#111827]/[0.08]">
          <div className="text-[12px] text-[#6b7487]">Assigned vehicle</div>
          <div className="text-[14px] font-medium text-[#111827] mt-1 truncate">
            {driverProfile?.vehicle?.model_name || 'Vehicle'}
          </div>
          {driverProfile?.vehicle?.registration_reference && (
            <div className="text-[12px] font-mono text-[#6b7487]">
              {driverProfile.vehicle.registration_reference}
            </div>
          )}
        </div>
      </div>

      {/* Incoming User Ride Requests */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-medium text-[#111827] flex items-center gap-2">
            <Radio className="w-4 h-4 text-[#0f766e]" strokeWidth={1.5} />
            <span className="tabular-nums">Incoming user ride requests ({offers.pending_offers.length})</span>
          </h2>
          <span className="text-[12px] text-[#6b7487] font-mono">Polling every 4s</span>
        </div>

        {offers.pending_offers.length === 0 ? (
          <div className="bg-white p-8 rounded-xl border border-[#111827]/[0.08] text-center space-y-1">
            <p className="text-[14px] font-medium text-[#4b5565]">No open ride requests</p>
            <p className="text-[13px] text-[#6b7487]">
              New user requests appear here automatically for acceptance
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {offers.pending_offers.map((offer) => (
              <div
                key={offer.id}
                className="bg-white p-5 rounded-xl border border-[#0f766e]/40 space-y-4"
                style={{ boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}
              >
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-[12px] font-medium text-[#0f766e]">
                      {offer.travel_mode_display || 'Local Ride'}
                      {offer.trip_sub_option ? ` · ${offer.trip_sub_option}` : ''}
                    </span>
                    <div className="text-[12px] text-[#4b5565]">{offer.ride_type_display}</div>
                    <div className="font-mono text-[13px] font-medium text-[#111827] mt-0.5">
                      {offer.ride_reference}
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[20px] font-mono font-medium text-[#111827] tabular-nums">
                      ₹{Number(offer.quoted_fare).toFixed(0)}
                    </span>
                    <div className="text-[12px] font-mono text-[#6b7487] tabular-nums">
                      {offer.distance_km} km · {offer.estimated_duration_mins} min
                    </div>
                  </div>
                </div>

                <div className="bg-[#f5f7fa] px-3 py-2 rounded-lg border border-[#111827]/[0.06] flex items-center justify-between text-[13px]">
                  <span className="flex items-center gap-2 font-medium text-[#111827]">
                    <User className="w-4 h-4 text-[#6b7487]" strokeWidth={1.5} />
                    {offer.customer?.first_name
                      ? `${offer.customer.first_name} ${offer.customer.last_name || ''}`.trim()
                      : offer.customer?.username || 'Customer'}
                  </span>
                  {offer.customer?.phone && (
                    <span className="flex items-center gap-1.5 text-[#4b5565] font-mono text-[12px]">
                      <Phone className="w-3.5 h-3.5 text-[#6b7487]" strokeWidth={1.5} />
                      {offer.customer.phone}
                    </span>
                  )}
                </div>

                <div className="text-[13px] space-y-2 text-[#111827]">
                  <div className="flex items-start gap-2.5">
                    <span className="w-2 h-2 rounded-full bg-[#16a34a] mt-1.5 flex-shrink-0"></span>
                    <div>
                      <span className="text-[12px] text-[#6b7487] block">Pickup</span>
                      <span>{offer.pickup_address}</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="w-2 h-2 rounded-full bg-[#dc2626] mt-1.5 flex-shrink-0"></span>
                    <div>
                      <span className="text-[12px] text-[#6b7487] block">Drop-off</span>
                      <span>{offer.drop_address}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => acceptRide(offer.ride_reference)}
                  className="w-full h-10 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium px-4 rounded-lg text-[13px] flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.98]"
                >
                  <span>Accept ride request</span>
                  <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Active Trip */}
      <div className="space-y-4">
        <h2 className="text-[16px] font-medium text-[#111827] tabular-nums">
          Active trip ({offers.active_assigned.length})
        </h2>

        {offers.active_assigned.length === 0 ? (
          <div className="bg-white p-6 rounded-xl border border-[#111827]/[0.08] text-center text-[13px] text-[#6b7487]">
            No active trip assigned
          </div>
        ) : (
          offers.active_assigned.map((ride) => (
            <div key={ride.id} className="bg-white p-6 rounded-xl border border-[#111827]/[0.12] space-y-4">
              <div className="flex justify-between items-center pb-3 border-b border-[#111827]/[0.08]">
                <div>
                  <span className="text-[12px] text-[#6b7487] block">Ride reference</span>
                  <div className="font-mono font-medium text-[#111827] text-[15px]">{ride.ride_reference}</div>
                </div>
                <span className="bg-[#eceff4] text-[#111827] text-[12px] font-medium px-3 py-1 rounded-md">
                  {ride.status_display}
                </span>
              </div>

              <div className="space-y-2 text-[13px]">
                <div className="flex items-start gap-2.5">
                  <span className="w-2 h-2 rounded-full bg-[#16a34a] mt-1.5 flex-shrink-0"></span>
                  <div>
                    <span className="text-[#6b7487]">Pickup: </span>
                    <span className="text-[#111827] font-medium">{ride.pickup_address}</span>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-2 h-2 rounded-full bg-[#dc2626] mt-1.5 flex-shrink-0"></span>
                  <div>
                    <span className="text-[#6b7487]">Drop-off: </span>
                    <span className="text-[#111827] font-medium">{ride.drop_address}</span>
                  </div>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#111827]/[0.06] text-[#4b5565]">
                  <span>
                    Fare <span className="font-mono font-medium text-[#111827] tabular-nums">₹{ride.quoted_fare}</span>
                  </span>
                  <span>
                    Customer{' '}
                    <span className="font-medium text-[#111827]">
                      {ride.customer?.first_name
                        ? `${ride.customer.first_name} ${ride.customer.last_name || ''}`.trim()
                        : ride.customer?.username || 'Customer'}
                    </span>
                  </span>
                </div>
              </div>

              <div className="pt-2 flex flex-wrap gap-2 items-center">
                {ride.status === 'assigned' && (
                  <button
                    type="button"
                    onClick={() => advanceStage(ride.ride_reference, 'driver_arriving')}
                    className="flex-1 h-10 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium px-4 rounded-lg text-[13px] transition-colors cursor-pointer"
                  >
                    Mark arrived at pickup
                  </button>
                )}
                {ride.status === 'driver_arriving' && (
                  <div className="flex flex-1 gap-2">
                    <input
                      type="text"
                      maxLength={4}
                      value={otpInputs[ride.ride_reference] || ''}
                      onChange={(e) =>
                        setOtpInputs({ ...otpInputs, [ride.ride_reference]: e.target.value })
                      }
                      placeholder="4-digit passenger OTP"
                      className="w-40 h-10 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-3 text-[13px] font-mono tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => advanceStage(ride.ride_reference, 'in_progress')}
                      className="flex-1 h-10 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium px-4 rounded-lg text-[13px] transition-colors cursor-pointer"
                    >
                      Verify OTP &amp; start trip
                    </button>
                  </div>
                )}
                {ride.status === 'in_progress' && (
                  <>
                    <button
                      type="button"
                      onClick={() => broadcastGps(ride)}
                      className="h-10 bg-[#eceff4] hover:bg-[#e2e8f0] text-[#111827] font-medium px-4 rounded-lg text-[13px] cursor-pointer"
                    >
                      Ping GPS
                    </button>
                    <button
                      type="button"
                      onClick={() => advanceStage(ride.ride_reference, 'completed')}
                      className="flex-1 h-10 bg-[#111827] hover:bg-[#1f2937] text-white font-medium px-4 rounded-lg text-[13px] transition-colors cursor-pointer"
                    >
                      Complete trip
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Completed Trips */}
      {offers.completed_rides.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-[16px] font-medium text-[#111827]">Recent trips</h2>
          <div className="bg-white rounded-xl border border-[#111827]/[0.08] divide-y divide-[#111827]/[0.06]">
            {offers.completed_rides.map((r) => (
              <div key={r.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <div>
                  <span className="font-mono font-medium text-[#111827]">{r.ride_reference}</span>
                  <span className="text-[#94a3b8] mx-2">·</span>
                  <span className="text-[#4b5565]">
                    {r.pickup_address} → {r.drop_address}
                  </span>
                </div>
                <div className="flex items-center gap-4">
                  {r.rating && <span className="font-mono text-[#4b5565] tabular-nums">{r.rating}/5</span>}
                  <span className="font-mono font-medium text-[#111827] tabular-nums">
                    ₹{Number(r.final_fare || r.quoted_fare).toFixed(0)}
                  </span>
                  <span className="text-[12px] text-[#16a34a] capitalize">{r.status}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
