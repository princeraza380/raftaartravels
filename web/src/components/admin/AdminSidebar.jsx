import React, { useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Ticket,
  Train,
  Bus,
  Car,
  CreditCard,
  BarChart3,
  Bell,
  LifeBuoy,
  FileText,
  UserCircle2,
  Settings,
  LogOut,
  ChevronDown,
  ChevronRight,
  X,
} from 'lucide-react';
import RaftarLogo from '../RaftarLogo';

export default function AdminSidebar({
  activeSection,
  onSelectSection,
  onLogout,
  mobileOpen,
  onCloseMobile,
  openCasesCount = 0,
}) {
  const [bookingsExpanded, setBookingsExpanded] = useState(
    activeSection.startsWith('bookings')
  );

  const navGroups = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'users', label: 'User Management', icon: Users },
    {
      id: 'bookings_group',
      label: 'Booking Management',
      icon: Ticket,
      children: [
        { id: 'bookings_all', label: 'All Bookings' },
        { id: 'bookings_train', label: 'Train Bookings' },
        { id: 'bookings_bus', label: 'Bus Bookings' },
        { id: 'bookings_ride', label: 'Ride Bookings' },
      ],
    },
    { id: 'payments', label: 'Payment Management', icon: CreditCard },
    { id: 'trains', label: 'Train Management', icon: Train },
    { id: 'buses', label: 'Bus Management', icon: Bus },
    { id: 'rides', label: 'Ride Management', icon: Car },
    { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'support', label: 'Customer Support', icon: LifeBuoy, badge: openCasesCount },
    { id: 'audit', label: 'Audit Logs', icon: FileText },
    { id: 'profile', label: 'Admin Profile', icon: UserCircle2 },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const handleSelect = (id) => {
    onSelectSection(id);
    onCloseMobile?.();
  };

  const sidebarContent = (
    <div className="h-full flex flex-col justify-between bg-[#102A43] text-white w-64 select-none">
      <div className="p-4 space-y-5 overflow-y-auto flex-1">
        {/* Brand */}
        <div className="flex items-center justify-between px-2 pt-1">
          <div className="flex flex-col">
            <RaftarLogo size="sm" variant="dark" />
            <span className="text-[11px] text-[#38BDF8] font-medium mt-1 pl-0.5">
              Travel Admin Portal
            </span>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="space-y-1" aria-label="Admin navigation">
          {navGroups.map((item) => {
            const Icon = item.icon;
            if (item.children) {
              const childActive = item.children.some((c) => c.id === activeSection);
              return (
                <div key={item.id} className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => setBookingsExpanded((prev) => !prev)}
                    className={`w-full flex items-center justify-between px-3 h-10 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
                      childActive
                        ? 'bg-[#38BDF8]/15 text-white border border-[#38BDF8]/30'
                        : 'text-slate-200 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className={`w-4 h-4 ${childActive ? 'text-[#38BDF8]' : 'text-slate-300'}`} strokeWidth={1.75} />
                      <span>{item.label}</span>
                    </span>
                    {bookingsExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-300" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                    )}
                  </button>
                  {bookingsExpanded && (
                    <div className="pl-9 pr-1 py-1 space-y-0.5">
                      {item.children.map((sub) => {
                        const subActive = activeSection === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => handleSelect(sub.id)}
                            className={`w-full text-left px-3 h-8 rounded-lg text-[12.5px] transition-colors cursor-pointer flex items-center gap-2 ${
                              subActive
                                ? 'bg-[#FF8A3D] text-[#102A43] font-semibold'
                                : 'text-slate-300 hover:text-white hover:bg-white/[0.08]'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${subActive ? 'bg-[#102A43]' : 'bg-[#38BDF8]/60'}`} />
                            <span>{sub.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            }

            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`w-full flex items-center justify-between px-3 h-10 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0066CC] text-white shadow-xs'
                    : 'text-slate-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 ${active ? 'text-white' : 'text-slate-300'}`} strokeWidth={1.75} />
                  <span>{item.label}</span>
                </span>
                {item.badge > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#FF8A3D] text-[#102A43] text-[10px] font-bold">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Logout */}
      <div className="p-4 border-t border-white/10">
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-2.5 px-3 h-10 rounded-xl text-[13px] font-semibold text-red-200 hover:bg-red-500/20 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" strokeWidth={1.75} />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-[#E2E8F0] min-h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[100] lg:hidden flex">
          <div className="fixed inset-0 bg-[#102A43]/60" onClick={onCloseMobile} />
          <div className="relative z-10 h-full shadow-2xl">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
