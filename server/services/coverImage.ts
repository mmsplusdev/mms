import { createHmac } from 'node:crypto';
import type { AppContext, DrawImageRequest } from '../context.ts';
import { HttpError, makeId } from '../http.ts';
import { AI_COVER_MARK } from '../../src/lib/aiCover.ts';
import { decryptSecret } from './secrets.ts';

/**
 * "Create with AI" covers: an editorial illustration drawn from the story's headline by Meta's
 * Muse Image model, with the same Meta Muse key the AI Editor uses (saved under Admin → AI).
 * The picture is saved to the public Blob store and labelled as made with AI wherever it is
 * shown. Premium only, like every AI tool; the route enforces that.
 */

export { COVER_IMAGES_PER_DAY, SITE_COVER_IMAGES_PER_DAY } from '../../src/lib/aiCover.ts';
const DRAW_TIMEOUT_MS = 120_000;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
/** 16:9 in whole multiples of 16, inside Muse Image 2's limits (about 1.3 million pixels). */
const COVER_SIZE = '1536x864';
const META_BASE_URL = 'https://api.meta.ai/v1';

/** A failed answer from the image service, with its status and error code kept for the log. */
export class ImageServiceError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null = null
  ) {
    super(message);
    this.name = 'ImageServiceError';
  }
}

/**
 * The default drawing call: POST {base}/images/generations on Meta's Model API (the OpenAI
 * Images format). Muse Image 2 answers with the picture as base64; nothing is kept at Meta.
 */
export async function drawWithMuse(r: DrawImageRequest): Promise<{ data: Uint8Array; mediaType: string }> {
  const res = await fetch(`${r.baseUrl}/images/generations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${r.apiKey}` },
    body: JSON.stringify({
      model: r.model,
      prompt: r.prompt,
      size: r.size,
      n: 1,
      output_format: r.outputFormat,
      response_format: 'b64_json',
      safety_identifier: r.safetyIdentifier,
    }),
    signal: r.signal,
  });
  const text = await res.text();
  if (!res.ok) {
    let message = text.slice(0, 300);
    let code: string | null = null;
    try {
      const j = JSON.parse(text) as { error?: { message?: string; code?: string; type?: string } | string; message?: string };
      if (typeof j.error === 'string') message = j.error;
      else {
        message = j.error?.message ?? j.message ?? message;
        code = j.error?.code ?? j.error?.type ?? null;
      }
    } catch {
      // keep the raw text
    }
    throw new ImageServiceError(message || `The image service answered ${res.status}.`, res.status, code);
  }
  let json: { data?: Array<{ b64_json?: string }>; output_format?: string };
  try {
    json = JSON.parse(text);
  } catch {
    throw new ImageServiceError('The image service sent a reply that is not JSON.', res.status);
  }
  const b64 = json.data?.[0]?.b64_json;
  if (!b64) throw new ImageServiceError('The image service sent no picture.', res.status, 'no_image');
  return { data: new Uint8Array(Buffer.from(b64, 'base64')), mediaType: `image/${json.output_format ?? r.outputFormat}` };
}

export interface CoverRequest {
  title: string;
  subtitle: string;
  category: string;
  /** What the writer wants the picture to show, in their words. Optional. */
  brief: string;
}

/**
 * The instructions for the image model. Illustration, never a photograph, so a picture can't pass
 * for news photography; no lettering (models garble it); no real, identifiable people.
 */
export function coverPrompt(r: CoverRequest): string {
  const about = [
    r.brief && `The picture should show: ${r.brief}`,
    r.title && `Story headline: ${r.title}`,
    r.subtitle && `Standfirst: ${r.subtitle}`,
    r.category && `Section: ${r.category}`,
  ]
    .filter(Boolean)
    .join('\n');
  return `${about}

Create a wide cover illustration for this story in MMS PLUS, a Nigerian publication covering maritime trade, shipping, logistics, business and public affairs.
Style: a modern editorial illustration with bold, simple shapes, gentle paper-like texture and a restrained palette of deep navy, warm gold and off-white, with at most one accent colour. Show the setting and the idea of the story, placed in Nigeria or West Africa where that fits.
It must clearly be an illustration, not a photograph.
No words, letters, numbers, logos, signs with writing or watermarks anywhere in the picture.
Do not depict any real, identifiable person; any people are anonymous figures.`;
}

/** Reads the file's first bytes rather than trusting the reported type. */
export function imageType(data: Uint8Array): { contentType: string; ext: string } | null {
  const b = Buffer.from(data.subarray(0, 12));
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47) return { contentType: 'image/png', ext: 'png' };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { contentType: 'image/jpeg', ext: 'jpg' };
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { contentType: 'image/webp', ext: 'webp' };
  return null;
}

/**
 * The Meta Muse key an administrator saved under Admin → AI (the AI Editor's default provider),
 * whether or not Muse is the provider the writing tools use right now.
 */
