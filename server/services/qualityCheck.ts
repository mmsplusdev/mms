import type { QualityCheck } from '../../src/types/mms.ts';
import type { Queryable } from '../db/index.ts';
import { countWords, plainText } from '../../src/lib/text.ts';

export { countWords };

const words = (text: string) =>
  plainText(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** Overlapping runs of six words, the unit used to spot copied passages. */
function shingles(text: string, size = 6): Set<string> {
  const w = words(text).slice(0, 30_000);
  const out = new Set<string>();
  for (let i = 0; i + size <= w.length; i++) out.add(w.slice(i, i + size).join(' '));
  return out;
}

export interface QualityInput {
  articleId: string;
  title: string;
  summary: string;
  previewContent: string;
  fullContent: string;
  sourceReferences: string;
  contentType: string;
}

/**
 * The automated first look at a submission, for the editors: length, summary, headline, sources, paragraphs,
 * repeated passages and how much text it shares with stories already published. It never blocks a submission.
 */
export async function runQualityCheck(db: Queryable, input: QualityInput): Promise<QualityCheck> {
  const body = `${input.previewContent}\n\n${input.fullContent}`;
  const wordCount = countWords(body);
  const summaryWords = countWords(input.summary);
  const checks: QualityCheck['checks'] = [];
  const textStory = input.contentType === 'article' || input.contentType === 'report';

  const minWords = textStory ? 250 : 40;
  checks.push(
    wordCount >= minWords
      ? { id: 'length', label: 'Length', result: 'pass', detail: `${wordCount.toLocaleString('en-NG')} words.` }
      : { id: 'length', label: 'Length', result: 'warn', detail: `${wordCount} words. That is short for a ${textStory ? 'full story' : 'story'}; most run past ${minWords}.` }
  );

  checks.push(
    summaryWords >= 100 && summaryWords <= 200
      ? { id: 'summary', label: 'Summary', result: 'pass', detail: `${summaryWords} words.` }
      : { id: 'summary', label: 'Summary', result: 'fail', detail: `${summaryWords} words. The form asks for 100 to 200.` }
  );

  const titleWords = input.title.trim().split(/\s+/).length;
  const shouting = /\p{L}{4,}/u.test(input.title) && input.title === input.title.toUpperCase();
  checks.push(
    shouting
      ? { id: 'headline', label: 'Headline', result: 'warn', detail: 'Written in capital letters.' }
      : titleWords > 20
        ? { id: 'headline', label: 'Headline', result: 'warn', detail: `${titleWords} words. Long headlines are cut off on phones.` }
        : { id: 'headline', label: 'Headline', result: 'pass', detail: `${titleWords} words.` }
  );

  checks.push(
    input.sourceReferences.trim()
      ? { id: 'sources', label: 'Sources', result: 'pass', detail: 'Sources and references are listed.' }
      : { id: 'sources', label: 'Sources', result: 'warn', detail: 'No sources or references listed.' }
  );

  const longest = Math.max(0, ...input.fullContent.split(/\n\s*\n/).map(countWords));
  checks.push(
    longest > 250
      ? { id: 'paragraphs', label: 'Paragraphs', result: 'warn', detail: `One paragraph runs to ${longest} words. Breaking it up helps readers on phones.` }
      : { id: 'paragraphs', label: 'Paragraphs', result: 'pass', detail: 'Paragraphs are a readable length.' }
  );

  const sentences = plainText(body)
    .split(/(?<=[.!?])\s+/)
    .map((x) => x.trim().toLowerCase())
    .filter((x) => x.split(/\s+/).length >= 8);
  const seen = new Map<string, number>();
  for (const x of sentences) seen.set(x, (seen.get(x) ?? 0) + 1);
  const repeated = [...seen.values()].filter((n) => n >= 3).length;
  checks.push(
    repeated
      ? { id: 'repetition', label: 'Repetition', result: 'warn', detail: `${repeated} sentence${repeated === 1 ? ' appears' : 's appear'} three or more times.` }
      : { id: 'repetition', label: 'Repetition', result: 'pass', detail: 'No repeated passages.' }
  );

  // Originality: the share of this story's six-word runs found in one published story.
  const mine = shingles(body);
  let closestMatch: QualityCheck['closestMatch'] = null;
  if (mine.size >= 20) {
    const others = await db.query<{ id: string; title: string; slug: string; preview_content: string; full_content: string }>(
      `SELECT id, title, slug, preview_content, full_content FROM articles
       WHERE status = 'published' AND id <> $1 ORDER BY published_at DESC NULLS LAST LIMIT 300`,
      [input.articleId]
    );
    let best = 0;
    for (const o of others) {
      const theirs = shingles(`${o.preview_content}\n\n${o.full_content}`);
      if (!theirs.size) continue;
      let shared = 0;
      for (const s of mine) if (theirs.has(s)) shared++;
      const overlap = shared / mine.size;
      if (overlap > best) {
        best = overlap;
        closestMatch = { articleId: o.id, title: o.title, slug: o.slug, overlapPercent: Math.round(overlap * 100) };
      }
    }
    if (best < 0.1) closestMatch = null;
  }
  checks.push(
    !closestMatch
      ? { id: 'originality', label: 'Originality', result: 'pass', detail: 'No published story shares a noticeable amount of text.' }
      : {
          id: 'originality',
          label: 'Originality',
          result: closestMatch.overlapPercent >= 40 ? 'fail' : 'warn',
          detail: `${closestMatch.overlapPercent}% of the text matches “${closestMatch.title}”.`,
        }
  );

  return { ranAt: new Date().toISOString(), wordCount, summaryWords, checks, closestMatch };
}
