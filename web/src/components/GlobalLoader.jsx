import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import RaftarLogo from './RaftarLogo';
import { useI18n } from '../i18n/I18nContext';

/**
 * Reusable global loading overlay + non-blocking pill loader + API error toast.
 * Connected directly to real API requests emitted from `src/api.js` and navigation events.
 */
export default function GlobalLoader({ isNavigating = false }) {
  const { t } = useI18n();
  const [blockingCount, setBlockingCount] = useState(0);
  const [bgCount, setBgCount] = useState(0);
  const [label, setLabel] = useState('Loading...');
  const [showOverlay, setShowOverlay] = useState(false);
  const [errorToast, setErrorToast] = useState(null);
  const showTimerRef = useRef(null);
  const toastTimerRef = useRef(null);

  useEffect(() => {
    const onLoading = (evt) => {
      const detail = evt?.detail || {};
      const nextBlocking = detail.blockingCount || 0;
      setBlockingCount(nextBlocking);
      setBgCount(detail.backgroundCount || 0);
      if (detail.label) {
        setLabel(detail.label);
      }
      // Debounce centered overlay by 180ms so instant cached requests never flicker
      if (nextBlocking > 0) {
        if (!showTimerRef.current) {
          showTimerRef.current = setTimeout(() => {
            setShowOverlay(true);
            showTimerRef.current = null;
          }, 180);
        }
      } else {
        if (showTimerRef.current) {
          clearTimeout(showTimerRef.current);
          showTimerRef.current = null;
        }
        setShowOverlay(false);
      }
    };

    const onApiError = (evt) => {
      const message = evt?.detail?.message;
      if (!message) return;
      setErrorToast({ id: Date.now(), message });
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        setErrorToast(null);
      }, 5500);
    };

    window.addEventListener('raftaar:loading', onLoading);
    window.addEventListener('raftaar:api-error', onApiError);
    return () => {
      window.removeEventListener('raftaar:loading', onLoading);
      window.removeEventListener('raftaar:api-error', onApiError);
      if (showTimerRef.current) {
        clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showTopBar = blockingCount > 0 || bgCount > 0 || isNavigating;

  return (
    <>
      {/* Subtle top progress bar for all active API requests & route changes */}
      {showTopBar && (
        <div
          className="fixed top-0 left-0 right-0 h-[3px] z-[95] overflow-hidden bg-[#102A43]/10 pointer-events-none"
          aria-hidden="true"
        >
          <div
            className="h-full w-1/3 rt-topbar-indeterminate"
            style={{
              background: 'linear-gradient(90deg, #38BDF8 0%, #FF8A3D 100%)',
            }}
          />
        </div>
      )}

      {/* Non-blocking compact pill for fast background autocomplete / search calls */}
      {!showOverlay && bgCount > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[90] pointer-events-none rt-enter"
        >
          <div className="flex items-center gap-2.5 bg-white/95 backdrop-blur-md border border-[#E2E8F0] shadow-lg rounded-full px-4 py-2">
            <div className="relative w-6 h-6 flex items-center justify-center">
              <div className="absolute inset-0 rounded-full border-2 border-[#38BDF8]/25 border-t-[#FF8A3D] rt-logo-orbit" />
              <RaftarLogo size="sm" variant="light" showWordmark={false} className="scale-[0.72]" />
            </div>
            <span className="text-[12px] font-semibold text-[#102A43] whitespace-nowrap">
              {t(label || 'Loading...')}
            </span>
          </div>
        </div>
      )}

      {/* Centered Raftaar Travel rotating logo overlay for primary API operations */}
      {showOverlay && (
        <div
          role="status"
          aria-live="polite"
          aria-label={t(label || 'Loading...')}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-[#F8FAFC]/65 backdrop-blur-[2px] pointer-events-none rt-fade-in"
        >
          <div className="flex flex-col items-center gap-3.5 bg-white/95 border border-[#E2E8F0] shadow-xl rounded-2xl px-8 py-6 min-w-[190px]">
            <div className="relative w-16 h-16 flex items-center justify-center">
              <div
                className="absolute inset-0 rounded-full border-[3px] border-[#E2E8F0]"
                aria-hidden="true"
              />
              <div
                className="absolute inset-0 rounded-full border-[3px] border-transparent border-t-[#102A43] border-r-[#FF8A3D] border-b-[#38BDF8] rt-logo-orbit"
                aria-hidden="true"
              />
              <div className="rt-logo-gentle-spin flex items-center justify-center">
                <RaftarLogo size="md" variant="light" showWordmark={false} />
              </div>
            </div>
            <p className="text-[13px] font-semibold text-[#102A43] text-center">
              {t(label || 'Loading...')}
            </p>
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="w-1.5 h-1.5 rounded-full bg-[#102A43] rt-dot-pulse" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#38BDF8] rt-dot-pulse [animation-delay:150ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#FF8A3D] rt-dot-pulse [animation-delay:300ms]" />
            </div>
          </div>
        </div>
      )}

      {/* Global non-blocking API error toast */}
      {errorToast && (
        <div
          role="alert"
          className="fixed bottom-5 right-5 z-[96] max-w-sm w-[calc(100%-2.5rem)] rt-enter"
        >
          <div className="bg-white border border-red-200 shadow-xl rounded-xl p-3.5 flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-red-50 text-red-600 flex items-center justify-center flex-shrink-0">
              <AlertCircle className="w-4 h-4" strokeWidth={2} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[12px] font-bold text-[#102A43]">{t('Request failed')}</p>
              <p className="text-[12px] text-slate-600 leading-snug break-words mt-0.5">
                {t(errorToast.message)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setErrorToast(null)}
              aria-label={t('Dismiss')}
              className="text-slate-400 hover:text-[#102A43] p-1 rounded-lg hover:bg-slate-100 cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
