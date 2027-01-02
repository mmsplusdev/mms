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

/**
 * What every reader can read before paying: the story's first paragraph. A very short opening
 * (a dateline, a one-line hook) brings the next paragraph with it, so the free part reads as a
 * paragraph, not a fragment. Headings and pictures are skipped: they are part of the paid story.
 */
export function freeOpening(md: string): string {
  const prose = blocksOf(md).filter((b) => !notProse(b));
  if (!prose.length) return '';
  const first = prose[0]!;
  return countWords(first) < 25 && prose[1] ? `${first}\n\n${prose[1]}` : first;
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