export async function savedMuseKey(ctx: AppContext): Promise<{ providerId: string; baseUrl: string; apiKey: string } | null> {
  const row = await ctx.db.one<{ id: string; base_url: string; api_key_enc: string | null }>(
    "SELECT id, base_url, api_key_enc FROM ai_providers WHERE preset = 'meta' AND api_key_enc IS NOT NULL ORDER BY is_active DESC, key_updated_at DESC NULLS LAST LIMIT 1"
  );
  const apiKey = row?.api_key_enc ? decryptSecret(ctx.config.settingsSecret, row.api_key_enc) : null;
  return row && apiKey ? { providerId: row.id, baseUrl: (row.base_url || META_BASE_URL).replace(/\/+$/, ''), apiKey } : null;
}

/** Meta asks apps to tag each request with a stable, anonymous id for the person behind it, never a name or email. */
const safetyIdFor = (ctx: AppContext, userId: string) => createHmac('sha256', ctx.config.settingsSecret).update(`cover:${userId}`).digest('hex');

const statusOf = (err: unknown): number => {
  const e = err as { statusCode?: unknown; status?: unknown; cause?: { statusCode?: unknown } };
  const s = e?.statusCode ?? e?.status ?? e?.cause?.statusCode;
  return typeof s === 'number' ? s : 0;
};
const codeOf = (err: unknown): string => String((err as { code?: unknown })?.code ?? '');

/** What the writer is told when drawing fails; the details go to the server log and the AI usage log. */
function explain(err: unknown): HttpError {
  if (err instanceof HttpError) return err;
  const name = (err as { name?: string })?.name ?? '';
  const message = err instanceof Error ? err.message : String(err);
  const status = statusOf(err);
  if (name === 'TimeoutError' || name === 'AbortError') return new HttpError(504, 'The picture took too long to make. Please try again.');
  const code = codeOf(err);
  if (status === 401 || status === 403 || /invalid api key|authentication/i.test(message))
    return new HttpError(503, 'AI pictures are not set up yet. Upload your own picture for now.');
  if (status === 402 || /insufficient|quota|credit balance|billing|budget/i.test(`${code} ${message}`))
    return new HttpError(503, 'AI pictures are paused for now. Upload your own picture, or try again later.');
  if (status === 429) return new HttpError(429, 'The picture service is busy. Please try again in a minute.');
  if (code === 'content_policy_violation' || code === 'no_image' || /moderat|safety|content policy|flagged/i.test(message) || status === 422)
    return new HttpError(422, 'A picture could not be made from that. Try describing it differently, without famous people or brands.');
  return new HttpError(502, 'The picture could not be made just now. Please try again.');
}

export async function createCoverImage(
  ctx: AppContext,
  userId: string,
  req: CoverRequest,
  articleId: string | null
): Promise<{ url: string; alt: string; model: string }> {
  const model = ctx.config.aiImageModel;
  const started = Date.now();
  const muse = await savedMuseKey(ctx);
  const record = (ok: boolean, error: string | null) =>
    ctx.db
      .query(
        `INSERT INTO ai_usage (id, user_id, feature, provider_id, provider_label, model, article_id, ok, error, duration_ms)
         VALUES ($1, $2, 'cover_image', $3, 'Meta Muse Image', $4, $5, $6, $7, $8)`,
        [makeId('aiu'), userId, muse?.providerId ?? null, model, articleId, ok, error?.slice(0, 300) ?? null, Date.now() - started]
      )
      .catch((err) => console.error('[ai-cover] could not record usage', err));
  if (!muse) {
    console.error('[ai-cover] no Meta Muse key is saved under Admin → AI');
    throw new HttpError(503, 'AI pictures are not set up yet. Upload your own picture for now.');
  }

  try {
    const drawn = await ctx.drawImage({
      baseUrl: muse.baseUrl,
      apiKey: muse.apiKey,
      model,
      prompt: coverPrompt(req),
      size: COVER_SIZE,
      // JPEG is far lighter than PNG for readers on mobile data.
      outputFormat: 'jpeg',
      safetyIdentifier: safetyIdFor(ctx, userId),
      signal: AbortSignal.timeout(DRAW_TIMEOUT_MS),
    });
    const type = imageType(drawn.data);
    if (!type) throw new Error(`The model sent a file that is not a picture (${drawn.mediaType}).`);
    if (drawn.data.byteLength > MAX_IMAGE_BYTES) throw new Error(`The picture is too large (${drawn.data.byteLength} bytes).`);
    const url = await ctx.savePublicFile(`articles/${userId}${AI_COVER_MARK}${makeId('img')}.${type.ext}`, drawn.data, type.contentType);
    await record(true, null);
    return { url, alt: req.title ? `Illustration for “${req.title}”, made with AI` : 'Illustration made with AI', model };
  } catch (err) {
    const status = statusOf(err);
    const detail = `${status ? `${status}: ` : ''}${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`;
    console.error('[ai-cover] drawing failed', detail);
    await record(false, detail);
    throw explain(err);
  }
}

/** Pictures made by everyone today, for the site-wide cap. */
export async function coverImagesToday(ctx: AppContext): Promise<number> {
  const r = await ctx.db.one<{ n: number }>(
    "SELECT count(*)::int AS n FROM ai_usage WHERE feature = 'cover_image' AND ok AND created_at > date_trunc('day', now())"
  );
  return r?.n ?? 0;
}
