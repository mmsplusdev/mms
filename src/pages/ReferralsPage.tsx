import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { ShareMenu } from '../components/story/ShareMenu.tsx';
import { copyText } from '../lib/clipboard.ts';
import { Alert, Avatar, Badge, Button, Card, EmptyState, errorMessage, Page, PageHeader, Skeleton, Stat, Table } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { date } from '../lib/format.ts';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';
import type { ReferralDashboardData } from '../types/mms.ts';

/** An envelope with two credit tickets sliding out: one for the friend, one for you. */
const ticketPath = (w: number, h: number) => `M0 0 H${w} V${h / 2 - 7} a7 7 0 0 0 0 14 V${h} H0 V${h / 2 + 7} a7 7 0 0 0 0 -14 Z`;

function Ticket({ x, y, angle, fill, label, value }: { x: number; y: number; angle: number; fill: string; label: string; value: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle} 58 38)`}>
      <path d={ticketPath(116, 76)} fill={fill} />
      <path d="M90 7 V69" stroke="#0b1933" strokeOpacity=".28" strokeDasharray="3 4" />
      <text x="13" y="21" fontFamily="IBM Plex Mono, monospace" fontSize="8.5" letterSpacing="1.4" fill="#0b1933" fillOpacity=".65">
        {label}
      </text>
      <text x="11" y="58" fontFamily="Newsreader, Georgia, serif" fontSize="32" fill="#0b1933">
        +{value}
      </text>
      <text x="0" y="0" fontFamily="IBM Plex Mono, monospace" fontSize="9" letterSpacing="1.5" fill="#0b1933" fillOpacity=".7" transform="translate(100 31) rotate(90)">
        CR
      </text>
    </g>
  );
}

function InviteArt({ give, get }: { give: number; get: number }) {
  return (
    <svg viewBox="0 0 300 230" className="w-full max-w-[320px] h-auto" aria-hidden="true">
      <defs>
        <linearGradient id="inv-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ecd48a" />
          <stop offset="1" stopColor="#c99a2e" />
        </linearGradient>
      </defs>
      {/* back of the envelope, flap open */}
      <path d="M30 128 L150 60 L270 128 Z" fill="#0f1f3f" stroke="#ffffff" strokeOpacity=".12" />
      <Ticket x={36} y={62} angle={-9} fill="#f4f1e9" label="FOR A FRIEND" value={give} />
      <Ticket x={148} y={70} angle={7} fill="url(#inv-gold)" label="FOR YOU" value={get} />
      {/* front pocket */}
      <path d="M30 128 L150 178 L270 128 V214 a6 6 0 0 1 -6 6 H36 a6 6 0 0 1 -6 -6 Z" fill="#13254a" stroke="#ffffff" strokeOpacity=".14" />
      <path d="M30 220 L122 166 M270 220 L178 166" stroke="#ffffff" strokeOpacity=".08" />
      <circle cx="150" cy="178" r="11" fill="url(#inv-gold)" />
      <path d="M145 178 l3.5 3.5 l6.5 -7" fill="none" stroke="#0b1933" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ReferralsPage() {
  useDocumentTitle('Refer & earn');
  const [data, setData] = useState<ReferralDashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    api.referrals().then(setData).catch((err) => setError(errorMessage(err)));
  }, []);

  const copy = async (text: string, what: string) => {
    if (await copyText(text)) {
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } else setError('Your browser blocked copying. Select the link and copy it by hand.');
  };

  return (
    <Page>
      <PageHeader eyebrow="Refer & earn" title="Bring a colleague, read for less">
        Friends who join with your link get bonus credits straight away. You earn bonus credits when they make their first purchase.
      </PageHeader>
      {error && (
        <Alert tone="error" className="mb-6">
          {error}
        </Alert>
      )}
      {!data ? (
        !error && <Skeleton className="h-[320px] rounded-2xl" />
      ) : (
        <>
          <section className="relative overflow-hidden rounded-2xl bg-midnight text-paper grain mb-10">
            <div className="absolute inset-0 bg-chart-grid" aria-hidden="true" />
            <div className="relative grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-8 items-center p-6 sm:p-10">
              <div className="min-w-0">
                <div className="eyebrow text-gold">Your invite</div>
                <h2 className="mt-3 text-[30px] sm:text-[38px] leading-[1.08] font-medium text-balance">
                  They get <span className="text-gold-light">{data.referredWelcomeCredits} credits</span>. You get{' '}
                  <span className="text-gold-light">{data.referrerBonusCredits}</span> when they first top up.
                </h2>

                <label htmlFor="ref-link" className="block mt-8 text-[13px] text-mist">
                  Your personal link
                </label>
                <div className="mt-2 flex flex-col sm:flex-row gap-2">
                  <input
                    id="ref-link"
                    readOnly
                    value={data.referralLink}
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-w-0 flex-1 h-12 rounded-md bg-white/[0.06] border border-white/15 px-4 font-mono text-[13px] text-paper focus:outline-none focus:border-gold/70"
                  />
                  <div className="flex gap-2">
                    <Button variant="light" size="lg" onClick={() => copy(data.referralLink, 'link')} className="flex-1 sm:flex-none">
                      {copied === 'link' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied === 'link' ? 'Copied' : 'Copy'}
                    </Button>
                    <div className="flex-1 sm:flex-none [&>div>button]:w-full">
                      <ShareMenu
                        title={`Join me on MMS PLUS and get ${data.referredWelcomeCredits} free reading credits.`}
                        text="MMS PLUS: journalism, research and expert opinion for decision-makers."
                        url={data.referralLink}
                        heading="Share your invite"
                        linkLabel="Your invite link"
                        variant="gold"
                        size="lg"
                      />
                    </div>
                  </div>
                </div>
                <p className="mt-3 text-[13px] text-mist">
                  Or share your code <span className="font-mono font-semibold text-paper tracking-wider">{data.referralCode}</span>. They can enter it when they create an account.
                </p>
              </div>
              <div className="hidden md:flex justify-center">
                <InviteArt give={data.referredWelcomeCredits} get={data.referrerBonusCredits} />
              </div>
            </div>
            <ol className="relative grid sm:grid-cols-3 border-t border-white/10 text-[13px]">
              {[
                ['Share your link', 'Send it to colleagues, your team or your trade association.'],
                ['They join and read', `${data.referredWelcomeCredits} credits land in their wallet the moment they sign up.`],
                ['You get rewarded', `${data.referrerBonusCredits} credits are added to yours after their first top-up.`],
              ].map(([t, d], i) => (
                <li key={t} className="flex gap-3 px-6 sm:px-10 py-5 sm:border-l first:border-l-0 border-white/10 max-sm:border-t max-sm:first:border-t-0">
                  <span className="font-mono text-gold">0{i + 1}</span>
                  <div>
                    <div className="font-semibold text-paper">{t}</div>
                    <div className="mt-0.5 text-mist leading-relaxed">{d}</div>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-10">
            <Stat label="Friends invited" value={data.stats.totalInvited} />
            <Stat label="Rewards earned" value={data.stats.rewardedCount} />
            <Stat label="Waiting for first top-up" value={data.stats.pendingCount} />
            <Stat label="Bonus credits earned" value={data.stats.totalCreditsEarned} accent />
          </div>

          <h2 className="text-[22px] font-medium text-ink mb-4">People you invited</h2>
          {data.referrals.length === 0 ? (
            <Card>
              <EmptyState title="No one has joined with your link yet">When someone signs up with your link or code, you'll see them here and know when your bonus is on its way.</EmptyState>
            </Card>
          ) : (
            <Card className="px-2 sm:px-3 py-1">
              <Table>
                <thead>
                  <tr>
                    <th>Friend</th>
                    <th>Joined</th>
                    <th>Status</th>
                    <th className="text-right">Your bonus</th>
                  </tr>
                </thead>
                <tbody>
                  {data.referrals.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <span className="inline-flex items-center gap-3">
                          <Avatar name={r.referredUserName} size={30} />
                          <span className="font-medium text-ink">{r.referredUserName}</span>
                        </span>
                      </td>
                      <td className="text-ink-3 whitespace-nowrap">{date(r.createdAt)}</td>
                      <td>
                        <Badge tone={r.status === 'rewarded' ? 'green' : 'amber'} dot>
                          {r.status === 'rewarded' ? 'Rewarded' : 'Waiting for first top-up'}
                        </Badge>
                      </td>
                      <td className="text-right font-mono tabular-nums text-ink">{r.referrerBonusCredits ? `+${r.referrerBonusCredits}` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}
        </>
      )}
    </Page>
  );
}
