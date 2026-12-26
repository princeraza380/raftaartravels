import React, { useState } from 'react';
import { TrendingUp, PieChart as PieIcon, MapPin } from 'lucide-react';

const SERVICE_COLORS = ['#0066CC', '#10B981', '#FF8A3D', '#38BDF8', '#8B5CF6'];

/**
 * Pure SVG Donut Chart for Revenue Reports by Service Type.
 */
export function RevenueDonutChart({ serviceRevenue = [], dark = false }) {
  const items = (serviceRevenue || []).filter((s) => Number(s.amount || 0) > 0);
  const total = items.reduce((acc, s) => acc + Number(s.amount || 0), 0);

  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  let offsetAccum = 0;

  return (
    <div
      className={`rounded-2xl border p-5 space-y-4 shadow-xs ${
        dark ? 'bg-[#111827] border-white/10 text-white' : 'bg-white border-[#E2E8F0] text-[#172B4D]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PieIcon className={`w-4 h-4 ${dark ? 'text-[#38BDF8]' : 'text-[#102A43]'}`} strokeWidth={1.75} />
          <h3 className="text-[15px] font-semibold">Revenue Reports</h3>
        </div>
        <span
          className={`text-[11px] font-medium px-2.5 py-1 rounded-lg border ${
            dark ? 'bg-white/5 border-white/10 text-slate-300' : 'bg-[#F4F7FB] border-[#E2E8F0] text-slate-600'
          }`}
        >
          By Service Type
        </span>
      </div>

      {total <= 0 ? (
        <div className="py-10 text-center text-[13px] text-slate-500">
          No captured revenue recorded yet.
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-5">
          <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
            <svg width="144" height="144" viewBox="0 0 144 144" className="-rotate-90">
              <circle
                cx="72"
                cy="72"
                r={radius}
                fill="none"
                stroke={dark ? '#1f2937' : '#F1F5F9'}
                strokeWidth="22"
              />
              {items.map((item, idx) => {
                const val = Number(item.amount || 0);
                const frac = val / total;
                const dash = frac * circumference;
                const dashOffset = -offsetAccum;
                offsetAccum += dash;
                return (
                  <circle
                    key={item.label}
                    cx="72"
                    cy="72"
                    r={radius}
                    fill="none"
                    stroke={SERVICE_COLORS[idx % SERVICE_COLORS.length]}
                    strokeWidth="22"
                    strokeDasharray={`${dash} ${circumference - dash}`}
                    strokeDashoffset={dashOffset}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[10px] text-slate-400 font-medium">Total</span>
              <span className="text-[14px] font-mono font-bold tabular-nums">
                ₹{total >= 100000 ? `${(total / 100000).toFixed(2)}L` : total.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </span>
            </div>
          </div>

          <div className="flex-1 w-full space-y-2.5">
            {items.map((item, idx) => {
              const val = Number(item.amount || 0);
              const pct = ((val / total) * 100).toFixed(1);
              return (
                <div key={item.label} className="flex items-center justify-between text-[12px] gap-2">
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: SERVICE_COLORS[idx % SERVICE_COLORS.length] }}
                    />
                    <span className="truncate font-medium">{item.label}</span>
                  </span>
                  <span className="font-mono tabular-nums whitespace-nowrap">
                    ₹{val.toLocaleString('en-IN', { maximumFractionDigits: 0 })}{' '}
                    <span className="text-slate-400">({pct}%)</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Smooth SVG Area Chart for Daily / Monthly Revenue Trend.
 */
export function RevenueTrendAreaChart({ dailySeries = [], monthlySeries = [], dark = false }) {
  const [period, setPeriod] = useState('daily');
  const raw = period === 'monthly' && monthlySeries.length > 0 ? monthlySeries : dailySeries;
  const maxAmt = Math.max(1, ...raw.map((d) => Number(d.amount || 0)));

  const width = 420;
  const height = 140;
  const padX = 16;
  const padY = 16;

  const points = raw.map((d, idx) => {
    const x = raw.length === 1 ? width / 2 : padX + (idx / (raw.length - 1)) * (width - padX * 2);
    const y = height - padY - (Number(d.amount || 0) / maxAmt) * (height - padY * 2);
    return { x, y, label: d.date ? d.date.slice(5) : d.month, amount: Number(d.amount || 0), count: d.count || 0 };
  });

  const linePath =
    points.length > 0
      ? points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
      : '';
  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${height - padY} L ${points[0].x.toFixed(1)} ${height - padY} Z`
      : '';

  return (
    <div
      className={`rounded-2xl border p-5 space-y-3 shadow-xs ${
        dark ? 'bg-[#111827] border-white/10 text-white' : 'bg-white border-[#E2E8F0] text-[#172B4D]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrendingUp className={`w-4 h-4 ${dark ? 'text-[#38BDF8]' : 'text-[#102A43]'}`} strokeWidth={1.75} />
          <h3 className="text-[15px] font-semibold">Revenue Trend</h3>
        </div>
        <div className="flex items-center gap-1 text-[11px]">
          {['daily', 'monthly'].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setPeriod(m)}
              className={`px-2.5 py-1 rounded-lg border capitalize cursor-pointer transition-colors ${
                period === m
                  ? 'bg-[#102A43] border-[#102A43] text-white'
                  : dark
                  ? 'bg-white/5 border-white/10 text-slate-300'
                  : 'bg-[#F4F7FB] border-[#E2E8F0] text-slate-600'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {points.length === 0 ? (
        <div className="h-36 flex items-center justify-center text-[13px] text-slate-500">
          No trend data recorded yet.
        </div>
      ) : (
        <div className="space-y-2">
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-36 overflow-visible">
            <defs>
              <linearGradient id="rtAreaFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path d={areaPath} fill="url(#rtAreaFill)" />
            <path d={linePath} fill="none" stroke="#0066CC" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            {points.map((p, idx) => (
              <g key={idx}>
                <circle cx={p.x} cy={p.y} r="3.5" fill="#FF8A3D" stroke="#fff" strokeWidth="1.5" />
              </g>
            ))}
          </svg>
          <div className="flex justify-between text-[10px] font-mono text-slate-400 px-1">
            {points.map((p, idx) => (
              <span key={idx} title={`₹${p.amount.toFixed(0)} (${p.count} tx)`}>
                {p.label}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Horizontal Bar Progress Card for Popular Routes.
 */
export function PopularRoutesCard({ routes = [], dark = false }) {
  const maxRev = Math.max(1, ...routes.map((r) => Number(r.revenue || 0)));

  return (
    <div
      className={`rounded-2xl border p-5 space-y-4 shadow-xs ${
        dark ? 'bg-[#111827] border-white/10 text-white' : 'bg-white border-[#E2E8F0] text-[#172B4D]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapPin className={`w-4 h-4 ${dark ? 'text-[#FF8A3D]' : 'text-[#FF8A3D]'}`} strokeWidth={1.75} />
          <h3 className="text-[15px] font-semibold">Popular Routes</h3>
        </div>
        <span className="text-[11px] font-mono text-slate-400">Top {routes.length} corridors</span>
      </div>

      {routes.length === 0 ? (
        <div className="py-8 text-center text-[13px] text-slate-500">
          No route bookings recorded yet.
        </div>
      ) : (
        <div className="space-y-3">
          {routes.map((r, idx) => {
            const pct = Math.max(8, Math.round((Number(r.revenue || 0) / maxRev) * 100));
            return (
              <div key={`${r.route}-${idx}`} className="space-y-1.5">
                <div className="flex items-center justify-between text-[12.5px] gap-2">
                  <span className="flex items-center gap-2 min-w-0 font-medium truncate">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: SERVICE_COLORS[idx % SERVICE_COLORS.length] }}
                    />
                    <span className="truncate">{r.route}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-500/10 text-slate-500">
                      {r.service} · {r.bookings}
                    </span>
                  </span>
                  <span className="font-mono font-semibold tabular-nums whitespace-nowrap">
                    ₹{Number(r.revenue || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </span>
                </div>
                <div className={`h-2 w-full rounded-full overflow-hidden ${dark ? 'bg-white/10' : 'bg-[#F1F5F9]'}`}>
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${pct}%`, backgroundColor: SERVICE_COLORS[idx % SERVICE_COLORS.length] }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
