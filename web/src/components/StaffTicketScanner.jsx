import React, { useState } from 'react';
import { QrCode, Search, CheckCircle, XCircle, AlertTriangle, UserCheck } from 'lucide-react';
import { ticketsApi } from '../api';

export default function StaffTicketScanner() {
  const [tokenInput, setTokenInput] = useState('');
  const [validationResult, setValidationResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [boardingNotes, setBoardingNotes] = useState('ISBT Gate 3 verification — photo ID matched');

  const handleValidate = async (action = 'inspect', overrideInput = null) => {
    const queryVal = (overrideInput ?? tokenInput).trim();
    if (!queryVal) return;
    setLoading(true);
    try {
      const res = await ticketsApi.validate({
        qr_token: queryVal,
        ticket_number: queryVal,
        action,
        notes: boardingNotes,
      });
      setValidationResult(res);
    } catch (err) {
      setValidationResult({
        valid: false,
        status: 'invalid',
        message: err.message || 'Ticket verification failed or invalid QR token',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-8 space-y-6 rt-enter">
      <div className="pb-5 border-b border-[#111827]/[0.08]">
        <div className="flex items-center gap-2 text-[12px] text-[#0f766e] font-medium mb-1">
          <QrCode className="w-4 h-4" strokeWidth={1.5} />
          <span>Gate conductor terminal</span>
        </div>
        <h1 className="text-[28px] font-medium tracking-tight text-[#111827]">
          QR boarding validator
        </h1>
        <p className="text-[14px] text-[#4b5565]">
          Verify high-entropy QR security tokens and record passenger boarding
        </p>
      </div>

      <div className="bg-white rounded-xl p-6 border border-[#111827]/[0.08] space-y-4">
        <label className="text-[13px] font-medium text-[#111827] block">
          QR token or ticket number
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="TKT-RT-2026-9901 or QR token"
            className="flex-1 h-10 bg-[#f5f7fa] border border-[#111827]/15 rounded-lg px-3.5 text-[14px] font-mono focus:outline-none focus:border-[#0f766e]"
          />
          <button
            type="button"
            disabled={loading || !tokenInput}
            onClick={() => handleValidate('inspect')}
            className="h-10 bg-[#111827] hover:bg-[#1f2937] text-white font-medium px-5 rounded-lg text-[13px] flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Search className="w-4 h-4" strokeWidth={1.5} />
            <span>Verify ticket</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#6b7487]">
          <span>Sample:</span>
          <button
            type="button"
            onClick={() => {
              setTokenInput('TKT-RT-2026-9901');
              handleValidate('inspect', 'TKT-RT-2026-9901');
            }}
            className="px-2.5 py-1 rounded-md bg-[#eceff4] hover:bg-[#e2e8f0] font-mono text-[12px] text-[#111827] transition-colors cursor-pointer"
          >
            TKT-RT-2026-9901
          </button>
        </div>
      </div>

      {validationResult && (
        <div
          className={`rounded-xl p-6 border space-y-5 rt-enter ${
            validationResult.valid
              ? 'bg-white border-[#16a34a]/40'
              : validationResult.status === 'already_used'
              ? 'bg-white border-amber-400'
              : 'bg-white border-[#dc2626]/40'
          }`}
        >
          <div className="flex items-center gap-3 pb-3 border-b border-[#111827]/[0.08]">
            {validationResult.valid ? (
              <CheckCircle className="w-6 h-6 text-[#16a34a] flex-shrink-0" strokeWidth={1.5} />
            ) : validationResult.status === 'already_used' ? (
              <AlertTriangle className="w-6 h-6 text-amber-600 flex-shrink-0" strokeWidth={1.5} />
            ) : (
              <XCircle className="w-6 h-6 text-[#dc2626] flex-shrink-0" strokeWidth={1.5} />
            )}

            <div>
              <h3 className="font-medium text-[15px] text-[#111827]">{validationResult.message}</h3>
              <span className="text-[12px] font-mono text-[#6b7487]">
                Status: {validationResult.status}
              </span>
            </div>
          </div>

          {validationResult.ticket && (
            <div className="bg-[#f5f7fa] p-5 rounded-xl border border-[#111827]/[0.08] space-y-3 text-[13px]">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pb-3 border-b border-[#111827]/[0.08]">
                <div>
                  <span className="text-[#6b7487] text-[12px] block">Ticket</span>
                  <span className="font-mono font-medium text-[#111827]">
                    {validationResult.ticket.ticket_number}
                  </span>
                </div>
                <div>
                  <span className="text-[#6b7487] text-[12px] block">Booking</span>
                  <span className="font-mono font-medium text-[#0f766e]">
                    {validationResult.ticket.booking?.booking_reference}
                  </span>
                </div>
                <div>
                  <span className="text-[#6b7487] text-[12px] block">Trip</span>
                  <span className="font-mono font-medium text-[#111827]">
                    {validationResult.ticket.booking?.trip?.trip_number}
                  </span>
                </div>
                <div>
                  <span className="text-[#6b7487] text-[12px] block">State</span>
                  <span className="font-medium text-[#111827]">
                    {validationResult.ticket.status_display}
                  </span>
                </div>
              </div>

              <div className="space-y-1 text-[#4b5565]">
                <p>
                  <span className="text-[#111827] font-medium">Route:</span>{' '}
                  {validationResult.ticket.booking?.trip?.route?.origin_city} →{' '}
                  {validationResult.ticket.booking?.trip?.route?.destination_city}
                </p>
                <p>
                  <span className="text-[#111827] font-medium">Passengers:</span>{' '}
                  {validationResult.ticket.booking?.passenger_summary}
                </p>
                <p>
                  <span className="text-[#111827] font-medium">Boarding:</span>{' '}
                  {validationResult.ticket.booking?.trip?.boarding_point}
                </p>
                <p className="font-mono tabular-nums">
                  <span className="text-[#111827] font-sans font-medium">Paid:</span> ₹
                  {validationResult.ticket.booking?.total_amount}
                </p>
              </div>

              {validationResult.ticket.status === 'valid' && (
                <div className="pt-3 border-t border-[#111827]/[0.08] space-y-2">
                  <label className="text-[12px] text-[#4b5565] block">Conductor audit note</label>
                  <input
                    type="text"
                    value={boardingNotes}
                    onChange={(e) => setBoardingNotes(e.target.value)}
                    className="w-full h-9 bg-white border border-[#111827]/15 rounded-lg px-3 text-[13px] focus:outline-none focus:border-[#0f766e]"
                  />
                  <button
                    type="button"
                    onClick={() => handleValidate('board')}
                    className="w-full h-10 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium px-4 rounded-lg text-[13px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <UserCheck className="w-4 h-4" strokeWidth={1.5} />
                    <span>Mark passenger boarded</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
