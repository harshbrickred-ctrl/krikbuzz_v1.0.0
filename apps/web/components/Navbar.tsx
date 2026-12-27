'use client';

import {
  ArrowRight,
  Bell,
  BellRing,
  ChevronDown,
  LogIn,
  LogOut,
  Radio,
  SlidersHorizontal,
  Trophy,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../features/auth/auth-context';
import { useWicketNotificationContext } from '../features/notifications/wicket-notification-context';
import { apiClient, type MatchListItemDto } from '../lib/api-client';
import { ThemeToggle } from './ThemeToggle';
import { BrandMark } from './ui/illustrations';
import { Badge, buttonStyles, cn } from './ui/primitives';

function statusPriority(status: MatchListItemDto['status']): number {
  if (status === 'LIVE' || status === 'INNINGS_BREAK') return 0;
  if (status === 'SCHEDULED') return 1;
  return 2;
}

export function Navbar() {
  const pathname = usePathname();
  const { user, logout, isLoading } = useAuth();
  const {
    supported: notifySupported,
    enabled: notifyEnabled,
    toggle: toggleNotify,
  } = useWicketNotificationContext();
  const [menuOpen, setMenuOpen] = useState(false);
  const [matches, setMatches] = useState<MatchListItemDto[]>([]);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const loadMatches = useCallback(async () => {
    setLoadingMatches(true);
    try {
      const res = await apiClient.listMatches();
      setMatches(res.matches);
    } catch {
      // Keep last known matches if API is momentarily unreachable
    } finally {
      setLoadingMatches(false);
    }
  }, []);

  useEffect(() => {
    void loadMatches();
  }, [loadMatches, pathname]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const sortedMatches = useMemo(
    () =>
      [...matches].sort((a, b) => statusPriority(a.status) - statusPriority(b.status)),
    [matches],
  );

  const liveCount = useMemo(
    () =>
      matches.filter((m) => m.status === 'LIVE' || m.status === 'INNINGS_BREAK').length,
    [matches],
  );

  const toggleMenu = () => {
    setMenuOpen((prev) => {
      const next = !prev;
      if (next) {
        void loadMatches();
      }
      return next;
    });
  };

  const linkClass = (active: boolean) =>
    cn(
      'inline-flex h-14 shrink-0 items-center gap-1.5 border-b-2 px-2 text-xs font-semibold tracking-tight transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion sm:px-3',
      active
        ? 'border-pavilion text-pavilion'
        : 'border-transparent text-inkMuted hover:text-ink',
    );

  return (
    <header className="sticky top-0 z-40 border-b border-rule bg-panel pt-[env(safe-area-inset-top)] text-ink">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-1.5 px-3 sm:gap-2 sm:px-6">
        <div className="flex min-w-0 items-center gap-1 sm:gap-6">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion"
          >
            <BrandMark className="h-7 w-7 shrink-0" />
            <span className="truncate font-display text-sm font-bold tracking-tight text-ink sm:text-lg">
              Krikbuzz Live
            </span>
          </Link>

          <nav aria-label="Primary" className="flex items-center">
            <Link href="/" className={linkClass(pathname === '/')} aria-label="Matches">
              <Trophy strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              <span className="hidden sm:inline">Matches</span>
            </Link>

            {/* Dynamic Live Matches Dropdown */}
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={toggleMenu}
                aria-label="Live matches"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className={linkClass(Boolean(pathname?.startsWith('/matches/')) || menuOpen)}
              >
                <Radio
                  strokeWidth={1.5}
                  className={cn(
                    'h-[15px] w-[15px]',
                    liveCount > 0 && 'text-pavilion',
                  )}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Live</span>
                {liveCount > 0 && (
                  <span className="telemetry-num inline-flex h-4 min-w-[16px] items-center justify-center rounded-full border border-action bg-action px-1 font-mono text-[10px] font-bold text-onAccent">
                    {liveCount}
                  </span>
                )}
                <ChevronDown
                  strokeWidth={1.5}
                  className={cn(
                    'hidden h-3.5 w-3.5 transition-transform duration-150 sm:inline',
                    menuOpen && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  aria-label="Live and scheduled matches"
                  className="fixed inset-x-3 top-[calc(3.5rem+env(safe-area-inset-top)+0.25rem)] z-50 max-h-[min(24rem,calc(100dvh-5.5rem))] overflow-hidden rounded-lg border border-rule bg-panel shadow-sm sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-1 sm:max-h-none sm:w-80"
                >
                  <div className="flex items-center justify-between border-b border-rule bg-recessed/60 px-3.5 py-2">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                      Live & Scheduled Matches
                    </span>
                    <span className="telemetry-num font-mono text-[10px] font-semibold text-inkMuted">
                      {sortedMatches.length} total
                    </span>
                  </div>

                  <div className="max-h-[min(20rem,calc(100dvh-11rem))] divide-y divide-rule overflow-y-auto sm:max-h-80">
                    {loadingMatches && sortedMatches.length === 0 ? (
                      <p className="px-3.5 py-4 text-xs text-inkMuted">Loading matches...</p>
                    ) : sortedMatches.length === 0 ? (
                      <p className="px-3.5 py-4 text-xs text-inkMuted">
                        No matches scheduled yet.
                      </p>
                    ) : (
                      sortedMatches.map((m) => {
                        const isCurrent = pathname === `/matches/${m.slug}`;
                        const isLive = m.status === 'LIVE' || m.status === 'INNINGS_BREAK';
                        return (
                          <Link
                            key={m.id}
                            href={`/matches/${m.slug}`}
                            role="menuitem"
                            onClick={() => setMenuOpen(false)}
                            className={cn(
                              'block px-3.5 py-2.5 transition-colors hover:bg-recessed/60 focus-visible:bg-recessed/60 focus-visible:outline-none',
                              isCurrent && 'bg-selected',
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="truncate text-xs font-semibold text-ink">
                                {m.title}
                              </p>
                              <Badge tone={isLive ? 'live' : 'neutral'}>
                                {m.status === 'INNINGS_BREAK' ? 'BREAK' : m.status}
                              </Badge>
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[11px] text-inkMuted">
                              <span>
                                {m.homeTeam.code} vs {m.awayTeam.code}
                              </span>
                              {m.scoreboard && (
                                <span className="telemetry-num font-semibold text-ink">
                                  {m.scoreboard.battingTeamCode} {m.scoreboard.runs}/
                                  {m.scoreboard.wickets} ({m.scoreboard.oversDisplay})
                                </span>
                              )}
                            </div>
                          </Link>
                        );
                      })
                    )}
                  </div>

                  <div className="border-t border-rule bg-paper px-3.5 py-2">
                    <Link
                      href="/"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-pavilion hover:underline"
                    >
                      All fixtures
                      <ArrowRight strokeWidth={1.5} className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {user?.role === 'admin' && (
              <Link href="/admin" className={linkClass(pathname === '/admin')} aria-label="Admin">
                <SlidersHorizontal
                  strokeWidth={1.5}
                  className="h-[15px] w-[15px]"
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Admin</span>
              </Link>
            )}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={() => void toggleNotify()}
            aria-pressed={notifyEnabled}
            aria-label="Toggle wicket browser notifications"
            disabled={!notifySupported}
            className={cn(
              'inline-flex h-8 w-8 items-center justify-center rounded-md border border-rule bg-panel text-ink transition-colors hover:bg-recessed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion disabled:opacity-45',
              notifyEnabled && 'border-action bg-action text-onAccent hover:bg-actionHover',
            )}
          >
            {notifyEnabled ? (
              <BellRing strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
            ) : (
              <Bell strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
            )}
          </button>
          <ThemeToggle />
          {isLoading ? (
            <div className="h-7 w-8 rounded bg-recessed sm:w-20" />
          ) : user ? (
            <>
              <div className="hidden items-center gap-2 border-r border-rule pr-3 sm:flex">
                <span className="max-w-[120px] truncate text-xs font-medium text-ink">
                  {user.name}
                </span>
                <span className="rounded border border-rule bg-recessed px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                  {user.role}
                </span>
              </div>
              <button
                type="button"
                onClick={logout}
                aria-label="Sign out"
                className={buttonStyles({ variant: 'secondary', size: 'sm' })}
              >
                <LogOut strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                aria-label="Sign in"
                className={buttonStyles({
                  variant: 'secondary',
                  size: 'sm',
                  className: 'whitespace-nowrap px-2 sm:px-2.5',
                })}
              >
                <LogIn strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
                <span className="hidden sm:inline">Sign in</span>
              </Link>
              <Link
                href="/signup"
                aria-label="Join"
                className={buttonStyles({
                  variant: 'primary',
                  size: 'sm',
                  className: 'whitespace-nowrap px-2 sm:px-2.5',
                })}
              >
                <UserPlus strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
                <span className="hidden sm:inline">Join</span>
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
