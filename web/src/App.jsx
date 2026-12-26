import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ShieldAlert, ArrowLeft, LogOut } from 'lucide-react';
import { App as CapacitorApp } from '@capacitor/app';
import Header from './components/Header';
import RaftarLogo from './components/RaftarLogo';
import SplashScreen from './components/SplashScreen';
import GlobalLoader from './components/GlobalLoader';
import LoginPage from './components/LoginPage';
import TravelBooking from './components/TravelBooking';
import BusBooking from './components/BusBooking';
import RailBooking from './components/RailBooking';
import SharedRideTracker from './components/SharedRideTracker';
import MyBookings from './components/MyBookings';
import MyProfilePage from './components/MyProfilePage';
import DriverPortal from './components/DriverPortal';
import StaffTicketScanner from './components/StaffTicketScanner';
import AdminDashboard from './components/AdminDashboard';
import { I18nProvider } from './i18n/I18nContext';
import {
  authApi,
  getAuthToken,
  getLastActivityTime,
  getStoredUser,
  clearAuthSession,
  isNativeApp,
  isSessionExpired,
  touchUserActivity,
  getTokenIssueTime,
} from './api';

function getHomePathForUser(user) {
  if (!user) return '/login';
  if (user.role === 'admin' || user.role === 'operations_agent') return '/admin';
  if (user.role === 'driver') return '/driver';
  return '/travel';
}

function getPortalFromPath(path) {
  if (path === '/login/admin' || path === '/admin' || path === '/scanner') return 'admin';
  if (path === '/login/driver' || path === '/driver') return 'driver';
  return 'customer';
}

