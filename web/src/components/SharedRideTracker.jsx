import React, { useState, useEffect } from 'react';
import { Car, ShieldAlert, Radio } from 'lucide-react';
import { ridesApi } from '../api';

export default function SharedRideTracker({ shareToken }) {
  const [ride, setRide] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = () => {
      ridesApi
        .trackShared(shareToken)
        .then(setRide)
        .catch((err) => setError(err.message || 'Shared trip link not found'));
    };
    load();
    const interval = setInterval(load, 4000);
    return () => clearInterval(interval);
  }, [shareToken]);

  if (error) {
    return (
      <div className="max-w-lg mx-auto px-6 py-16 text-center">
        <div className="bg-white rounded-2xl border border-[#111827]/[0.1] p-8 space-y-2">
          <h2 className="text-[18px] font-medium text-[#111827]">Trip unavailable</h2>
          <p className="text-[13px] text-[#6b7487]">{error}</p>
        </div>
      </div>
    );
  }

  if (!ride) {
    return (
      <div className="max-w-lg mx-auto px-6 py-16 text-center text-[13px] text-[#6b7487]">
        Loading live trip status...
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto px-6 py-10 space-y-5 rt-enter">
      <div className="bg-white rounded-2xl border border-[#111827]/[0.1] overflow-hidden">
        <div className="bg-[#0b0d14] text-[#eef0f5] px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-[13px] font-medium">
            <Radio className="w-4 h-4 text-[#4cc38a]" strokeWidth={1.5} />
            <span>Live shared trip</span>
          </div>
          <span className="font-mono text-[12px] text-[#a3a9b8]">{ride.ride_reference}</span>
        </div>

        <div className="p-6 space-y-4">
          {ride.sos_triggered && (
            <div className="bg-[#dc2626]/10 border border-[#dc2626]/30 text-[#b91c1c] px-4 py-3 rounded-xl text-[13px] font-medium flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" strokeWidth={1.5} />
              <span>SOS safety alert triggered on this trip</span>
            </div>
          )}

          <div className="flex items-center justify-between pb-3 border-b border-[#111827]/[0.08]">
            <div>
              <span className="text-[12px] text-[#6b7487] block">{ride.travel_mode_display}</span>
              <span className="text-[15px] font-medium text-[#111827]">{ride.ride_type_display}</span>
            </div>
            <span className="text-[13px] font-medium text-[#0f766e] bg-[#f0fdfa] px-3 py-1 rounded-md">
              {ride.status_display}
            </span>
          </div>

          <div className="space-y-2 text-[13px]">
            <div className="flex items-start gap-2.5">
              <span className="w-2 h-2 rounded-full bg-[#16a34a] mt-1.5 flex-shrink-0"></span>
              <span>{ride.pickup_address}</span>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="w-2 h-2 rounded-full bg-[#dc2626] mt-1.5 flex-shrink-0"></span>
              <span>{ride.drop_address}</span>
            </div>
          </div>

          {ride.driver_name && (
            <div className="bg-[#f5f7fa] p-4 rounded-xl border border-[#111827]/[0.06] flex items-center justify-between text-[13px]">
              <div className="flex items-center gap-2.5">
                <Car className="w-4 h-4 text-[#4b5565]" strokeWidth={1.5} />
                <span className="font-medium text-[#111827]">{ride.driver_name}</span>
              </div>
              <span className="font-mono text-[#4b5565]">
                {ride.driver_vehicle?.model_name} · {ride.driver_vehicle?.registration}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
