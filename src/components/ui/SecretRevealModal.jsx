import { useState } from 'react';
import { Copy, Check, KeyRound, Eye, EyeOff } from 'lucide-react';

export function SecretRevealModal({ open, title, secret, endpointName, onClose }) {
  const [copied, setCopied] = useState(false);
  const [revealed, setRevealed] = useState(true);

  if (!open || !secret) return null;

  const copySecret = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="secret-modal-title"
    >
      <div className="w-full max-w-lg rounded-lg border border-slate-400/22 bg-[#111722] p-6 shadow-2xl shadow-black/60">
        <div className="flex items-center gap-2.5">
          <KeyRound className="h-4 w-4 text-[#22D3EE]" />
          <h2 id="secret-modal-title" className="font-display text-base font-semibold text-[#E6ECF2]">
            {title || 'Signing secret generated'}
          </h2>
        </div>

        <p className="mt-2.5 text-sm leading-relaxed text-[#94A3B8]">
          Save this HMAC SHA-256 signing secret for{' '}
          <span className="font-medium text-[#E6ECF2]">{endpointName}</span> now. For security,
          HookRelay stores only a masked preview in subsequent responses and will not display this
          full secret again.
        </p>

        <div className="mt-4 flex items-center gap-2 rounded-md border border-slate-400/20 bg-[#0A0D12] px-3 py-2.5">
          <code className="min-w-0 flex-1 overflow-x-auto font-mono text-xs text-[#E6ECF2] select-all">
            {revealed ? secret : '•'.repeat(Math.min(secret.length, 48))}
          </code>
          <button
            type="button"
            onClick={() => setRevealed((r) => !r)}
            className="p-1.5 text-[#94A3B8] hover:text-[#E6ECF2] transition-colors cursor-pointer"
            aria-label={revealed ? 'Hide secret' : 'Show secret'}
          >
            {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={copySecret}
            className="inline-flex items-center gap-1.5 rounded border border-slate-400/20 bg-[#151D2B] px-2.5 py-1 text-xs font-medium text-[#E6ECF2] hover:border-[#3B82F6]/60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <div className="mt-6 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-[#3B82F6] px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors cursor-pointer whitespace-nowrap"
          >
            I have saved this secret
          </button>
        </div>
      </div>
    </div>
  );
}
