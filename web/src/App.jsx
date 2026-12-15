import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ShieldAlert, ArrowLeft, LogOut } from 'lucide-react';
import { App as CapacitorApp } from '@capacitor/app';
import Header from './components/Header';
import RaftarLogo from './components/RaftarLogo';
import LoginPage from './components/LoginPage';
import TravelBooking from './components/TravelBooking';
import BusBooking from './components/BusBooking';
import RailBooking from './components/RailBooking';
import SharedRideTracker from './components/SharedRideTracker';
import MyBookings from './components/MyBookings';
import DriverPortal from './components/DriverPortal';
import StaffTicketScanner from './components/StaffTicketScanner';
import AdminDashboard from './components/AdminDashboard';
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
      <div className="max-w-lg mx-auto px-6 py-16">
        <div className="bg-white rounded-2xl border border-[#111827]/[0.1] p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-[#dc2626]/10 text-[#dc2626] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" strokeWidth={1.5} />
          </div>
          <div className="space-y-1.5">
            <span className="text-[12px] font-mono text-[#dc2626]">403 · Protected route</span>
            <h2 className="text-[22px] font-medium text-[#111827]">Access restricted</h2>
            <p className="text-[13px] text-[#4b5565] leading-relaxed">
              This route requires {requiredLabel} access. You are signed in as{' '}
              <span className="font-medium text-[#111827]">{currentUser.role.replace('_', ' ')}</span> ({currentUser.email}).
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate(homePath)}
              className="flex-1 h-10 bg-[#111827] hover:bg-[#1f2937] text-white font-medium px-4 rounded-lg text-[13px] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
              <span>Return to dashboard</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="flex-1 h-10 bg-[#eceff4] hover:bg-[#e2e8f0] text-[#111827] font-medium px-4 rounded-lg text-[13px] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.5} />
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

  const navigate = useCallback((nextPath) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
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
        <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-slate-500">
          <div className="w-8 h-8 border-4 border-teal-500 border-t-transparent rounded-full animate-spin"></div>
          <span className="text-xs font-semibold">Verifying secure session...</span>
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
          <AdminDashboard currentUser={currentUser} />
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

    if (path === '/bookings') {
      return (
        <ProtectedRoute
          currentUser={currentUser}
          allowedRoles={['customer']}
          requiredLabel="User (Customer)"
          navigate={navigate}
          onLogout={handleLogout}
        >
          <MyBookings currentUser={currentUser} />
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
      <div className="max-w-lg mx-auto px-6 py-16 text-center space-y-4">
        <h2 className="text-[22px] font-medium text-[#111827]">Page not found</h2>
        <button
          type="button"
          onClick={() => navigate(getHomePathForUser(currentUser))}
          className="h-10 bg-[#0f766e] hover:bg-[#115e59] text-white font-medium px-5 rounded-lg text-[13px] cursor-pointer"
        >
          Return to dashboard
        </button>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#f5f7fa] text-[#111827] flex flex-col justify-between">
      <div>
        <Header
          activePath={path}
          navigate={navigate}
          currentUser={currentUser}
          onLogout={handleLogout}
        />

        <main>{renderContent()}</main>
      </div>

      <footer className="bg-[#0b0d14] border-t border-white/[0.08] py-6 text-[#7a8296] text-[12px]">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <RaftarLogo size="sm" />
            <span>·</span>
            <span>Intercity tickets and local rides</span>
          </div>

          <div className="flex flex-wrap items-center gap-4 font-mono text-[11px]">
            <span>Django + DRF</span>
            <span>React 19</span>
            <span>Role-protected API</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
