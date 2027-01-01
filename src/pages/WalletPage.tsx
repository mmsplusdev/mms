import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowDownLeft, ArrowUpRight, BookOpen, Clock, Gift, RotateCcw, Send, Settings2, ShoppingBag } from 'lucide-react';
import { CoverArt } from '../components/art/CoverArt.tsx';
import { SpotTopUp, SpotUnlock } from '../components/art/Spots.tsx';
import { BrandMark } from '../components/brand/Logo.tsx';
import { CategoryLabel } from '../components/ArticleCard.tsx';
import { SendCreditsCard } from '../components/SendCreditsCard.tsx';
import { Alert, Badge, Button, buttonClass, Card, EmptyState, errorMessage, Page, PageHeader, Skeleton, statusTone, Table, Tabs } from '../components/ui.tsx';
import { api, type ReaderDashboardData } from '../lib/api.ts';
import { date, dateTime, naira, plural } from '../lib/format.ts';
import { useSession } from '../lib/session.tsx';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';
import type { CreditLedgerEntry, WalletSummary } from '../types/mms.ts';

type Tab = 'library' | 'payments' | 'ledger';

const PAYMENT_LABEL: Record<string, string> = {
  verified: 'Paid',
  pending: 'Waiting for Paystack',
  failed: 'Failed',
  abandoned: 'Not completed',
  refunded: 'Refunded',
};

