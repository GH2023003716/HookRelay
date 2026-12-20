import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  RotateCcw,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Clock,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Layout } from '../components/Layout.jsx';
import { DeliveryStatus, HttpStatusText } from '../components/ui/StatusText.jsx';
import { JsonViewer } from '../components/ui/JsonViewer.jsx';
import { formatDateTime, formatDuration, formatRelativeTime } from '../utils/format.js';

function AttemptCard({ attempt, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen);
  const ok = attempt.outcome === 'succeeded';
  const Icon = ok ? CheckCircle2 : attempt.outcome === 'retryable_failure' ? Clock : XCircle;
  const iconColor = ok
    ? 'text-emerald-400'
    : attempt.outcome === 'retryable_failure'
      ? 'text-amber-400'
      : 'text-red-400';

  const triggerLabel =
    attempt.trigger === 'manual_replay'
      ? 'Manual replay'
      : attempt.trigger === 'retry'
        ? 'Automatic retry'
        : 'Initial attempt';

  return (
    <div className="relative pl-7">
      {/* Vertical timeline connector */}
      <span
        aria-hidden="true"
        className="absolute left-[9px] top-6 bottom-[-16px] w-px bg-slate-400/15 last:hidden"
      />
      <span
        className={`absolute left-0 top-3.5 flex h-5 w-5 items-center justify-center rounded-full border border-slate-400/20 bg-[#0E131B] ${iconColor}`}
      >
        <Icon className="h-3 w-3" />
      </span>

      <div className="overflow-hidden rounded-lg border border-slate-400/15 bg-[#0E131B]">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#131A24] transition-colors cursor-pointer"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {open ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[#64748B]" />
            )}
            <span className="font-mono font-medium text-[#E6ECF2] tabular-nums">
              Attempt #{attempt.attemptNumber}
            </span>
            <span className="text-[#64748B]">·</span>
            <span className="text-[#94A3B8]">{triggerLabel}</span>
            <span className="text-[#64748B]">·</span>
            <HttpStatusText code={attempt.responseStatus} />
            {attempt.errorCode && (
              <span className="font-mono text-[11px] text-amber-300">{attempt.errorCode}</span>
            )}
          </div>

          <div className="flex items-center gap-3 font-mono text-[11px] text-[#64748B] tabular-nums">
            <span>{formatDuration(attempt.durationMs)}</span>
            <span>{formatDateTime(attempt.createdAt)}</span>
          </div>
        </button>

        {open && (
          <div className="space-y-4 border-t border-slate-400/12 bg-[#0B0F16] p-4">
            {attempt.errorMessage && (
              <div className="rounded-md border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                {attempt.errorMessage}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-[#94A3B8]">
                  Request headers (signed)
                </p>
                <JsonViewer data={attempt.requestHeaders} maxHeight="220px" label="POST headers" />
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-medium text-[#94A3B8]">
                  Response headers
                </p>
                <JsonViewer
                  data={attempt.responseHeaders || { note: 'No response headers captured' }}
                  maxHeight="220px"
                  label="HTTP headers"
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#94A3B8]">
                <span className="font-medium">Response body snippet</span>
                {attempt.responseTruncated && (
                  <span className="text-amber-400">Truncated at response-size limit</span>
                )}
              </div>
              <JsonViewer
                data={attempt.responseBodySnippet || '(empty response body)'}
                maxHeight="200px"
                label="Response"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function DeliveryDetailPage() {
  const { id } = useParams();
  const toast = useToast();

  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [replaying, setReplaying] = useState(false);

  const loadDetail = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const { data } = await apiClient.get(`/deliveries/${id}`);
      setDetail(data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load delivery details.'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  // Poll automatically while delivery is actively queued/processing/retrying
  const status = detail?.delivery?.status;
  useEffect(() => {
    if (!status || !['pending', 'processing', 'retrying'].includes(status)) return;
    const timer = window.setInterval(() => {
      void loadDetail({ silent: true });
    }, 2500);
    return () => window.clearInterval(timer);
  }, [status, loadDetail]);

  const handleReplay = async () => {
    setReplaying(true);
    try {
      await apiClient.post(`/deliveries/${id}/replay`);
      toast.success('Manual replay queued. Original attempts remain intact.');
      await loadDetail({ silent: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not queue replay.'));
    } finally {
      setReplaying(false);
    }
  };

  const delivery = detail?.delivery;
  const event = detail?.event;
  const endpoint = detail?.endpoint;
  const attempts = detail?.attempts || [];
  const canReplay = delivery && (delivery.status === 'failed' || delivery.status === 'succeeded');

  return (
    <Layout
      breadcrumb="Deliveries"
      title={delivery ? `${delivery.eventTypeSnapshot}` : 'Delivery inspection'}
      actions={
        <>
          <Link
            to="/deliveries"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-400/18 bg-[#131A24] px-3 py-1.5 text-xs font-medium text-[#E6ECF2] hover:bg-[#1A2433] whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All deliveries
          </Link>
          <button
            type="button"
            onClick={() => loadDetail()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-400/18 bg-[#131A24] px-3 py-1.5 text-xs font-medium text-[#E6ECF2] hover:bg-[#1A2433] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {canReplay && (
            <button
              type="button"
              disabled={replaying}
              onClick={handleReplay}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#3B82F6] px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {replaying ? 'Queueing…' : 'Replay delivery'}
            </button>
          )}
        </>
      }
    >
      {error && (
        <div className="mb-6 flex items-center gap-2.5 rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {loading && !delivery ? (
        <div className="space-y-4">
          <div className="h-36 animate-pulse rounded-lg border border-slate-400/15 bg-[#0E131B]" />
          <div className="h-56 animate-pulse rounded-lg border border-slate-400/15 bg-[#0E131B]" />
        </div>
      ) : delivery ? (
        <>
          {/* Summary panel */}
          <section className="rounded-lg border border-slate-400/15 bg-[#0E131B] p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-400/12 pb-4">
              <div className="flex flex-wrap items-center gap-3">
                <DeliveryStatus status={delivery.status} />
                <span className="text-[#475569]">·</span>
                <span className="font-mono text-xs text-[#94A3B8] select-all">
                  {delivery.id}
                </span>
              </div>
              <span className="font-mono text-xs text-[#22D3EE] break-all">
                {delivery.endpointUrlSnapshot}
              </span>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-5 text-xs md:grid-cols-5">
              <div>
                <dt className="text-[#64748B]">Attempts</dt>
                <dd className="mt-1 font-mono text-sm font-medium text-[#E6ECF2] tabular-nums">
                  {delivery.attemptCount} / {delivery.maxAttempts}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B]">Last HTTP status</dt>
                <dd className="mt-1 text-sm">
                  <HttpStatusText code={delivery.lastHttpStatus} />
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B]">Last latency</dt>
                <dd className="mt-1 font-mono text-sm text-[#CBD5E1] tabular-nums">
                  {formatDuration(delivery.lastDurationMs)}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B]">Manual replays</dt>
                <dd className="mt-1 font-mono text-sm text-[#CBD5E1] tabular-nums">
                  {delivery.manualReplayCount || 0}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B]">
                  {delivery.status === 'retrying' ? 'Next retry' : 'Completed / Updated'}
                </dt>
                <dd className="mt-1 text-xs text-[#CBD5E1] tabular-nums">
                  {delivery.status === 'retrying'
                    ? `${formatRelativeTime(delivery.nextAttemptAt)} (${formatDateTime(
                        delivery.nextAttemptAt
                      )})`
                    : formatDateTime(delivery.completedAt || delivery.lastAttemptAt || delivery.createdAt)}
                </dd>
              </div>
            </dl>

            {delivery.lastError && (
              <div className="mt-4 rounded-md border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                <strong className="font-medium">Last error:</strong> {delivery.lastError}
              </div>
            )}
          </section>

          {/* Attempt Timeline */}
          <section className="mt-8">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-[#E6ECF2]">
                Attempt timeline ({attempts.length})
              </h2>
              <span className="text-[11px] text-[#64748B]">
                Immutable log · backoff schedule: 5s, 10s, 20s, 40s with jitter
              </span>
            </div>

            {attempts.length === 0 ? (
              <div className="mt-3 rounded-lg border border-dashed border-slate-400/18 bg-[#0E131B]/60 px-6 py-10 text-center text-xs text-[#94A3B8]">
                Waiting for the background worker to claim and dispatch this delivery…
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {attempts.map((att, idx) => (
                  <AttemptCard
                    key={att.id}
                    attempt={att}
                    defaultOpen={idx === attempts.length - 1}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Source Event Payload */}
          {event && (
            <section className="mt-8">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h2 className="font-display text-sm font-semibold text-[#E6ECF2]">
                  Event payload
                </h2>
                {endpoint && (
                  <Link
                    to={`/endpoints/${endpoint.id}`}
                    className="text-xs text-[#3B82F6] hover:text-blue-400"
                  >
                    Open endpoint ({endpoint.name}) →
                  </Link>
                )}
              </div>
              <JsonViewer data={event.payload} maxHeight="320px" label={`${event.type} · ${event.id}`} />
            </section>
          )}
        </>
      ) : null}
    </Layout>
  );
}
