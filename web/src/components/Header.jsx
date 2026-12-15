import React from 'react';
import { Compass, Car, Ticket, ShieldCheck, QrCode, LogOut, Lock, Train, Bus } from 'lucide-react';
import RaftarLogo from './RaftarLogo';

export default function Header({ activePath, navigate, currentUser, onLogout }) {
  const role = currentUser?.role;
  const isAdmin = role === 'admin' || role === 'operations_agent';
  const isDriver = role === 'driver';
  const isCustomer = role === 'customer';

  const roleLabel = isAdmin
    ? 'Admin & Operations'
    : isDriver
    ? 'Driver Partner'
    : 'Traveler';

  const homePath = isAdmin ? '/admin' : isDriver ? '/driver' : isCustomer ? '/travel' : '/login';

  return (
    <header className="bg-[#0b0d14] text-[#eef0f5] border-b border-white/[0.08] sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
        {/* Raftar Travel Brand Mark + Wordmark */}
        <button
          type="button"
          onClick={() => navigate(homePath)}
          className="flex items-center text-left cursor-pointer group"
        >
          <RaftarLogo size="md" />
        </button>

        {/* Role-scoped Navigation */}
        {currentUser ? (
          <nav className="flex items-center gap-1">
            {isCustomer && (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/travel')}
                  className={`flex items-center gap-2 px-3 h-9 rounded-lg text-[14px] font-medium transition-colors cursor-pointer ${
                    activePath === '/travel' || activePath === '/rides' || activePath === '/'
                      ? 'bg-[#1a1e28] text-[#eef0f5] border border-white/[0.08]'
                      : 'text-[#a3a9b8] hover:text-[#eef0f5] hover:bg-white/[0.04]'
                  }`}
                >
                  <Compass className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />
                  <span>Rides</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/buses')}
                  className={`flex items-center gap-2 px-3 h-9 rounded-lg text-[14px] font-medium transition-colors cursor-pointer ${
                    activePath === '/buses'
                      ? 'bg-[#1a1e28] text-[#eef0f5] border border-white/[0.08]'
                      : 'text-[#a3a9b8] hover:text-[#eef0f5] hover:bg-white/[0.04]'
                  }`}
                >
                  <Bus className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />
                  <span>Buses</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/rail')}
                  className={`flex items-center gap-2 px-3 h-9 rounded-lg text-[14px] font-medium transition-colors cursor-pointer ${
                    activePath === '/rail'
                      ? 'bg-[#1a1e28] text-[#eef0f5] border border-white/[0.08]'
                      : 'text-[#a3a9b8] hover:text-[#eef0f5] hover:bg-white/[0.04]'
                  }`}
                >
                  <Train className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />
                  <span>Trains &amp; PNR</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/bookings')}
                  className={`flex items-center gap-2 px-3 h-9 rounded-lg text-[14px] font-medium transition-colors cursor-pointer ${
                    activePath === '/bookings'
                      ? 'bg-[#1a1e28] text-[#eef0f5] border border-white/[0.08]'
                      : 'text-[#a3a9b8] hover:text-[#eef0f5] hover:bg-white/[0.04]'
                  }`}
                >
                  <Ticket className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />
                  <span>Bookings</span>
                </button>
              </>
            )}

            {isDriver && (
              <button
                type="button"
                onClick={() => navigate('/driver')}
                className={`flex items-center gap-2 px-3 h-9 rounded-lg text-[14px] font-medium transition-colors cursor-pointer ${
                  activePath === '/driver'
                    ? 'bg-[#1a1e28] text-[#eef0f5] border border-white/[0.08]'
                    : 'text-[#a3a9b8] hover:text-[#eef0f5] hover:bg-white/[0.04]'
                }`}
              >
                <Car className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />
                <span>Ride requests</span>
              </button>
            )}

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/admin')}
                  className={`flex items-center gap-2 px-3 h-9 rounded-lg text-[14px] font-medium transition-colors cursor-pointer ${
                    activePath === '/admin'
                      ? 'bg-[#1a1e28] text-[#eef0f5] border border-white/[0.08]'
                      : 'text-[#a3a9b8] hover:text-[#eef0f5] hover:bg-white/[0.04]'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />
                  <span>Operations</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/scanner')}
                  className={`flex items-center gap-2 px-3 h-9 rounded-lg text-[14px] font-medium transition-colors cursor-pointer ${
                    activePath === '/scanner'
                      ? 'bg-[#1a1e28] text-[#eef0f5] border border-white/[0.08]'
                      : 'text-[#a3a9b8] hover:text-[#eef0f5] hover:bg-white/[0.04]'
                  }`}
                >
                  <QrCode className="w-4 h-4 text-[#7a8296]" strokeWidth={1.5} />
                  <span>Gate scanner</span>
                </button>
              </>
            )}
          </nav>
        ) : (
          <nav className="flex items-center gap-1 text-[13px] font-medium">
            <button
              type="button"
              onClick={() => navigate('/login/user')}
              className={`px-3 h-9 rounded-lg transition-colors cursor-pointer ${
                activePath === '/login/user' || activePath === '/login' || activePath === '/'
                  ? 'bg-[#1a1e28] text-[#eef0f5] border border-white/[0.08]'
                  : 'text-[#a3a9b8] hover:text-[#eef0f5]'
              }`}
            >
              User
            </button>
            <button
              type="button"
              onClick={() => navigate('/login/driver')}
              className={`px-3 h-9 rounded-lg transition-colors cursor-pointer ${
                activePath === '/login/driver'
                  ? 'bg-[#1a1e28] text-[#eef0f5] border border-white/[0.08]'
                  : 'text-[#a3a9b8] hover:text-[#eef0f5]'
              }`}
            >
              Driver
            </button>
            <button
              type="button"
              onClick={() => navigate('/login/admin')}
              className={`px-3 h-9 rounded-lg transition-colors cursor-pointer ${
                activePath === '/login/admin'
                  ? 'bg-[#1a1e28] text-[#eef0f5] border border-white/[0.08]'
                  : 'text-[#a3a9b8] hover:text-[#eef0f5]'
              }`}
            >
              Admin
            </button>
          </nav>
        )}

        {/* Account & Sign Out */}
        {currentUser ? (
          <div className="flex items-center gap-3">
            <div className="hidden sm:flex flex-col text-right leading-tight">
              <span className="text-[13px] font-medium text-[#eef0f5]">
                {currentUser.first_name
                  ? `${currentUser.first_name} ${currentUser.last_name || ''}`.trim()
                  : currentUser.username}
              </span>
              <span className="text-[12px] text-[#7a8296]">{roleLabel}</span>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="flex items-center gap-2 px-3 h-9 rounded-lg bg-[#1a1e28] hover:bg-[#242936] border border-white/[0.08] text-[#eef0f5] text-[13px] font-medium transition-colors cursor-pointer active:scale-[0.98]"
            >
              <LogOut className="w-4 h-4 text-[#a3a9b8]" strokeWidth={1.5} />
              <span className="hidden md:inline">Sign out</span>
            </button>
          </div>
        ) : (
          <div className="hidden sm:flex items-center gap-2 text-[12px] text-[#7a8296]">
            <Lock className="w-4 h-4" strokeWidth={1.5} />
            <span>Role-verified access</span>
          </div>
        )}
      </div>
    </header>
  );
}
