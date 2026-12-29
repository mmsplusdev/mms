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
