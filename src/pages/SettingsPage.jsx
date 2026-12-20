import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Layout } from '../components/Layout.jsx';
import { Pagination } from '../components/ui/Pagination.jsx';
import { JsonViewer } from '../components/ui/JsonViewer.jsx';
import { formatDateTime, formatRelativeTime } from '../utils/format.js';

const VERIFY_SNIPPET = `import crypto from 'crypto';

function verifyHookRelay({ rawBody, signatureHeader, secret, toleranceSec = 300 }) {
  const parts = Object.fromEntries(
    signatureHeader.split(',').map((s) => s.split('='))
  );
  const age = Math.abs(Math.floor(Date.now() / 1000) - Number(parts.t));
  if (!parts.t || !parts.v1 || age > toleranceSec) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(\`\${parts.t}.\${rawBody}\`, 'utf8')
    .digest('hex');

  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(parts.v1, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}`;

const RESOURCE_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'auth', label: 'Auth' },
  { key: 'endpoint', label: 'Endpoints' },
  { key: 'event', label: 'Events' },
  { key: 'delivery', label: 'Deliveries' },
];

export function SettingsPage() {
  const { user } = useAuth();
  const [health, setHealth] = useState(null);
  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [resourceFilter, setResourceFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { page, limit: 15 };
      if (resourceFilter !== 'all') params.resourceType = resourceFilter;

      const [healthRes, logsRes] = await Promise.all([
        apiClient.get('/health'),
        apiClient.get('/activity', { params }),
      ]);
      setHealth(healthRes.data);
      setLogs(logsRes.data.logs || []);
      setPagination(logsRes.data.pagination || null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load settings data.'));
    } finally {
      setLoading(false);
    }
  }, [page, resourceFilter]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  return (
    <Layout
      title="Settings"
      actions={
        <button
          type="button"
          onClick={loadSettings}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-400/18 bg-[#131A24] px-3 py-1.5 text-xs font-medium text-[#E6ECF2] hover:bg-[#1A2433] disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      }
    >
      {error && (
        <div className="mb-6 flex items-center gap-2.5 rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        {/* Account */}
        <section className="rounded-lg border border-slate-400/15 bg-[#0E131B] p-6">
          <h2 className="font-display text-sm font-semibold text-[#E6ECF2]">Account</h2>
          <dl className="mt-4 space-y-3 text-xs">
            <div className="flex justify-between gap-4 border-b border-slate-400/10 pb-2.5">
              <dt className="text-[#64748B]">Name</dt>
              <dd className="text-[#E6ECF2]">{user?.name || '—'}</dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-slate-400/10 pb-2.5">
              <dt className="text-[#64748B]">Email</dt>
              <dd className="font-mono text-[#CBD5E1]">{user?.email || '—'}</dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-slate-400/10 pb-2.5">
              <dt className="text-[#64748B]">Session storage</dt>
              <dd className="text-[#CBD5E1]">In-memory JWT Bearer</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[#64748B]">Last sign-in</dt>
              <dd className="text-[#CBD5E1] tabular-nums">{formatDateTime(user?.lastLoginAt)}</dd>
            </div>
          </dl>
        </section>

        {/* Runtime & Delivery Policy */}
        <section className="rounded-lg border border-slate-400/15 bg-[#0E131B] p-6">
          <h2 className="font-display text-sm font-semibold text-[#E6ECF2]">
            Runtime &amp; reliability policy
          </h2>
          <dl className="mt-4 space-y-3 text-xs">
            <div className="flex justify-between gap-4 border-b border-slate-400/10 pb-2.5">
              <dt className="text-[#64748B]">Database</dt>
              <dd className="font-mono text-[#CBD5E1]">
                {health
                  ? `MongoDB ${health.database.version || ''} (${health.database.mode})`
                  : 'Loading…'}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-slate-400/10 pb-2.5">
              <dt className="text-[#64748B]">Delivery guarantee</dt>
              <dd className="font-mono text-[#22D3EE]">
                {health?.deliveryDefaults?.deliverySemantics || 'at-least-once'}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-slate-400/10 pb-2.5">
              <dt className="text-[#64748B]">Retry schedule</dt>
              <dd className="font-mono text-[#CBD5E1] tabular-nums">
                {health
                  ? `max ${health.deliveryDefaults.maxAttempts} attempts (5s, 10s, 20s, 40s)`
                  : '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[#64748B]">Timeout / response cap</dt>
              <dd className="font-mono text-[#CBD5E1] tabular-nums">
                {health
                  ? `${health.deliveryDefaults.timeoutMs}ms / ${health.deliveryDefaults.maxResponseBytes} B`
                  : '—'}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Signature verification reference */}
      <section className="mt-8 rounded-lg border border-slate-400/15 bg-[#0E131B] p-6">
        <h2 className="font-display text-sm font-semibold text-[#E6ECF2]">
          Verifying HMAC SHA-256 signatures
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
          Verify every incoming webhook using the raw request body,{' '}
          <code className="font-mono text-[#CBD5E1]">X-HookRelay-Signature</code>, and your
          endpoint&apos;s signing secret. Deduplicate using{' '}
          <code className="font-mono text-[#CBD5E1]">X-HookRelay-Event-Id</code>.
        </p>
        <div className="mt-4">
          <JsonViewer data={VERIFY_SNIPPET} label="verify-webhook.js" maxHeight="280px" />
        </div>
      </section>

      {/* Activity Audit Log */}
      <section className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-sm font-semibold text-[#E6ECF2]">Activity log</h2>
          <div className="flex flex-wrap items-center gap-1 rounded-md border border-slate-400/15 bg-[#0E131B] p-1">
            {RESOURCE_FILTERS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setPage(1);
                  setResourceFilter(tab.key);
                }}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  resourceFilter === tab.key
                    ? 'bg-[#1B2434] text-[#E6ECF2]'
                    : 'text-[#94A3B8] hover:text-[#E6ECF2]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 overflow-hidden rounded-lg border border-slate-400/15 bg-[#0E131B]">
          {logs.length === 0 ? (
            <p className="px-4 py-10 text-center text-xs text-[#64748B]">
              No activity entries for this filter.
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-400/12 text-[11px] font-medium text-[#64748B]">
                      <th className="px-4 py-2.5">Action</th>
                      <th className="px-4 py-2.5">Summary</th>
                      <th className="px-4 py-2.5">Resource</th>
                      <th className="px-4 py-2.5 text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-400/10">
                    {logs.map((entry) => (
                      <tr key={entry.id} className="hover:bg-[#131A24] transition-colors">
                        <td className="px-4 py-2.5 font-mono text-[11px] text-[#22D3EE] whitespace-nowrap">
                          {entry.action}
                        </td>
                        <td className="px-4 py-2.5 text-[#CBD5E1]">{entry.summary}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-[#64748B]">
                          {entry.resourceType}
                        </td>
                        <td className="px-4 py-2.5 text-right text-[#64748B] tabular-nums whitespace-nowrap">
                          {formatRelativeTime(entry.createdAt)}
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
    </Layout>
  );
}
