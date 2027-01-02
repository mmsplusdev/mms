import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Link, Outlet, Route, Routes, useLocation } from 'react-router';
import { MailWarning, UserRound, X } from 'lucide-react';
import { AuthModal } from './components/AuthModal.tsx';
import { BuyCreditsModal } from './components/BuyCreditsModal.tsx';
import { DashboardLayout } from './components/DashboardLayout.tsx';
import { StartCreatingModal } from './components/StartCreatingModal.tsx';
import { TopBar } from './components/TopBar.tsx';
import { BrandLogo, BrandMark } from './components/brand/Logo.tsx';
import { Button, buttonClass, EmptyState, Page, Spinner } from './components/ui.tsx';
import { api } from './lib/api.ts';
import { getCategoryTheme } from './lib/categoryTheme.ts';
import { isPublisherRole, SessionProvider, useSession } from './lib/session.tsx';
import { CREATOR_SHARE_PCT } from './lib/walletEngine.ts';
import { ToastProvider } from './components/Toast.tsx';
import { OFFICIAL_DOMAIN } from './lib/walletEngine.ts';
import { AboutPage } from './pages/AboutPage.tsx';
import { AccountPage, ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage } from './pages/AccountPages.tsx';
import { AuthorPage } from './pages/AuthorPage.tsx';
import { BookmarksPage } from './pages/BookmarksPage.tsx';
import { CatalogPage } from './pages/CatalogPage.tsx';
import { HistoryPage, NotificationsPage, SupportPage, SupportTicketPage } from './pages/EngagementPages.tsx';
import { PrivacyPage, TermsPage } from './pages/LegalPages.tsx';
import { PaymentCallbackPage } from './pages/PaymentCallbackPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';
import { ReferralsPage } from './pages/ReferralsPage.tsx';
import { WalletPage } from './pages/WalletPage.tsx';
import { profileReminderSnoozed, snoozeProfileReminder } from './lib/profile.ts';
import { ARTICLE_CATEGORIES, type Permission, type UserRole } from './types/mms.ts';

// Loaded on demand: the article reader (Markdown renderer) and the writer and admin screens.
const ArticlePage = lazy(() => import('./pages/ArticlePage.tsx').then((m) => ({ default: m.ArticlePage })));
const AdminPage = lazy(() => import('./pages/admin/AdminPage.tsx').then((m) => ({ default: m.AdminPage })));
const EditorialPage = lazy(() => import('./pages/admin/EditorialPage.tsx').then((m) => ({ default: m.EditorialPage })));
const StudioPage = lazy(() => import('./pages/StudioPage.tsx').then((m) => ({ default: m.StudioPage })));
const ArticleEditorPage = lazy(() => import('./pages/ArticleEditorPage.tsx').then((m) => ({ default: m.ArticleEditorPage })));
const AdsPage = lazy(() => import('./pages/ads/AdsPage.tsx').then((m) => ({ default: m.AdsPage })));
const CampaignPage = lazy(() => import('./pages/ads/CampaignPage.tsx').then((m) => ({ default: m.CampaignPage })));
const CampaignEditorPage = lazy(() => import('./pages/ads/CampaignEditorPage.tsx').then((m) => ({ default: m.CampaignEditorPage })));
const EmailPreferencesPage = lazy(() => import('./pages/EmailPreferencesPage.tsx').then((m) => ({ default: m.EmailPreferencesPage })));
const PremiumPage = lazy(() => import('./pages/PremiumPage.tsx').then((m) => ({ default: m.PremiumPage })));
const PremiumCallbackPage = lazy(() => import('./pages/PremiumCallbackPage.tsx').then((m) => ({ default: m.PremiumCallbackPage })));
const ReceiptPage = lazy(() => import('./pages/ReceiptPage.tsx').then((m) => ({ default: m.ReceiptPage })));
const AdsPaymentCallbackPage = lazy(() => import('./pages/ads/AdsPaymentCallbackPage.tsx').then((m) => ({ default: m.AdsPaymentCallbackPage })));

