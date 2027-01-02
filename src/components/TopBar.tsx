import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { Bell, Bookmark, Coins, Gift, History, Info, LifeBuoy, LogOut, Megaphone, Menu, Moon, Newspaper, PenTool, Plus, Search, Shield, Sun, UserCog, UserRound, Wallet, X } from 'lucide-react';
import { BrandLockup } from './brand/Logo.tsx';
import { SearchDialog } from './SearchDialog.tsx';
import { Avatar, Button, buttonClass } from './ui.tsx';
import { api } from '../lib/api.ts';
import { naira } from '../lib/format.ts';
import { getAccountRoleDisplay } from '../lib/walletEngine.ts';
import { isPublisherRole, useSession } from '../lib/session.tsx';

export function TopBar({ theme, onToggleTheme }: { theme: 'light' | 'dark'; onToggleTheme: () => void }) {
  const { user, wallet, settings, loading, openAuth, openBuyCredits, signOut, startCreating } = useSession();
  /** Writers, publishers and admins are never asked to buy reading credits. */
  const writer = isPublisherRole(user?.role);
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMenuOpen(false);
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!menuOpen) return;
    const outside = (e: MouseEvent) => menuRef.current && !menuRef.current.contains(e.target as Node) && setMenuOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [menuOpen]);

  // "/" or ⌘K / Ctrl+K opens search from anywhere except while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const links = [
    { to: '/', label: 'Stories', icon: Newspaper, show: true },
    // Signed-in readers have a full bar; they reach About from the footer.
    { to: '/about', label: 'About', icon: Info, show: !user },
    { to: '/wallet', label: 'Wallet', icon: Wallet, show: Boolean(user) },
    { to: '/bookmarks', label: 'Saved', icon: Bookmark, show: Boolean(user) },
    { to: '/referrals', label: 'Refer & earn', icon: Gift, show: Boolean(user) },
    { to: '/studio', label: 'Creator studio', icon: PenTool, show: isPublisherRole(user?.role) },
    { to: '/admin', label: user?.role === 'admin' ? 'Admin' : 'Staff desk', icon: Shield, show: Boolean(user?.permissions?.length) },
  ].filter((l) => l.show);
  const extra = [
    { to: '/notifications', label: 'Notifications', icon: Bell },
    { to: '/history', label: 'History and following', icon: History },
    { to: '/ads', label: isPublisherRole(user?.role) ? 'Promote and advertise' : 'Advertise', icon: Megaphone },
    { to: '/support', label: 'Help and support', icon: LifeBuoy },
    ...(user?.permissions?.includes('moderation') ? [{ to: '/editorial', label: 'Editorial desk', icon: Newspaper }] : []),
  ];

  const role = user ? getAccountRoleDisplay(user.role) : null;
  const creditValue = settings?.creditValueNaira ?? 10;

  return (
    <>
      {/* The masthead is always navy so the gold logo sits on its own ground; `dark` switches the tokens inside it. */}
      <header className="dark sticky top-0 z-40 bg-midnight border-b border-white/10 text-ink">
        <div className="max-w-page mx-auto px-5 sm:px-8 h-16 flex items-center gap-4">
          <Link to="/" className="shrink-0 rounded-md" aria-label="MMS PLUS home">
            <BrandLockup />
          </Link>

          <nav aria-label="Primary" className="hidden lg:flex items-center gap-0.5 ml-6">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.to === '/'}
                className={({ isActive }) =>
                  `relative px-3 py-2 text-[14px] rounded-md whitespace-nowrap transition-colors ${isActive ? 'text-ink font-semibold' : 'text-ink-2 font-medium hover:text-ink hover:bg-surface-2/70'}`
                }
              >
                {({ isActive }) => (
                  <>
                    {l.label}
                    {isActive && <span className="absolute left-3 right-3 -bottom-[13px] h-0.5 bg-brass" aria-hidden="true" />}
                  </>
                )}
              </NavLink>
            ))}
            {!user && !loading && (
              <>
                <Link to="/#how-it-works" className="px-3 py-2 text-[14px] font-medium text-ink-2 hover:text-ink rounded-md hover:bg-surface-2/70">
                  How it works
                </Link>
                <button type="button" onClick={() => startCreating()} className="px-3 py-2 text-[14px] font-medium text-ink-2 hover:text-ink rounded-md hover:bg-surface-2/70 cursor-pointer">
                  Write for us
                </button>
              </>
            )}
          </nav>

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden md:inline-flex items-center gap-2 h-9 pl-3 pr-2 rounded-md border border-line-2 bg-surface/60 text-[13px] text-ink-3 hover:text-ink hover:border-ink-4 cursor-pointer"
            >
              <Search className="w-4 h-4" />
              <span className="pr-6">Search</span>
              <kbd className="font-mono text-[10.5px] border border-line-2 rounded px-1.5 py-px">/</kbd>
            </button>
            <button type="button" onClick={() => setSearchOpen(true)} aria-label="Search" className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-md text-ink-2 hover:bg-surface-2 cursor-pointer">
              <Search className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-md text-ink-2 hover:text-ink hover:bg-surface-2 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>

            {user && <NotificationBell />}

            {user && wallet && !writer && (
              <Link
                to="/wallet"
                className={`hidden sm:inline-flex items-center gap-2 h-9 pl-2.5 pr-3 rounded-md border transition-colors ${
                  wallet.isExhausted ? 'border-negative/40 bg-negative-soft' : wallet.isLowBalance ? 'border-caution/40 bg-caution-soft' : 'border-line-2 bg-surface/60 hover:border-ink-4'
                }`}
                title={`${naira(wallet.totalCredits * creditValue)} of reading credit`}
              >
                <Coins className="w-4 h-4 text-brass-ink" />
                <span className="font-mono text-[13px] font-semibold text-ink tabular-nums">{wallet.totalCredits}</span>
                <span className="text-[12px] text-ink-3">credits</span>
              </Link>
            )}

            {loading ? (
              <span aria-hidden="true" className="w-24 h-9 rounded-md bg-surface-2 animate-pulse" />
            ) : user && writer ? (
              // Writers and publishers earn here; only readers are asked to buy credits.
              <Link to="/studio/articles/new" className={`${buttonClass('gold', 'sm')} h-9!`} aria-label="Write a story">
                <PenTool className="w-4 h-4" strokeWidth={2.25} />
                <span className="hidden sm:inline">Write</span>
              </Link>
            ) : user ? (
              <Button variant="gold" size="sm" className="h-9!" onClick={openBuyCredits} aria-label={wallet ? `Top up. Balance ${wallet.totalCredits} credits` : 'Top up'}>
                <Plus className="w-4 h-4" strokeWidth={2.5} />
                <span className="hidden sm:inline">Top up</span>
                {wallet && <span className="sm:hidden font-mono tabular-nums">{wallet.totalCredits}</span>}
              </Button>
            ) : (
              <>
                <span className="hidden sm:inline-flex">
                  <Button variant="ghost" size="sm" className="h-9!" onClick={() => openAuth('login')}>
                    Sign in
                  </Button>
                </span>
                <Button variant="primary" size="sm" className="h-9! px-3! sm:px-4!" onClick={() => openAuth('register', 'reader')}>
                  Start reading
                </Button>
              </>
            )}

            {user && role && (
              <div className="relative hidden lg:block" ref={menuRef}>
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label="Account menu"
                  onClick={() => setMenuOpen((v) => !v)}
                  className="ml-1 rounded-full ring-2 ring-transparent hover:ring-line-2 aria-expanded:ring-brass cursor-pointer"
                >
                  <Avatar name={user.name} size={34} />
                </button>
                {menuOpen && (
                  <div role="menu" className="absolute right-0 top-full mt-2.5 w-[300px] rounded-xl bg-surface border border-line shadow-[0_24px_60px_-18px_rgb(5_11_22/0.45)] overflow-hidden animate-fade-up z-50">
                    <div className="flex items-center gap-3 px-4 py-4 border-b border-line">
                      <Avatar name={user.name} size={40} />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-ink truncate">{user.name}</div>
                        <div className="text-xs text-ink-3 truncate">{user.email}</div>
                        <div className="mt-1 eyebrow !text-[9.5px] text-brass-ink">{role.accountLabel}</div>
                      </div>
                    </div>
                    {/* Writers read their own stories free and pay for everyone else's, like any reader. */}
                    {wallet && (
                      <div className="px-4 py-3 border-b border-line bg-surface-2/50 flex items-center justify-between">
                        <div>
                          <div className="text-xs text-ink-3">{writer ? 'Balance for reading others’ stories' : 'Reading balance'}</div>
                          <div className="font-mono text-sm font-semibold text-ink tabular-nums">
                            {wallet.totalCredits} credits <span className="text-ink-3 font-normal">· {naira(wallet.totalCredits * creditValue)}</span>
                          </div>
                        </div>
                        <Button variant="secondary" size="sm" onClick={() => { setMenuOpen(false); openBuyCredits(); }}>
                          Top up
                        </Button>
                      </div>
                    )}
                    <div className="p-1.5">
                      {!isPublisherRole(user.role) && (
                        <MenuItem icon={PenTool} label="Start creating" onClick={() => { setMenuOpen(false); startCreating(); }} />
                      )}
                      {extra.map((x) => (
                        <MenuItem key={x.to} icon={x.icon} label={x.label} onClick={() => { setMenuOpen(false); navigate(x.to); }} />
                      ))}
                      <MenuItem icon={UserRound} label="My profile" onClick={() => { setMenuOpen(false); navigate('/account/profile'); }} />
                      <MenuItem icon={UserCog} label="Account settings" onClick={() => { setMenuOpen(false); navigate('/account'); }} />
                      {!writer && <MenuItem icon={Coins} label="Buy reading credits" onClick={() => { setMenuOpen(false); openBuyCredits(); }} />}
                      <MenuItem icon={theme === 'dark' ? Sun : Moon} label={theme === 'dark' ? 'Light mode' : 'Dark mode'} onClick={() => { onToggleTheme(); setMenuOpen(false); }} />
                    </div>
                    <div className="p-1.5 border-t border-line">
                      <MenuItem icon={LogOut} label="Sign out" danger onClick={async () => { setMenuOpen(false); await signOut(); navigate('/'); }} />
                    </div>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-md text-ink hover:bg-surface-2 cursor-pointer"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="lg:hidden border-t border-line bg-surface animate-fade-up max-h-[calc(100dvh-64px)] overflow-y-auto">
            <div className="max-w-page mx-auto px-5 py-4">
              {user && role && (
                <div className="flex items-center gap-3 pb-4 mb-2 border-b border-line">
                  <Avatar name={user.name} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-ink truncate">{user.name}</div>
                    <div className="text-xs text-ink-3 truncate">{role.accountLabel}</div>
                  </div>
                  {wallet && !writer && (
                    <Link to="/wallet" className="text-right">
                      <div className="font-mono text-sm font-semibold text-ink tabular-nums">{wallet.totalCredits} cr</div>
                      <div className="text-[11px] text-ink-3">{naira(wallet.totalCredits * creditValue)}</div>
                    </Link>
                  )}
                </div>
              )}
              <nav aria-label="Mobile" className="grid gap-0.5">
                {links.map((l) => (
                  <NavLink
                    key={l.to}
                    to={l.to}
                    end={l.to === '/'}
                    className={({ isActive }) => `flex items-center gap-3 px-3 py-3 rounded-lg text-[15px] ${isActive ? 'bg-surface-2 text-ink font-semibold' : 'text-ink-2 font-medium'}`}
                  >
                    <l.icon className="w-[18px] h-[18px] text-ink-3" />
                    {l.label}
                  </NavLink>
                ))}
                {user ? (
                  <>
                    {!isPublisherRole(user.role) && (
                      <MobileItem icon={PenTool} label="Start creating" onClick={() => { setMobileOpen(false); startCreating(); }} />
                    )}
                    {extra.map((x) => (
                      <MobileItem key={x.to} icon={x.icon} label={x.label} onClick={() => navigate(x.to)} />
                    ))}
                    <MobileItem icon={UserRound} label="My profile" onClick={() => navigate('/account/profile')} />
                    <MobileItem icon={UserCog} label="Account settings" onClick={() => navigate('/account')} />
                    <MobileItem icon={theme === 'dark' ? Sun : Moon} label={theme === 'dark' ? 'Light mode' : 'Dark mode'} onClick={onToggleTheme} />
                    <MobileItem icon={LogOut} label="Sign out" onClick={async () => { await signOut(); navigate('/'); }} />
                  </>
                ) : (
                  <>
                    <Link to="/#how-it-works" className="flex items-center gap-3 px-3 py-3 rounded-lg text-[15px] font-medium text-ink-2">
                      <Coins className="w-[18px] h-[18px] text-ink-3" />
                      How it works
                    </Link>
                    <MobileItem icon={PenTool} label="Start creating" onClick={() => { setMobileOpen(false); startCreating(); }} />
                    <MobileItem icon={theme === 'dark' ? Sun : Moon} label={theme === 'dark' ? 'Light mode' : 'Dark mode'} onClick={onToggleTheme} />
                    <div className="grid grid-cols-2 gap-2 pt-3">
                      <Button variant="secondary" onClick={() => { setMobileOpen(false); openAuth('login'); }}>
                        Sign in
                      </Button>
                      <Button onClick={() => { setMobileOpen(false); openAuth('register', 'reader'); }}>Create account</Button>
                    </div>
                  </>
                )}
              </nav>
            </div>
          </div>
        )}
      </header>
      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}

function MenuItem({ icon: Icon, label, onClick, danger }: { icon: typeof Menu; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-sm cursor-pointer ${
        danger ? 'text-negative hover:bg-negative-soft' : 'text-ink-2 hover:text-ink hover:bg-surface-2'
      }`}
    >
      <Icon className="w-4 h-4 shrink-0" />
      {label}
    </button>
  );
}

function MobileItem({ icon: Icon, label, onClick }: { icon: typeof Menu; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-3 px-3 py-3 rounded-lg text-left text-[15px] font-medium text-ink-2 cursor-pointer">
      <Icon className="w-[18px] h-[18px] text-ink-3" />
      {label}
    </button>
  );
}

/** The bell shows unread notifications. It checks again on each page change and every two minutes. */
function NotificationBell() {
  const [unread, setUnread] = useState(0);
  const location = useLocation();
  useEffect(() => {
    let live = true;
    const load = () => api.unreadCount().then((r) => live && setUnread(r.unread)).catch(() => undefined);
    load();
    const t = setInterval(load, 120_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [location.pathname]);
  return (
    <Link
      to="/notifications"
      aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
      className="relative inline-flex items-center justify-center w-9 h-9 rounded-md text-ink-2 hover:text-ink hover:bg-surface-2"
    >
      <Bell className="w-[18px] h-[18px]" />
      {unread > 0 && (
        <span className="absolute top-1 right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-gold text-midnight text-[10px] font-bold leading-[17px] text-center tabular-nums">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </Link>
  );
}
