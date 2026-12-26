import React, { useState, useRef, useEffect } from 'react';
import {
  Compass,
  Car,
  Ticket,
  ShieldCheck,
  QrCode,
  LogOut,
  Lock,
  Train,
  Bus,
  Menu,
  X,
  User as UserIcon,
  ChevronDown,
  Languages,
  CreditCard,
  Bell,
  KeyRound,
  Settings,
  UserCircle2,
} from 'lucide-react';
import RaftarLogo from './RaftarLogo';
import { useI18n } from '../i18n/I18nContext';
import LanguageSelectorModal from './LanguageSelectorModal';

export default function Header({ activePath, navigate, currentUser, onLogout }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef(null);

  const { currentLanguage, selectorOpen, setSelectorOpen, t } = useI18n();

  const role = currentUser?.role;
  const isAdmin = role === 'admin' || role === 'operations_agent';
  const isDriver = role === 'driver';
  const isCustomer = role === 'customer';

  const roleLabel = isAdmin
    ? 'Admin & Ops'
    : isDriver
    ? 'Driver Partner'
    : 'Traveler';

  const homePath = isAdmin ? '/admin' : isDriver ? '/driver' : isCustomer ? '/travel' : '/login';

  useEffect(() => {
    const onOutside = (e) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target)) {
        setAccountMenuOpen(false);
      }
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, []);

  const handleNav = (path) => {
    setMobileMenuOpen(false);
    setAccountMenuOpen(false);
    navigate(path);
  };

  const navItems = currentUser
    ? isCustomer
      ? [
          { label: t('Trains'), path: '/rail', icon: Train, active: activePath === '/rail' },
          { label: t('Buses'), path: '/buses', icon: Bus, active: activePath === '/buses' },
          {
            label: t('Bike Taxi'),
            path: '/travel',
            icon: Compass,
            active: activePath === '/travel' || activePath === '/rides' || activePath === '/',
          },
          {
            label: t('My Bookings'),
            path: '/bookings',
            icon: Ticket,
            active: activePath.startsWith('/bookings'),
          },
        ]
      : isDriver
      ? [{ label: t('Ride requests'), path: '/driver', icon: Car, active: activePath === '/driver' }]
      : isAdmin
      ? [
          { label: t('Operations'), path: '/admin', icon: ShieldCheck, active: activePath === '/admin' },
          { label: t('Gate scanner'), path: '/scanner', icon: QrCode, active: activePath === '/scanner' },
        ]
      : []
    : [
        {
          label: 'User',
          path: '/login/user',
          active: activePath === '/login/user' || activePath === '/login' || activePath === '/',
        },
        { label: 'Driver', path: '/login/driver', active: activePath === '/login/driver' },
        { label: 'Admin', path: '/login/admin', active: activePath === '/login/admin' },
      ];

  const accountMenuItems = isCustomer
    ? [
        { label: t('My Profile'), path: '/profile', icon: UserCircle2 },
        { label: t('Personal Information'), path: '/profile/personal', icon: UserIcon },
        { label: t('My Bookings'), path: '/bookings', icon: Ticket },
        { label: t('Train Bookings'), path: '/bookings/rail', icon: Train },
        { label: t('Bus Bookings'), path: '/bookings/buses', icon: Bus },
        { label: t('Ride History'), path: '/bookings/rides', icon: Car },
        { label: t('Payment History'), path: '/profile/payments', icon: CreditCard },
        { label: t('Notifications'), path: '/profile/notifications', icon: Bell },
        { label: t('Change Password'), path: '/profile/password', icon: KeyRound },
        { label: t('Account Settings'), path: '/profile/settings', icon: Settings },
      ]
    : [
        { label: t('My Profile'), path: '/profile', icon: UserCircle2 },
        { label: t('Personal Information'), path: '/profile/personal', icon: UserIcon },
        { label: t('Payment History'), path: '/profile/payments', icon: CreditCard },
        { label: t('Notifications'), path: '/profile/notifications', icon: Bell },
        { label: t('Change Password'), path: '/profile/password', icon: KeyRound },
        { label: t('Account Settings'), path: '/profile/settings', icon: Settings },
      ];

  const displayName = currentUser?.first_name
    ? `${currentUser.first_name} ${currentUser.last_name || ''}`.trim()
    : currentUser?.username;

  const initials = (displayName || 'U').slice(0, 2).toUpperCase();

  return (
    <>
      <header className="bg-white border-b border-[#E2E8F0] sticky top-0 z-50 shadow-[0_1px_3px_rgba(16,42,67,0.06)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Left Brand Block */}
          <button
            type="button"
            onClick={() => handleNav(homePath)}
            className="flex items-center gap-3 text-left cursor-pointer group shrink-0"
          >
            <RaftarLogo size="md" variant="light" />
            <span className="hidden lg:inline-block border-l border-[#E2E8F0] pl-3 text-[12px] font-medium text-slate-500">
              {t('Your Journey, Your Way.')}
            </span>
          </button>

          {/* Right Navy Navigation Pill Bar (Desktop / Tablet) */}
          <div className="hidden md:flex items-center bg-[#102A43] text-white rounded-2xl px-2.5 py-1.5 gap-1 shadow-sm">
            <nav className="flex items-center gap-1" aria-label="Primary navigation">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => handleNav(item.path)}
                    className={`flex items-center gap-2 px-3 h-9 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
                      item.active
                        ? 'bg-white/15 text-white border border-[#38BDF8]/40'
                        : 'text-slate-200 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {Icon && (
                      <Icon
                        className={`w-4 h-4 ${item.active ? 'text-[#38BDF8]' : 'text-slate-300'}`}
                        strokeWidth={1.75}
                      />
                    )}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="h-5 w-px bg-white/15 mx-1" />

            {/* Google Translate-style Language Selector Button */}
            <button
              type="button"
              onClick={() => setSelectorOpen(true)}
              title={t('Select Language')}
              aria-label={t('Select Language')}
              className="flex items-center gap-1.5 px-2.5 h-8 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[12px] font-medium transition-colors cursor-pointer"
            >
              <Languages className="w-3.5 h-3.5 text-[#38BDF8]" strokeWidth={1.75} />
              <span data-no-translate>{currentLanguage.nativeName}</span>
            </button>

            {currentUser ? (
              <div className="relative" ref={accountMenuRef}>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((o) => !o)}
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  className="flex items-center gap-2 pl-1.5 pr-2.5 h-9 rounded-xl hover:bg-white/10 transition-colors cursor-pointer"
                >
                  {currentUser.profile_photo_url ? (
                    <img
                      src={currentUser.profile_photo_url}
                      alt={displayName}
                      className="w-7 h-7 rounded-full object-cover border border-[#38BDF8]/60"
                    />
                  ) : (
                    <span
                      data-no-translate
                      className="w-7 h-7 rounded-full bg-[#FF8A3D] text-[#102A43] text-[11px] font-bold flex items-center justify-center"
                    >
                      {initials}
                    </span>
                  )}
                  <div className="hidden lg:flex flex-col text-left leading-tight">
                    <span data-no-translate className="text-[12px] font-semibold text-white max-w-[110px] truncate">
                      {displayName}
                    </span>
                    <span className="text-[10px] text-[#38BDF8]">{roleLabel}</span>
                  </div>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-300 transition-transform ${accountMenuOpen ? 'rotate-180' : ''}`}
                    strokeWidth={1.75}
                  />
                </button>

                {accountMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2.5 w-64 bg-white border border-[#E2E8F0] rounded-2xl shadow-xl py-2 z-[70] text-[#172B4D] rt-enter"
                  >
                    <div className="px-4 py-2.5 border-b border-[#E2E8F0]">
                      <div data-no-translate className="text-[13px] font-semibold text-[#102A43] truncate">
                        {displayName}
                      </div>
                      <div data-no-translate className="text-[11px] text-slate-500 truncate">
                        {currentUser.email}
                      </div>
                    </div>

                    <div className="py-1 max-h-[65vh] overflow-y-auto">
                      {accountMenuItems.map((item) => {
                        const Icon = item.icon;
                        const active = activePath === item.path;
                        return (
                          <button
                            key={item.path}
                            type="button"
                            role="menuitem"
                            onClick={() => handleNav(item.path)}
                            className={`w-full px-4 py-2 text-[13px] flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#F0F9FF] text-[#102A43] font-semibold'
                                : 'text-[#172B4D] hover:bg-[#F8FAFC]'
                            }`}
                          >
                            <Icon className="w-4 h-4 text-[#102A43]" strokeWidth={1.75} />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="border-t border-[#E2E8F0] pt-1 mt-1">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          onLogout();
                        }}
                        className="w-full px-4 py-2 text-[13px] font-semibold text-red-600 hover:bg-red-50 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" strokeWidth={1.75} />
                        <span>{t('Logout')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 px-2 text-[12px] text-slate-300">
                <Lock className="w-3.5 h-3.5 text-[#38BDF8]" strokeWidth={1.75} />
                <span>Role-verified</span>
              </div>
            )}
          </div>

          {/* Mobile Controls: Language + Menu */}
          <div className="flex md:hidden items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectorOpen(true)}
              aria-label={t('Select Language')}
              className="h-10 px-2.5 flex items-center gap-1.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-[#102A43] text-[12px] font-semibold cursor-pointer"
            >
              <Languages className="w-4 h-4 text-[#102A43]" strokeWidth={1.75} />
              <span data-no-translate>{currentLanguage.code.toUpperCase()}</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="w-10 h-10 flex items-center justify-center rounded-xl bg-[#102A43] text-white hover:bg-[#163656] transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? (
                <X className="w-4 h-4" strokeWidth={1.75} />
              ) : (
                <Menu className="w-4 h-4" strokeWidth={1.75} />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#E2E8F0] bg-[#102A43] text-white px-4 py-3 space-y-3 max-h-[82vh] overflow-y-auto">
            {currentUser && (
              <div className="px-3 py-2.5 rounded-xl bg-[#0D2236] border border-white/10 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {currentUser.profile_photo_url ? (
                    <img
                      src={currentUser.profile_photo_url}
                      alt={displayName}
                      className="w-8 h-8 rounded-full object-cover border border-[#38BDF8]/50 shrink-0"
                    />
                  ) : (
                    <span
                      data-no-translate
                      className="w-8 h-8 rounded-full bg-[#FF8A3D] text-[#102A43] text-[12px] font-bold flex items-center justify-center shrink-0"
                    >
                      {initials}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div data-no-translate className="text-[13px] font-semibold text-white truncate">
                      {displayName}
                    </div>
                    <div className="text-[11px] text-[#38BDF8]">{roleLabel}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onLogout();
                  }}
                  className="flex items-center gap-1.5 px-3 h-8 rounded-lg bg-[#FF8A3D] text-[#102A43] text-[12px] font-semibold cursor-pointer shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>{t('Logout')}</span>
                </button>
              </div>
            )}

            <nav className="grid grid-cols-1 gap-1" aria-label="Mobile navigation">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => handleNav(item.path)}
                    className={`flex items-center gap-2.5 px-3 h-10 rounded-xl text-[14px] font-medium transition-colors cursor-pointer text-left ${
                      item.active
                        ? 'bg-white/15 text-white border border-[#38BDF8]/40'
                        : 'text-slate-200 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {Icon && (
                      <Icon
                        className={`w-4 h-4 ${item.active ? 'text-[#38BDF8]' : 'text-slate-300'}`}
                        strokeWidth={1.75}
                      />
                    )}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {currentUser && (
              <div className="pt-2 border-t border-white/10 space-y-1">
                <div className="px-3 text-[11px] font-semibold text-[#38BDF8]">{t('Account Settings')}</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {accountMenuItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => handleNav(item.path)}
                        className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#0D2236] hover:bg-white/10 text-[12px] text-slate-100 text-left cursor-pointer"
                      >
                        <Icon className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" strokeWidth={1.75} />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </header>

      <LanguageSelectorModal isOpen={selectorOpen} onClose={() => setSelectorOpen(false)} />
    </>
  );
}
