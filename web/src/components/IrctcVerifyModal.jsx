import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ShieldCheck, Mail, X, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { authApi, setAuthSession, getAuthToken } from '../api';

/**
 * Interactive IRCTC User ID OTP Verification Modal.
 * Required before booking IRCTC Rail tickets on Raftaar Travel.
 */
export default function IrctcVerifyModal({ currentUser, onClose, onVerified }) {
  const [irctcId, setIrctcId] = useState(currentUser?.irctc_user_id || '');
  const [challengeId, setChallengeId] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [sandboxOtp, setSandboxOtp] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const handleSendOtp = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    setSending(true);
    try {
      const res = await authApi.sendIrctcOtp(irctcId.trim());
      setChallengeId(res.challenge_id);
      setSentTo(res.sent_to || currentUser?.email || 'your registered email');
      setSandboxOtp(res.sandbox_otp || '');
      setInfoMsg(res.message || `OTP sent to ${res.sent_to}`);
    } catch (err) {
      setErrorMsg(err.message || 'Could not send IRCTC verification OTP.');
    } finally {
      setSending(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setVerifying(true);
    try {
      const res = await authApi.verifyIrctcOtp({
        challenge_id: challengeId,
        irctc_user_id: irctcId.trim(),
        otp_code: otpCode.trim(),
      });
      if (res.user) {
        setAuthSession(getAuthToken(), res.user);
      }
      onVerified?.(res.user);
    } catch (err) {
      setErrorMsg(err.message || 'Invalid IRCTC verification OTP.');
    } finally {
      setVerifying(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 bg-[#0b0d14]/75 z-[100] overflow-y-auto flex items-start sm:items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 my-auto border border-[#111827]/[0.08] shadow-2xl">
        <div className="flex items-start justify-between pb-3 border-b border-[#111827]/[0.08]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#0f766e]/10 text-[#0f766e] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-[17px] font-semibold text-[#111827]">Verify Your IRCTC User ID</h3>
              <p className="text-[12px] text-[#6b7487]">Required once before booking any ticket</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-[#6b7487] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorMsg && (
          <div className="bg-red-50 border border-red-200 text-red-800 px-3 py-2.5 rounded-xl text-[12.5px] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {infoMsg && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-3 py-2.5 rounded-xl text-[12.5px] space-y-1">
            <div className="flex items-center gap-1.5 font-medium">
              <Mail className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{infoMsg}</span>
            </div>
            {sandboxOtp && (
              <div className="font-mono text-[12px] bg-white border border-emerald-200 rounded px-2 py-1">
                Verification OTP: <strong>{sandboxOtp}</strong>
              </div>
            )}
          </div>
        )}

        {!challengeId ? (
          <form onSubmit={handleSendOtp} className="space-y-4">
            <div>
              <label className="block text-[12px] font-medium text-[#111827] mb-1">
                Enter Your IRCTC User ID
              </label>
              <input
                type="text"
                required
                value={irctcId}
                onChange={(e) => setIrctcId(e.target.value)}
                placeholder="e.g. aman_irctc99"
                className="w-full h-10 bg-[#f5f7fa] border border-slate-300 rounded-lg px-3 text-[14px] font-mono text-[#111827]"
              />
              <p className="text-[11px] text-[#6b7487] mt-1">
                We will send a 6-digit confirmation OTP to your registered email ({currentUser?.email}) to link your IRCTC ID.
              </p>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-4 bg-[#eceff4] text-[#111827] text-[13px] font-medium rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sending || !irctcId.trim()}
                className="flex-1 h-10 bg-[#0f766e] hover:bg-[#115e59] text-white text-[13px] font-medium rounded-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {sending && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{sending ? 'Sending OTP...' : 'Send Verification OTP'}</span>
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="bg-[#f5f7fa] border border-slate-200 rounded-lg px-3 py-2 text-[12px]">
              IRCTC User ID: <strong className="font-mono text-[#0f766e]">{irctcId}</strong> · OTP sent to{' '}
              <span className="font-mono">{sentTo}</span>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#111827] mb-1">
                Enter 6-Digit Verification OTP
              </label>
              <input
                type="text"
                required
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="6-digit OTP code"
                className="w-full h-10 bg-[#f5f7fa] border border-slate-300 rounded-lg px-3 text-[15px] font-mono tracking-[0.2em] text-[#111827]"
              />
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setChallengeId('');
                  setOtpCode('');
                  setInfoMsg('');
                }}
                className="h-10 px-3 bg-[#eceff4] text-[#111827] text-[12px] font-medium rounded-lg cursor-pointer"
              >
                Change ID
              </button>
              <button
                type="submit"
                disabled={verifying || otpCode.trim().length < 4}
                className="flex-1 h-10 bg-[#0f766e] hover:bg-[#115e59] text-white text-[13px] font-medium rounded-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{verifying ? 'Verifying...' : 'Verify IRCTC ID & Continue'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}