function ProtectedRoute({ currentUser, allowedRoles, requiredLabel, navigate, onLogout, children }) {
  if (!currentUser) {
    return null;
  }

  if (!allowedRoles.includes(currentUser.role)) {
    const homePath = getHomePathForUser(currentUser);
    return (
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-16">
        <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm p-8 text-center space-y-5 rt-enter">
          <div className="w-12 h-12 rounded-xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" strokeWidth={1.75} />
          </div>
          <div className="space-y-1.5">
            <span className="text-[12px] font-mono text-red-600">403 · Protected route</span>
            <h2 className="text-[22px] font-semibold text-[#172B4D]">Access restricted</h2>
            <p className="text-[13px] text-slate-600 leading-relaxed">
              This route requires {requiredLabel} access. You are signed in as{' '}
              <span className="font-medium text-[#172B4D]">{currentUser.role.replace('_', ' ')}</span> ({currentUser.email}).
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate(homePath)}
              className="flex-1 h-10 bg-[#102A43] hover:bg-[#163656] text-white font-semibold px-4 rounded-xl text-[13px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
              <span>Return to dashboard</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="flex-1 h-10 bg-slate-100 hover:bg-slate-200 border border-[#E2E8F0] text-[#172B4D] font-semibold px-4 rounded-xl text-[13px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.75} />
              <span>Switch account</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return children;
}

export default function App() {
  const [path, setPath] = useState(() => window.location.pathname || '/');
  const [currentUser, setCurrentUser] = useState(() => getStoredUser());
  const [checkingAuth, setCheckingAuth] = useState(() => Boolean(getAuthToken()));
  const [sessionNotice, setSessionNotice] = useState('');
  const [isNavigating, setIsNavigating] = useState(false);
  const navTimerRef = useRef(null);

  const navigate = useCallback((nextPath) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
      setIsNavigating(true);
      if (navTimerRef.current) clearTimeout(navTimerRef.current);
      navTimerRef.current = setTimeout(() => {
        setIsNavigating(false);
        navTimerRef.current = null;
      }, 280);
    }
    setPath(nextPath);
  }, []);

  const enforceSessionTimeout = useCallback(
    (showNotice = true, forceExpire = false) => {
      if (forceExpire || isSessionExpired()) {
        const portal = getPortalFromPath(window.location.pathname);
        clearAuthSession();
        setCurrentUser(null);
        if (showNotice) {
          setSessionNotice('Signed out after 5 minutes of inactivity. Please sign in again to continue.');
        }
        if (!window.location.pathname.startsWith('/login') && !window.location.pathname.startsWith('/track/')) {
          navigate(portal === 'admin' ? '/login/admin' : portal === 'driver' ? '/login/driver' : '/login');
        }
        return true;
      }
      return false;
    },
    [navigate]
  );

  useEffect(() => {
    const onPopState = () => setPath(window.location.pathname || '/');
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const lastActivityTouchRef = useRef(0);

  // Sliding 5-minute INACTIVITY session: stay logged in while active; auto-logout after 5 min idle
  useEffect(() => {
    const recordActivity = () => {
      const now = Date.now();
      if (now - lastActivityTouchRef.current >= 5000) {
        lastActivityTouchRef.current = now;
        touchUserActivity();
      }
    };
    const onFocusOrVisible = () => {
      if (document.visibilityState !== 'hidden') {
        if (!enforceSessionTimeout(true)) {
          recordActivity();
          const token = getAuthToken();
          const issuedAt = getTokenIssueTime();
          if (token && issuedAt && Date.now() - issuedAt >= 120000) {
            authApi.getCurrentUser({ skipActivityTouch: true }).catch(() => {});
          }
        }
      }
    };
    const onServerExpired = () => enforceSessionTimeout(true, true);

    const activityEvents = ['pointerdown', 'keydown', 'mousemove', 'touchstart', 'scroll', 'click'];
    activityEvents.forEach((evt) => window.addEventListener(evt, recordActivity, { passive: true }));
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    window.addEventListener('raftaar:session-expired', onServerExpired);

    const timer = setInterval(() => {
      if (enforceSessionTimeout(true)) return;
      const token = getAuthToken();
      const issuedAt = getTokenIssueTime();
      const lastActivity = getLastActivityTime();
      const recentlyActive = lastActivity > 0 && Date.now() - lastActivity < 150000;
      if (
        token &&
        issuedAt &&
        recentlyActive &&
        document.visibilityState !== 'hidden' &&
        Date.now() - issuedAt >= 120000
      ) {
        // Keep backend sliding token alive ONLY while the user is actively interacting
        authApi.getCurrentUser({ skipActivityTouch: true }).catch(() => {});
      }
    }, 5000);

    return () => {
      activityEvents.forEach((evt) => window.removeEventListener(evt, recordActivity));
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.removeEventListener('raftaar:session-expired', onServerExpired);
      clearInterval(timer);
    };
  }, [enforceSessionTimeout]);

  // Support Android hardware back button inside Capacitor APK
  useEffect(() => {
    if (!isNativeApp()) return undefined;
    let listenerHandle;
    CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) {
        window.history.back();
      } else {
        CapacitorApp.minimizeApp();
      }
    }).then((handle) => {
      listenerHandle = handle;
    });
    return () => {
      listenerHandle?.remove();
    };
  }, []);

  // Verify token on initial load; if missing or past 12h, show Login panel first
  useEffect(() => {
    if (enforceSessionTimeout(false)) {
      setCheckingAuth(false);
      return;
    }
    const token = getAuthToken();
    if (!token) {
      setCurrentUser(null);
      setCheckingAuth(false);
      if (!window.location.pathname.startsWith('/login') && !window.location.pathname.startsWith('/track/')) {
        navigate('/login');
      }
      return;
    }

    authApi
      .getCurrentUser()
      .then((res) => {
        setCurrentUser(res.user);
        setSessionNotice('');
        if (path === '/' || path.startsWith('/login')) {
          navigate(getHomePathForUser(res.user));
        }
      })
      .catch(() => {
        clearAuthSession();
        setCurrentUser(null);
        setSessionNotice('Your 12-hour login session expired. Please sign in to continue.');
        if (!window.location.pathname.startsWith('/track/')) {
          navigate('/login');
        }
      })
      .finally(() => setCheckingAuth(false));
  }, []);

  const handleLoginSuccess = (user) => {
    setSessionNotice('');
    setCurrentUser(user);
    navigate(getHomePathForUser(user));
  };

  const handleLogout = () => {
    const prevRole = currentUser?.role;
    if (getAuthToken()) {
      authApi.logout().catch(() => {});
    }
    clearAuthSession();
    setCurrentUser(null);
    if (prevRole === 'admin' || prevRole === 'operations_agent') {
      navigate('/login/admin');
    } else if (prevRole === 'driver') {
      navigate('/login/driver');
    } else {
      navigate('/login/user');
    }
  };

  const renderContent = () => {
    if (checkingAuth) {
      return (
        <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-[#102A43]">
          <div className="relative w-14 h-14 flex items-center justify-center">
            <div className="absolute inset-0 rounded-full border-[3px] border-[#E2E8F0] border-t-[#102A43] border-r-[#FF8A3D] rt-logo-orbit" />
            <div className="rt-logo-gentle-spin flex items-center justify-center">
              <RaftarLogo size="sm" variant="light" showWordmark={false} />
            </div>
          </div>
          <span className="text-[13px] font-semibold">Verifying secure session...</span>
        </div>
      );
    }

    if (path.startsWith('/track/')) {
      const shareToken = path.replace('/track/', '').split('/')[0];
      return <SharedRideTracker shareToken={shareToken} />;
    }

    // Unauthenticated -> Show dedicated Login Page (protected routes redirect cleanly)
    if (!currentUser || path === '/login' || path.startsWith('/login/')) {
      return (
        <div>
          {sessionNotice && (
            <div className="max-w-lg mx-auto mt-6 px-4">
              <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-3 text-[13px] font-medium text-center">
                {sessionNotice}
              </div>
            </div>
          )}
          <LoginPage
            initialPortal={getPortalFromPath(path)}
            onLoginSuccess={handleLoginSuccess}
            onSwitchPortalPath={(portalKey) => {
              const p = portalKey === 'customer' ? '/login/user' : `/login/${portalKey}`;
              navigate(p);
            }}
          />
        </div>
      );
    }

    // Authenticated Route Matching with Role Guards
    if (path === '/admin') {
      return (
        <ProtectedRoute
          currentUser={currentUser}
          allowedRoles={['admin', 'operations_agent']}
          requiredLabel="Admin / Operations"
          navigate={navigate}
          onLogout={handleLogout}
        >
          <AdminDashboard
            currentUser={currentUser}
            onLogout={handleLogout}
            navigate={navigate}
            onUserUpdate={(u) => setCurrentUser(u)}
          />
        </ProtectedRoute>
      );
    }

    if (path === '/scanner') {
      return (
        <ProtectedRoute
          currentUser={currentUser}
          allowedRoles={['admin', 'operations_agent']}
          requiredLabel="Admin / Operations Staff"
          navigate={navigate}
          onLogout={handleLogout}
        >
          <StaffTicketScanner currentUser={currentUser} />
        </ProtectedRoute>
      );
    }

    if (path === '/driver') {
      return (
        <ProtectedRoute
          currentUser={currentUser}
          allowedRoles={['driver']}
          requiredLabel="Driver Partner"
          navigate={navigate}
          onLogout={handleLogout}
        >
          <DriverPortal currentUser={currentUser} />
        </ProtectedRoute>
      );
    }

    if (path === '/rides') {
      return (
        <ProtectedRoute
          currentUser={currentUser}
          allowedRoles={['customer']}
          requiredLabel="User (Customer)"
          navigate={navigate}
          onLogout={handleLogout}
        >
          <TravelBooking
            currentUser={currentUser}
            initialMode="inside_city"
            onBookingConfirmed={() => { }}
            onViewBookings={() => navigate('/bookings')}
          />
        </ProtectedRoute>
      );
    }

    if (path === '/buses') {
      return (
        <ProtectedRoute
          currentUser={currentUser}
          allowedRoles={['customer']}
          requiredLabel="User (Customer)"
          navigate={navigate}
          onLogout={handleLogout}
        >
          <BusBooking currentUser={currentUser} onViewBookings={() => navigate('/bookings')} />
        </ProtectedRoute>
      );
    }

    if (path === '/rail') {
      return (
        <ProtectedRoute
          currentUser={currentUser}
          allowedRoles={['customer']}
          requiredLabel="User (Customer)"
          navigate={navigate}
          onLogout={handleLogout}
        >
          <RailBooking
            currentUser={currentUser}
            onUserUpdate={(updatedUser) => setCurrentUser(updatedUser)}
            onViewBookings={() => navigate('/bookings')}
          />
        </ProtectedRoute>
      );
    }

    if (path === '/bookings' || path.startsWith('/bookings/')) {
      const subTab =
        path === '/bookings/rail' ? 'rail' : path === '/bookings/buses' ? 'buses' : 'rides';
      return (
        <ProtectedRoute
          currentUser={currentUser}
          allowedRoles={['customer']}
          requiredLabel="User (Customer)"
          navigate={navigate}
          onLogout={handleLogout}
        >
          <MyBookings currentUser={currentUser} initialTab={subTab} />
        </ProtectedRoute>
      );
    }

    if (path === '/profile' || path.startsWith('/profile/')) {
      const subSection =
        path === '/profile/personal'
          ? 'personal'
          : path === '/profile/payments'
          ? 'payments'
          : path === '/profile/notifications'
          ? 'notifications'
          : path === '/profile/password'
          ? 'password'
          : path === '/profile/settings'
          ? 'settings'
          : 'overview';
      return (
        <ProtectedRoute
          currentUser={currentUser}
          allowedRoles={['customer', 'driver', 'admin', 'operations_agent']}
          requiredLabel="Authenticated User"
          navigate={navigate}
          onLogout={handleLogout}
        >
          <MyProfilePage
            currentUser={currentUser}
            initialSection={subSection}
            navigate={navigate}
            onUserUpdate={(updated) => setCurrentUser(updated)}
            onLogout={handleLogout}
          />
        </ProtectedRoute>
      );
    }

    if (path === '/travel' || path === '/') {
      // Redirect non-customers on '/' to their home portal
      if (currentUser.role !== 'customer') {
        const target = getHomePathForUser(currentUser);
        if (target !== path) {
          setTimeout(() => navigate(target), 0);
        }
        return null;
      }
      return (
        <TravelBooking
          currentUser={currentUser}
          onBookingConfirmed={() => { }}
          onViewBookings={() => navigate('/bookings')}
        />
      );
    }

    // Unknown route fallback -> user's home dashboard
    return (
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <h2 className="text-[22px] font-semibold text-[#172B4D]">Page not found</h2>
        <button
          type="button"
          onClick={() => navigate(getHomePathForUser(currentUser))}
          className="h-10 bg-[#102A43] hover:bg-[#163656] text-white font-semibold px-5 rounded-xl text-[13px] cursor-pointer transition-colors"
        >
          Return to dashboard
        </button>
      </div>
    );
  };

  const isAdminConsoleView =
    currentUser &&
    (currentUser.role === 'admin' || currentUser.role === 'operations_agent') &&
    path === '/admin';

  if (isAdminConsoleView) {
    return (
      <I18nProvider currentUser={currentUser} onUserUpdate={(u) => setCurrentUser(u)}>
        <SplashScreen ready={!checkingAuth} />
        <GlobalLoader isNavigating={isNavigating} />
        <div key={path} className="rt-enter">
          {renderContent()}
        </div>
      </I18nProvider>
    );
  }

  return (
    <I18nProvider currentUser={currentUser} onUserUpdate={(u) => setCurrentUser(u)}>
      <SplashScreen ready={!checkingAuth} />
      <GlobalLoader isNavigating={isNavigating} />
      <div className="min-h-screen bg-[#F8FAFC] text-[#172B4D] flex flex-col justify-between overflow-x-clip">
        <div>
          <Header
            activePath={path}
            navigate={navigate}
            currentUser={currentUser}
            onLogout={handleLogout}
          />

          <main key={path} className="rt-enter">{renderContent()}</main>
        </div>

        <footer className="bg-[#102A43] border-t border-white/10 py-6 text-slate-300 text-[12px]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <RaftarLogo size="sm" variant="dark" />
              <span className="text-slate-400">·</span>
              <span>Intercity tickets and local rides</span>
            </div>

            <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] text-slate-300">
              <span>Trains &amp; PNR</span>
              <span>Bus Network</span>
              <span>City Rides</span>
            </div>
          </div>
        </footer>
      </div>
    </I18nProvider>
  );
}
