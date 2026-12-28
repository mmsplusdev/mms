import { useEffect, useId, useState } from 'react';

/**
 * The hero illustration: the front page of MMS PLUS Newspapers with the visitor's own
 * story as the lead, a reader unlocking it, and the writer's share on its way to them.
 * Pure SVG drawn in code, so it stays sharp at any size and follows the site theme.
 */

const VW = 640;
const VH = 472;
/** The earnings card shows what this many reads of the lead story would pay the writer. */
const EXAMPLE_READS = 1000;

/** ₦160000 → "₦160k". */
function compactNaira(n: number) {
  if (n >= 1_000_000) return `₦${+(n / 1_000_000).toFixed(1)}m`;
  if (n >= 1000) return `₦${+(n / 1000).toFixed(1)}k`;
  return `₦${n}`;
}

const LIGHT = {
  sheet: '#FFFDF8',
  sheetBack: '#F7F2E6',
  sheetEdge: '#A9842A',
  ink: '#0B1933',
  ink2: '#3F5675',
  ink3: '#6B7A90',
  bar: '#0B1933',
  barOpacity: 0.12,
  gold: '#8C6A1C',
  goldFill: '#D4AF37',
  skyTop: '#F3E2B3',
  skyBottom: '#FBF7EC',
  city: '#0B1933',
  water: '#E1E9F2',
  chart: '#0B1933',
  chartOpacity: 0.16,
  positive: '#1F7A4D',
  positiveSoft: '#E2F1E8',
  unlockBg: '#FFFFFF',
  unlockEdge: '#E7E0CF',
  iconBg: '#F5ECD2',
  payBg: '#0B1933',
  payLabel: '#ECD48A',
  payText: '#F4F1E9',
  payMuted: '#A9B5C9',
  coin: '#D4AF37',
  coinText: '#0B1933',
};

const DARK: typeof LIGHT = {
  sheet: '#10244A',
  sheetBack: '#0D1D3D',
  sheetEdge: '#D4AF37',
  ink: '#F4F1E9',
  ink2: '#C9D2E0',
  ink3: '#A9B5C9',
  bar: '#A9B5C9',
  barOpacity: 0.22,
  gold: '#ECD48A',
  goldFill: '#D4AF37',
  skyTop: '#0A1730',
  skyBottom: '#2B4372',
  city: '#050B16',
  water: '#0A1730',
  chart: '#A9B5C9',
  chartOpacity: 0.32,
  positive: '#7ED3A4',
  positiveSoft: '#143A33',
  unlockBg: '#132A52',
  unlockEdge: '#2A4675',
  iconBg: '#1F3A6B',
  payBg: '#D4AF37',
  payLabel: '#0B1933',
  payText: '#0B1933',
  payMuted: '#2B3A55',
  coin: '#0B1933',
  coinText: '#ECD48A',
};

const SERIF = '"Newsreader Variable", "Iowan Old Style", Georgia, serif';
const SANS = '"Schibsted Grotesk Variable", system-ui, sans-serif';
const MONO = '"IBM Plex Mono", ui-monospace, monospace';

/** Widths and heights of the skyline in the lead photo, left to right. */
const SKYLINE: Array<[number, number]> = [
  [14, 30], [10, 44], [18, 26], [12, 52], [20, 36], [8, 24], [16, 60], [12, 40], [22, 30], [10, 48],
  [14, 34], [18, 22], [12, 56], [16, 38], [20, 28], [10, 42], [14, 30], [12, 26], [18, 36], [12, 20],
];

/** Lays buildings side by side from x0, scaled to height `k`, standing on `base`. */
function skyline(x0: number, base: number, k: number, list: Array<[number, number]>) {
  let x = x0;
  return list.map(([w, h]) => {
    const b = { x, y: base - h * k, w: w - 1.5, h: h * k };
    x += w;
    return b;
  });
}

