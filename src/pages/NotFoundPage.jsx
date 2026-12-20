import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { BrandMark } from '../components/ui/BrandMark.jsx';

export function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0A0D12] px-6 text-center text-[#E6ECF2]">
      <BrandMark />
      <p className="mt-8 font-mono text-xs text-[#22D3EE] tabular-nums">404</p>
      <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#E6ECF2]">
        Page not found
      </h1>
      <p className="mt-2 max-w-sm text-sm text-[#94A3B8]">
        The route you requested does not exist in this HookRelay workspace.
      </p>
      <Link
        to="/"
        className="mt-6 inline-flex items-center gap-2 rounded-md bg-[#3B82F6] px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to overview
      </Link>
    </div>
  );
}