export function WalletPage() {
  useDocumentTitle('Wallet');
  const { wallet, setWallet, openBuyCredits, settings } = useSession();
  const [data, setData] = useState<ReaderDashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('library');

  useEffect(() => {
    api
      .readerDashboard()
      .then((d) => {
        setData(d);
        setWallet(d.wallet);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [setWallet]);

  const w = data?.wallet ?? wallet;

  const totals = useMemo(() => {
    if (!data) return null;
    const kept = data.unlocks.filter((u) => u.status === 'unlocked');
    return {
      stories: kept.length,
      creditsSpent: kept.reduce((s, u) => s + u.creditsCharged, 0),
      toppedUp: data.paymentHistory.filter((p) => p.status === 'verified').reduce((s, p) => s + p.amountNaira, 0),
      lastTopUp: data.paymentHistory.find((p) => p.status === 'verified')?.createdAt ?? null,
    };
  }, [data]);

  // A typical story costs the cheapest section price; use it to turn credits into "about N stories".
  const typicalStory = settings ? Math.min(...Object.values(settings.categoryCredits)) : 15;

  return (
    <Page>
      <PageHeader eyebrow="Wallet" title="Your reading wallet">
        Credits you buy never expire, and they are used before bonus credits when you unlock a story.
        {settings?.promoCreditExpiryDays ? ` Bonus credits from referrals and promotions expire ${settings.promoCreditExpiryDays} days after they are given.` : ''}
      </PageHeader>

      {w?.promoExpiring && (
        <Alert tone="warning" className="mb-6">
          {w.promoExpiring.credits} bonus {w.promoExpiring.credits === 1 ? 'credit expires' : 'credits expire'} on {date(w.promoExpiring.expiresAt)}. Use{' '}
          {w.promoExpiring.credits === 1 ? 'it' : 'them'} on a story before then.
        </Alert>
      )}
      {w?.isLowBalance && !w.isExhausted && (
        <Alert tone="info" className="mb-6">
          You have {w.totalCredits} credits left, at or below your alert level of {w.lowBalanceThreshold}. Top up to keep reading without interruption.
        </Alert>
      )}

      {error && (
        <Alert tone="error" className="mb-6">
          {error}
        </Alert>
      )}

      <div className="grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-5 mb-12">
        {w ? <BalanceCard wallet={w} typicalStory={typicalStory} onTopUp={openBuyCredits} /> : <Skeleton className="h-[300px] rounded-2xl" />}

        <div className="grid grid-cols-2 gap-3 content-start">
          <MiniStat label="Stories in your library" value={totals ? totals.stories : null} />
          <MiniStat label="Credits spent on reading" value={totals ? totals.creditsSpent : null} />
          <MiniStat label="Topped up so far" value={totals ? naira(totals.toppedUp) : null} />
          <MiniStat label="Last top-up" value={totals ? (totals.lastTopUp ? date(totals.lastTopUp) : 'None yet') : null} small />
          <div className="col-span-2 rounded-xl border border-dashed border-line-2 p-4 flex items-start gap-3">
            <SpotTopUp className="w-16 shrink-0 text-ink-3" />
            <p className="text-[13px] leading-relaxed text-ink-2">
              Each credit is worth <strong className="text-ink">{naira(w?.creditValueNaira ?? settings?.creditValueNaira ?? 10)}</strong>. Pay by card, bank transfer or USSD
              through Paystack. Bonus credits from referrals and promotions sit alongside what you buy.
            </p>
          </div>
        </div>
      </div>

      {w && (
        <div className="mb-12">
          <SendCreditsCard
            wallet={w}
            onSent={(next) => {
              setWallet(next);
              // Refresh the history so the transfer shows straight away.
              api.readerDashboard().then(setData).catch(() => undefined);
            }}
          />
        </div>
      )}

      {!data ? (
        !error && (
          <div className="space-y-3">
            <Skeleton className="h-10 w-80" />
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-20" />
            ))}
          </div>
        )
      ) : (
        <section aria-label="Wallet activity">
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'library', label: 'Library', count: data.unlocks.length },
              { id: 'payments', label: 'Payments', count: data.paymentHistory.length },
              { id: 'ledger', label: 'Credit history' },
            ]}
          />

          {tab === 'library' &&
            (data.unlocks.length === 0 ? (
              <EmptyState
                title="Your library is empty"
                art={<SpotUnlock className="w-32 mx-auto mb-4 text-ink-3" />}
                action={
                  <Link to="/" className={buttonClass('primary')}>
                    Browse stories
                  </Link>
                }
              >
                Stories you unlock stay here, and you can come back to them any time without paying again.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-line border-y border-line">
                {data.unlocks.map((u) => (
                  <li key={u.id} className="group relative flex items-center gap-4 sm:gap-5 py-4">
                    <div className="w-20 sm:w-28 shrink-0 overflow-hidden rounded-md ring-1 ring-line">
                      <CoverArt seed={u.articleId} category={u.category} label={false} className="w-full aspect-[16/10] block" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <CategoryLabel category={u.category} />
                      <Link
                        to={`/articles/${u.articleSlug}`}
                        className="mt-1 block font-serif text-[18px] sm:text-[19px] leading-snug text-ink after:absolute after:inset-0 decoration-brass/70 decoration-2 underline-offset-4 group-hover:underline"
                      >
                        {u.articleTitle}
                      </Link>
                      <div className="mt-1 text-[13px] text-ink-3">
                        {u.authorName} · unlocked {dateTime(u.unlockedAt)}
                      </div>
                    </div>
                    <div className="hidden sm:flex flex-col items-end gap-1.5 shrink-0">
                      <span className="font-mono text-sm tabular-nums text-ink">{u.creditsCharged} cr</span>
                      {u.status === 'refunded' ? <Badge tone="red">Refunded</Badge> : <span className="text-xs text-ink-3">{naira(u.monetaryValueNaira)}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            ))}

          {tab === 'payments' &&
            (data.paymentHistory.length === 0 ? (
              <EmptyState
                title="No payments yet"
                art={<SpotTopUp className="w-32 mx-auto mb-4 text-ink-3" />}
                action={
                  <Button variant="gold" onClick={openBuyCredits}>
                    Top up your wallet
                  </Button>
                }
              >
                Top-ups you make through Paystack show up here with their reference, so you can match them to your bank statement.
              </EmptyState>
            ) : (
              <Card className="px-2 sm:px-3 py-1">
                <Table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Package</th>
                      <th className="text-right">Amount</th>
                      <th>Status</th>
                      <th>Reference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.paymentHistory.map((p) => (
                      <tr key={p.id}>
                        <td className="whitespace-nowrap text-ink-2">{dateTime(p.createdAt)}</td>
                        <td>
                          <div className="font-medium text-ink">{p.packageName ?? 'Credit package'}</div>
                          <div className="text-xs text-ink-3">
                            {p.creditsToGrant} credits{p.bonusCreditsToGrant ? ` + ${p.bonusCreditsToGrant} bonus` : ''} · {p.gatewayChannel ?? p.paymentMethod}
                          </div>
                        </td>
                        <td className="text-right font-mono tabular-nums text-ink">{naira(p.amountNaira)}</td>
                        <td>
                          <Badge tone={statusTone(p.status)} dot>
                            {PAYMENT_LABEL[p.status] ?? p.status}
                          </Badge>
                          {p.status === 'pending' && (
                            <Link
                              to={`/payments/callback?reference=${encodeURIComponent(p.transactionRef)}`}
                              className="block mt-1.5 text-xs font-medium text-brass-ink underline underline-offset-2"
                            >
                              Check again
                            </Link>
                          )}
                          {p.failureReason && <div className="mt-1.5 text-xs text-ink-3 max-w-[220px]">{p.failureReason}</div>}
                        </td>
                        <td className="font-mono text-xs text-ink-3">{p.transactionRef}</td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </Card>
            ))}

          {tab === 'ledger' &&
            (data.ledger.length === 0 ? (
              <EmptyState title="No credit movements yet">Every top-up, unlock, bonus and refund will be listed here with your balance after it.</EmptyState>
            ) : (
              <Card className="px-2 sm:px-3 py-1">
                <Table>
                  <thead>
                    <tr>
                      <th>What happened</th>
                      <th>When</th>
                      <th className="text-right">Change</th>
                      <th className="text-right">Balance after</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.ledger.map((l) => {
                      const delta = l.deltaPurchased + l.deltaPromo;
                      return (
                        <tr key={l.id}>
                          <td>
                            <div className="flex items-start gap-3">
                              <LedgerIcon type={l.entryType} />
                              <div className="min-w-0">
                                <div className="text-ink">{l.description}</div>
                                {l.deltaPromo !== 0 && l.deltaPurchased !== 0 && (
                                  <div className="text-xs text-ink-3">
                                    {l.deltaPurchased} purchased, {l.deltaPromo} bonus
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap text-ink-3">{dateTime(l.createdAt)}</td>
                          <td className={`text-right font-mono tabular-nums ${delta < 0 ? 'text-negative' : 'text-positive'}`}>
                            {delta > 0 ? '+' : ''}
                            {delta}
                          </td>
                          <td className="text-right font-mono tabular-nums text-ink">{l.balancePurchasedAfter + l.balancePromoAfter}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
              </Card>
            ))}
        </section>
      )}
    </Page>
  );
}

function BalanceCard({ wallet, typicalStory, onTopUp }: { wallet: WalletSummary; typicalStory: number; onTopUp: () => void }) {
  const total = wallet.totalCredits;
  const purchasedPct = total > 0 ? (wallet.purchasedCredits / total) * 100 : 0;
  const stories = Math.floor(total / Math.max(1, typicalStory));

  return (
    <section aria-label="Balance" className="relative overflow-hidden rounded-2xl bg-midnight text-paper grain shadow-[0_24px_60px_-30px_rgb(11_25_51/0.7)]">
      <div className="absolute inset-0 bg-chart-grid" aria-hidden="true" />
      <div className="absolute -right-16 -top-24 w-80 h-80 rounded-full bg-gold/10 blur-3xl" aria-hidden="true" />
      <BrandMark className="absolute -right-6 -bottom-14 w-56 h-auto opacity-[0.07]" />

      <div className="relative p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4">
          <span className="eyebrow text-gold">Reading balance</span>
          <span className="font-mono text-[11px] tracking-wider text-mist">1 CR = {naira(wallet.creditValueNaira)}</span>
        </div>

        <div className="mt-7 flex items-baseline gap-3">
          <span className="font-serif text-[64px] sm:text-[80px] leading-[0.9] tabular-nums tracking-tight">{total.toLocaleString('en-NG')}</span>
          <span className="text-lg text-mist">credits</span>
        </div>
        <p className="mt-3 text-sm text-mist">
          {total === 0 ? 'Your wallet is empty. Top up to unlock your next story.' : `Enough for about ${plural(Math.max(stories, 0), 'story', 'stories')} at ${typicalStory} credits each.`}
          {wallet.isLowBalance && <span className="ml-1.5 text-gold-light">Running low.</span>}
        </p>

        <div className="mt-7">
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden flex" aria-hidden="true">
            <span className="h-full bg-gold" style={{ width: `${purchasedPct}%` }} />
            <span className="h-full bg-gold-light/45" style={{ width: `${total > 0 ? 100 - purchasedPct : 0}%` }} />
          </div>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-gold" aria-hidden="true" />
              <dt className="text-mist">Purchased</dt>
              <dd className="font-mono tabular-nums">{wallet.purchasedCredits}</dd>
              <dd className="text-mist">({naira(wallet.monetaryEquivalentNaira)})</dd>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-gold-light/60" aria-hidden="true" />
              <dt className="text-mist">Bonus</dt>
              <dd className="font-mono tabular-nums">{wallet.promoCredits}</dd>
            </div>
          </dl>
        </div>

        <div className="mt-8 flex flex-wrap gap-2.5">
          <Button variant="gold" size="lg" onClick={onTopUp}>
            Top up credits
          </Button>
          <Link to="/" className={buttonClass('outlineLight', 'lg')}>
            Find something to read
          </Link>
        </div>
      </div>
    </section>
  );
}

function MiniStat({ label, value, small = false }: { label: string; value: ReactNode | null; small?: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <div className="text-[12.5px] text-ink-3">{label}</div>
      {value === null ? (
        <Skeleton className="mt-2.5 h-6 w-16" />
      ) : (
        <div className={`mt-2 font-semibold tracking-tight text-ink ${small ? 'text-lg' : 'text-[26px] leading-none'}`}>{value}</div>
      )}
    </div>
  );
}

const LEDGER_ICONS: Record<CreditLedgerEntry['entryType'], { Icon: typeof BookOpen; cls: string }> = {
  purchase: { Icon: ShoppingBag, cls: 'bg-positive-soft text-positive' },
  promo_grant: { Icon: Gift, cls: 'bg-brass-soft text-brass-ink' },
  article_unlock: { Icon: BookOpen, cls: 'bg-surface-2 text-ink-2' },
  refund_restore: { Icon: RotateCcw, cls: 'bg-info-soft text-info' },
  admin_adjustment: { Icon: Settings2, cls: 'bg-caution-soft text-caution' },
  promo_expiry: { Icon: Clock, cls: 'bg-surface-2 text-ink-3' },
  platform_error_restore: { Icon: RotateCcw, cls: 'bg-info-soft text-info' },
  transfer_out: { Icon: Send, cls: 'bg-surface-2 text-ink-2' },
  transfer_in: { Icon: ArrowDownLeft, cls: 'bg-positive-soft text-positive' },
};

function LedgerIcon({ type }: { type: CreditLedgerEntry['entryType'] }) {
  const { Icon, cls } = LEDGER_ICONS[type] ?? { Icon: ArrowUpRight, cls: 'bg-surface-2 text-ink-2' };
  return (
    <span className={`mt-0.5 inline-flex items-center justify-center w-7 h-7 rounded-full shrink-0 ${cls}`} aria-hidden="true">
      <Icon className="w-3.5 h-3.5" />
    </span>
  );
}
