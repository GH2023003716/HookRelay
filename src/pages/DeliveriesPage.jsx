import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, RotateCcw, Send, AlertCircle, RefreshCw } from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Layout } from '../components/Layout.jsx';
import { DeliveryStatus, HttpStatusText } from '../components/ui/StatusText.jsx';
import { Pagination } from '../components/ui/Pagination.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';
import { formatDuration, formatRelativeTime, safeUrlHost } from '../utils/format.js';

const STATUS_TABS = [
  { key: 'all', label: 'All' },
  { key: 'succeeded', label: 'Succeeded' },
  { key: 'retrying', label: 'Retrying' },
  { key: 'pending', label: 'Pending' },
  { key: 'processing', label: 'Processing' },
  { key: 'failed', label: 'Failed' },
];

export function DeliveriesPage() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const eventIdParam = searchParams.get('eventId') || '';

  const [deliveries, setDeliveries] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [replayingId, setReplayingId] = useState(null);

  const loadDeliveries = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { page, limit: 15 };
      if (status !== 'all') params.status = status;
      if (search.trim()) params.search = search.trim();
      if (eventIdParam) params.eventId = eventIdParam;

      const { data } = await apiClient.get('/deliveries', { params });
      setDeliveries(data.deliveries || []);
      setPagination(data.pagination || null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load deliveries.'));
    } finally {
      setLoading(false);
    }
  }, [page, status, search, eventIdParam]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDeliveries();
    }, search ? 240 : 0);
    return () => window.clearTimeout(timer);
  }, [loadDeliveries, search]);

  const handleReplay = async (deliveryId) => {
    setReplayingId(deliveryId);
    try {
      await apiClient.post(`/deliveries/${deliveryId}/replay`);
      toast.success('Manual replay queued. Previous attempts remain preserved.');
      await loadDeliveries();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not queue replay.'));
    } finally {
      setReplayingId(null);
    }
  };

  return (
    <Layout
      title="Deliveries"
      actions={
        <button
          type="button"
          onClick={loadDeliveries}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-400/18 bg-[#131A24] px-3 py-1.5 text-xs font-medium text-[#E6ECF2] hover:bg-[#1A2433] disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      }
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="Search event, URL, or error…"
              className="w-full rounded-md border border-slate-400/18 bg-[#0E131B] py-2 pl-9 pr-3 text-xs text-[#E6ECF2] placeholder:text-[#475569] focus:border-[#3B82F6] focus:outline-none"
            />
          </div>
          {eventIdParam && (
            <button
              type="button"
              onClick={() => {
                searchParams.delete('eventId');
                setSearchParams(searchParams);
              }}
              className="rounded border border-slate-400/20 bg-[#131A24] px-2.5 py-1.5 text-[11px] font-mono text-[#94A3B8] hover:text-[#E6ECF2] cursor-pointer"
            >
              Event filter active ×
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-md border border-slate-400/15 bg-[#0E131B] p-1">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setPage(1);
                setStatus(tab.key);
              }}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                status === tab.key
                  ? 'bg-[#1B2434] text-[#E6ECF2]'
                  : 'text-[#94A3B8] hover:text-[#E6ECF2]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="mb-5 flex items-center gap-2.5 rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {loading && deliveries.length === 0 ? (
        <div className="space-y-2 rounded-lg border border-slate-400/15 bg-[#0E131B] p-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded bg-slate-800/35" />
          ))}
        </div>
      ) : deliveries.length === 0 ? (
        <EmptyState
          icon={Send}
          title="No deliveries found"
          description="Try clearing your filters or send a new webhook event to watch HookRelay dispatch and retry it."
          action={
            <Link
              to="/events/new"
              className="inline-flex items-center gap-1.5 rounded-md bg-[#3B82F6] px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500"
            >
              Send event
            </Link>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-400/15 bg-[#0E131B]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-400/12 text-[11px] font-medium text-[#64748B]">
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Event &amp; destination</th>
                  <th className="px-4 py-3 text-right">Attempts</th>
                  <th className="px-4 py-3 text-right">HTTP</th>
                  <th className="px-4 py-3 text-right">Latency</th>
                  <th className="px-4 py-3 text-right">Schedule / Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-400/10">
                {deliveries.map((d) => {
                  const canReplay = d.status === 'failed' || d.status === 'succeeded';
                  return (
                    <tr key={d.id} className="hover:bg-[#131A24] transition-colors">
                      <td className="px-4 py-3">
                        <Link to={`/deliveries/${d.id}`}>
                          <DeliveryStatus status={d.status} />
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          to={`/deliveries/${d.id}`}
                          className="font-mono font-medium text-[#E6ECF2] hover:text-[#3B82F6]"
                        >
                          {d.eventTypeSnapshot}
                        </Link>
                        <p className="mt-0.5 max-w-[260px] truncate font-mono text-[11px] text-[#64748B]">
                          {safeUrlHost(d.endpointUrlSnapshot)}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[#94A3B8] tabular-nums">
                        {d.attemptCount}/{d.maxAttempts}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <HttpStatusText code={d.lastHttpStatus} />
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[#94A3B8] tabular-nums">
                        {formatDuration(d.lastDurationMs)}
                      </td>
                      <td className="px-4 py-3 text-right text-[#64748B] tabular-nums whitespace-nowrap">
                        {d.status === 'retrying'
                          ? `Retry ${formatRelativeTime(d.nextAttemptAt)}`
                          : formatRelativeTime(d.lastAttemptAt || d.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          {canReplay && (
                            <button
                              type="button"
                              disabled={replayingId === d.id}
                              onClick={() => handleReplay(d.id)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#22D3EE] hover:text-cyan-300 disabled:opacity-50 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Replay
                            </button>
                          )}
                          <Link
                            to={`/deliveries/${d.id}`}
                            className="text-xs font-medium text-[#94A3B8] hover:text-[#E6ECF2]"
                          >
                            Inspect
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination pagination={pagination} onPageChange={setPage} loading={loading} />
        </div>
      )}
    </Layout>
  );
}
