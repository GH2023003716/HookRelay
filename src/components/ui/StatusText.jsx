import { CheckCircle2, XCircle, RotateCw, Clock, Loader2, Power, PowerOff } from 'lucide-react';

const DELIVERY_META = {
  succeeded: {
    label: 'Succeeded',
    className: 'text-emerald-400',
    Icon: CheckCircle2,
  },
  failed: {
    label: 'Failed',
    className: 'text-red-400',
    Icon: XCircle,
  },
  retrying: {
    label: 'Retrying',
    className: 'text-amber-400',
    Icon: RotateCw,
  },
  pending: {
    label: 'Pending',
    className: 'text-sky-400',
    Icon: Clock,
  },
  processing: {
    label: 'Processing',
    className: 'text-blue-400',
    Icon: Loader2,
    spin: true,
  },
};

export function DeliveryStatus({ status }) {
  const meta = DELIVERY_META[status] || {
    label: status || 'Unknown',
    className: 'text-[#94A3B8]',
    Icon: Clock,
  };
  const { Icon } = meta;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${meta.className}`}>
      <Icon className={`h-3.5 w-3.5 shrink-0 ${meta.spin ? 'animate-spin' : ''}`} />
      <span>{meta.label}</span>
    </span>
  );
}

export function EndpointStatus({ enabled }) {
  const Icon = enabled ? Power : PowerOff;
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${
        enabled ? 'text-emerald-400' : 'text-[#64748B]'
      }`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{enabled ? 'Enabled' : 'Disabled'}</span>
    </span>
  );
}

export function HttpStatusText({ code }) {
  if (code === null || code === undefined) {
    return <span className="font-mono text-xs text-[#64748B] tabular-nums">—</span>;
  }
  const num = Number(code);
  const color =
    num >= 200 && num < 300
      ? 'text-emerald-400'
      : num === 429 || num === 408 || num >= 500
        ? 'text-amber-400'
        : 'text-red-400';

  return <span className={`font-mono text-xs font-medium tabular-nums ${color}`}>{num}</span>;
}
