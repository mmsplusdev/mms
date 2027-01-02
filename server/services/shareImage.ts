import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import satori from 'satori';

/**
 * The picture shown when a story without a cover is shared on WhatsApp, Facebook, X or LinkedIn:
 * a 1200×630 card in the house style with the headline, section and writer.
 *
 * On Vercel the fonts, logo and PNG encoder are copied next to the bundled function (og-assets/,
 * see scripts/vercel-build.ts); in development and tests they are read from the project.
 */

const WIDTH = 1200;
const HEIGHT = 630;

const ASSETS = {
  serif: 'node_modules/@fontsource/newsreader/files/newsreader-latin-500-normal.woff',
  serifExt: 'node_modules/@fontsource/newsreader/files/newsreader-latin-ext-500-normal.woff',
  sans: 'node_modules/@fontsource/schibsted-grotesk/files/schibsted-grotesk-latin-600-normal.woff',
  sansExt: 'node_modules/@fontsource/schibsted-grotesk/files/schibsted-grotesk-latin-ext-600-normal.woff',
  logo: 'public/brand/logo.png',
  wasm: 'node_modules/@resvg/resvg-wasm/index_bg.wasm',
} as const;
export type ShareAsset = keyof typeof ASSETS;
/** The files the build copies into the function, by the name they are read back under. */
export const SHARE_IMAGE_ASSETS = Object.entries(ASSETS).map(([name, from]) => ({ name: `${name}${path.extname(from)}`, from }));

const bundled = path.join(path.dirname(fileURLToPath(import.meta.url)), 'og-assets');
function readAsset(name: ShareAsset): Buffer {
  const inBundle = path.join(bundled, `${name}${path.extname(ASSETS[name])}`);
  return fs.readFileSync(fs.existsSync(inBundle) ? inBundle : path.resolve(ASSETS[name]));
}

let ready: Promise<{ fonts: Parameters<typeof satori>[1]['fonts']; logo: string }> | null = null;
function load() {
  ready ??= (async () => {
    await initWasm(readAsset('wasm'));
    return {
      fonts: [
        { name: 'Newsreader', data: readAsset('serif'), weight: 500 as const, style: 'normal' as const },
        { name: 'Newsreader', data: readAsset('serifExt'), weight: 500 as const, style: 'normal' as const },
        { name: 'Schibsted', data: readAsset('sans'), weight: 600 as const, style: 'normal' as const },
        { name: 'Schibsted', data: readAsset('sansExt'), weight: 600 as const, style: 'normal' as const },
      ],
      logo: `data:image/png;base64,${readAsset('logo').toString('base64')}`,
    };
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

type Node = { type: string; props: Record<string, unknown> & { children?: unknown } };
const h = (type: string, style: Record<string, unknown>, children?: unknown, extra: Record<string, unknown> = {}): Node => ({
  type,
  props: { style, children, ...extra },
});

/** Cuts at a word so the card never ends mid-word. */
export function clipWords(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6)).replace(/[\s,;:.–—-]+$/, '')}…`;
}

/** Headlines get smaller as they get longer, so every one fits in four lines. */
function headlineSize(title: string): number {
  const n = title.length;
  if (n <= 45) return 74;
  if (n <= 75) return 64;
  if (n <= 110) return 56;
  return 48;
}

export interface ShareCard {
  title: string;
  subtitle?: string;
  category?: string;
  authorName?: string;
  photoStory?: boolean;
}

export async function renderShareCard(card: ShareCard): Promise<Buffer> {
  const { fonts, logo } = await load();
  const title = clipWords(card.title || 'A story on MMS PLUS', 170);
  const size = headlineSize(title);
  const subtitle = card.subtitle && title.length <= 80 ? clipWords(card.subtitle, 130) : '';
  const category = (card.category ?? '').trim();
  const section = (card.photoStory && !/photo/i.test(category) ? [category, 'Photo story'].filter(Boolean).join(' · ') : category).toUpperCase();

  // The frame: the card is exactly the canvas; content sits inside fixed margins.
  const tree = h(
    'div',
    {
      width: WIDTH,
      height: HEIGHT,
      display: 'flex',
      position: 'relative',
      backgroundColor: '#0f2247',
      backgroundImage: 'radial-gradient(ellipse at 25% 30%, #1a3266 0%, #0f2247 50%, #0b1933 100%)',
      color: '#f4f1e9',
      fontFamily: 'Schibsted',
    },
    h('div', { position: 'absolute', left: 72, right: 72, top: 48, bottom: 46, display: 'flex', flexDirection: 'column' }, [
      h('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between' }, [
        h('img', { width: 114, height: 90 }, undefined, { src: logo, width: 114, height: 90 }),
        section ? h('div', { display: 'flex', fontSize: 19, letterSpacing: 3.5, color: '#ecd48a' }, section) : h('div', { display: 'flex' }),
      ]),
      h('div', { display: 'flex', flexDirection: 'column', justifyContent: 'center', flexGrow: 1 }, [
        h('div', { display: 'flex', width: 64, height: 4, backgroundColor: '#d4af37', marginBottom: 26 }),
        h('div', { display: 'flex', fontFamily: 'Newsreader', fontSize: size, lineHeight: 1.08, letterSpacing: -1.2 }, title),
        subtitle
          ? h('div', { display: 'flex', marginTop: 22, fontSize: 25, lineHeight: 1.4, color: '#a9b5c9' }, subtitle)
          : h('div', { display: 'flex' }),
      ]),
      h('div', { display: 'flex', height: 1, backgroundImage: 'linear-gradient(90deg, rgba(212,175,55,0.7), rgba(212,175,55,0.08))' }),
      h('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 20, fontSize: 22 }, [
        h('div', { display: 'flex', color: '#f4f1e9' }, card.authorName ? `By ${clipWords(card.authorName, 48)}` : 'MMS PLUS'),
        h('div', { display: 'flex', color: '#d4af37', letterSpacing: 1 }, 'mmsplus.online'),
      ]),
    ])
  );

  // satori takes React-shaped elements; this is built by hand so the server needs no JSX.
  const svg = await satori(tree as unknown as Parameters<typeof satori>[0], { width: WIDTH, height: HEIGHT, fonts });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: WIDTH } }).render().asPng());
}