export default function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <ToastProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<CatalogPage />} />
            <Route path="articles/:slug" element={<ArticlePage />} />
            <Route path="authors/:id" element={<AuthorPage />} />
            <Route path="payments/callback" element={<PaymentCallbackPage />} />
            <Route path="verify-email" element={<VerifyEmailPage />} />
            <Route path="email/preferences" element={<EmailPreferencesPage />} />
            <Route path="forgot-password" element={<ForgotPasswordPage />} />
            <Route path="reset-password" element={<ResetPasswordPage />} />
            <Route path="about" element={<AboutPage />} />
            <Route path="terms" element={<TermsPage />} />
            <Route path="privacy" element={<PrivacyPage />} />
            <Route element={<RequireAuth />}>
              {/* The signed-in dashboard: a menu down the left, the page on the right. */}
              <Route element={<DashboardLayout />}>
                <Route path="wallet" element={<WalletPage />} />
                <Route path="bookmarks" element={<BookmarksPage />} />
                <Route path="referrals" element={<ReferralsPage />} />
                <Route path="account" element={<AccountPage />} />
                <Route path="account/profile" element={<ProfilePage />} />
                <Route path="notifications" element={<NotificationsPage />} />
                <Route path="history" element={<HistoryPage />} />
                <Route path="support" element={<SupportPage />} />
                <Route path="support/:id" element={<SupportTicketPage />} />
                <Route path="ads" element={<AdsPage />} />
                <Route path="ads/new" element={<CampaignEditorPage />} />
                <Route path="ads/campaigns/:id" element={<CampaignPage />} />
                <Route path="ads/campaigns/:id/edit" element={<CampaignEditorPage />} />
                <Route path="premium" element={<PremiumPage />} />
                <Route element={<RequireAuth roles={['creator', 'publisher', 'admin']} />}>
                  <Route path="studio" element={<StudioPage />} />
                </Route>
              </Route>
              <Route path="ads/payment-callback" element={<AdsPaymentCallbackPage />} />
              <Route path="premium/payment-callback" element={<PremiumCallbackPage />} />
              <Route path="receipts/:ref" element={<ReceiptPage />} />
            </Route>
            {/* Writing gets the full width of the screen. */}
            <Route element={<RequireAuth roles={['creator', 'publisher', 'admin']} />}>
              <Route path="studio/articles/new" element={<ArticleEditorPage />} />
              <Route path="studio/articles/:id/edit" element={<ArticleEditorPage />} />
            </Route>
            <Route element={<RequireAuth staff />}>
              <Route path="admin" element={<AdminPage />} />
            </Route>
            <Route element={<RequireAuth permission="moderation" />}>
              <Route path="editorial" element={<EditorialPage />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
        </ToastProvider>
      </SessionProvider>
    </BrowserRouter>
  );
}

function useTheme() {
  // Light is the default; dark only when the visitor has switched to it.
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (window.localStorage.getItem('mmsplus_theme') === 'dark' ? 'dark' : 'light'));
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('mmsplus_theme', theme);
  }, [theme]);
  return { theme, toggle: useCallback(() => setTheme((t) => (t === 'light' ? 'dark' : 'light')), []) };
}

/** Scrolls to the top on page changes, or to the #section in the address. */
function useScrollManager() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0);
      return;
    }
    let tries = 0;
    const find = () => {
      const el = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else if (tries++ < 20) setTimeout(find, 50);
    };
    find();
  }, [pathname, hash]);
}

function Layout() {
  const { theme, toggle } = useTheme();
  useScrollManager();

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:z-[60] focus:m-3 focus:rounded-md focus:bg-surface focus:px-4 focus:py-2 focus:shadow-lg">
        Skip to content
      </a>
      <TopBar theme={theme} onToggleTheme={toggle} />
      <VerifyEmailBanner />
      <ProfileReminder />
      <main id="main" className="flex-1">
        <Suspense fallback={<Page><Spinner /></Page>}>
          <Outlet />
        </Suspense>
      </main>
      <Footer />
      <AuthModal />
      <BuyCreditsModal />
      <StartCreatingModal />
    </div>
  );
}

