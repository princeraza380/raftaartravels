import React, { useEffect, useState } from 'react';
import RaftarLogo from './RaftarLogo';
import { useI18n } from '../i18n/I18nContext';

const FIRST_VISIT_KEY = 'raftaar_splash_seen_v1';
const SESSION_SPLASH_KEY = 'raftaar_session_splash_v1';

/**
 * Animated Raftaar Travel Splash Screen.
 * - First-ever visit: full polished intro (~1350ms + fade out)
 * - Subsequent visits (new browser tab/app launch): short startup transition (~550ms + fade out)
 * - In-app navigation / already shown in this session: never re-shown
 */
export default function SplashScreen({ ready = true, onFinish }) {
  const { t } = useI18n();
  const [config] = useState(() => {
    try {
      const seenSession = sessionStorage.getItem(SESSION_SPLASH_KEY) === '1';
      if (seenSession) {
        return { shouldShow: false, minDuration: 0, isFirstVisit: false };
      }
      const seenEver = localStorage.getItem(FIRST_VISIT_KEY) === '1';
      return {
        shouldShow: true,
        minDuration: seenEver ? 550 : 1350,
        isFirstVisit: !seenEver,
      };
    } catch {
      return { shouldShow: true, minDuration: 700, isFirstVisit: true };
    }
  });

  const [minElapsed, setMinElapsed] = useState(!config.shouldShow);
  const [leaving, setLeaving] = useState(false);
  const [hidden, setHidden] = useState(!config.shouldShow);

  useEffect(() => {
    if (!config.shouldShow) {
      onFinish?.();
      return undefined;
    }
    const timer = setTimeout(() => {
      setMinElapsed(true);
    }, config.minDuration);
    return () => clearTimeout(timer);
  }, [config.shouldShow, config.minDuration, onFinish]);

  useEffect(() => {
    if (!config.shouldShow || !minElapsed || !ready || leaving) return undefined;

    try {
      localStorage.setItem(FIRST_VISIT_KEY, '1');
      sessionStorage.setItem(SESSION_SPLASH_KEY, '1');
    } catch {
      // ignore storage errors
    }

    const leaveFrame = requestAnimationFrame(() => setLeaving(true));
    const hideTimer = setTimeout(() => {
      setHidden(true);
      onFinish?.();
    }, 340);

    return () => {
      cancelAnimationFrame(leaveFrame);
      clearTimeout(hideTimer);
    };
  }, [config.shouldShow, minElapsed, ready, leaving, onFinish]);

  if (hidden) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Raftaar Travel"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#102A43] text-white select-none transition-opacity duration-300 ${
        leaving ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle geometric accent rings */}
      <div className="relative flex items-center justify-center mb-7">
        <div
          className="absolute w-32 h-32 rounded-full border-2 border-[#38BDF8]/20"
          aria-hidden="true"
        />
        <div
          className="absolute w-32 h-32 rounded-full border-2 border-transparent border-t-[#38BDF8] border-r-[#FF8A3D] rt-logo-orbit"
          aria-hidden="true"
        />
        <div
          className={`w-24 h-24 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-sm flex items-center justify-center shadow-2xl ${
            config.isFirstVisit ? 'rt-splash-logo-spin' : 'rt-splash-logo-quick'
          }`}
        >
          <RaftarLogo size="lg" variant="dark" showWordmark={false} />
        </div>
      </div>

      {/* Brand Wordmark */}
      <div className="flex flex-col items-center gap-2 rt-splash-text">
        <div className="flex items-baseline gap-1.5" data-no-translate="true">
          <span
            className="text-[32px] font-extrabold tracking-tight text-white leading-none"
            style={{ transform: 'skewX(-8deg)', display: 'inline-block' }}
          >
            raftar
          </span>
          <span className="text-[11px] font-bold tracking-[6px] text-[#FF8A3D] uppercase">
            TRAVEL
          </span>
        </div>

        <p className="text-[14px] font-medium text-[#CBD5E1] tracking-wide text-center px-6">
          {t('Your Journey, Your Way.')}
        </p>

        {/* Minimal progress bar */}
        <div className="w-40 h-1 rounded-full bg-white/10 overflow-hidden mt-5">
          <div
            className="h-full rounded-full rt-splash-bar"
            style={{
              background: 'linear-gradient(90deg, #38BDF8 0%, #FF8A3D 100%)',
            }}
          />
        </div>
      </div>
    </div>
  );
}
