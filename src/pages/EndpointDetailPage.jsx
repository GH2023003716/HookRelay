import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Edit3,
  KeyRound,
  Send,
  Trash2,
  Power,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Layout } from '../components/Layout.jsx';
import { DeliveryStatus, EndpointStatus, HttpStatusText } from '../components/ui/StatusText.jsx';
import { Pagination } from '../components/ui/Pagination.jsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.jsx';
import { SecretRevealModal } from '../components/ui/SecretRevealModal.jsx';
import { formatDateTime, formatDuration, formatRelativeTime } from '../utils/format.js';

export function EndpointDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [endpoint, setEndpoint] = useState(null);
  const [deliveries, setDeliveries] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [testing, setTesting] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [epRes, delRes] = await Promise.all([
        apiClient.get(`/endpoints/${id}`),
        apiClient.get('/deliveries', { params: { endpointId: id, page, limit: 10 } }),
      ]);
      setEndpoint(epRes.data.endpoint);
      setDeliveries(delRes.data.deliveries || []);
      setPagination(delRes.data.pagination || null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load endpoint details.'));
    } finally {
      setLoading(false);
    }
  }, [id, page]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleToggle = async () => {
    if (!endpoint) return;
    setToggling(true);
    try {
      const { data } = await apiClient.patch(`/endpoints/${endpoint.id}/toggle`, {
        enabled: !endpoint.enabled,
      });
      setEndpoint(data.endpoint);
      toast.success(`${data.endpoint.enabled ? 'Enabled' : 'Disabled'} endpoint.`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to toggle endpoint.'));
    } finally {
      setToggling(false);
    }
  };

  const handleTestWebhook = async () => {
    if (!endpoint) return;
    if (!endpoint.enabled) {
      toast.error('Enable this endpoint before sending a test webhook.');
      return;
    }
    setTesting(true);
    try {
      const { data } = await apiClient.post('/events', {
        type: 'hookrelay.test',
        endpointIds: [endpoint.id],
        source: 'console-test',
        payload: {
          message: 'Test webhook from HookRelay console',
          endpointId: endpoint.id,
          sentAt: new Date().toISOString(),
        },
      });
      const queuedDelivery = data.deliveries?.[0];
      toast.success('Test webhook queued for delivery.');
      if (queuedDelivery) {
        navigate(`/deliveries/${queuedDelivery.id}`);
      } else {
        await loadData();
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to queue test webhook.'));
    } finally {
      setTesting(false);
    }
  };

  const handleRotateSecret = async () => {
    if (!endpoint) return;
    setRotating(true);
    try {
      const { data } = await apiClient.post(`/endpoints/${endpoint.id}/rotate-secret`);
      setEndpoint({
        ...data.endpoint,
        signingSecret: undefined,
      });
      setConfirmRotate(false);
      setRevealedSecret(data.endpoint.signingSecret);
      toast.success('Signing secret rotated.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to rotate secret.'));
    } finally {
      setRotating(false);
    }
  };

  const handleDelete = async () => {
    if (!endpoint) return;
    setDeleting(true);
    try {
      await apiClient.delete(`/endpoints/${endpoint.id}`);
      toast.success(`Deleted "${endpoint.name}".`);
      navigate('/endpoints', { replace: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to delete endpoint.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Layout
      breadcrumb="Endpoints"
      title={endpoint?.name || 'Endpoint details'}
      actions={
        <>
          <Link
            to="/endpoints"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-400/18 bg-[#131A24] px-3 py-1.5 text-xs font-medium text-[#E6ECF2] hover:bg-[#1A2433] whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All endpoints
          </Link>
          {endpoint && (
            <button
              type="button"
              disabled={testing}
              onClick={handleTestWebhook}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#3B82F6] px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              {testing ? 'Queueing…' : 'Send test'}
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

      {loading && !endpoint ? (
        <div className="space-y-4">
          <div className="h-40 animate-pulse rounded-lg border border-slate-400/15 bg-[#0E131B]" />
          <div className="h-56 animate-pulse rounded-lg border border-slate-400/15 bg-[#0E131B]" />
        </div>
      ) : endpoint ? (
        <>
          <section className="rounded-lg border border-slate-400/15 bg-[#0E131B] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-400/12 pb-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="font-display text-lg font-semibold text-[#E6ECF2]">
                    {endpoint.name}
                  </h2>
                  <EndpointStatus enabled={endpoint.enabled} />
                </div>
                <p className="mt-1.5 break-all font-mono text-xs text-[#22D3EE]">{endpoint.url}</p>
                {endpoint.description && (
                  <p className="mt-2 text-sm text-[#94A3B8]">{endpoint.description}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={toggling}
                  onClick={handleToggle}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-400/18 bg-[#131A24] px-3 py-1.5 text-xs font-medium text-[#E6ECF2] hover:bg-[#1A2433] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Power className="h-3.5 w-3.5" />
                  {endpoint.enabled ? 'Disable' : 'Enable'}
                </button>
                <Link
                  to={`/endpoints/${endpoint.id}/edit`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-400/18 bg-[#131A24] px-3 py-1.5 text-xs font-medium text-[#E6ECF2] hover:bg-[#1A2433] whitespace-nowrap"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit
                </Link>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            </div>

            <dl className="mt-5 grid grid-cols-1 gap-6 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-[#64748B]">Signing secret</dt>
                <dd className="mt-1.5 flex items-center gap-2">
                  <code className="font-mono text-[#E6ECF2]">{endpoint.signingSecretPreview}</code>
                  <button
                    type="button"
                    onClick={() => setConfirmRotate(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#3B82F6] hover:text-blue-400 cursor-pointer whitespace-nowrap"
                  >
                    <KeyRound className="h-3 w-3" />
                    Rotate
                  </button>
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B]">Event subscriptions</dt>
                <dd className="mt-1.5 font-mono text-[#CBD5E1]">
                  {endpoint.eventTypes?.join(', ') || '*'}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B]">Secret last rotated</dt>
                <dd className="mt-1.5 text-[#CBD5E1] tabular-nums">
                  {formatDateTime(endpoint.secretRotatedAt)}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B]">Endpoint ID</dt>
                <dd className="mt-1.5 font-mono text-[#94A3B8] select-all">{endpoint.id}</dd>
              </div>
            </dl>
          </section>

          <section className="mt-8">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-[#E6ECF2]">
                Delivery activity
              </h2>
              <button
                type="button"
                onClick={loadData}
                className="inline-flex items-center gap-1 text-xs text-[#94A3B8] hover:text-[#E6ECF2] cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                Refresh
              </button>
            </div>

            <div className="mt-3 overflow-hidden rounded-lg border border-slate-400/15 bg-[#0E131B]">
              {deliveries.length === 0 ? (
                <p className="px-4 py-10 text-center text-xs text-[#64748B]">
                  No deliveries have been queued for this endpoint yet. Use &ldquo;Send test&rdquo;
                  above to trigger a real signed request.
                </p>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-400/12 text-[11px] font-medium text-[#64748B]">
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5">Event type</th>
                          <th className="px-4 py-2.5 text-right">Attempts</th>
                          <th className="px-4 py-2.5 text-right">HTTP</th>
                          <th className="px-4 py-2.5 text-right">Latency</th>
                          <th className="px-4 py-2.5 text-right">Queued</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-400/10">
                        {deliveries.map((d) => (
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
                            <td className="px-4 py-2.5 text-right font-mono text-[#94A3B8] tabular-nums">
                              {d.attemptCount}/{d.maxAttempts}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <HttpStatusText code={d.lastHttpStatus} />
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-[#94A3B8] tabular-nums">
                              {formatDuration(d.lastDurationMs)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-[#64748B] tabular-nums whitespace-nowrap">
                              {formatRelativeTime(d.createdAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Pagination pagination={pagination} onPageChange={setPage} loading={loading} />
                </>
              )}
            </div>
          </section>
        </>
      ) : null}

      <ConfirmDialog
        open={confirmRotate}
        title="Rotate signing secret?"
        description="A new 256-bit HMAC SHA-256 secret will immediately replace the current secret for future webhook deliveries. Update your receiver verification configuration right after."
        confirmLabel="Rotate secret"
        variant="primary"
        loading={rotating}
        onConfirm={handleRotateSecret}
        onCancel={() => setConfirmRotate(false)}
      />

      <ConfirmDialog
        open={confirmDelete}
        title="Delete webhook endpoint?"
        description={
          endpoint
            ? `Permanently delete "${endpoint.name}"? Future events will no longer deliver to this URL.`
            : ''
        }
        confirmLabel="Delete endpoint"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />

      <SecretRevealModal
        open={Boolean(revealedSecret)}
        title="New signing secret generated"
        secret={revealedSecret}
        endpointName={endpoint?.name || ''}
        onClose={() => setRevealedSecret('')}
      />
    </Layout>
  );
}