function RequireAuth({ roles, staff = false, permission }: { roles?: UserRole[]; staff?: boolean; permission?: Permission }) {
  const { user, loading, openAuth, startCreating } = useSession();
  if (loading) return <Page><Spinner /></Page>;
  if (!user) {
    return (
      <Page narrow>
        <EmptyState
          title="Sign in to continue"
          action={
            <div className="flex gap-2">
              <Button onClick={() => openAuth('login')}>Sign in</Button>
              <Button variant="secondary" onClick={() => openAuth('register', 'reader')}>
                Create a free account
              </Button>
            </div>
          }
        >
          Your wallet, saved stories and referrals live in your MMS PLUS account.
        </EmptyState>
      </Page>
    );
  }
  if ((staff && !user.permissions.length) || (permission && !user.permissions.includes(permission))) {
    return (
      <Page narrow>
        <EmptyState title="For the MMS PLUS team">This area is only open to MMS PLUS staff: editors, finance and administrators.</EmptyState>
      </Page>
    );
  }
  if (roles && !roles.includes(user.role)) {
    const adminOnly = roles.length === 1 && roles[0] === 'admin';
    return (
      <Page narrow>
        <EmptyState
          title={adminOnly ? 'For the MMS PLUS team' : 'Start creating to open your studio'}
          action={
            !isPublisherRole(user.role) && !adminOnly ? (
              <Button variant="gold" onClick={() => startCreating()}>
                Start creating
              </Button>
            ) : undefined
          }
        >
          {adminOnly
            ? 'This area is only open to platform administrators.'
            : 'Your account is set up for reading. Switch it to a creator account in one step to write, upload videos and earn. Your wallet and library stay as they are.'}
        </EmptyState>
      </Page>
    );
  }
  return <Outlet />;
}

/** Until the profile is filled in, a quiet reminder under the top bar. "Not now" hides it for a week. */
function ProfileReminder() {
  const { user } = useSession();
  const { pathname } = useLocation();
  const [, setHidden] = useState(0);
  if (!user || user.profileCompleted || !user.emailVerified || pathname === '/account/profile' || profileReminderSnoozed(user.id)) return null;
  return (
    <div className="bg-surface border-b border-line text-[13px] text-ink">
      <div className="max-w-page mx-auto px-5 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="inline-flex items-center gap-2">
          <UserRound className="w-4 h-4 text-brass-ink shrink-0" />
          <span>Complete your profile: add a photo and a short biography so {isPublisherRole(user.role) ? 'readers and editors' : 'the community'} know who you are.</span>
        </span>
        <span className="flex items-center gap-3">
          <Link to="/account/profile" className="font-semibold text-ink underline underline-offset-2 decoration-gold">
            Complete my profile
          </Link>
          <button
            type="button"
            aria-label="Remind me later"
            title="Remind me later"
            onClick={() => {
              snoozeProfileReminder(user.id);
              setHidden((n) => n + 1);
            }}
            className="p-1 rounded text-ink-3 hover:text-ink hover:bg-surface-2 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </span>
      </div>
    </div>
  );
}

function VerifyEmailBanner() {
  const { user } = useSession();
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  if (!user || user.emailVerified) return null;
  const resend = async () => {
    setState('sending');
    try {
      await api.resendVerification();
      setState('sent');
    } catch {
      setState('error');
    }
  };
  return (
    <div className="bg-caution-soft border-b border-caution/20 text-[13px] text-ink">
      <div className="max-w-page mx-auto px-5 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="inline-flex items-center gap-2">
          <MailWarning className="w-4 h-4 text-caution shrink-0" />
          <span>
            Confirm your email address <span className="font-medium">({user.email})</span> to buy credits, publish and get paid.
          </span>
        </span>
        {state === 'sent' ? (
          <span className="font-semibold text-positive">New link sent. Check your inbox.</span>
        ) : (
          <button type="button" onClick={resend} disabled={state === 'sending'} className="font-semibold text-ink underline underline-offset-2 decoration-caution/60 cursor-pointer disabled:opacity-60">
            {state === 'error' ? 'Couldn’t send. Try again' : state === 'sending' ? 'Sending…' : 'Resend the link'}
          </button>
        )}
      </div>
    </div>
  );
}

