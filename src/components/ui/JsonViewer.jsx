import { useState } from 'react';
import { Copy, Check } from 'lucide-react';

/**
 * Renders formatted JSON safely as plain React text nodes with copy support.
 */
export function JsonViewer({ data, maxHeight = '320px', label = 'JSON' }) {
  const [copied, setCopied] = useState(false);

  const formatted =
    typeof data === 'string'
      ? data
      : JSON.stringify(data ?? null, null, 2);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatted);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="overflow-hidden rounded-md border border-slate-400/15 bg-[#0A0D12]">
      <div className="flex items-center justify-between border-b border-slate-400/12 bg-[#0E131B] px-3 py-1.5 text-[11px] text-[#64748B]">
        <span className="font-mono">{label}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 text-[#94A3B8] hover:text-[#E6ECF2] transition-colors cursor-pointer"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre
        style={{ maxHeight }}
        className="overflow-auto p-3.5 font-mono text-xs leading-relaxed text-[#CBD5E1] tabular-nums"
      >
        {formatted}
      </pre>
    </div>
  );
}
