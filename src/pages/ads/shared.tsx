import { Link } from 'react-router';
import { Megaphone } from 'lucide-react';
import { Badge, statusTone } from '../../components/ui.tsx';
import { CAMPAIGN_STATUS_LABEL, naira } from '../../lib/format.ts';
import type { AdSlot, Campaign } from '../../types/mms.ts';
import type { CheckoutStart } from '../../lib/api.ts';
import { openCheckout } from '../../lib/paystack.ts';

export function CampaignStatusBadge({ status }: { status: Campaign['status'] }) {
  return (
    <Badge tone={status === 'scheduled' ? 'blue' : statusTone(status)} dot>
      {CAMPAIGN_STATUS_LABEL[status] ?? status}
    </Badge>
  );
}

export const VERIFICATION_LABEL: Record<string, string> = {
  unverified: 'Not submitted',
  pending: 'Pending verification',
  verified: 'Verified',
  rejected: 'Changes needed',
  suspended: 'Suspended',
};

export function VerificationBadge({ status }: { status: string }) {
  const tone = status === 'verified' ? 'green' : status === 'pending' ? 'blue' : status === 'rejected' ? 'amber' : status === 'suspended' ? 'red' : 'neutral';
  return (
    <Badge tone={tone} dot>
      {VERIFICATION_LABEL[status] ?? status}
    </Badge>
  );
}

/** Spend against budget, with the remaining amount. */
export function BudgetBar({ campaign }: { campaign: Campaign }) {
  const pct = campaign.budgetNaira ? Math.min(100, (campaign.spentNaira / campaign.budgetNaira) * 100) : 0;
  return (
    <div>
      <div className="flex justify-between text-xs text-ink-3">
        <span>
          <strong className="font-mono text-ink">{naira(campaign.spentNaira)}</strong> of {naira(campaign.budgetNaira)}
        </span>
        <span>{Math.round(pct)}%</span>
      </div>
      <div className="mt-1.5 h-1.5 rounded-full bg-surface-2 overflow-hidden" aria-hidden="true">
        <div className={`h-full rounded-full ${pct >= 80 ? 'bg-caution' : 'bg-brass'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function CampaignRow({ c }: { c: Campaign }) {
  return (
    <tr>
      <td>
        <Link to={`/ads/campaigns/${c.id}`} className="font-medium text-ink hover:underline underline-offset-2">
          {c.name}
        </Link>
        <div className="text-xs text-ink-3 font-mono">{c.ref}</div>
      </td>
      <td>
        <CampaignStatusBadge status={c.status} />
      </td>
      <td className="font-mono tabular-nums text-right">{c.metrics.impressions.toLocaleString('en-NG')}</td>
      <td className="font-mono tabular-nums text-right">{c.metrics.clicks.toLocaleString('en-NG')}</td>
      <td className="font-mono tabular-nums text-right">{c.metrics.ctr.toFixed(2)}%</td>
      <td className="min-w-[180px]">
        <BudgetBar campaign={c} />
      </td>
    </tr>
  );
}

/**
 * What the campaign will look like to readers, drawn from the form as it is
 * filled in. Uses the same label and layout as the live slot.
 */
export function SlotPreview({
  slot,
  compact = false,
}: {
  slot: Pick<AdSlot, 'kind' | 'label' | 'format' | 'headline' | 'body' | 'imageUrl' | 'ctaLabel' | 'advertiserName' | 'cards'> & {
    videoUrl?: string | null;
    articleTitle?: string;
    articleSubtitle?: string;
  };
  /** Phone width, to check how the ad reads on a small screen. */
  compact?: boolean;
}) {
  const media =
    slot.format === 'video' && slot.videoUrl && /\.(mp4|webm)(\?|$)/i.test(slot.videoUrl) ? (
      <video src={slot.videoUrl} poster={slot.imageUrl ?? undefined} muted playsInline controls preload="metadata" className="w-full aspect-[16/9] rounded-lg object-cover bg-surface-2" />
    ) : slot.imageUrl ? (
      <img src={slot.imageUrl} alt="" className="w-full aspect-[16/9] rounded-lg object-cover bg-surface-2" />
    ) : (
      <div className="w-full aspect-[16/9] rounded-lg bg-surface-2 grid place-items-center text-xs text-ink-4">{slot.format === 'video' ? 'Video' : 'Image'}</div>
    );
  return (
    <div className={`rounded-xl border border-line bg-surface overflow-hidden shadow-sm ${compact ? 'max-w-[360px] mx-auto' : ''}`}>
      <div className="px-4 pt-3 flex items-center justify-between gap-2 text-[11.5px]">
        <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-[0.12em] text-ink-3">
          <Megaphone className="w-3 h-3" /> {slot.label}
        </span>
        <span className="text-ink-4 truncate">{slot.kind === 'promotion' || slot.format === 'sponsored_story' ? `Promoted by ${slot.advertiserName}` : slot.advertiserName}</span>
      </div>
      {slot.format === 'carousel' ? (
        <div className="flex gap-3 overflow-x-auto p-4">
          {(slot.cards.length ? slot.cards : [{ imageUrl: '', headline: 'Card headline', clickUrl: '' }]).map((c, i) => (
            <div key={i} className="shrink-0 w-44 rounded-lg ring-1 ring-line overflow-hidden">
              {c.imageUrl ? <img src={c.imageUrl} alt="" className="w-full aspect-[4/3] object-cover" /> : <div className="w-full aspect-[4/3] bg-surface-2" />}
              <div className="p-2.5 text-[13px] font-medium text-ink">{c.headline}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="p-4 grid gap-3">
          {slot.format !== 'text' && media}
          <div>
            <div className="font-serif text-[19px] leading-snug text-ink">{slot.headline || slot.articleTitle || 'Your headline'}</div>
            {(slot.body || slot.articleSubtitle) && <p className="mt-1 text-[13.5px] leading-relaxed text-ink-2">{slot.body || slot.articleSubtitle}</p>}
            <span className="mt-3 inline-flex items-center rounded-md bg-ink text-canvas px-3 py-1.5 text-[12.5px] font-medium">{slot.ctaLabel || 'Learn more'}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Opens Paystack for an advertising payment: the popup when a public key is set, otherwise
 * Paystack's page. Resolves 'cancelled' if the advertiser closes the popup.
 */
export function goToCheckout(start: CheckoutStart, publicKey: string | null | undefined) {
  return openCheckout(start, { publicKey, callbackPath: '/ads/payment-callback' });
}
