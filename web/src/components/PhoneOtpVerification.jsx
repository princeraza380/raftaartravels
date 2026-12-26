import React, { useState, useEffect, useRef, useId } from 'react';
import { Phone, ShieldCheck, RefreshCw, Check, AlertCircle } from 'lucide-react';
import {
  sendFirebasePhoneOtp,
  confirmFirebasePhoneOtp,
  clearRecaptchaVerifier,
  isFirebaseClientConfigured,
  isFirebaseTestMode,
  normalizePhoneE164,
} from '../firebase';

export default function PhoneOtpVerification({
  phone,
  onPhoneChange,
  readOnlyPhone = false,
  onVerified,
  onResetVerification,
  title = 'Mobile OTP Verification',
  subtitle = 'Verify your mobile number with a 6-digit Firebase OTP.',
  sendButtonLabel = 'Send OTP',
  verifyButtonLabel = 'Verify OTP',
  verifiedToken = '',
  compact = false,
  allowLocalFallback = false,
}) {
  const rawId = useId();
  const recaptchaContainerId = `rt-recaptcha-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const [digits, setDigits] = useState(['', '', '', '', '', '']);
  const [confirmationResult, setConfirmationResult] = useState(null);
  const [localOtpCode, setLocalOtpCode] = useState('');
  const [localVerified, setLocalVerified] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const inputRefs = useRef([]);

  useEffect(() => {
    if (countdown <= 0) return undefined;
    const timer = setInterval(() => {
      setCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  useEffect(() => {
    return () => {
      clearRecaptchaVerifier(recaptchaContainerId);
    };
  }, [recaptchaContainerId]);

  const isLocalDevFallback = allowLocalFallback && !isFirebaseClientConfigured() && !import.meta.env.PROD;
  const isVerified = Boolean(verifiedToken) || localVerified;

  const handleSendOtp = async () => {
    setError('');
    setSuccessMsg('');
    const normalized = normalizePhoneE164(phone);
    if (!normalized) {
      setError('Enter a valid mobile number (10 digits or E.164 format).');
      return;
    }
    if (!isFirebaseClientConfigured()) {
      if (!isLocalDevFallback) {
        setError('Firebase is not configured yet. Add VITE_FIREBASE_* keys in web/.env.');
        return;
      }
      const demoCode = String(Math.floor(100000 + Math.random() * 900000));
      setLocalOtpCode(demoCode);
      setLocalVerified(false);
      setOtpSent(true);
      setDigits(['', '', '', '', '', '']);
      setCountdown(60);
      setSuccessMsg(`Localhost SMS OTP generated for ${normalized}.`);
      setTimeout(() => inputRefs.current[0]?.focus(), 50);
      return;
    }
    setSending(true);
    try {
      const { confirmationResult: result, normalizedPhone } = await sendFirebasePhoneOtp(
        normalized,
        recaptchaContainerId
      );
      setConfirmationResult(result);
      setOtpSent(true);
      setDigits(['', '', '', '', '', '']);
      setCountdown(60);
      setSuccessMsg(`6-digit OTP sent to ${normalizedPhone}.`);
      setTimeout(() => inputRefs.current[0]?.focus(), 50);
    } catch (err) {
      setError(err.message || 'Failed to send OTP.');
    } finally {
      setSending(false);
    }
  };

  const handleVerifyOtp = async (codeOverride = '') => {
    const code = codeOverride || digits.join('');
    setError('');
    setSuccessMsg('');
    if (code.length !== 6) {
      setError('Please enter all 6 digits of the OTP.');
      return;
    }
    setVerifying(true);
    try {
      if (!isFirebaseClientConfigured() && isLocalDevFallback) {
        if (code !== localOtpCode) {
          setError('Invalid SMS OTP code. Check the localhost code shown above.');
          return;
        }
        const normalized = normalizePhoneE164(phone) || phone;
        setLocalVerified(true);
        setSuccessMsg(`Mobile ${normalized} verified (localhost).`);
        if (onVerified) {
          await onVerified({ idToken: '', phoneNumber: normalized, localVerified: true });
        }
        return;
      }
      const result = await confirmFirebasePhoneOtp(confirmationResult, code);
      setSuccessMsg(`Mobile ${result.phoneNumber} verified.`);
      if (onVerified) {
        await onVerified(result);
      }
    } catch (err) {
      setError(err.message || 'Invalid OTP. Please try again.');
    } finally {
      setVerifying(false);
    }
  };

  const handleDigitChange = (index, val) => {
    const clean = val.replace(/\D/g, '');
    if (!clean) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }
    if (clean.length > 1) {
      const pasted = clean.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''];
      pasted.forEach((ch, idx) => {
        next[idx] = ch;
      });
      setDigits(next);
      const focusIdx = Math.min(pasted.length, 5);
      inputRefs.current[focusIdx]?.focus();
      return;
    }
    const next = [...digits];
    next[index] = clean;
    setDigits(next);
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'Enter' && digits.join('').length === 6) {
      e.preventDefault();
      handleVerifyOtp();
    }
  };

  const handleChangePhone = (val) => {
    if (otpSent || isVerified) {
      setOtpSent(false);
      setConfirmationResult(null);
      setLocalOtpCode('');
      setLocalVerified(false);
      setDigits(['', '', '', '', '', '']);
      setCountdown(0);
      setSuccessMsg('');
      onResetVerification?.();
    }
    onPhoneChange?.(val);
  };

  return (
    <div
      className={`bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl ${
        compact ? 'p-3.5 space-y-3' : 'p-4 space-y-3.5'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[#172B4D]">
            <ShieldCheck className="w-4 h-4 text-[#102A43]" strokeWidth={1.75} />
            <span>{title}</span>
          </div>
          {subtitle && <p className="text-[12px] text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {(isFirebaseTestMode() || isLocalDevFallback) && (
          <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md bg-[#38BDF8]/15 text-[#102A43] border border-[#38BDF8]/30">
            {isLocalDevFallback ? 'LOCALHOST SMS' : 'DEV TEST MODE'}
          </span>
        )}
      </div>

      {/* Phone Number Row */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Phone
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            strokeWidth={1.75}
          />
          <input
            type="tel"
            value={phone}
            readOnly={readOnlyPhone || isVerified}
            onChange={(e) => handleChangePhone(e.target.value)}
            placeholder="Mobile number"
            className="w-full h-10 bg-white border border-[#E2E8F0] rounded-xl pl-9 pr-3 text-[14px] text-[#172B4D] placeholder-slate-400 focus:outline-none focus:border-[#102A43] focus:ring-2 focus:ring-[#38BDF8]/25 disabled:opacity-60"
          />
        </div>
        {!isVerified && (
          <button
            type="button"
            onClick={handleSendOtp}
            disabled={sending || countdown > 0 || !phone?.trim()}
            className="h-10 px-4 rounded-xl bg-[#102A43] hover:bg-[#163656] text-white text-[13px] font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {sending
              ? 'Sending...'
              : countdown > 0
              ? `Resend in ${countdown}s`
              : otpSent
              ? 'Resend OTP'
              : sendButtonLabel}
          </button>
        )}
      </div>

      {/* 6-Digit Responsive OTP Input */}
      {otpSent && !isVerified && (
        <div className="space-y-3 pt-1">
          {isLocalDevFallback && localOtpCode && (
            <div className="bg-white border border-[#38BDF8]/40 px-3 py-2 rounded-lg text-[12px] font-mono text-slate-600 flex items-center justify-between gap-2">
              <span>Localhost SMS Code:</span>
              <span className="text-[#102A43] font-bold tracking-widest text-[14px]">{localOtpCode}</span>
            </div>
          )}
          <div className="grid grid-cols-6 gap-2 max-w-[320px]">
            {digits.map((digit, idx) => (
              <input
                key={idx}
                ref={(el) => {
                  inputRefs.current[idx] = el;
                }}
                type="text"
                inputMode="numeric"
                autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                maxLength={6}
                value={digit}
                onChange={(e) => handleDigitChange(idx, e.target.value)}
                onKeyDown={(e) => handleKeyDown(idx, e)}
                aria-label={`OTP digit ${idx + 1}`}
                className="w-full h-11 text-center text-[18px] font-mono font-semibold bg-white border border-[#E2E8F0] rounded-xl text-[#172B4D] focus:outline-none focus:border-[#102A43] focus:ring-2 focus:ring-[#38BDF8]/25"
              />
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => handleVerifyOtp()}
              disabled={verifying || digits.join('').length !== 6}
              className="h-9 px-4 rounded-xl bg-[#FF8A3D] hover:bg-[#f97316] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50 transition-colors"
            >
              {verifying ? 'Verifying...' : verifyButtonLabel}
            </button>

            <button
              type="button"
              onClick={handleSendOtp}
              disabled={sending || countdown > 0}
              className="text-[12px] text-slate-600 hover:text-[#102A43] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>{countdown > 0 ? `Resend available in ${countdown}s` : 'Resend OTP'}</span>
            </button>
          </div>
        </div>
      )}

      {isVerified && (
        <div className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 rounded-xl text-[12px]">
          <span className="flex items-center gap-2 font-medium">
            <Check className="w-4 h-4 text-emerald-600" strokeWidth={2} />
            <span>
              {isLocalDevFallback ? 'Mobile number verified (localhost SMS)' : 'Mobile number verified via Firebase OTP'}
            </span>
          </span>
          {!readOnlyPhone && (
            <button
              type="button"
              onClick={() => handleChangePhone(phone)}
              className="text-[11px] font-semibold underline hover:text-emerald-950 cursor-pointer"
            >
              Change
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-xl flex items-start gap-2 text-[12px]">
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-red-600" strokeWidth={1.75} />
          <span>{error}</span>
        </div>
      )}

      {successMsg && !isVerified && (
        <div className="bg-sky-50 border border-sky-200 text-[#102A43] px-3 py-2 rounded-xl flex items-start gap-2 text-[12px]">
          <Check className="w-4 h-4 flex-shrink-0 mt-0.5 text-[#38BDF8]" strokeWidth={1.75} />
          <span>{successMsg}</span>
        </div>
      )}

      <div id={recaptchaContainerId} />
    </div>
  );
}