function Footer() {
  const { user, startCreating, openBuyCredits, settings } = useSession();
  const year = new Date().getFullYear();
  const writer = isPublisherRole(user?.role);
  const linkClass = 'text-[14px] text-mist hover:text-paper transition-colors';
  return (
    <footer className="grain bg-midnight text-mist mt-16">
      <div className="max-w-page mx-auto px-5 sm:px-8 pt-16 pb-10 grid gap-10 sm:grid-cols-2 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <Link to="/" aria-label="MMS PLUS home" className="inline-block">
            <BrandLogo className="w-[190px] h-auto" />
          </Link>
          <p className="mt-5 max-w-sm text-[14px] leading-relaxed">
            News. Intelligence. Research. MMS Plus is an AI-powered publishing and media platform for writers, creators, storytellers and journalists. Your
            stories, your voice, your earnings: writers keep {CREATOR_SHARE_PCT}% of every paid read.
          </p>
          <Link to="/about" className="mt-4 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-gold-light hover:text-paper transition-colors">
            About MMS PLUS <span aria-hidden="true">→</span>
          </Link>
          <p className="mt-6 font-mono text-[11px] tracking-[0.14em] text-mist/70">LAGOS · 6.45°N 3.39°E</p>
        </div>
        <FooterColumn title="Sections" className="lg:col-span-3">
          {ARTICLE_CATEGORIES.map((c) => (
            <Link key={c} to={`/?category=${encodeURIComponent(c)}`} className={linkClass}>
              {getCategoryTheme(c).short}
            </Link>
          ))}
        </FooterColumn>
        <FooterColumn title="Readers" className="lg:col-span-2">
          <Link to="/#how-it-works" className={linkClass}>
            How it works
          </Link>
          <button type="button" onClick={openBuyCredits} className={`${linkClass} text-left cursor-pointer`}>
            Buy credits
          </button>
          <Link to="/bookmarks" className={linkClass}>
            Saved stories
          </Link>
          <Link to="/referrals" className={linkClass}>
            Refer &amp; earn
          </Link>
          <Link to="/support" className={linkClass}>
            Help and support
          </Link>
        </FooterColumn>
        <FooterColumn title="Writers" className="lg:col-span-3">
          {writer ? (
            <Link to="/studio" className={linkClass}>
              Creator studio
            </Link>
          ) : (
            <button type="button" onClick={() => startCreating()} className={`${linkClass} text-left cursor-pointer`}>
              Write for MMS PLUS
            </button>
          )}
          <span className="text-[14px]">Keep {CREATOR_SHARE_PCT}% of every paid read</span>
          <span className="text-[14px]">Payouts every {settings?.withdrawalDay ?? 'Thursday'}</span>
          <Link to="/ads" className={linkClass}>
            Advertise on MMS PLUS
          </Link>
        </FooterColumn>
      </div>
      <div className="border-t border-white/10">
        <div className="max-w-page mx-auto px-5 sm:px-8 py-5 flex flex-wrap items-center justify-between gap-3 text-[12.5px] text-mist/80">
          <span>© {year} MMS PLUS · {OFFICIAL_DOMAIN.replace(/^https?:\/\//, '')}</span>
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            <Link to="/about" className="hover:text-paper">
              About us
            </Link>
            <Link to="/terms" className="hover:text-paper">
              Terms of Use
            </Link>
            <Link to="/privacy" className="hover:text-paper">
              Privacy Notice
            </Link>
            <span>Payments secured by Paystack · Prices in Nigerian naira</span>
          </span>
        </div>
      </div>
    </footer>
  );
}

function FooterColumn({ title, children, className = '' }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <div className="eyebrow text-gold-light/80 mb-4">{title}</div>
      <div className="flex flex-col gap-2.5 items-start">{children}</div>
    </div>
  );
}

function NotFound() {
  return (
    <Page narrow>
      <div className="flex justify-center pt-6">
        <span className="inline-flex rounded-2xl bg-midnight p-5 shadow-[0_24px_50px_-30px_rgb(11_25_51/0.7)]">
          <BrandMark className="h-16 w-auto" />
        </span>
      </div>
      <EmptyState
        title="This page is off the chart"
        action={
          <Link to="/" className={buttonClass('primary')}>
            Back to stories
          </Link>
        }
      >
        The link may be broken, or the story may have been moved or archived.
      </EmptyState>
    </Page>
  );
}
