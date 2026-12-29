import { useEffect, useRef } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import {
  BadgeCheck,
  BarChart3,
  Bell,
  Bookmark,
  FileText,
  Gift,
  History,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Megaphone,
  Newspaper,
  PenTool,
  Settings,
  ShieldCheck,
  TrendingUp,
  UserRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { Avatar, buttonClass, InDashboard } from './ui.tsx';
import { VerifiedBadge } from './VerifiedBadge.tsx';
import { profileProgress } from '../lib/profile.ts';
import { isPublisherRole, useSession } from '../lib/session.tsx';
import { getAccountRoleDisplay } from '../lib/walletEngine.ts';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Whether this item is the page being shown. */
  active: (path: string, tab: string | null) => boolean;
}

const exact = (p: string) => (path: string) => path === p;
const studioTab = (t: string | null) => (path: string, tab: string | null) => path === '/studio' && tab === t;

/** The signed-in area: a menu down the left on wide screens, a scrolling row of links on phones. */
export function DashboardLayout() {
  const { user, signOut, startCreating } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const rowRef = useRef<HTMLDivElement>(null);
  const tab = new URLSearchParams(location.search).get('tab');

  // Keep the current page's link in view in the phone row.
  useEffect(() => {
    rowRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [location.pathname, tab]);

  if (!user) return <Outlet />;
  const writer = isPublisherRole(user.role);

  const groups: Array<{ title: string; items: NavItem[] }> = [];
  if (writer) {
    groups.push({
      title: 'Creator studio',
      items: [
        { to: '/studio', label: 'Overview', icon: LayoutDashboard, active: studioTab(null) },
        { to: '/studio?tab=stories', label: 'My stories', icon: FileText, active: studioTab('stories') },
        { to: '/studio?tab=audience', label: 'Audience', icon: BarChart3, active: studioTab('audience') },
        { to: '/studio?tab=earnings', label: 'Earnings', icon: TrendingUp, active: studioTab('earnings') },
        { to: '/studio?tab=payouts', label: 'Payouts', icon: Landmark, active: studioTab('payouts') },
        { to: '/ads', label: 'Promotions', icon: Megaphone, active: (p) => p.startsWith('/ads') },
      ],
    });
  }
  groups.push({
    title: 'Reading',
    items: [
      { to: '/wallet', label: 'Wallet', icon: Wallet, active: exact('/wallet') },
      { to: '/bookmarks', label: 'Saved stories', icon: Bookmark, active: exact('/bookmarks') },
      { to: '/history', label: 'History and following', icon: History, active: exact('/history') },
      { to: '/referrals', label: 'Refer & earn', icon: Gift, active: exact('/referrals') },
    ],
  });
  groups.push({
    title: 'Account',
    items: [
      { to: '/account/profile', label: 'My profile', icon: UserRound, active: exact('/account/profile') },
      { to: '/premium', label: user.premium?.active ? 'Premium' : 'Get verified', icon: BadgeCheck, active: exact('/premium') },
      { to: '/notifications', label: 'Notifications', icon: Bell, active: exact('/notifications') },
      { to: '/account', label: 'Settings', icon: Settings, active: exact('/account') },
      ...(!writer ? [{ to: '/ads', label: 'Advertise', icon: Megaphone, active: (p: string) => p.startsWith('/ads') }] : []),
      { to: '/support', label: 'Help and support', icon: LifeBuoy, active: (p: string) => p.startsWith('/support') },
      ...(user.permissions.includes('moderation') ? [{ to: '/editorial', label: 'Editorial desk', icon: Newspaper, active: exact('/editorial') }] : []),
      ...(user.permissions.length ? [{ to: '/admin', label: user.role === 'admin' ? 'Admin' : 'Staff desk', icon: ShieldCheck, active: exact('/admin') }] : []),
    ],
  });

  const isActive = (i: NavItem) => i.active(location.pathname, tab);
  const progress = profileProgress(user);
  const role = getAccountRoleDisplay(user.role);
  const shownName = user.penName || user.name;

  return (
    <InDashboard.Provider value={true}>
      <div className="max-w-page mx-auto px-5 sm:px-8 lg:flex lg:gap-10">
        {/* Wide screens: the menu down the left */}
        <aside className="hidden lg:block w-[248px] shrink-0" aria-label="Your dashboard">
          <div className="sticky top-16 max-h-[calc(100dvh-4rem)] overflow-y-auto py-8 pr-1 [scrollbar-width:thin]">
            <div className="flex items-center gap-3">
              {user.avatarUrl ? <img src={user.avatarUrl} alt="" className="w-11 h-11 rounded-full object-cover ring-1 ring-line" /> : <Avatar name={user.name} size={44} />}
              <div className="min-w-0">
                <div className="text-[14.5px] font-semibold text-ink truncate">
                  {shownName}
                  {user.premium?.active && <VerifiedBadge size="xs" className="ml-1" />}
                </div>
                <div className="text-[12px] text-ink-3">{role.shortLabel} account</div>
              </div>
            </div>

            {progress.percent < 100 ? (
              <Link to="/account/profile" className="mt-4 block rounded-lg border border-line bg-surface px-3 py-2.5 hover:border-line-2">
                <div className="flex items-center justify-between text-[12.5px]">
                  <span className="font-medium text-ink">Complete your profile</span>
                  <span className="font-mono text-ink-3">{progress.percent}%</span>
                </div>
                <div className="mt-2 h-1.5 rounded-full bg-surface-2 overflow-hidden">
                  <div className="h-full rounded-full bg-gold" style={{ width: `${progress.percent}%` }} />
                </div>
              </Link>
            ) : (
              writer && (
                <Link to={`/authors/${user.id}`} className="mt-3 inline-block text-[12.5px] font-medium text-brass-ink hover:underline underline-offset-2">
                  View my author page →
                </Link>
              )
            )}

            {writer ? (
              <Link to="/studio/articles/new" className={`${buttonClass('gold')} w-full mt-5`}>
                <PenTool className="w-4 h-4" /> Submit a story
              </Link>
            ) : (
              <button type="button" onClick={() => startCreating()} className={`${buttonClass('secondary')} w-full mt-5`}>
                <PenTool className="w-4 h-4" /> Start creating
              </button>
            )}

            <nav className="mt-6 space-y-6">
              {groups.map((g) => (
                <div key={g.title}>
                  <div className="eyebrow text-ink-3 px-3 mb-1.5">{g.title}</div>
                  <ul className="space-y-0.5">
                    {g.items.map((i) => {
                      const on = isActive(i);
                      return (
                        <li key={i.label}>
                          <Link
                            to={i.to}
                            aria-current={on ? 'page' : undefined}
                            className={`flex items-center gap-3 rounded-md px-3 py-2 text-[14px] transition-colors ${
                              on ? 'bg-surface-2 font-semibold text-ink shadow-[inset_3px_0_0_var(--color-gold)]' : 'text-ink-2 hover:text-ink hover:bg-surface-2/60'
                            }`}
                          >
                            <i.icon className={`w-[17px] h-[17px] shrink-0 ${on ? 'text-brass-ink' : 'text-ink-3'}`} aria-hidden="true" />
                            {i.label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>

            <button
              type="button"
              onClick={async () => {
                await signOut();
                navigate('/');
              }}
              className="mt-6 flex w-full items-center gap-3 rounded-md px-3 py-2 text-[14px] text-ink-3 hover:text-negative hover:bg-negative-soft cursor-pointer"
            >
              <LogOut className="w-[17px] h-[17px]" aria-hidden="true" /> Sign out
            </button>
          </div>
        </aside>

        <div className="min-w-0 flex-1 lg:border-l lg:border-line lg:pl-10">
          {/* Phones and tablets: the same links in a row that scrolls sideways */}
          <nav aria-label="Your dashboard" className="lg:hidden sticky top-16 z-20 -mx-5 sm:-mx-8 border-b border-line bg-canvas/95 backdrop-blur">
            <div ref={rowRef} className="flex gap-1.5 overflow-x-auto px-5 sm:px-8 py-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {writer && (
                <Link to="/studio/articles/new" className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-gold px-3.5 py-1.5 text-[13px] font-semibold text-midnight">
                  <PenTool className="w-3.5 h-3.5" /> Submit a story
                </Link>
              )}
              {groups
                .flatMap((g) => g.items)
                .map((i) => {
                  const on = isActive(i);
                  return (
                    <Link
                      key={i.label}
                      to={i.to}
                      aria-current={on ? 'page' : undefined}
                      className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] whitespace-nowrap ${
                        on ? 'border-ink bg-ink text-canvas font-semibold' : 'border-line text-ink-2 bg-surface'
                      }`}
                    >
                      <i.icon className="w-3.5 h-3.5" aria-hidden="true" />
                      {i.label}
                    </Link>
                  );
                })}
            </div>
          </nav>
          <Outlet />
        </div>
      </div>
    </InDashboard.Provider>
  );
}
