import { Link } from 'react-router';
import { Page } from '../components/ui.tsx';
import { useSession } from '../lib/session.tsx';
import { useDocumentTitle } from '../lib/useDocumentTitle.ts';
import { CREATOR_SHARE_PCT } from '../lib/walletEngine.ts';

/**
 * Terms of Use and Privacy Notice. Written in plain language from the platform's
 * actual rules; the operator should have them reviewed by a Nigerian lawyer
 * (NDPA 2023) before launch.
 */

function Doc({ eyebrow, title, updated, children }: { eyebrow: string; title: string; updated: string; children: React.ReactNode }) {
  return (
    <Page narrow>
      <div className="eyebrow text-brass-ink">{eyebrow}</div>
      <h1 className="mt-3 text-[38px] sm:text-[46px] leading-[1.05] font-medium">{title}</h1>
      <p className="mt-3 text-sm text-ink-3">Last updated {updated}</p>
      <div className="mt-10 space-y-10 text-[15.5px] leading-[1.75] text-ink-2 [&_h2]:font-sans [&_h2]:text-[19px] [&_h2]:font-semibold [&_h2]:text-ink [&_h2]:mb-3 [&_h2]:scroll-mt-24 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5 [&_strong]:text-ink [&_a]:underline [&_a]:underline-offset-2">
        {children}
      </div>
    </Page>
  );
}

export function TermsPage() {
  useDocumentTitle('Terms of Use');
  const { settings } = useSession();
  const refundDays = settings?.refundRequestWindowDays ?? 7;
  const holdDays = settings?.earningsHoldDays ?? 7;
  return (
    <Doc eyebrow="Legal" title="Terms of Use" updated="26 December 2026">
      <section>
        <h2>1. Who we are</h2>
        <p>
          MMS PLUS is a pay-per-read publishing platform for maritime, trade and business intelligence. By creating an account you agree to these terms and to our{' '}
          <Link to="/privacy">Privacy Notice</Link>. You must be at least 18, or have a parent or guardian's permission.
        </p>
      </section>
      <section id="credits">
        <h2>2. Credits and payments</h2>
        <ul>
          <li>You buy reading credits in naira through Paystack. Credits are a prepaid balance for unlocking stories on MMS PLUS. They are not money and cannot be withdrawn or transferred.</li>
          <li>Credits you buy keep the value you paid for them, even if the price of a credit changes later. Credits you buy do not expire.</li>
          <li>Bonus credits (welcome, referral and promotional credits) have no cash value{settings?.promoCreditExpiryDays ? ` and expire ${settings.promoCreditExpiryDays} days after you receive them` : ' and may expire; we tell you before they do'}. Bonus credits are used before purchased credits.</li>
          <li>Unlocking a story charges its listed price once. The story then stays in your library. Free stories cost nothing.</li>
          <li>We never charge your card automatically. There is no subscription.</li>
        </ul>
      </section>
      <section id="refunds">
        <h2>3. Refunds</h2>
        <p>
          If a story you unlocked did not load, or was materially different from its preview, ask for your credits back from the story page within {refundDays} days. An
          editor reviews every request. If a technical fault on our side charged you without opening the story, we return the credits automatically. Payment problems
          (for example, a card charged with no credits added) go through <Link to="/support">Help and support</Link>.
        </p>
      </section>
      <section id="content">
        <h2>4. Content rules</h2>
        <p>Everyone who publishes, comments or advertises on MMS PLUS must not post material that:</p>
        <ul>
          <li>copies someone else's work, photos or video without permission;</li>
          <li>is false or misleading in a way that could cause harm, including invented figures or sources;</li>
          <li>attacks people for who they are, harasses or threatens anyone;</li>
          <li>is illegal in Nigeria, sexual, exploitative, or promotes violence;</li>
          <li>shares someone's private information without consent;</li>
          <li>is spam, a scam, or hidden advertising.</li>
        </ul>
        <p className="mt-3">
          Editors review new stories before they go live. Anyone can report a story, comment or advertisement; copyright owners can report without an account. We may hide,
          remove or take down content that breaks these rules, and suspend accounts that break them repeatedly. You can appeal a decision, and a different editor reviews
          the appeal.
        </p>
      </section>
      <section id="creators">
        <h2>5. Writing for MMS PLUS</h2>
        <ul>
          <li>You keep the copyright in what you publish. You give MMS PLUS a licence to host, display, promote and sell access to it on the platform.</li>
          <li>You confirm you own, or have permission to use, every image, video and file you upload.</li>
          <li>You earn {CREATOR_SHARE_PCT}% of each unlock of your stories, including unlocks made with bonus credits, which MMS PLUS pays for at the current credit value. Earnings become available after {holdDays} days, so that refunds can be handled, and are paid to your Nigerian bank account on the weekly payout day.</li>
          <li>We may reverse earnings for unlocks that are refunded or found to be fraudulent.</li>
        </ul>
      </section>
      <section id="advertising">
        <h2>6. Promotion and advertising</h2>
        <ul>
          <li>Creators can promote their own published stories. Businesses can advertise after we verify the business.</li>
          <li>Every promotion is labelled "Sponsored" and every advertisement is labelled "Advertisement". Editors review campaigns before they run.</li>
          <li>You pay a budget in advance. We charge only for valid impressions, at the price shown when you create the campaign, and never more than your budget. We filter bots, repeat views and other invalid traffic; you are not charged for them.</li>
          <li>Unspent budget returns to your ad balance when a campaign ends or is not approved. Ad balances can be refunded on request, less any amount already spent.</li>
          <li>Advertising payments are separate from reading credits. Ads must be truthful and must not promote anything illegal or anything the content rules forbid.</li>
        </ul>
      </section>
      <section>
        <h2>7. Accounts</h2>
        <p>
          Keep your password safe; you are responsible for activity on your account. We may suspend an account used for fraud, abuse or to break these terms. You can
          download your data or ask us to delete your account at any time from <Link to="/account#privacy">Account settings</Link>.
        </p>
      </section>
      <section>
        <h2>8. Liability</h2>
        <p>
          Stories on MMS PLUS are the views and research of their authors and are not investment, legal or shipping advice. We work to keep the platform available but
          cannot promise it will never be interrupted. Nothing in these terms limits rights you have under Nigerian consumer protection law.
        </p>
      </section>
      <section>
        <h2>9. Contact</h2>
        <p>
          Questions about these terms: <Link to="/support">Help and support</Link>. We will tell you about important changes by email or in your notifications before they
          take effect.
        </p>
      </section>
    </Doc>
  );
}

