import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Zap, Search, X, AlertCircle } from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../api/client.js';
import { Layout } from '../components/Layout.jsx';
import { Pagination } from '../components/ui/Pagination.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';
import { JsonViewer } from '../components/ui/JsonViewer.jsx';
import { formatBytes, formatDateTime, formatRelativeTime, truncateId } from '../utils/format.js';

export function EventsPage() {
  const [events, setEvents] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [typeFilter, setTypeFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedEvent, setSelectedEvent] = useState(null);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { page, limit: 12 };
      if (typeFilter.trim()) params.type = typeFilter.trim();
      const { data } = await apiClient.get('/events', { params });
      setEvents(data.events || []);
      setPagination(data.pagination || null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load events.'));
    } finally {
      setLoading(false);
    }
  }, [page, typeFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadEvents();
    }, typeFilter ? 240 : 0);
    return () => window.clearTimeout(timer);
  }, [loadEvents, typeFilter]);

  return (
    <Layout
      title="Events"
      actions={
        <Link
          to="/events/new"
          className="inline-flex items-center gap-1.5 rounded-md bg-[#3B82F6] px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          Send event
        </Link>
      }
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
          <input
            type="text"
            value={typeFilter}
            onChange={(e) => {
              setPage(1);
              setTypeFilter(e.target.value);
            }}
            placeholder="Exact event type (e.g. order.created)"
            className="w-full rounded-md border border-slate-400/18 bg-[#0E131B] py-2 pl-9 pr-3 font-mono text-xs text-[#E6ECF2] placeholder:font-sans placeholder:text-[#475569] focus:border-[#3B82F6] focus:outline-none"
          />
        </div>
      </div>

      {error && (
        <div className="mb-5 flex items-center gap-2.5 rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {loading && events.length === 0 ? (
        <div className="space-y-2 rounded-lg border border-slate-400/15 bg-[#0E131B] p-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded bg-slate-800/35" />
          ))}
        </div>
      ) : events.length === 0 ? (
        <EmptyState
          icon={Zap}
          title={typeFilter ? 'No events match this type' : 'No events emitted yet'}
          description="Create a JSON event payload to fan out signed webhook deliveries to your subscribed endpoints."
          action={
            !typeFilter ? (
              <Link
                to="/events/new"
                className="inline-flex items-center gap-1.5 rounded-md bg-[#3B82F6] px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500"
              >
                <Plus className="h-3.5 w-3.5" />
                Send first event
              </Link>
            ) : null
          }
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-400/15 bg-[#0E131B]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-400/12 text-[11px] font-medium text-[#64748B]">
                  <th className="px-4 py-3">Event type</th>
                  <th className="px-4 py-3">Event ID</th>
                  <th className="px-4 py-3">Deliveries</th>
                  <th className="px-4 py-3 text-right">Payload</th>
                  <th className="px-4 py-3 text-right">Created</th>
                  <th className="px-4 py-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-400/10">
                {events.map((ev) => {
                  const s = ev.deliveriesSummary || { total: 0, succeeded: 0, failed: 0, pending: 0, retrying: 0, processing: 0 };
                  const inFlight = (s.pending || 0) + (s.retrying || 0) + (s.processing || 0);
                  return (
                    <tr key={ev.id} className="hover:bg-[#131A24] transition-colors">
                      <td className="px-4 py-3 font-mono font-medium text-[#E6ECF2]">
                        {ev.type}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#64748B]">
                        {truncateId(ev.id, 14)}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {s.total === 0 ? (
                          <span className="text-[#64748B]">No targets</span>
                        ) : (
                          <Link
                            to={`/deliveries?eventId=${ev.id}`}
                            className="inline-flex items-center gap-2 hover:underline"
                          >
                            <span className="text-[#CBD5E1]">{s.total} total</span>
                            {s.succeeded > 0 && (
                              <span className="text-emerald-400">{s.succeeded} ok</span>
                            )}
                            {inFlight > 0 && (
                              <span className="text-amber-400">{inFlight} active</span>
                            )}
                            {s.failed > 0 && (
                              <span className="text-red-400">{s.failed} fail</span>
                            )}
                          </Link>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[#94A3B8] tabular-nums">
                        {formatBytes(ev.payloadBytes)}
                      </td>
                      <td className="px-4 py-3 text-right text-[#64748B] tabular-nums whitespace-nowrap">
                        {formatRelativeTime(ev.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedEvent(ev)}
                          className="text-xs font-medium text-[#3B82F6] hover:text-blue-400 cursor-pointer"
                        >
                          Payload
                        </button>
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

      {/* Event payload inspection modal */}
      {selectedEvent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl rounded-lg border border-slate-400/20 bg-[#111722] p-6 shadow-2xl shadow-black/60">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-mono text-sm font-semibold text-[#E6ECF2]">
                  {selectedEvent.type}
                </h2>
                <p className="mt-1 text-xs text-[#64748B] tabular-nums">
                  ID <span className="font-mono text-[#94A3B8]">{selectedEvent.id}</span> ·{' '}
                  {formatDateTime(selectedEvent.createdAt)}
                  {selectedEvent.idempotencyKey ? ` · key: ${selectedEvent.idempotencyKey}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="text-[#64748B] hover:text-[#E6ECF2] cursor-pointer"
                aria-label="Close payload viewer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4">
              <JsonViewer data={selectedEvent.payload} maxHeight="380px" label="Event payload" />
            </div>
            <div className="mt-5 flex items-center justify-between gap-3">
              <Link
                to={`/deliveries?eventId=${selectedEvent.id}`}
                onClick={() => setSelectedEvent(null)}
                className="text-xs font-medium text-[#3B82F6] hover:text-blue-400"
              >
                View deliveries for this event →
              </Link>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="rounded-md border border-slate-400/20 bg-[#151D2B] px-3.5 py-1.5 text-xs font-medium text-[#E6ECF2] hover:bg-[#1C2637] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}
