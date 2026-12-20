import { ChevronLeft, ChevronRight } from 'lucide-react';

export function Pagination({ pagination, onPageChange, loading = false }) {
  if (!pagination || pagination.total === 0) return null;

  const { page, totalPages, total, limit, hasPrevPage, hasNextPage } = pagination;
  const start = (page - 1) * limit + 1;
  const end = Math.min(total, page * limit);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-400/12 px-4 py-3 text-xs text-[#94A3B8]">
      <span className="tabular-nums">
        Showing <strong className="font-medium text-[#E6ECF2]">{start}–{end}</strong> of{' '}
        <strong className="font-medium text-[#E6ECF2]">{total}</strong>
      </span>
      <div className="flex items-center gap-2">
        <span className="mr-1 tabular-nums text-[#64748B]">
          Page {page} / {totalPages}
        </span>
        <button
          type="button"
          disabled={!hasPrevPage || loading}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex items-center gap-1 rounded border border-slate-400/18 bg-[#131A24] px-2.5 py-1.5 text-xs font-medium text-[#E6ECF2] transition-colors hover:bg-[#1A2433] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Prev
        </button>
        <button
          type="button"
          disabled={!hasNextPage || loading}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 rounded border border-slate-400/18 bg-[#131A24] px-2.5 py-1.5 text-xs font-medium text-[#E6ECF2] transition-colors hover:bg-[#1A2433] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