export function PrivacyPage() {
  useDocumentTitle('Privacy Notice');
  return (
    <Doc eyebrow="Legal" title="Privacy Notice" updated="26 December 2026">
      <section>
        <p>
          This notice explains what personal data MMS PLUS collects, why, how long we keep it, and your rights under the Nigeria Data Protection Act 2023. MMS PLUS is the
          data controller.
        </p>
      </section>
      <section>
        <h2>What we collect</h2>
        <ul>
          <li><strong>Account:</strong> your name, email, password (stored only as a secure hash), role, bio and photo if you add them.</li>
          <li><strong>Payments:</strong> amount, package, reference and status. Card and bank details go to Paystack and never reach our servers.</li>
          <li><strong>Reading:</strong> stories you unlock, save, rate or comment on, writers you follow, and a reading history.</li>
          <li><strong>Creators:</strong> bank name, account number and account name for payouts, and earnings records.</li>
          <li><strong>Advertisers:</strong> business details for verification, campaigns, payments and delivery reports.</li>
          <li><strong>Measurement:</strong> when a story, video or advertisement is viewed. Signed-out visitors are counted with a daily key derived from a one-way hash of their network address and browser, which changes every day and cannot be turned back into the address.</li>
          <li><strong>Security:</strong> sign-in attempts and hashed network addresses, used to stop fraud and abuse.</li>
        </ul>
      </section>
      <section>
        <h2>Why we use it</h2>
        <ul>
          <li>To run your account, sell and deliver the stories you unlock, and pay writers (contract).</li>
          <li>To keep financial records and meet tax and accounting rules (legal obligation).</li>
          <li>To prevent fraud, invalid advertising traffic and abuse (legitimate interest).</li>
          <li>To show writers and advertisers how their work performs, in totals that do not identify you (legitimate interest).</li>
          <li>To send product news by email, only if you opt in (consent). You can opt out at any time.</li>
        </ul>
        <p className="mt-3">We do not sell your personal data. Advertisers never receive your identity; they see totals only.</p>
      </section>
      <section>
        <h2>Who we share it with</h2>
        <ul>
          <li>Paystack, to take payments and send creator payouts.</li>
          <li>Vercel and Neon, which host the website, database and files.</li>
          <li>Resend, which sends our emails.</li>
        </ul>
        <p className="mt-3">Each processes data only on our instructions. Some of them store data outside Nigeria, under contracts that protect it.</p>
      </section>
      <section id="retention">
        <h2>How long we keep it</h2>
        <ul>
          <li><strong>Account and reading data:</strong> while your account is open. Deleted within 30 days of an approved deletion request.</li>
          <li><strong>Payments, credit ledger, earnings, payouts and advertising billing:</strong> six years, as tax and accounting law requires. After account deletion these records are kept without your name or email.</li>
          <li><strong>Measurement events:</strong> up to 25 months, then kept only as totals.</li>
          <li><strong>Security logs and rate limits:</strong> up to 90 days.</li>
          <li><strong>Support conversations:</strong> two years after they are resolved.</li>
        </ul>
      </section>
      <section id="rights">
        <h2>Your rights</h2>
        <p>You can ask to see, correct, download or delete your personal data, object to some uses, and withdraw consent. From Account settings you can:</p>
        <ul>
          <li>download a copy of your data;</li>
          <li>choose which notifications you get;</li>
          <li>ask for your account to be deleted. Unused purchased credits are lost when an account is deleted, so spend them or contact support first.</li>
        </ul>
        <p className="mt-3">
          You can also complain to the Nigeria Data Protection Commission. Contact us first through <Link to="/support">Help and support</Link> and we will try to help.
        </p>
      </section>
      <section>
        <h2>Cookies</h2>
        <p>
          We use one essential cookie to keep you signed in, and your browser's storage to remember light or dark mode. We do not use advertising or tracking cookies.
        </p>
      </section>
    </Doc>
  );
}
