import { CREATOR_REVENUE_SHARE, CREATOR_SHARE_PCT } from '../../lib/walletEngine.ts';
/** Small line illustrations for the "how it works" steps. They follow the text colour. */

const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export function SpotTopUp({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 132 96" className={className} aria-hidden="true">
      <rect x="10" y="26" width="76" height="50" rx="7" {...common} />
      <path d="M10 40 H86" {...common} />
      <rect x="20" y="52" width="14" height="10" rx="2" fill="var(--brass)" />
      <path d="M42 57 H60 M42 63 H52" {...common} strokeOpacity=".45" />
      {[70, 61, 52].map((y, i) => (
        <g key={y}>
          <path d={`M90 ${y} v6 a16 5.5 0 0 0 32 0 v-6`} {...common} fill="var(--surface)" />
          <ellipse cx="106" cy={y} rx="16" ry="5.5" {...common} fill={i === 2 ? 'var(--brass)' : 'var(--surface)'} />
        </g>
      ))}
      <circle cx="112" cy="20" r="10" fill="var(--brass)" />
      <path d="M112 15 v10 M107 20 h10" stroke="#0b1933" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function SpotUnlock({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 132 96" className={className} aria-hidden="true">
      <path d="M26 8 H78 L92 22 V88 H26 Z" {...common} />
      <path d="M78 8 V22 H92" {...common} />
      <path d="M36 30 H76 M36 38 H82 M36 46 H70" {...common} />
      <path d="M36 56 H60 M36 64 H54 M36 72 H58" {...common} strokeOpacity=".35" strokeDasharray="2 4" />
      <rect x="72" y="54" width="36" height="28" rx="5" fill="var(--brass)" />
      <path d="M80 54 V45 a10 10 0 0 1 19.5 -3" fill="none" stroke="var(--brass)" strokeWidth="4" strokeLinecap="round" />
      <circle cx="90" cy="66" r="3.2" fill="#0b1933" />
      <path d="M90 68 V73" stroke="#0b1933" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function SpotPayout({ className = '' }: { className?: string }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 132 96" className={className} aria-hidden="true">
      <g transform="translate(40 48) rotate(-90)">
        <circle r={r} fill="none" stroke="currentColor" strokeOpacity=".2" strokeWidth="9" />
        <circle r={r} fill="none" stroke="var(--brass)" strokeWidth="9" strokeDasharray={`${c * CREATOR_REVENUE_SHARE} ${c}`} />
      </g>
      <text x="40" y="53" textAnchor="middle" fontSize="15" fontWeight="600" fill="currentColor" fontFamily="Newsreader Variable, Georgia, serif">
        {CREATOR_SHARE_PCT}%
      </text>
      <path d="M74 48 H92 m-6 -6 l6 6 l-6 6" {...common} />
      <path d="M98 36 L112 28 L126 36 Z" {...common} />
      <path d="M101 40 V58 M108 40 V58 M116 40 V58 M123 40 V58 M97 62 H127" {...common} />
    </svg>
  );
}
