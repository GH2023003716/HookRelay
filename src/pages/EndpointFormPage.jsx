import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, AlertCircle } from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Layout } from '../components/Layout.jsx';
import { SecretRevealModal } from '../components/ui/SecretRevealModal.jsx';

export function EndpointFormPage() {
  const { id } = useParams();
  const isEditing = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [eventTypesInput, setEventTypesInput] = useState('*');
  const [loading, setLoading] = useState(isEditing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [revealState, setRevealState] = useState({
    open: false,
    secret: '',
    endpointName: '',
    endpointId: '',
  });

  useEffect(() => {
    if (!isEditing) return;
    let active = true;
    (async () => {
      try {
        const { data } = await apiClient.get(`/endpoints/${id}`);
        if (!active) return;
        const ep = data.endpoint;
        setName(ep.name);
        setUrl(ep.url);
        setDescription(ep.description || '');
        setEnabled(Boolean(ep.enabled));
        setEventTypesInput((ep.eventTypes || ['*']).join(', '));
      } catch (err) {
        if (!active) return;
        setError(getApiErrorMessage(err, 'Unable to load endpoint.'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [id, isEditing]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (name.trim().length < 2) {
      setError('Endpoint name must be at least 2 characters.');
      return;
    }

    try {
      const parsed = new URL(url.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setError('Only http:// and https:// URLs are allowed.');
        return;
      }
    } catch {
      setError('Enter a valid absolute URL (e.g. https://api.example.com/webhooks).');
      return;
    }

    const eventTypes = Array.from(
      new Set(
        eventTypesInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );

    if (eventTypes.length === 0) {
      setError('Provide at least one event type (or * to receive all events).');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        url: url.trim(),
        description: description.trim(),
        enabled,
        eventTypes,
      };

      if (isEditing) {
        await apiClient.patch(`/endpoints/${id}`, payload);
        toast.success(`Updated "${payload.name}".`);
        navigate(`/endpoints/${id}`);
      } else {
        const { data } = await apiClient.post('/endpoints', payload);
        toast.success(`Created "${data.endpoint.name}".`);
        setRevealState({
          open: true,
          secret: data.endpoint.signingSecret,
          endpointName: data.endpoint.name,
          endpointId: data.endpoint.id,
        });
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save endpoint.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Layout
      breadcrumb="Endpoints"
      title={isEditing ? 'Edit endpoint' : 'New endpoint'}
      actions={
        <Link
          to={isEditing ? `/endpoints/${id}` : '/endpoints'}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-400/18 bg-[#131A24] px-3 py-1.5 text-xs font-medium text-[#E6ECF2] hover:bg-[#1A2433] whitespace-nowrap"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back
        </Link>
      }
    >
      <div className="max-w-2xl">
        {loading ? (
          <div className="space-y-4 rounded-lg border border-slate-400/15 bg-[#0E131B] p-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded bg-slate-800/35" />
            ))}
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="space-y-5 rounded-lg border border-slate-400/15 bg-[#0E131B] p-6"
            noValidate
          >
            {error && (
              <div className="flex items-start gap-2.5 rounded-md border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label htmlFor="ep-name" className="block text-xs font-medium text-[#CBD5E1]">
                Endpoint name
              </label>
              <input
                id="ep-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Production billing receiver"
                className="mt-1.5 w-full rounded-md border border-slate-400/20 bg-[#0A0D12] px-3 py-2 text-sm text-[#E6ECF2] placeholder:text-[#475569] focus:border-[#3B82F6] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="ep-url" className="block text-xs font-medium text-[#CBD5E1]">
                Destination URL
              </label>
              <input
                id="ep-url"
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://api.example.com/webhooks/hookrelay"
                className="mt-1.5 w-full rounded-md border border-slate-400/20 bg-[#0A0D12] px-3 py-2 font-mono text-xs text-[#E6ECF2] placeholder:text-[#475569] focus:border-[#3B82F6] focus:outline-none"
              />
              <p className="mt-1.5 text-[11px] text-[#64748B]">
                Only public HTTP/HTTPS targets are allowed by SSRF policy unless{' '}
                <code className="font-mono text-[#94A3B8]">ALLOW_LOCAL_WEBHOOK_TARGETS=true</code>{' '}
                is enabled in development.
              </p>
            </div>

            <div>
              <label htmlFor="ep-types" className="block text-xs font-medium text-[#CBD5E1]">
                Subscribed event types
              </label>
              <input
                id="ep-types"
                type="text"
                value={eventTypesInput}
                onChange={(e) => setEventTypesInput(e.target.value)}
                placeholder="* or invoice.paid, order.created"
                className="mt-1.5 w-full rounded-md border border-slate-400/20 bg-[#0A0D12] px-3 py-2 font-mono text-xs text-[#E6ECF2] placeholder:text-[#475569] focus:border-[#3B82F6] focus:outline-none"
              />
              <p className="mt-1.5 text-[11px] text-[#64748B]">
                Comma-separated list. Use <code className="font-mono text-[#94A3B8]">*</code> to
                receive every event you create.
              </p>
            </div>

            <div>
              <label htmlFor="ep-desc" className="block text-xs font-medium text-[#CBD5E1]">
                Description <span className="text-[#64748B]">(optional)</span>
              </label>
              <textarea
                id="ep-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Notes about which service consumes these webhooks."
                className="mt-1.5 w-full rounded-md border border-slate-400/20 bg-[#0A0D12] px-3 py-2 text-sm text-[#E6ECF2] placeholder:text-[#475569] focus:border-[#3B82F6] focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2.5 text-sm text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-slate-500 bg-[#0A0D12] accent-[#3B82F6]"
              />
              <span>Enable deliveries immediately</span>
            </label>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-400/12 pt-5">
              <Link
                to={isEditing ? `/endpoints/${id}` : '/endpoints'}
                className="rounded-md border border-slate-400/20 bg-[#131A24] px-4 py-2 text-xs font-medium text-[#E6ECF2] hover:bg-[#1A2433]"
              >
                Cancel
              </Link>
              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-[#3B82F6] px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-60 cursor-pointer"
              >
                {saving
                  ? 'Saving…'
                  : isEditing
                    ? 'Save changes'
                    : 'Create endpoint'}
              </button>
            </div>
          </form>
        )}
      </div>

      <SecretRevealModal
        open={revealState.open}
        title="Endpoint created — save signing secret"
        secret={revealState.secret}
        endpointName={revealState.endpointName}
        onClose={() => {
          const nextId = revealState.endpointId;
          setRevealState({ open: false, secret: '', endpointName: '', endpointId: '' });
          navigate(`/endpoints/${nextId}`, { replace: true });
        }}
      />
    </Layout>
  );
}
