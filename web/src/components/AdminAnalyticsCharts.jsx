import React from 'react';
import {
  BarChart3,
  TrendingUp,
  PieChart,
  Bus,
  Car,
  Train,
  ShieldCheck,
  Users,
  LifeBuoy,
  Bell,
} from 'lucide-react';

/**
 * Reusable flat breakdown bar-chart card for Admin dataset visualization.
 */
export function DatasetBreakdownCard({
  title,
  subtitle,
  icon: Icon = BarChart3,
  items = [],
  metric = 'amount',
  emptyText = 'No records in this dataset yet.',
}) {
  const safeItems = Array.isArray(items) ? items : [];
  const totalCount = safeItems.reduce((acc, i) => acc + Number(i.count || 0), 0);
  const totalAmount = safeItems.reduce((acc, i) => acc + Number(i.amount || 0), 0);
  const maxVal = Math.max(
    1,
    ...safeItems.map((i) => (metric === 'amount' && Number(i.amount || 0) > 0 ? Number(i.amount) : Number(i.count || 0)))
  );

  return (
    <div className="bg-white p-5 rounded-xl border border-[#111827]/[0.08] space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Icon className="w-4 h-4 text-[#0f766e] flex-shrink-0" strokeWidth={1.6} />
          <div className="min-w-0">
            <h3 className="text-[14px] font-medium text-[#111827] truncate">{title}</h3>
            {subtitle && <p className="text-[11px] text-[#6b7487] truncate">{subtitle}</p>}
          </div>
        </div>
        <span className="font-mono text-[11px] text-[#4b5565] bg-[#f5f7fa] border border-[#111827]/[0.06] px-2 py-0.5 rounded-md whitespace-nowrap tabular-nums">
          {metric === 'amount' && totalAmount > 0
            ? `₹${totalAmount.toLocaleString('en-IN', { maximumFractionDigits: 0 })} · ${totalCount}`
            : `${totalCount} total`}
        </span>
      </div>

      {safeItems.length === 0 ? (
        <div className="py-6 text-center text-[12px] text-[#6b7487] bg-[#f5f7fa]/60 rounded-lg border border-dashed border-[#111827]/[0.08]">
          {emptyText}
        </div>
      ) : (
        <div className="space-y-3">
          {safeItems.map((item) => {
            const val =
              metric === 'amount' && Number(item.amount || 0) > 0
                ? Number(item.amount || 0)
                : Number(item.count || 0);
            const pct = Math.max(6, Math.round((val / maxVal) * 100));
            return (
              <div key={item.key || item.label} className="space-y-1">
                <div className="flex justify-between text-[12px] gap-2">
                  <span className="font-medium text-[#111827] truncate">
                    {item.label}{' '}
                    <span className="text-[#6b7487] font-mono">({item.count})</span>
                  </span>
                  <span className="font-mono font-medium text-[#111827] tabular-nums whitespace-nowrap">
                    {metric === 'amount' && Number(item.amount || 0) > 0
                      ? `₹${Number(item.amount).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
                      : `${item.count}`}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-[#eceff4] rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${pct}%`, backgroundColor: item.color || '#0f766e' }}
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

function DailyTrendCard({ dailySeries = [] }) {
  const maxDailyAmt = Math.max(1, ...dailySeries.map((d) => Number(d.amount || 0)));

  return (
    <div className="bg-white p-5 rounded-xl border border-[#111827]/[0.08] space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-[#0f766e]" strokeWidth={1.6} />
          <h3 className="text-[14px] font-medium text-[#111827]">Daily Transaction Trend</h3>
        </div>
        <span className="font-mono text-[11px] text-[#6b7487]">{dailySeries.length}d window</span>
      </div>

      {dailySeries.length === 0 ? (
        <div className="h-32 flex items-center justify-center text-[12px] text-[#6b7487] bg-[#f5f7fa]/60 rounded-lg border border-dashed border-[#111827]/[0.08]">
          No transaction trend data yet.
        </div>
      ) : (
        <div className="flex items-end gap-2 h-36 pt-4">
          {dailySeries.map((d) => {
            const hPct = Math.max(10, Math.round((Number(d.amount || 0) / maxDailyAmt) * 100));
            return (
              <div key={d.date} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                <span className="text-[10px] font-mono text-[#4b5565] tabular-nums">
                  ₹{Number(d.amount || 0) >= 1000 ? `${(Number(d.amount) / 1000).toFixed(1)}k` : Math.round(Number(d.amount || 0))}
                </span>
                <div className="w-full max-w-[34px] bg-[#eceff4] rounded-t-md h-24 flex items-end overflow-hidden">
                  <div
                    className="w-full bg-[#0f766e] rounded-t-md transition-all duration-300"
                    style={{ height: `${hPct}%` }}
                  />
                </div>
                <span className="text-[10px] font-mono text-[#6b7487]">
                  {d.date.slice(5)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AdminAnalyticsCharts({ analytics, datasetFilter = 'all' }) {
  if (!analytics) return null;

  const {
    service_revenue = [],
    daily_series = [],
    payment_mix = [],
    total_volume = 0,
    bus_status_breakdown = [],
    ride_status_breakdown = [],
    driver_fleet_mix = [],
    rail_class_breakdown = [],
    rail_status_breakdown = [],
    upi_ledger_breakdown = [],
    user_role_breakdown = [],
    support_health = [],
    outbox_health = [],
  } = analytics;

  if (datasetFilter === 'bus') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <DatasetBreakdownCard
          title="Bus Bookings by Status"
          subtitle="Confirmed vs cancelled coach reservations"
          icon={Bus}
          items={bus_status_breakdown}
          metric="amount"
        />
        <DatasetBreakdownCard
          title="Payment Mix Across Services"
          subtitle="All channels & wallet settlements"
          icon={PieChart}
          items={payment_mix}
          metric="amount"
        />
      </div>
    );
  }

  if (datasetFilter === 'rides') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <DatasetBreakdownCard
          title="Rides by Stage"
          subtitle="Completed, active, matching & cancelled rides"
          icon={Car}
          items={ride_status_breakdown}
          metric="amount"
        />
        <DatasetBreakdownCard
          title="Driver Fleet by Vehicle Type"
          subtitle="Bike, auto, economy & premium distribution"
          icon={Users}
          items={driver_fleet_mix}
          metric="count"
        />
      </div>
    );
  }

  if (datasetFilter === 'drivers') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <DatasetBreakdownCard
          title="Registered Fleet Categories"
          subtitle="Active vehicles by segment"
          icon={Car}
          items={driver_fleet_mix}
          metric="count"
        />
        <DatasetBreakdownCard
          title="Platform Users by Role"
          subtitle="Drivers, customers & operations staff"
          icon={Users}
          items={user_role_breakdown}
          metric="count"
        />
      </div>
    );
  }

  if (datasetFilter === 'rail') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <DatasetBreakdownCard
          title="Rail Bookings by Coach Class"
          subtitle="3A, 2A, 1A, SL & CC revenue distribution"
          icon={Train}
          items={rail_class_breakdown}
          metric="amount"
        />
        <DatasetBreakdownCard
          title="Rail PNR Status Breakdown"
          subtitle="Confirmed, RAC, waitlisted & cancelled PNRs"
          icon={BarChart3}
          items={rail_status_breakdown}
          metric="amount"
        />
      </div>
    );
  }

  if (datasetFilter === 'upi') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <DatasetBreakdownCard
          title="Merchant UPI Settlement Status"
          subtitle="Unclaimed vs claimed bank UTR records"
          icon={ShieldCheck}
          items={upi_ledger_breakdown}
          metric="amount"
        />
        <DatasetBreakdownCard
          title="Payment App & Gateway Mix"
          subtitle="UPI apps, Razorpay & Raftaar Wallet"
          icon={PieChart}
          items={payment_mix}
          metric="amount"
        />
      </div>
    );
  }

  if (datasetFilter === 'users') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <DatasetBreakdownCard
          title="Registered Accounts by Role"
          subtitle="Customer, driver & admin distribution"
          icon={Users}
          items={user_role_breakdown}
          metric="count"
        />
        <DailyTrendCard dailySeries={daily_series} />
      </div>
    );
  }

  if (datasetFilter === 'support' || datasetFilter === 'notifications') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <DatasetBreakdownCard
          title="Support Queue Resolution"
          subtitle="Open, in-progress & resolved tickets"
          icon={LifeBuoy}
          items={support_health}
          metric="count"
        />
        <DatasetBreakdownCard
          title="Notification Outbox by Channel"
          subtitle="Email, SMS & push dispatches"
          icon={Bell}
          items={outbox_health}
          metric="count"
        />
      </div>
    );
  }

  // Default ('all' / Overview): show complete multi-dataset charts grid
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <DatasetBreakdownCard
          title="Volume by Service"
          subtitle={`Total volume ₹${Number(total_volume).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`}
          icon={BarChart3}
          items={service_revenue}
          metric="amount"
        />
        <DailyTrendCard dailySeries={daily_series} />
        <DatasetBreakdownCard
          title="Payment App & Method Mix"
          subtitle="UPI, Wallet & Razorpay splits"
          icon={PieChart}
          items={payment_mix}
          metric="amount"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <DatasetBreakdownCard
          title="Bus Bookings Breakdown"
          subtitle="Coach ticket states"
          icon={Bus}
          items={bus_status_breakdown}
          metric="amount"
        />
        <DatasetBreakdownCard
          title="Rides & Driver Fleet"
          subtitle="Local & outstation ride statuses"
          icon={Car}
          items={ride_status_breakdown}
          metric="amount"
        />
        <DatasetBreakdownCard
          title="Rail PNR by Coach Class"
          subtitle="IRCTC class fare distribution"
          icon={Train}
          items={rail_class_breakdown}
          metric="amount"
        />
        <DatasetBreakdownCard
          title="Merchant UPI Settlements"
          subtitle="Claimed vs unclaimed UTR ledger"
          icon={ShieldCheck}
          items={upi_ledger_breakdown}
          metric="amount"
        />
        <DatasetBreakdownCard
          title="Fleet & Account Roles"
          subtitle="Registered users & driver mix"
          icon={Users}
          items={user_role_breakdown}
          metric="count"
        />
        <DatasetBreakdownCard
          title="Support & Outbox Health"
          subtitle="Cases & dispatch volume"
          icon={LifeBuoy}
          items={[...support_health, ...outbox_health]}
          metric="count"
        />
      </div>
    </div>
  );
}
