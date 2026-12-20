export function BrandMark({ compact = false }) {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#131C2B" stroke="#3B82F6" strokeWidth="1.5" strokeOpacity="0.65" />
        <path
          d="M7 12H12.5M12.5 12L10 9.5M12.5 12L10 14.5"
          stroke="#22D3EE"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="16.25" cy="12" r="1.9" fill="#3B82F6" />
      </svg>
      {!compact && (
        <span className="font-display text-[15px] font-semibold tracking-tight text-[#E6ECF2]">
          HookRelay
        </span>
      )}
    </span>
  );
}
