import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search, Webhook, Trash2, Edit3, AlertCircle } from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Layout } from '../components/Layout.jsx';
import { EndpointStatus } from '../components/ui/StatusText.jsx';
import { Pagination } from '../components/ui/Pagination.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.jsx';
import { formatRelativeTime } from '../utils/format.js';

export function EndpointsPage() {
  const toast = useToast();
  const [endpoints, setEndpoints] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all'); // all | enabled | disabled
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [togglingId, setTogglingId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadEndpoints = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { page, limit: 10 };
      if (search.trim()) params.search = search.trim();
      if (filter === 'enabled') params.enabled = 'true';
      if (filter === 'disabled') params.enabled = 'false';

      const { data } = await apiClient.get('/endpoints', { params });
      setEndpoints(data.endpoints || []);
      setPagination(data.pagination || null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load webhook endpoints.'));
    } finally {
      setLoading(false);
    }
  }, [page, search, filter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadEndpoints();
    }, search ? 220 : 0);
    return () => window.clearTimeout(timer);
  }, [loadEndpoints, search]);

  const handleToggle = async (ep) => {
    setTogglingId(ep.id);
    try {
      const { data } = await apiClient.patch(`/endpoints/${ep.id}/toggle`, {
        enabled: !ep.enabled,
      });
      setEndpoints((prev) => prev.map((row) => (row.id === ep.id ? data.endpoint : row)));
      toast.success(
        `${data.endpoint.enabled ? 'Enabled' : 'Disabled'} "${data.endpoint.name}".`
      );
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update endpoint status.'));
    } finally {
      setTogglingId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiClient.delete(`/endpoints/${deleteTarget.id}`);
      toast.success(`Deleted endpoint "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await loadEndpoints();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to delete endpoint.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Layout
      title="Endpoints"
      actions={
        <Link
          to="/endpoints/new"
          className="inline-flex items-center gap-1.5 rounded-md bg-[#3B82F6] px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          Add endpoint
        </Link>
      }
    >
      {/* Toolbar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search name or URL…"
            className="w-full rounded-md border border-slate-400/18 bg-[#0E131B] py-2 pl-9 pr-3 text-xs text-[#E6ECF2] placeholder:text-[#475569] focus:border-[#3B82F6] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1 rounded-md border border-slate-400/15 bg-[#0E131B] p-1">
          {[
            { key: 'all', label: 'All' },
            { key: 'enabled', label: 'Enabled' },
            { key: 'disabled', label: 'Disabled' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setPage(1);
                setFilter(tab.key);
              }}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                filter === tab.key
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

      {loading && endpoints.length === 0 ? (
        <div className="space-y-2 rounded-lg border border-slate-400/15 bg-[#0E131B] p-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-11 animate-pulse rounded bg-slate-800/35" />
          ))}
        </div>
      ) : endpoints.length === 0 ? (
        <EmptyState
          icon={Webhook}
          title={search || filter !== 'all' ? 'No matching endpoints' : 'No webhook endpoints registered'}
          description={
            search || filter !== 'all'
              ? 'Try adjusting your search term or status filter.'
              : 'Register an HTTP or HTTPS destination to receive HMAC-signed JSON webhook deliveries.'
          }
          action={
            !search && filter === 'all' ? (
              <Link
                to="/endpoints/new"
                className="inline-flex items-center gap-1.5 rounded-md bg-[#3B82F6] px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500"
              >
                <Plus className="h-3.5 w-3.5" />
                Add first endpoint
              </Link>
            ) : null
          }
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-400/15 bg-[#0E131B]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-400/12 text-[11px] font-medium text-[#64748B]">
                  <th className="px-4 py-3">Endpoint</th>
                  <th className="px-4 py-3">Subscriptions</th>
                  <th className="px-4 py-3">Signing secret</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-400/10">
                {endpoints.map((ep) => (
                  <tr key={ep.id} className="hover:bg-[#131A24] transition-colors">
                    <td className="px-4 py-3">
                      <Link
                        to={`/endpoints/${ep.id}`}
                        className="font-medium text-[#E6ECF2] hover:text-[#3B82F6]"
                      >
                        {ep.name}
                      </Link>
                      <p className="mt-0.5 max-w-[260px] truncate font-mono text-[11px] text-[#64748B]">
                        {ep.url}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[#94A3B8]">
                      {ep.eventTypes?.includes('*')
                        ? 'All events (*)'
                        : ep.eventTypes?.slice(0, 2).join(', ') +
                          (ep.eventTypes?.length > 2 ? ` +${ep.eventTypes.length - 2}` : '')}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[#64748B]">
                      {ep.signingSecretPreview}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        disabled={togglingId === ep.id}
                        onClick={() => handleToggle(ep)}
                        className="rounded px-1.5 py-1 hover:bg-[#1A2433] transition-colors disabled:opacity-50 cursor-pointer"
                        title={ep.enabled ? 'Click to disable' : 'Click to enable'}
                      >
                        <EndpointStatus enabled={ep.enabled} />
                      </button>
                    </td>
                    <td className="px-4 py-3 text-[#64748B] tabular-nums whitespace-nowrap">
                      {formatRelativeTime(ep.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          to={`/endpoints/${ep.id}/edit`}
                          className="rounded p-1.5 text-[#94A3B8] hover:bg-[#1A2433] hover:text-[#E6ECF2]"
                          aria-label={`Edit ${ep.name}`}
                          title="Edit"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(ep)}
                          className="rounded p-1.5 text-[#94A3B8] hover:bg-red-500/15 hover:text-red-400 cursor-pointer"
                          aria-label={`Delete ${ep.name}`}
                          title="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination pagination={pagination} onPageChange={setPage} loading={loading} />
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete webhook endpoint?"
        description={
          deleteTarget
            ? `Deleting "${deleteTarget.name}" stops future deliveries to this destination. Historical delivery attempts remain preserved in your audit log.`
            : ''
        }
        confirmLabel="Delete endpoint"
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </Layout>
  );
}
