import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, AlertCircle, Send, Code2 } from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Layout } from '../components/Layout.jsx';

const DEFAULT_PAYLOAD = `{
  "orderId": "ord_10482",
  "amount": 4900,
  "currency": "usd",
  "customer": {
    "id": "cus_883",
    "email": "billing@acme.dev"
  }
}`;

const EVENT_PRESETS = ['order.created', 'invoice.paid', 'user.signup', 'hookrelay.test'];

export function EventCreatePage() {
  const navigate = useNavigate();
  const toast = useToast();

  const [type, setType] = useState('order.created');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [payloadText, setPayloadText] = useState(DEFAULT_PAYLOAD);
  const [endpoints, setEndpoints] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [loadingEndpoints, setLoadingEndpoints] = useState(true);
  const [jsonError, setJsonError] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data } = await apiClient.get('/endpoints', { params: { limit: 100 } });
        if (!active) return;
        setEndpoints(data.endpoints || []);
      } catch {
        // Non-blocking; users can still submit with subscription matching
      } finally {
        if (active) setLoadingEndpoints(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const parsePayload = () => {
    try {
      const parsed = JSON.parse(payloadText);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { error: 'Payload must be a JSON object (e.g. { "key": "value" }).' };
      }
      return { value: parsed };
    } catch (err) {
      return { error: `Invalid JSON: ${err.message}` };
    }
  };

  const handleFormatJson = () => {
    const { value, error: err } = parsePayload();
    if (err) {
      setJsonError(err);
      return;
    }
    setJsonError('');
    setPayloadText(JSON.stringify(value, null, 2));
  };

  const toggleEndpoint = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setJsonError('');

    if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(type.trim())) {
      setError('Event type may only contain letters, numbers, dots, underscores, colons, and hyphens.');
      return;
    }

    const { value, error: pErr } = parsePayload();
    if (pErr) {
      setJsonError(pErr);
      return;
    }

    setSubmitting(true);
    try {
      const body = {
        type: type.trim(),
        payload: value,
        source: 'console',
        ...(idempotencyKey.trim() ? { idempotencyKey: idempotencyKey.trim() } : {}),
        ...(selectedIds.length > 0 ? { endpointIds: selectedIds } : {}),
      };
      const { data } = await apiClient.post('/events', body);
      toast.success(
        `Event created — ${data.deliveriesQueued} ${
          data.deliveriesQueued === 1 ? 'delivery' : 'deliveries'
        } queued.`
      );
      if (data.deliveries?.length === 1) {
        navigate(`/deliveries/${data.deliveries[0].id}`);
      } else if (data.deliveriesQueued > 0) {
        navigate(`/deliveries?eventId=${data.event.id}`);
      } else {
        navigate('/events');
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to create event.'));
    } finally {
      setSubmitting(false);
    }
  };

  const enabledEndpoints = endpoints.filter((ep) => ep.enabled);

  return (
    <Layout
      breadcrumb="Events"
      title="Send event"
      actions={
        <Link
          to="/events"
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-400/18 bg-[#131A24] px-3 py-1.5 text-xs font-medium text-[#E6ECF2] hover:bg-[#1A2433] whitespace-nowrap"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to events
        </Link>
      }
    >
      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]" noValidate>
        <div className="space-y-5 rounded-lg border border-slate-400/15 bg-[#0E131B] p-6">
          {error && (
            <div className="flex items-start gap-2.5 rounded-md border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="ev-type" className="block text-xs font-medium text-[#CBD5E1]">
              Event type
            </label>
            <input
              id="ev-type"
              type="text"
              required
              value={type}
              onChange={(e) => setType(e.target.value)}
              placeholder="order.created"
              className="mt-1.5 w-full rounded-md border border-slate-400/20 bg-[#0A0D12] px-3 py-2 font-mono text-xs text-[#E6ECF2] placeholder:text-[#475569] focus:border-[#3B82F6] focus:outline-none"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {EVENT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setType(preset)}
                  className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors cursor-pointer ${
                    type === preset
                      ? 'border-[#3B82F6]/60 bg-[#3B82F6]/15 text-[#93C5FD]'
                      : 'border-slate-400/15 bg-[#131A24] text-[#94A3B8] hover:text-[#E6ECF2]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="ev-payload" className="block text-xs font-medium text-[#CBD5E1]">
                JSON payload
              </label>
              <button
                type="button"
                onClick={handleFormatJson}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#3B82F6] hover:text-blue-400 cursor-pointer"
              >
                <Code2 className="h-3 w-3" />
                Format JSON
              </button>
            </div>
            <textarea
              id="ev-payload"
              rows={12}
              spellCheck={false}
              value={payloadText}
              onChange={(e) => {
                setPayloadText(e.target.value);
                if (jsonError) setJsonError('');
              }}
              className="mt-1.5 w-full rounded-md border border-slate-400/20 bg-[#0A0D12] p-3.5 font-mono text-xs leading-relaxed text-[#E6ECF2] focus:border-[#3B82F6] focus:outline-none"
            />
            {jsonError && <p className="mt-1.5 text-xs text-red-400">{jsonError}</p>}
          </div>

          <div>
            <label htmlFor="ev-idem" className="block text-xs font-medium text-[#CBD5E1]">
              Idempotency key <span className="text-[#64748B]">(optional)</span>
            </label>
            <input
              id="ev-idem"
              type="text"
              value={idempotencyKey}
              onChange={(e) => setIdempotencyKey(e.target.value)}
              placeholder="e.g. req_01JXYZ..."
              className="mt-1.5 w-full rounded-md border border-slate-400/20 bg-[#0A0D12] px-3 py-2 font-mono text-xs text-[#E6ECF2] placeholder:font-sans placeholder:text-[#475569] focus:border-[#3B82F6] focus:outline-none"
            />
          </div>
        </div>

        <aside className="space-y-5">
          <div className="rounded-lg border border-slate-400/15 bg-[#0E131B] p-5">
            <h2 className="font-display text-sm font-semibold text-[#E6ECF2]">Target endpoints</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
              Leave unchecked to automatically fan out to enabled endpoints subscribed to{' '}
              <code className="font-mono text-[#94A3B8]">{type || 'this event'}</code> or{' '}
              <code className="font-mono text-[#94A3B8]">*</code>.
            </p>

            <div className="mt-4 space-y-2">
              {loadingEndpoints ? (
                <div className="h-16 animate-pulse rounded bg-slate-800/35" />
              ) : enabledEndpoints.length === 0 ? (
                <div className="rounded border border-dashed border-slate-400/18 px-3 py-4 text-center text-xs text-[#64748B]">
                  No enabled endpoints available.{' '}
                  <Link to="/endpoints/new" className="text-[#3B82F6] hover:underline">
                    Create one
                  </Link>{' '}
                  to queue live deliveries.
                </div>
              ) : (
                enabledEndpoints.map((ep) => {
                  const checked = selectedIds.includes(ep.id);
                  return (
                    <label
                      key={ep.id}
                      className={`flex items-start gap-2.5 rounded-md border px-3 py-2.5 text-xs transition-colors cursor-pointer ${
                        checked
                          ? 'border-[#3B82F6]/60 bg-[#3B82F6]/10'
                          : 'border-slate-400/12 bg-[#0A0D12] hover:border-slate-400/25'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleEndpoint(ep.id)}
                        className="mt-0.5 h-3.5 w-3.5 accent-[#3B82F6]"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-[#E6ECF2]">{ep.name}</span>
                        <span className="block truncate font-mono text-[11px] text-[#64748B]">
                          {ep.url}
                        </span>
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-md bg-[#3B82F6] px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <Send className="h-4 w-4" />
            {submitting ? 'Queueing event…' : 'Emit event & queue deliveries'}
          </button>
        </aside>
      </form>
    </Layout>
  );
}
