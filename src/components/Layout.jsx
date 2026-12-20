import { useState } from 'react';
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Webhook,
  Zap,
  Send,
  Settings,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { BrandMark } from './ui/BrandMark.jsx';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/endpoints', label: 'Endpoints', icon: Webhook },
  { to: '/events', label: 'Events', icon: Zap },
  { to: '/deliveries', label: 'Deliveries', icon: Send },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Layout({ title, breadcrumb, actions, children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const navContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-slate-400/12 px-4">
        <Link to="/" onClick={() => setMobileOpen(false)} className="focus-visible:outline-none">
          <BrandMark />
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded p-1 text-[#94A3B8] hover:text-[#E6ECF2] lg:hidden cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-0.5 px-2.5 py-4" aria-label="Main navigation">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) => {
              const active =
                isActive ||
                (to !== '/' && location.pathname.startsWith(to));
              return `flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#172234] text-[#E6ECF2]'
                  : 'text-[#94A3B8] hover:bg-[#131A24] hover:text-[#E6ECF2]'
              }`;
            }}
          >
            {({ isActive }) => {
              const active =
                isActive ||
                (to !== '/' && location.pathname.startsWith(to));
              return (
                <>
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[#3B82F6]' : 'text-[#64748B]'
                    }`}
                  />
                  <span>{label}</span>
                </>
              );
            }}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-slate-400/12 p-3">
        <div className="min-w-0 px-2 pb-2.5">
          <p className="truncate text-xs font-medium text-[#E6ECF2]">{user?.name || 'Account'}</p>
          <p className="truncate text-[11px] text-[#64748B]">{user?.email || ''}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-[#94A3B8] transition-colors hover:bg-[#131A24] hover:text-[#E6ECF2] cursor-pointer whitespace-nowrap"
        >
          <LogOut className="h-3.5 w-3.5 shrink-0" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0A0D12] text-[#E6ECF2] lg:grid lg:grid-cols-[228px_minmax(0,1fr)]">
      {/* Desktop sidebar */}
      <aside className="hidden border-r border-slate-400/12 bg-[#0E131B] lg:sticky lg:top-0 lg:block lg:h-screen">
        {navContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-black/70"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-60 border-r border-slate-400/15 bg-[#0E131B]">
            {navContent}
          </aside>
        </div>
      )}

      {/* Main viewport */}
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-400/12 bg-[#0A0D12]/95 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-1.5 text-[#94A3B8] hover:bg-[#131A24] hover:text-[#E6ECF2] lg:hidden cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              {breadcrumb && (
                <>
                  <span className="hidden sm:inline text-[#64748B] truncate">{breadcrumb}</span>
                  <span className="hidden sm:inline text-[#475569]">/</span>
                </>
              )}
              <h1 className="truncate font-display text-[15px] font-semibold tracking-tight text-[#E6ECF2]">
                {title}
              </h1>
            </div>
          </div>

          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
