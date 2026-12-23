import { Link, useRouterState } from '@tanstack/react-router';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import type { UserResponseDto } from '../api/generated/types.gen';

interface AppShellProps {
  user: UserResponseDto | null;
  onLogout: () => void;
  children: ReactNode;
}

interface NavItem {
  readonly to: string;
  readonly label: string;
  readonly administratorOnly?: boolean;
}

const NAV_ITEMS: readonly NavItem[] = [
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/analytics', label: 'Analytics' },
  { to: '/activities', label: 'Activities' },
  { to: '/heatmap', label: 'Heatmap' },
  { to: '/activities/manage', label: 'Manage' },
  { to: '/activities/import', label: 'Import' },
  { to: '/activities/import/history', label: 'Import History' },
  { to: '/activities/add_activity', label: 'Add Activity' },
  { to: '/settings', label: 'Settings' },
  { to: '/invites', label: 'Invites', administratorOnly: true },
];

/** The `xl` breakpoint, from which the full nav shows and the Menu is hidden. */
const FULL_NAV_QUERY = '(min-width: 1280px)';

const LINK_BASE_CLASS =
  'whitespace-nowrap py-2 rounded-md text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition';
/** The full nav's links are padded less than the Menu's, leaving the username room beside ten links. */
const NAV_LINK_CLASS = `${LINK_BASE_CLASS} px-2`;
const LINK_CLASS = `${LINK_BASE_CLASS} px-3`;
const LOGOUT_CLASS =
  'whitespace-nowrap px-3 py-1.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition';

/**
 * The authenticated page frame. The full nav (the Administrator's ten links and a ten-character username) needs
 * about 1,250 px, so it shows from the `xl` breakpoint; re-measure it at exactly 1280 px whenever a link is added.
 * Narrower windows get a Menu disclosure with the same links, and on phones the username and Log out move
 * into it too, so no width scrolls sideways and every page stays reachable. Labels never wrap; a long
 * username truncates instead. The Menu closes on any page change (a menu link, the logo or Back), on Escape
 * (focus returns to the Menu button) and when the window widens to the full nav.
 */
export function AppShell({ user, onLogout, children }: AppShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLElement>(null);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const items = NAV_ITEMS.filter((item) => !item.administratorOnly || user?.administrator === true);

  // biome-ignore lint/correctness/useExhaustiveDependencies: closing is the reaction to a page change
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Only pull focus back when it was inside the menu, not in a form field behind it.
      const focusInMenu = menuRef.current?.contains(document.activeElement) ?? false;
      setMenuOpen(false);
      if (focusInMenu) menuButtonRef.current?.focus();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen || typeof window.matchMedia !== 'function') return;
    const fullNav = window.matchMedia(FULL_NAV_QUERY);
    const closeWhenWide = (event: MediaQueryListEvent) => {
      if (event.matches) setMenuOpen(false);
    };
    fullNav.addEventListener('change', closeWhenWide);
    return () => fullNav.removeEventListener('change', closeWhenWide);
  }, [menuOpen]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 backdrop-blur sticky top-0 z-40 print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex shrink-0 items-center gap-8">
            <Link
              to="/dashboard"
              onClick={() => setMenuOpen(false)}
              className="text-xl font-bold tracking-tight text-blue-600 dark:text-blue-400 flex items-center gap-2"
            >
              <span className="tabular-nums">🏃‍♂️</span>
              <span>Stridehearth</span>
            </Link>

            <nav aria-label="Main" className="hidden xl:flex items-center gap-1">
              {items.map((item) => (
                <Link key={item.to} to={item.to} className={NAV_LINK_CLASS}>
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>

          <div className="flex min-w-0 items-center gap-4">
            {user && (
              <span className="hidden sm:inline-block min-w-0 max-w-48 truncate text-sm font-medium px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                {user.username}
              </span>
            )}
            <button type="button" onClick={onLogout} className={`hidden sm:block ${LOGOUT_CLASS}`}>
              Log out
            </button>
            <button
              ref={menuButtonRef}
              type="button"
              aria-expanded={menuOpen}
              aria-controls={menuId}
              onClick={() => setMenuOpen((open) => !open)}
              className="xl:hidden px-3 py-1.5 rounded-md text-sm font-medium ring-1 ring-slate-300 dark:ring-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              Menu
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav
            id={menuId}
            ref={menuRef}
            aria-label="Menu"
            className="xl:hidden border-t border-slate-200 dark:border-slate-800 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2"
          >
            <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    onClick={() => setMenuOpen(false)}
                    className={`block ${LINK_CLASS}`}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="sm:hidden mt-2 flex items-center justify-between gap-4 border-t border-slate-200 dark:border-slate-800 pt-2">
              {user && (
                <span className="min-w-0 truncate text-sm font-medium">{user.username}</span>
              )}
              <button type="button" onClick={onLogout} className={LOGOUT_CLASS}>
                Log out
              </button>
            </div>
          </nav>
        )}
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">{children}</main>
    </div>
  );
}
