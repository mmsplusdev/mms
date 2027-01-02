/** Plain-text excerpt of Markdown for cards and previews. */
export function stripMarkdown(md: string, max = 220): string {
  const text = md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** Markdown reduced to its words, for counting and comparing. Shared by the editor and the server so both count alike. */
export function plainText(md: string): string {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|]+/g, ' ');
}

export const countWords = (text: string): number => plainText(text).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** Paragraphs of a Markdown story, split on blank lines. */
function blocksOf(md: string): string[] {
  return md
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
}

/** A block that is not reading text: a heading, a picture, a rule, a comment or a table. */
const notProse = (b: string) => /^(#{1,6}\s|!\[|<!--|\||(?:[-*_]\s*){3,}$)/.test(b) || countWords(b) === 0;

/** How many paragraphs of a paid story every reader can read free, to decide whether to unlock it. */
export const FREE_PARAGRAPHS = 3;

/** A picture, a rule, a comment or a table: never part of the free reading. */
const notText = (b: string) => /^(!\[|<!--|\||(?:[-*_]\s*){3,}$)/.test(b) || countWords(b) === 0;
const isHeading = (b: string) => /^#{1,6}\s/.test(b);
const isListOrQuote = (b: string) => /^([-*+]\s|\d+[.)]\s|>)/.test(b);

/**
 * A short line that is not a sentence: a title typed into the story, a tagline in italics or bold,
 * a dateline. It does not count as one of the free paragraphs.
 */
function isLabel(b: string): boolean {
  if (isListOrQuote(b)) return false;
  const text = plainText(b).replace(/\s+/g, ' ').trim();
  const words = countWords(text);
  const emphasised = /^(\*{1,3}|_{1,3})\S[\s\S]*\S\1$/.test(b.trim());
  return (words < 12 && !/[.!?…:;]["”’)\]]*$/.test(text)) || (emphasised && words < 25);
}

/**
 * What every reader can read before paying: the story's first three paragraphs, so they get a
 * real taste of it. Headings, pictures and short title or tagline lines at the top are skipped
 * (the page already shows the headline and subtitle) and never count as paragraphs; subheadings
 * between the free paragraphs come along. Half of a short story always stays for paying readers,
 * though the first paragraph is always free.
 */
export function freeOpening(md: string): string {
  const blocks = blocksOf(md).filter((b) => !notText(b));
  const total = blocks.reduce((n, b) => n + countWords(b), 0);
  const out: string[] = [];
  let pending: string[] = [];
  let words = 0;
  let paragraphs = 0;
  for (const b of blocks) {
    if (isHeading(b) || isLabel(b)) {
      // Kept only if a free paragraph follows it.
      if (paragraphs) pending.push(b);
      continue;
    }
    const add = countWords(b) + pending.reduce((n, x) => n + countWords(x), 0);
    if (paragraphs && words + add > total / 2) break;
    out.push(...pending, b);
    pending = [];
    words += add;
    if (++paragraphs >= FREE_PARAGRAPHS) break;
  }
  // A story made only of short lines (a poem, a list of notes): its first few lines.
  if (!paragraphs) return blocks.filter((b) => !isHeading(b)).slice(0, FREE_PARAGRAPHS).join('\n\n');
  return out.join('\n\n');
}

/**
 * The whole story as paying readers see it. Older stories kept their opening paragraphs only in
 * the separate free preview (the Word import did this), so when the full text does not begin with
 * the preview, the preview is put back in front of it.
 */
export function wholeStory(preview: string, full: string): string {
  const opening = blocksOf(preview).find((b) => !notProse(b));
  if (!full.trim()) return preview;
  if (!opening) return full;
  const key = plainText(opening).replace(/\s+/g, ' ').trim().slice(0, 80);
  return plainText(full).replace(/\s+/g, ' ').includes(key) ? full : `${preview.trim()}\n\n${full}`;
}
