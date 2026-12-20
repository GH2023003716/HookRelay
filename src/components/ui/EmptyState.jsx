export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-400/18 bg-[#0E131B]/60 px-6 py-12 text-center">
      {Icon && (
        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-400/15 bg-[#131A24] text-[#64748B]">
          <Icon className="h-5 w-5" />
        </div>
      )}
      <h3 className="mt-4 font-display text-sm font-semibold text-[#E6ECF2]">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[#94A3B8]">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
