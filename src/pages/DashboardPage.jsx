import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Plus, RefreshCw, ArrowUpRight, AlertCircle, Send } from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../api/client.js';
import { Layout } from '../components/Layout.jsx';
import { DeliveryStatus, HttpStatusText } from '../components/ui/StatusText.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';
import { formatDuration, formatRelativeTime, safeUrlHost } from '../utils/format.js';

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-md border border-slate-400/20 bg-[#111722] px-3 py-2 text-xs shadow-lg shadow-black/40">
      <p className="font-mono text-[#94A3B8]">{label} UTC</p>
      <div className="mt-1.5 space-y-1 tabular-nums">
        {payload.map((entry) => (
          <div key={entry.dataKey} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-[#CBD5E1]">
              <span
                className="inline-block h-2 w-2 rounded-sm"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}
            </span>
            <span className="font-mono font-medium text-[#E6ECF2]">{entry.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardPage() {
  const [stats, setStats] = useState(null);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [statsRes, activityRes] = await Promise.all([
        apiClient.get('/dashboard/stats'),
        apiClient.get('/activity', { params: { limit: 8 } }),
      ]);
      setStats(statsRes.data);
      setActivity(activityRes.data.logs || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load dashboard metrics.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const deliveries = stats?.deliveries;
  const pendingCombined = (deliveries?.pending ?? 0) + (deliveries?.processing ?? 0) + (deliveries?.retrying ?? 0);
  const hasAnyAttempts = (stats?.attempts?.total ?? 0) > 0;

  return (
    <Layout
      title="Overview"
      actions={
        <>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-400/18 bg-[#131A24] px-3 py-1.5 text-xs font-medium text-[#E6ECF2] hover:bg-[#1A2433] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <Link
            to="/events/new"
            className="inline-flex items-center gap-1.5 rounded-md bg-[#3B82F6] px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Send event
          </Link>
        </>
      }
    >
      {error && (
        <div className="mb-6 flex items-center gap-2.5 rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Primary KPI ledger strip — single unified hairline container, zero nested boxes */}
      <section className="overflow-hidden rounded-lg border border-slate-400/15 bg-[#0E131B]">
        <div className="grid grid-cols-2 divide-x divide-y divide-slate-400/12 md:grid-cols-4 md:divide-y-0">
          <div className="p-5">
            <p className="text-xs text-[#94A3B8]">Endpoints</p>
            <p className="mt-2 font-mono text-2xl font-medium text-[#E6ECF2] tabular-nums">
              {loading && !stats ? '—' : stats?.endpoints.total ?? 0}
            </p>
            <p className="mt-1 text-xs text-[#64748B] tabular-nums">
              {stats ? `${stats.endpoints.enabled} active · ${stats.endpoints.disabled} disabled` : 'Registered targets'}
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs text-[#94A3B8]">Events</p>
            <p className="mt-2 font-mono text-2xl font-medium text-[#E6ECF2] tabular-nums">
              {loading && !stats ? '—' : stats?.events.total ?? 0}
            </p>
            <p className="mt-1 text-xs text-[#64748B] tabular-nums">
              {stats ? `${stats.deliveries.total} queued deliveries` : 'Persisted in MongoDB'}
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs text-[#94A3B8]">Success rate</p>
            <p className="mt-2 font-mono text-2xl font-medium text-[#E6ECF2] tabular-nums">
              {loading && !stats
                ? '—'
                : deliveries?.successRate !== null && deliveries?.successRate !== undefined
                  ? `${deliveries.successRate}%`
                  : '—'}
            </p>
            <p className="mt-1 text-xs text-[#64748B] tabular-nums">
              {deliveries
                ? `${deliveries.succeeded} succeeded · ${deliveries.failed} failed`
                : 'Completed deliveries'}
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs text-[#94A3B8]">Avg response</p>
            <p className="mt-2 font-mono text-2xl font-medium text-[#E6ECF2] tabular-nums">
              {loading && !stats ? '—' : formatDuration(stats?.attempts?.avgDurationMs)}
            </p>
            <p className="mt-1 text-xs text-[#64748B] tabular-nums">
              {stats ? `${stats.attempts.total} total attempts` : 'Across all attempts'}
            </p>
          </div>
        </div>

        {/* Secondary inline delivery status breakdown */}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-400/12 bg-[#0B0F16] px-5 py-2.5 text-xs tabular-nums">
          <span className="text-[#64748B]">Deliveries breakdown</span>
          <span className="text-emerald-400">
            <strong className="font-mono font-medium">{deliveries?.succeeded ?? 0}</strong> succeeded
          </span>
          <span className="text-red-400">
            <strong className="font-mono font-medium">{deliveries?.failed ?? 0}</strong> failed
          </span>
          <span className="text-amber-400">
            <strong className="font-mono font-medium">{deliveries?.retrying ?? 0}</strong> retrying
          </span>
          <span className="text-sky-400">
            <strong className="font-mono font-medium">{pendingCombined - (deliveries?.retrying ?? 0)}</strong> pending
          </span>
        </div>
      </section>

      {/* Delivery trend chart */}
      <section className="mt-8 rounded-lg border border-slate-400/15 bg-[#0E131B] p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#E6ECF2]">
              Delivery attempts (last 24 hours)
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Hourly UTC counts aggregated directly from MongoDB attempt records.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-[#94A3B8]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm bg-[#3B82F6]" />
              Succeeded
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm bg-[#EF4444]" />
              Failed / Retryable
            </span>
          </div>
        </div>

        <div className="mt-5 h-60 w-full">
          {loading && !stats ? (
            <div className="h-full w-full animate-pulse rounded bg-slate-800/30" />
          ) : !hasAnyAttempts ? (
            <div className="flex h-full flex-col items-center justify-center rounded border border-dashed border-slate-400/15 text-center">
              <p className="text-sm font-medium text-[#CBD5E1]">No delivery attempts recorded yet</p>
              <p className="mt-1 text-xs text-[#64748B]">
                Register an endpoint and send an event to see live throughput.
              </p>
              <Link
                to="/endpoints/new"
                className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-slate-400/20 bg-[#131A24] px-3 py-1.5 text-xs font-medium text-[#E6ECF2] hover:bg-[#1A2433]"
              >
                Add endpoint
              </Link>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.hourlySeries} margin={{ top: 6, right: 4, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.08)" vertical={false} />
                <XAxis
                  dataKey="hour"
                  tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  axisLine={{ stroke: 'rgba(148,163,184,0.12)' }}
                  tickLine={false}
                  interval={3}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(148,163,184,0.06)' }} />
                <Bar dataKey="succeeded" name="Succeeded" stackId="a" fill="#3B82F6" radius={[0, 0, 2, 2]} />
                <Bar dataKey="failed" name="Failed / Retryable" stackId="a" fill="#EF4444" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* Split recent deliveries + activity feed */}
      <div className="mt-8 grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <section>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#E6ECF2]">Recent deliveries</h2>
            <Link
              to="/deliveries"
              className="inline-flex items-center gap-1 text-xs text-[#94A3B8] hover:text-[#E6ECF2]"
            >
              View all
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-3">
            {loading && !stats ? (
              <div className="space-y-2 rounded-lg border border-slate-400/15 bg-[#0E131B] p-4">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-9 animate-pulse rounded bg-slate-800/35" />
                ))}
              </div>
            ) : !stats?.recentDeliveries?.length ? (
              <EmptyState
                icon={Send}
                title="No deliveries yet"
                description="Once you emit an event targeting an enabled endpoint, HookRelay queues and dispatches it here."
                action={
                  <Link
                    to="/events/new"
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#3B82F6] px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
                  >
                    Create first event
                  </Link>
                }
              />
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-400/15 bg-[#0E131B]">
                <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-400/12 text-[11px] font-medium text-[#64748B]">
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Event</th>
                      <th className="px-4 py-2.5">Destination</th>
                      <th className="px-4 py-2.5 text-right">HTTP</th>
                      <th className="px-4 py-2.5 text-right">When</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-400/10">
                    {stats.recentDeliveries.map((d) => (
                      <tr key={d.id} className="hover:bg-[#131A24] transition-colors">
                        <td className="px-4 py-2.5">
                          <Link to={`/deliveries/${d.id}`}>
                            <DeliveryStatus status={d.status} />
                          </Link>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[#E6ECF2]">
                          <Link to={`/deliveries/${d.id}`} className="hover:text-[#3B82F6]">
                            {d.eventTypeSnapshot}
                          </Link>
                        </td>
                        <td className="max-w-[200px] truncate px-4 py-2.5 font-mono text-[#94A3B8]">
                          {safeUrlHost(d.endpointUrlSnapshot)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <HttpStatusText code={d.lastHttpStatus} />
                        </td>
                        <td className="px-4 py-2.5 text-right text-[#64748B] tabular-nums whitespace-nowrap">
                          {formatRelativeTime(d.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        <section>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#E6ECF2]">Recent activity</h2>
            <Link
              to="/settings"
              className="inline-flex items-center gap-1 text-xs text-[#94A3B8] hover:text-[#E6ECF2]"
            >
              Audit log
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-3 rounded-lg border border-slate-400/15 bg-[#0E131B]">
            {loading && !stats ? (
              <div className="space-y-2 p-4">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-8 animate-pulse rounded bg-slate-800/35" />
                ))}
              </div>
            ) : activity.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-[#64748B]">
                No activity logged yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-400/10">
                {activity.map((entry) => (
                  <li key={entry.id} className="px-4 py-3 text-xs">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-[#CBD5E1] leading-snug">{entry.summary}</p>
                      <span className="shrink-0 text-[11px] text-[#64748B] tabular-nums">
                        {formatRelativeTime(entry.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-[#64748B]">{entry.action}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </Layout>
  );
}
