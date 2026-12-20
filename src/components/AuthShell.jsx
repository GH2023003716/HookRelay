import { BrandMark } from './ui/BrandMark.jsx';

export function AuthShell({ heading, subheading, children, footer }) {
  return (
    <div className="min-h-screen bg-[#0A0D12] text-[#E6ECF2] lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      {/* Left auth form column */}
      <div className="flex flex-col justify-between px-6 py-8 sm:px-10 lg:px-16">
        <header>
          <BrandMark />
        </header>

        <div className="mx-auto w-full max-w-[380px] py-12">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#E6ECF2]">
            {heading}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">{subheading}</p>
          <div className="mt-7">{children}</div>
          {footer && <div className="mt-6 text-xs text-[#94A3B8]">{footer}</div>}
        </div>

        <footer className="text-[11px] text-[#64748B]">
          Sessions stay in memory and are cleared on sign-out or page refresh.
        </footer>
      </div>

      {/* Right editorial architecture panel */}
      <div className="hidden border-l border-slate-400/12 bg-[#0E131B] px-12 py-12 lg:flex lg:flex-col lg:justify-between">
        <div className="max-w-md">
          <p className="text-xs font-medium tracking-wide text-[#22D3EE]">
            At-least-once delivery engine
          </p>
          <h2 className="mt-3 font-display text-xl font-semibold leading-snug tracking-tight text-[#E6ECF2]">
            Signed HTTP POST dispatch with predictable recovery
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-[#94A3B8]">
            HookRelay signs every outbound JSON body with HMAC SHA-256, persists each attempt
            immutably in MongoDB, and schedules retries using exponential backoff with jitter.
          </p>
        </div>

        {/* Clean schematic retry schedule diagram */}
        <div className="my-8 max-w-md rounded-lg border border-slate-400/15 bg-[#0A0D12] p-5">
          <div className="flex items-center justify-between border-b border-slate-400/12 pb-3 text-[11px] text-[#64748B]">
            <span className="font-mono">Retry policy</span>
            <span className="font-mono tabular-nums">Max 5 attempts</span>
          </div>
          <div className="mt-4 space-y-3 font-mono text-xs tabular-nums">
            {[
              { step: '01', label: 'Initial dispatch', delay: 'immediate', bar: 'w-2/12 bg-[#3B82F6]' },
              { step: '02', label: 'Retry 1', delay: '+5s ± jitter', bar: 'w-4/12 bg-[#22D3EE]/80' },
              { step: '03', label: 'Retry 2', delay: '+10s ± jitter', bar: 'w-6/12 bg-[#22D3EE]/70' },
              { step: '04', label: 'Retry 3', delay: '+20s ± jitter', bar: 'w-9/12 bg-amber-400/70' },
              { step: '05', label: 'Retry 4 (final)', delay: '+40s ± jitter', bar: 'w-full bg-red-400/70' },
            ].map((row) => (
              <div key={row.step}>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#CBD5E1]">
                    <span className="mr-2 text-[#64748B]">{row.step}</span>
                    {row.label}
                  </span>
                  <span className="text-[#64748B]">{row.delay}</span>
                </div>
                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-800/80">
                  <div className={`h-full rounded-full ${row.bar}`} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid max-w-md grid-cols-3 gap-6 border-t border-slate-400/12 pt-5 text-xs">
          <div>
            <p className="font-mono text-[#E6ECF2]">HMAC SHA-256</p>
            <p className="mt-1 text-[#64748B]">Signed raw body</p>
          </div>
          <div>
            <p className="font-mono text-[#E6ECF2]">SSRF Guard</p>
            <p className="mt-1 text-[#64748B]">DNS &amp; IP pinning</p>
          </div>
          <div>
            <p className="font-mono text-[#E6ECF2]">Atomic Leases</p>
            <p className="mt-1 text-[#64748B]">Crash recovery</p>
          </div>
        </div>
      </div>
    </div>
  );
}