/** Follows the site theme, which is a `dark` class on the root element. */
function useIsDark() {
  const [dark, setDark] = useState(() => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));
  useEffect(() => {
    const root = document.documentElement;
    const obs = new MutationObserver(() => setDark(root.classList.contains('dark')));
    obs.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return dark;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    setReduced(mq.matches);
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

/** Placeholder text: rows of rounded bars, the last one shorter. */
function Lines({ x, y, w, n, gap = 10, color, opacity }: { x: number; y: number; w: number; n: number; gap?: number; color: string; opacity: number }) {
  const widths = [1, 0.95, 1, 0.9, 0.98, 0.93, 1, 0.96];
  return (
    <g fill={color} opacity={opacity}>
      {Array.from({ length: n }, (_, i) => (
        <rect key={i} x={x} y={y + i * gap} width={w * (i === n - 1 ? 0.58 : widths[i % widths.length])} height="3.2" rx="1.6" />
      ))}
    </g>
  );
}

function Kicker({ x, y, children, color }: { x: number; y: number; children: string; color: string }) {
  return (
    <text x={x} y={y} fill={color} fontFamily={MONO} fontSize="7.5" fontWeight="500" letterSpacing="1.3">
      {children}
    </text>
  );
}

export function HeroFrontPage({
  storyCredits,
  writerShareNaira,
  payoutDay,
  className = '',
}: {
  /** What a reader pays to unlock the lead story, in credits. */
  storyCredits: number;
  /** The writer's share of one unlock, in naira. */
  writerShareNaira: number;
  payoutDay: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const id = (s: string) => `${s}-${uid}`;
  const c = useIsDark() ? DARK : LIGHT;
  const reduced = useReducedMotion();
  const today = new Date()
    .toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' })
    .replace(',', '')
    .toUpperCase();

  // Sheet and its columns.
  const SX = 24;
  const SY = 16;
  const SW = 500;
  const SH = 440;
  const L = SX + 28; // left content edge
  const R = SX + SW - 28; // right content edge
  const MID = 348; // rule between the lead and the side column
  const CX = MID + 8; // side column
  const CW = R - CX;
  const LW = MID - 8 - L; // lead width
  const flow = 'M244,422 C322,424 396,338 474,252';
  const back = skyline(L - 6, 320, 0.95, [...SKYLINE].reverse());
  const front = skyline(L, 320, 0.6, SKYLINE);

  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} className={className} role="img" aria-labelledby={id('t')}>
      <title id={id('t')}>
        Illustration: the front page of MMS PLUS Newspapers with your story as the lead, a reader unlocking it, and your share being paid to you
      </title>
      <defs>
        <linearGradient id={id('sky')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c.skyTop} />
          <stop offset="1" stopColor={c.skyBottom} />
        </linearGradient>
        <pattern id={id('dots')} width="5" height="5" patternUnits="userSpaceOnUse">
          <circle cx="1.25" cy="1.25" r="0.7" fill={c.ink} opacity="0.08" />
        </pattern>
        <clipPath id={id('photo')}>
          <rect x={L} y={242} width={LW} height={92} rx="2" />
        </clipPath>
        <filter id={id('lift')} x="-20%" y="-30%" width="140%" height="170%">
          <feDropShadow dx="0" dy="10" stdDeviation="12" floodColor="#0B1933" floodOpacity="0.18" />
        </filter>
        <marker id={id('arrow')} viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M1,1 L7,4 L1,7" fill="none" stroke={c.goldFill} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      </defs>

      {/* The sheet, with a second one behind it */}
      <rect x={SX + 10} y={SY + 8} width={SW} height={SH} rx="6" fill={c.sheetBack} stroke={c.sheetEdge} strokeOpacity="0.22" transform={`rotate(1.4 ${SX + SW / 2} ${SY + SH / 2})`} />
      <rect x={SX} y={SY} width={SW} height={SH} rx="6" fill={c.sheet} stroke={c.sheetEdge} strokeOpacity="0.35" />

      {/* Masthead */}
      <g fontFamily={MONO} fontSize="7" letterSpacing="1.1" fill={c.ink3}>
        <text x={L} y={40}>
          VOL. 1 · LAGOS
        </text>
        <text x={(L + R) / 2} y={40} textAnchor="middle">
          READ · ENGAGE · MONETIZE
        </text>
        <text x={R} y={40} textAnchor="end">
          {today}
        </text>
      </g>
      <line x1={L} y1={48} x2={R} y2={48} stroke={c.ink} strokeOpacity="0.25" />
      <text x={(L + R) / 2} y={88} textAnchor="middle" fontFamily={SERIF} fontSize="40" fill={c.ink} letterSpacing="-0.6">
        MMS PLUS{' '}
        <tspan fontStyle="italic" fill={c.gold}>
          Newspapers
        </tspan>
      </text>
      <rect x={L} y={100} width={R - L} height="2" fill={c.ink} />
      <line x1={L} y1={105.5} x2={R} y2={105.5} stroke={c.ink} strokeOpacity="0.5" />
      <text x={(L + R) / 2} y={119} textAnchor="middle" fontFamily={MONO} fontSize="7" letterSpacing="1.5" fill={c.ink2}>
        FINANCE · ENERGY · MARITIME · AVIATION · POLITICS · EDUCATION · SPORTS
      </text>
      <line x1={L} y1={127} x2={R} y2={127} stroke={c.ink} strokeOpacity="0.25" />
      <line x1={MID} y1={140} x2={MID} y2={440} stroke={c.ink} strokeOpacity="0.14" />

      {/* Lead story: yours */}
      <Kicker x={L} y={151} color={c.gold}>
        LEAD STORY · SPECIAL REPORT
      </Kicker>
      <g>
        <rect x={MID - 8 - 92} y={140} width="92" height="17" rx="8.5" fill={c.positiveSoft} />
        <path d={`M${MID - 8 - 82},148.6 l2.6,2.6 l4.8,-5.2`} fill="none" stroke={c.positive} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <text x={MID - 8 - 70} y={151.6} fontFamily={SANS} fontSize="8" fontWeight="600" fill={c.positive}>
          Editor reviewed
        </text>
      </g>
      <text fontFamily={SERIF} fontSize="30" fill={c.ink} letterSpacing="-0.5">
        <tspan x={L} y={182}>
          Your story, on
        </tspan>
        <tspan x={L} y={213} fontStyle="italic" fill={c.gold}>
          the front page.
        </tspan>
      </text>
      <text x={L} y={232} fontFamily={SANS} fontSize="8.5" fill={c.ink3}>
        By you · 6 min read · {storyCredits} credits to unlock
      </text>

      <g clipPath={`url(#${id('photo')})`}>
        <rect x={L} y={242} width={LW} height={92} fill={`url(#${id('sky')})`} />
        <circle cx={L + LW * 0.74} cy={268} r="15" fill={c.goldFill} opacity="0.95" />
        <g fill={c.city} opacity="0.2">
          {back.map((b, i) => (
            <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} />
          ))}
        </g>
        <g fill={c.city} opacity="0.82">
          {front.map((b, i) => (
            <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} />
          ))}
          {front
            .filter((b) => b.h > 30)
            .map((b, i) => (
              <rect key={`m${i}`} x={b.x + b.w / 2 - 0.6} y={b.y - 7} width="1.2" height="7" />
            ))}
        </g>
        <rect x={L} y={320} width={LW} height={14} fill={c.water} />
        <g stroke={c.city} strokeOpacity="0.18">
          <line x1={L + 20} y1={324} x2={L + 120} y2={324} />
          <line x1={L + 60} y1={328} x2={L + 220} y2={328} />
          <line x1={L + 150} y1={331} x2={L + 270} y2={331} />
        </g>
        <rect x={L} y={242} width={LW} height={92} fill={`url(#${id('dots')})`} />
      </g>
      <Lines x={L} y={350} w={LW / 2 - 6} n={8} gap={11} color={c.bar} opacity={c.barOpacity} />
      <Lines x={L + LW / 2 + 6} y={350} w={LW / 2 - 6} n={8} gap={11} color={c.bar} opacity={c.barOpacity} />

      {/* Side column */}
      <Kicker x={CX} y={151} color={c.gold}>
        OPINION
      </Kicker>
      <text x={CX - 2} y={196} fontFamily={SERIF} fontSize="46" fill={c.goldFill} opacity="0.9">
        “
      </text>
      <text fontFamily={SERIF} fontStyle="italic" fontSize="15" fill={c.ink}>
        <tspan x={CX + 22} y={178}>
          Your voice
        </tspan>
        <tspan x={CX + 22} y={196}>
          has value.
        </tspan>
      </text>
      <Lines x={CX} y={212} w={CW} n={3} color={c.bar} opacity={c.barOpacity} />
      <line x1={CX} y1={252} x2={R} y2={252} stroke={c.ink} strokeOpacity="0.14" />

      <Kicker x={CX} y={268} color={c.gold}>
        RESEARCH · ENERGY
      </Kicker>
      <line x1={CX} y1={326} x2={R} y2={326} stroke={c.ink} strokeOpacity="0.25" />
      {[18, 26, 22, 34, 30, 42, 50].map((h, i) => (
        <rect
          key={i}
          x={CX + 4 + i * 18}
          y={326 - h}
          width="11"
          height={h}
          rx="2"
          fill={i === 6 ? c.goldFill : c.chart}
          opacity={i === 6 ? 1 : c.chartOpacity}
        />
      ))}
      <Lines x={CX} y={340} w={CW} n={3} color={c.bar} opacity={c.barOpacity} />
      <line x1={CX} y1={378} x2={R} y2={378} stroke={c.ink} strokeOpacity="0.14" />
      <Kicker x={CX} y={394} color={c.gold}>
        INTERVIEW
      </Kicker>
      <Lines x={CX} y={404} w={CW} n={3} color={c.bar} opacity={c.barOpacity} />

      {/* The money moving from the reader to the writer */}
      <path d={flow} fill="none" stroke={c.goldFill} strokeWidth="1.6" strokeDasharray="3 5" strokeLinecap="round" markerEnd={`url(#${id('arrow')})`} />
      {!reduced && (
        <circle r="4" fill={c.goldFill}>
          <animateMotion dur="3.2s" repeatCount="indefinite" path={flow} keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.45 0 0.55 1" />
          <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.15;0.85;1" dur="3.2s" repeatCount="indefinite" />
        </circle>
      )}

      {/* A reader unlocks the story */}
      <g filter={`url(#${id('lift')})`}>
        <rect x="6" y="392" width="238" height="60" rx="12" fill={c.unlockBg} stroke={c.unlockEdge} />
      </g>
      <circle cx="35" cy="422" r="15" fill={c.iconBg} />
      <g fill="none" stroke={c.gold} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <rect x="29" y="421" width="12" height="9" rx="2" />
        <path d="M31.5,421 v-3.2 a3.6,3.6 0 0 1 7,-1.2" />
      </g>
      <text x="58" y="418" fontFamily={SANS} fontSize="11" fontWeight="600" fill={c.ink}>
        A reader unlocked your story
      </text>
      <text x="58" y="434" fontFamily={MONO} fontSize="8" letterSpacing="0.8" fill={c.ink3}>
        {storyCredits} CREDITS · JUST NOW
      </text>

      {/* The writer's share */}
      <g filter={`url(#${id('lift')})`}>
        <rect x="454" y="142" width="178" height="106" rx="12" fill={c.payBg} />
      </g>
      <text x="472" y="166" fontFamily={MONO} fontSize="7.5" fontWeight="500" letterSpacing="1.4" fill={c.payLabel}>
        YOUR EARNINGS
      </text>
      <circle cx="608" cy="163" r="10" fill={c.coin} />
      <text x="608" y="167" textAnchor="middle" fontFamily={SANS} fontSize="11" fontWeight="700" fill={c.coinText}>
        ₦
      </text>
      <text x="470" y="206" fontFamily={SERIF} fontSize="36" fill={c.payText} letterSpacing="-0.8">
        +{compactNaira(writerShareNaira * EXAMPLE_READS)}
      </text>
      <text x="472" y="224" fontFamily={SANS} fontSize="9" fill={c.payMuted}>
        From {EXAMPLE_READS.toLocaleString('en-NG')} reads at ₦{writerShareNaira.toLocaleString('en-NG')} each
      </text>
      <text x="472" y="238" fontFamily={MONO} fontSize="7.5" letterSpacing="0.8" fill={c.payMuted}>
        PAYOUT · {payoutDay.toUpperCase()}
      </text>
    </svg>
  );
}
