import type { AiAssessment, AiAssistAction, AiEditorReview, AiPresetInfo, AiProtocol, AiProviderDto, ArticleCategory } from '../../src/types/mms.ts';
import { plainText } from '../../src/lib/text.ts';
import type { AppContext } from '../context.ts';
import type { Queryable } from '../db/index.ts';
import { HttpError, makeId } from '../http.ts';
import { decryptSecret } from './secrets.ts';

/**
 * AI for the AI Editor (Premium writers), writing help for advertisers, and the editors' first
 * assessment of Premium submissions. The provider is chosen in the admin dashboard and can be
 * switched at any time; Meta Muse is the default. Two request formats cover nearly every provider: the
 * OpenAI-compatible Chat Completions format (Meta, OpenAI, Gemini, OpenRouter, Vercel AI
 * Gateway and others) and Anthropic's Messages format.
 */

export const AI_PRESETS: AiPresetInfo[] = [
  {
    preset: 'meta',
    label: 'Meta Muse',
    protocol: 'openai',
    baseUrl: 'https://api.meta.ai/v1',
    model: 'muse-spark-1.3',
    keyUrl: 'https://dev.meta.ai',
    keyHelp: 'Sign in at dev.meta.ai, open API keys and choose Create API key. Meta shows the key once; it starts with LLM_.',
    editableBaseUrl: false,
    note: 'API use is billed on the Meta Model API dashboard. A Meta AI app subscription does not include an API key.',
  },
  {
    preset: 'openai',
    label: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: '',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyHelp: 'Create a secret key in the OpenAI dashboard, then load the model list and choose one.',
    editableBaseUrl: false,
  },
  {
    preset: 'anthropic',
    label: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-sonnet-5-6',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyHelp: 'Create a key in the Claude Console under API keys.',
    editableBaseUrl: false,
  },
  {
    preset: 'gemini',
    label: 'Google Gemini',
    protocol: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: '',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyHelp: 'Create a key in Google AI Studio, then load the model list and choose one.',
    editableBaseUrl: false,
  },
  {
    preset: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: '',
    keyUrl: 'https://openrouter.ai/keys',
    keyHelp: 'One key for models from many providers. Load the list and choose a model.',
    editableBaseUrl: false,
  },
  {
    preset: 'vercel',
    label: 'Vercel AI Gateway',
    protocol: 'openai',
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    model: '',
    keyUrl: 'https://vercel.com/docs/ai-gateway',
    keyHelp: 'Create an AI Gateway API key in the Vercel dashboard, then load the model list.',
    editableBaseUrl: false,
  },
  {
    preset: 'custom',
    label: 'Other provider (OpenAI-compatible)',
    protocol: 'openai',
    baseUrl: '',
    model: '',
    keyUrl: '',
    keyHelp: 'Any provider that offers an OpenAI-compatible /chat/completions endpoint. Enter its base URL, ending before /chat/completions.',
    editableBaseUrl: true,
  },
];

export const presetFor = (preset: string) => AI_PRESETS.find((p) => p.preset === preset) ?? AI_PRESETS[AI_PRESETS.length - 1];

export interface AiProviderRow {
  id: string;
  preset: string;
  label: string;
  protocol: AiProtocol;
  base_url: string;
  model: string;
  api_key_enc: string | null;
  key_hint: string | null;
  key_updated_at: string | null;
  is_active: boolean;
  last_test_at: string | null;
  last_test_ok: boolean | null;
  last_test_message: string | null;
  updated_at: string;
}

export function toProviderDto(r: AiProviderRow, secret: string): AiProviderDto {
  return {
    id: r.id,
    preset: r.preset,
    label: r.label,
    protocol: r.protocol,
    baseUrl: r.base_url,
    model: r.model,
    hasKey: Boolean(r.api_key_enc),
    keyHint: r.key_hint,
    keyUpdatedAt: r.key_updated_at,
    keyUnreadable: Boolean(r.api_key_enc) && decryptSecret(secret, r.api_key_enc) === null,
    isActive: r.is_active,
    lastTestAt: r.last_test_at,
    lastTestOk: r.last_test_ok,
    lastTestMessage: r.last_test_message,
    updatedAt: r.updated_at,
  };
}

/** A base URL the server may call: https, or a local address while developing. */
export function checkBaseUrl(raw: string, production: boolean): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new HttpError(400, 'Enter the full base URL, for example https://api.example.com/v1');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(local && !production)) throw new HttpError(400, 'The base URL must start with https://');
  if (u.username || u.password) throw new HttpError(400, 'Put the key in the API key field, not in the URL.');
  return u.toString().replace(/\/+$/, '');
}

export async function activeProvider(q: Queryable): Promise<AiProviderRow | null> {
  return (await q.one<AiProviderRow>('SELECT * FROM ai_providers WHERE is_active')) ?? null;
}

/** Whether the AI Editor can run right now: a provider is active, with a readable key and a model. */
export async function aiAvailable(ctx: AppContext): Promise<boolean> {
  const p = await activeProvider(ctx.db);
  return Boolean(p && p.model && decryptSecret(ctx.config.settingsSecret, p.api_key_enc));
}

type Feature = 'editor_review' | 'editor_assist' | 'ad_assist' | 'cover_image' | 'editorial_assessment' | 'connection_test';

export interface AiRequest {
  feature: Feature;
  userId: string | null;
  articleId?: string | null;
  system: string;
  prompt: string;
  schemaName: string;
  schema: Record<string, unknown>;
  maxTokens: number;
}

interface CallResult {
  data: unknown;
  inputTokens: number | null;
  outputTokens: number | null;
}

class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string
  ) {
    super(message);
  }
}

/** Thinking models can take a while on a long story; one retry still fits a 300s function. */
const TIMEOUT_MS = 120_000;

async function send(ctx: AppContext, url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await ctx.aiFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    const timeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new ProviderError(timeout ? 'The AI service took too long to answer.' : 'Could not reach the AI service.', 0, '');
  }
  const text = await res.text();
  if (!res.ok) {
    let message = text.slice(0, 300);
    try {
      const j = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
      message = (typeof j.error === 'string' ? j.error : j.error?.message) ?? j.message ?? message;
    } catch {
      // keep the raw text
    }
    throw new ProviderError(message || `The AI service answered ${res.status}.`, res.status, text.slice(0, 2000));
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError('The AI service sent a reply that is not JSON.', res.status, text.slice(0, 500));
  }
}

/** Reads a JSON object out of model text, tolerating code fences and stray words around it. */
export function parseModelJson(text: string): unknown {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        // fall through
      }
    }
  }
  throw new ProviderError('The AI reply could not be read.', 200, text.slice(0, 500));
}

function messageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p === 'string' ? p : ((p as { text?: string }).text ?? ''))).join('');
  return '';
}

/**
 * Models that think before they answer. Their hidden reasoning comes out of the same token
 * budget as the reply (Meta: "max_tokens caps reasoning tokens plus visible output tokens
 * combined"), and Muse Spark reasons at "high" unless told otherwise.
 */
function thinks(p: AiProviderRow): boolean {
  const model = p.model.split('/').pop() ?? '';
  return p.preset === 'meta' || /^(muse-|o\d|gpt-5)/i.test(model);
}

/** Room for a thinking model's reasoning, on top of what the reply itself needs. */
export const REASONING_ALLOWANCE = 12_000;
const MAX_BUDGET = 32_000;
const CUT_OFF = 'The AI ran out of room before it finished its answer. Try again in a moment.';

/**
 * Chat Completions. Asks for JSON that matches the schema; providers that do not support
 * JSON schema output get JSON mode, then plain instructions, so any compatible provider works.
 * A thinking model is asked to reason lightly and given room to; if its answer is still cut
 * off, it gets one more try with more room and the lightest reasoning.
 */
async function callOpenAi(ctx: AppContext, p: AiProviderRow, key: string, r: AiRequest): Promise<CallResult> {
  const system = `${r.system}\n\nReply with a single JSON object and nothing else. It must match this JSON schema:\n${JSON.stringify(r.schema)}`;
  let format: 'schema' | 'json' | 'none' = 'schema';
  let tokenParam: 'max_completion_tokens' | 'max_tokens' = 'max_completion_tokens';
  const reasoning = thinks(p);
  let effort: 'low' | 'minimal' | null = reasoning ? 'low' : null;
  let budget = reasoning ? r.maxTokens + REASONING_ALLOWANCE : r.maxTokens;
  let grown = false;
  for (let attempt = 0; attempt < 6; attempt++) {
    const body: Record<string, unknown> = {
      model: p.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: r.prompt },
      ],
      [tokenParam]: budget,
    };
    if (effort) body.reasoning_effort = effort;
    if (format === 'schema') body.response_format = { type: 'json_schema', json_schema: { name: r.schemaName, schema: r.schema, strict: false } };
    if (format === 'json') body.response_format = { type: 'json_object' };
    try {
      const json = (await send(ctx, `${p.base_url}/chat/completions`, { Authorization: `Bearer ${key}` }, body)) as {
        choices?: Array<{ message?: { content?: unknown; refusal?: string | null }; finish_reason?: string }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const choice = json.choices?.[0];
      if (choice?.message?.refusal) throw new ProviderError(`The model declined: ${choice.message.refusal}`, 200, '');
      const text = messageText(choice?.message?.content);
      if (choice?.finish_reason === 'length' && !grown && budget < MAX_BUDGET) {
        // Cut off, most likely by reasoning: try once more with more room and less thinking.
        grown = true;
        budget = Math.min(MAX_BUDGET, budget * 2);
        if (effort) effort = 'minimal';
        continue;
      }
      if (!text) throw new ProviderError(choice?.finish_reason === 'length' ? CUT_OFF : 'The AI service sent an empty reply.', 200, '');
      let data: unknown;
      try {
        data = parseModelJson(text);
      } catch (err) {
        if (choice?.finish_reason === 'length') throw new ProviderError(CUT_OFF, 200, '');
        throw err;
      }
      return { data, inputTokens: json.usage?.prompt_tokens ?? null, outputTokens: json.usage?.completion_tokens ?? null };
    } catch (err) {
      if (!(err instanceof ProviderError) || (err.status !== 400 && err.status !== 422)) throw err;
      const said = `${err.message} ${err.body}`.toLowerCase();
      const aboutTokens = said.includes('max_completion_tokens') || said.includes('max_tokens');
      if (aboutTokens && budget > r.maxTokens && /maximum|exceed|too (large|many|high)|less than|at most|up to|limit/.test(said)) {
        // More room than this model allows: use the limit it names, or halve.
        const named = (said.match(/\d{3,6}/g) ?? []).map(Number).filter((n) => n >= r.maxTokens && n < budget);
        budget = named.length ? Math.max(...named) : Math.max(r.maxTokens, Math.floor(budget / 2));
      } else if (tokenParam === 'max_completion_tokens' && said.includes('max_completion_tokens')) tokenParam = 'max_tokens';
      else if (effort && said.includes('reasoning')) effort = /unrecognized|unknown|not supported|unsupported|not allowed|extra/.test(said) ? null : effort === 'low' ? 'minimal' : null;
      else if (format === 'schema' && /response_format|json_schema|schema/.test(said)) format = 'json';
      else if (format === 'json' && /response_format|json_object|json mode/.test(said)) format = 'none';
      else throw err;
    }
  }
  throw new ProviderError('The AI service would not accept the request.', 400, '');
}

/** Anthropic Messages: a forced tool call returns input that follows the schema. */
async function callAnthropic(ctx: AppContext, p: AiProviderRow, key: string, r: AiRequest): Promise<CallResult> {
  const json = (await send(
    ctx,
    `${p.base_url}/v1/messages`,
    { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    {
      model: p.model,
      max_tokens: r.maxTokens,
      system: r.system,
      messages: [{ role: 'user', content: r.prompt }],
      tools: [{ name: r.schemaName, description: 'Return the result in this structure.', input_schema: r.schema }],
      tool_choice: { type: 'tool', name: r.schemaName },
    }
  )) as { content?: Array<{ type: string; input?: unknown; text?: string }>; usage?: { input_tokens?: number; output_tokens?: number }; stop_reason?: string };
  const tool = json.content?.find((c) => c.type === 'tool_use');
  const data = tool?.input ?? (json.content?.find((c) => c.type === 'text')?.text ? parseModelJson(json.content!.find((c) => c.type === 'text')!.text!) : null);
  if (!data) throw new ProviderError(json.stop_reason === 'max_tokens' ? CUT_OFF : 'The AI service sent an empty reply.', 200, '');
  return { data, inputTokens: json.usage?.input_tokens ?? null, outputTokens: json.usage?.output_tokens ?? null };
}

/** Calls a given provider (or the active one) and records the call. Errors come back as plain messages. */
export async function callAi(ctx: AppContext, r: AiRequest, provider?: AiProviderRow | null): Promise<{ data: unknown; provider: string; model: string }> {
  const p = provider ?? (await activeProvider(ctx.db));
  if (!p) throw new HttpError(503, 'The AI Editor is not switched on yet. An administrator needs to choose an AI provider.');
  const key = decryptSecret(ctx.config.settingsSecret, p.api_key_enc);
  if (!key) throw new HttpError(503, p.api_key_enc ? 'The saved AI key can no longer be read. An administrator needs to enter it again.' : 'The AI Editor is not switched on yet. An administrator needs to add the provider’s API key.');
  if (!p.model) throw new HttpError(503, 'Choose a model for the AI provider in the admin dashboard.');
  const started = Date.now();
  const record = (ok: boolean, error: string | null, inTok: number | null, outTok: number | null) =>
    ctx.db
      .query(
        `INSERT INTO ai_usage (id, user_id, feature, provider_id, provider_label, model, article_id, ok, error, input_tokens, output_tokens, duration_ms)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [makeId('aiu'), r.userId, r.feature, p.id, p.label, p.model, r.articleId ?? null, ok, error?.slice(0, 300) ?? null, inTok, outTok, Date.now() - started]
      )
      .catch((err) => console.error('[ai] could not record usage', err));
  try {
    const out = p.protocol === 'anthropic' ? await callAnthropic(ctx, p, key, r) : await callOpenAi(ctx, p, key, r);
    await record(true, null, out.inputTokens, out.outputTokens);
    return { data: out.data, provider: p.label, model: p.model };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    await record(false, err instanceof ProviderError && err.status ? `${err.status}: ${message}` : message, null, null);
    if (err instanceof HttpError) throw err;
    const status = err instanceof ProviderError ? err.status : 0;
    if (status === 401 || status === 403) throw new HttpError(502, 'The AI provider refused the API key. An administrator needs to check it.', { provider: p.label });
    if (status === 429) throw new HttpError(503, 'The AI service is busy. Try again in a minute.', { provider: p.label });
    throw new HttpError(502, `The AI Editor could not finish: ${message}`, { provider: p.label });
  }
}

/** Lists the models a provider offers, for the admin to choose from. */
export async function listModels(ctx: AppContext, p: AiProviderRow, key: string): Promise<string[]> {
  const url = p.protocol === 'anthropic' ? `${p.base_url}/v1/models?limit=100` : `${p.base_url}/models`;
  const headers: Record<string, string> = p.protocol === 'anthropic' ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } : { Authorization: `Bearer ${key}` };
  let res: Response;
  try {
    res = await ctx.aiFetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new HttpError(502, 'Could not reach the AI service.');
  }
  if (res.status === 401 || res.status === 403) throw new HttpError(400, 'The provider refused the API key.');
  if (!res.ok) throw new HttpError(502, `The provider answered ${res.status} when asked for its models.`);
  const json = (await res.json().catch(() => ({}))) as { data?: Array<{ id?: string; name?: string }>; models?: Array<{ id?: string; name?: string }> };
  const ids = (json.data ?? json.models ?? []).map((m) => String(m.id ?? m.name ?? '').replace(/^models\//, '')).filter(Boolean);
  // Leave out models that cannot write text replies.
  const skip = /embed|whisper|tts|dall-e|image|moderation|audio|realtime|transcribe|speech|vision-preview|sam-/i;
  return [...new Set(ids.filter((id) => !skip.test(id)))].slice(0, 200);
}

// ---------------------------------------------------------------------------
// The AI Editor
// ---------------------------------------------------------------------------

const AREAS = ['structure', 'clarity', 'grammar', 'accuracy', 'sources', 'headline', 'summary', 'style', 'legal'] as const;

const str = { type: 'string' };
const strList = { type: 'array', items: str };

const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    score: { type: 'integer', minimum: 0, maximum: 100 },
    verdict: { type: 'string', enum: ['ready', 'minor_changes', 'major_changes'] },
    overview: str,
    strengths: strList,
    improvements: {
      type: 'array',
      items: {
        type: 'object',
        properties: { area: { type: 'string', enum: [...AREAS] }, issue: str, suggestion: str },
        required: ['area', 'issue', 'suggestion'],
        additionalProperties: false,
      },
    },
    lineEdits: {
      type: 'array',
      items: { type: 'object', properties: { original: str, suggestion: str, reason: str }, required: ['original', 'suggestion', 'reason'], additionalProperties: false },
    },
    headlines: strList,
    summary: str,
    factChecks: strList,
  },
  required: ['score', 'verdict', 'overview', 'strengths', 'improvements', 'lineEdits', 'headlines', 'summary', 'factChecks'],
  additionalProperties: false,
};

const READERSHIP =
  'MMS PLUS is a Nigerian publication of journalism, research and expert opinion. Its readers are decision-makers, policymakers, professionals, technocrats, industry leaders and investors across the public and private sectors.';

export interface StoryForAi {
  title: string;
  subtitle?: string;
  summary: string;
  previewContent: string;
  fullContent: string;
  category: ArticleCategory | string;
  contentType: string;
  sourceReferences?: string;
  tags?: string[];
}

const MAX_STORY_CHARS = 60_000;

function storyPrompt(s: StoryForAi): string {
  const body = plainText(`${s.previewContent}\n\n${s.fullContent}`);
  const clipped = body.length > MAX_STORY_CHARS ? `${body.slice(0, MAX_STORY_CHARS)}\n\n[The rest of the story was cut for length.]` : body;
  return [
    `Section: ${s.category}`,
    `Story type: ${s.contentType}`,
    s.tags?.length ? `Sectors: ${s.tags.join(', ')}` : null,
    `Headline: ${s.title || '(none yet)'}`,
    s.subtitle ? `Standfirst: ${s.subtitle}` : null,
    `Writer's summary: ${s.summary || '(none yet)'}`,
    s.sourceReferences ? `Sources listed by the writer:\n${s.sourceReferences}` : 'Sources listed by the writer: none',
    '',
    'Story text:',
    clipped,
  ]
    .filter((l) => l !== null)
    .join('\n');
}

const asStr = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const asList = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.map((x) => asStr(x, max)).filter(Boolean).slice(0, n) : []);
const clampScore = (v: unknown) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));

export async function editorReview(ctx: AppContext, userId: string, story: StoryForAi, articleId: string | null): Promise<Omit<AiEditorReview, 'remainingToday'>> {
  const out = await callAi(ctx, {
    feature: 'editor_review',
    userId,
    articleId,
    schemaName: 'editor_review',
    schema: REVIEW_SCHEMA,
    maxTokens: 4000,
    system: [
      `You are the AI Editor at MMS PLUS. ${READERSHIP}`,
      'Edit like a senior newspaper sub-editor helping a writer before an editor sees the story. Be specific, practical and kind.',
      'Use the British English spelling Nigerian newspapers use. Never invent facts, quotes or figures; where something needs checking, list it under factChecks.',
      'score: 0 to 100 for how ready the story is to publish. verdict: ready, minor_changes or major_changes.',
      'overview: two or three sentences on the story as a whole. strengths: up to 4. improvements: up to 8, most important first.',
      'lineEdits: up to 10 sentence-level fixes. "original" must be copied exactly, character for character, from the story text, and be under 300 characters, so the writer can apply it.',
      'headlines: 3 headline options in sentence case, under 14 words, accurate and not clickbait.',
      'summary: a 100 to 200 word summary of the story in the third person, suitable for the editors.',
      'factChecks: claims, names and figures the writer should confirm before publishing.',
    ].join('\n'),
    prompt: storyPrompt(story),
  });
  const d = (out.data ?? {}) as Record<string, unknown>;
  const verdict = ['ready', 'minor_changes', 'major_changes'].includes(String(d.verdict)) ? (d.verdict as AiEditorReview['verdict']) : 'minor_changes';
  return {
    score: clampScore(d.score),
    verdict,
    overview: asStr(d.overview, 1500),
    strengths: asList(d.strengths, 4, 300),
    improvements: (Array.isArray(d.improvements) ? d.improvements : [])
      .map((i) => {
        const o = (i ?? {}) as Record<string, unknown>;
        return { area: AREAS.includes(o.area as (typeof AREAS)[number]) ? String(o.area) : 'style', issue: asStr(o.issue, 400), suggestion: asStr(o.suggestion, 600) };
      })
      .filter((i) => i.issue)
      .slice(0, 8),
    lineEdits: (Array.isArray(d.lineEdits) ? d.lineEdits : [])
      .map((i) => {
        const o = (i ?? {}) as Record<string, unknown>;
        return { original: asStr(o.original, 400), suggestion: asStr(o.suggestion, 600), reason: asStr(o.reason, 300) };
      })
      .filter((i) => i.original && i.suggestion && i.original !== i.suggestion)
      .slice(0, 10),
    headlines: asList(d.headlines, 3, 160),
    summary: asStr(d.summary, 2000),
    factChecks: asList(d.factChecks, 8, 300),
    provider: out.provider,
    model: out.model,
    ranAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Writing help inside the editor: headlines, a standfirst, a summary, and passage rewrites
// ---------------------------------------------------------------------------

/** What each action asks for, and how many options come back. */
const ASSIST: Record<AiAssistAction, { task: string; count: number; usesPassage: boolean }> = {
  headline: {
    task: 'Write 3 headline options for this story: sentence case, under 14 words, accurate, specific and not clickbait. No full stop at the end.',
    count: 3,
    usesPassage: false,
  },
  subtitle: {
    task: 'Write 3 standfirst options: one or two sentences, under 40 words, saying what the story is about and why it matters, so readers want to read on.',
    count: 3,
    usesPassage: false,
  },
  summary: {
    task: 'Write a summary of 100 to 200 words for the editors, in the third person: what the story is about, who is in it and why it matters now. One option.',
    count: 1,
    usesPassage: false,
  },
  improve: {
    task: 'Rewrite the passage so it reads better: clearer, tighter sentences, better flow and a stronger opening line. Keep the writer’s meaning, facts, quotes and voice. One option.',
    count: 1,
    usesPassage: true,
  },
  grammar: {
    task: 'Correct the grammar, spelling and punctuation of the passage. Change nothing else: keep every word that is already correct. One option.',
    count: 1,
    usesPassage: true,
  },
  shorten: {
    task: 'Cut the passage by about a third. Keep every fact, name, figure and quote; remove repetition and padding. One option.',
    count: 1,
    usesPassage: true,
  },
  expand: {
    task: 'Develop the passage so a reader new to the subject follows it: explain, add context from elsewhere in the story and smooth the transitions. Do not add facts, figures, names or quotes that are not already in the story. One option.',
    count: 1,
    usesPassage: true,
  },
  continue: {
    task: 'Write the next one or two paragraphs, following on from where the writer stopped, in the same voice. Use only facts already in the story. If the story needs facts you do not have, stop there and say what is missing in note. One option, without repeating the writer’s text.',
    count: 1,
    usesPassage: true,
  },
};

const ASSIST_SCHEMA = {
  type: 'object',
  properties: { options: strList, note: str },
  required: ['options', 'note'],
  additionalProperties: false,
};

/** The longest passage a rewrite takes: about 2,000 words. */
export const MAX_ASSIST_PASSAGE = 12_000;

/** Takes off what models wrap answers in: code fences, quotes, a "Headline:" label. */
function cleanOption(raw: string, oneLine: boolean): string {
  let t = raw.trim().replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/, '').trim();
  if (oneLine) {
    t = t.replace(/\s*\n+\s*/g, ' ').replace(/^(headline|standfirst|subtitle|option \d+)\s*[:.-]\s*/i, '');
    const q = /^["“'‘](.*)["”'’]$/.exec(t);
    if (q) t = q[1].trim();
  }
  return t;
}

export async function editorAssist(
  ctx: AppContext,
  userId: string,
  action: AiAssistAction,
  story: StoryForAi,
  passage: string,
  articleId: string | null
): Promise<{ options: string[]; note: string }> {
  const spec = ASSIST[action];
  const oneLine = action === 'headline' || action === 'subtitle';
  // A rewrite comes back about as long as what went in (expand and continue run longer).
  const passageTokens = Math.ceil(passage.length / 3);
  const maxTokens = spec.usesPassage
    ? Math.min(8000, Math.max(800, Math.round(passageTokens * (action === 'expand' ? 2 : action === 'continue' ? 0 : 1.2)) + (action === 'continue' ? 1200 : 400)))
    : action === 'summary'
      ? 1000
      : 600;
  const context = spec.usesPassage
    ? [
        `Section: ${story.category}`,
        `Headline: ${story.title || '(none yet)'}`,
        story.summary ? `Writer's summary: ${story.summary}` : null,
        action === 'continue' ? `\nThe story so far (continue from its last sentence):\n${passage}` : `\nThe passage:\n${passage}`,
      ]
        .filter((l) => l !== null)
        .join('\n')
    : storyPrompt({ ...story, previewContent: story.previewContent, fullContent: story.fullContent.slice(0, 30_000) });
  const out = await callAi(ctx, {
    feature: 'editor_assist',
    userId,
    articleId,
    schemaName: 'editor_assist',
    schema: ASSIST_SCHEMA,
    maxTokens,
    system: [
      `You are a writing assistant for writers at MMS PLUS. ${READERSHIP}`,
      'Use the British English spelling Nigerian newspapers use. Never invent facts, quotes, names or figures.',
      spec.usesPassage
        ? 'The passage is Markdown. Keep its formatting: headings, lists, links and images stay exactly as written. Return Markdown only, with no preamble and no code fences.'
        : 'Return plain text, with no Markdown, no quotation marks around options and no labels.',
      `Task: ${spec.task}`,
      'Put your answer in options. note: one short sentence for the writer, for example what you changed or what to check. Leave it empty if there is nothing to say.',
    ].join('\n'),
    prompt: context,
  });
  const d = (out.data ?? {}) as Record<string, unknown>;
  const limit = action === 'headline' ? 200 : action === 'subtitle' ? 400 : action === 'summary' ? 2000 : 40_000;
  const options = (Array.isArray(d.options) ? d.options : [])
    .map((o) => (typeof o === 'string' ? cleanOption(o, oneLine).slice(0, limit) : ''))
    .filter(Boolean)
    .slice(0, spec.count);
  if (!options.length) throw new HttpError(502, 'The AI did not suggest anything this time. Try again.');
  return { options, note: asStr(d.note, 300) };
}

// ---------------------------------------------------------------------------
// Writing help for advertisers: the ad itself, and the business description
// ---------------------------------------------------------------------------

/** The rules every ad on MMS PLUS keeps, whoever writes it. */
const AD_RULES = [
  'Ads on MMS PLUS are labelled Advertisement and appear beside journalism. They must be honest, clear and professional, in line with the Advertising Regulatory Council of Nigeria (ARCON) code.',
  'Use only facts the advertiser gave. Never invent prices, discounts, dates, awards, rankings, statistics, clients, licences or testimonials.',
  'No guarantees of returns or results, no "best" or "No. 1" unless the advertiser said so, no pressure tactics and no ALL CAPS.',
  'Use the British English spelling Nigerian newspapers use.',
];

/** Cuts text to a length at a word boundary, without a dangling comma or dash. */
function fitTo(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.6 ? cut.slice(0, space) : t.slice(0, max)).replace(/[\s,;:–—-]+$/, '');
}

const AD_COPY_SCHEMA = {
  type: 'object',
  properties: {
    options: {
      type: 'array',
      items: { type: 'object', properties: { headline: str, body: str, ctaLabel: str }, required: ['headline', 'body', 'ctaLabel'], additionalProperties: false },
    },
    note: str,
  },
  required: ['options', 'note'],
  additionalProperties: false,
};

export interface AdForAi {
  businessName: string;
  category: string;
  about: string;
  website: string;
  objective: string;
  format: string;
  brief: string;
  headline: string;
  body: string;
  ctaLabel: string;
  destination: string;
  story: { title: string; subtitle: string; summary: string } | null;
}

/** Three ad options (headline, text and button) from the business details and the brief. */
export async function adCopy(ctx: AppContext, userId: string, ad: AdForAi): Promise<{ options: Array<{ headline: string; body: string; ctaLabel: string }>; note: string }> {
  const drafted = ad.headline || ad.body;
  const out = await callAi(ctx, {
    feature: 'ad_assist',
    userId,
    schemaName: 'ad_copy',
    schema: AD_COPY_SCHEMA,
    maxTokens: 900,
    system: [
      `You write advertising copy for businesses that advertise on MMS PLUS. ${READERSHIP}`,
      'Write for busy professionals: concrete, specific and calm. Say what is offered, to whom, and the next step.',
      ...AD_RULES,
      'headline: sentence case, under 90 characters (aim for 40 to 70), no full stop unless it is a question.',
      'body: one or two sentences, under 240 characters, adding what the headline leaves out.',
      'ctaLabel: the button, one to three words, under 24 characters, matching the goal: for example Learn more, Get a quote, Book a call, Chat on WhatsApp, Visit our site.',
      'Write 3 options that take different angles, such as the benefit, the offer and the problem solved.',
      'note: one short sentence for the advertiser, for example a fact they could add to make the ad stronger. Leave it empty if there is nothing to say.',
    ].join('\n'),
    prompt: [
      `Business: ${ad.businessName}`,
      `What it does: ${ad.category}`,
      ad.about ? `About the business: ${ad.about}` : null,
      ad.website ? `Website: ${ad.website}` : null,
      `Goal of the ad: ${ad.objective}`,
      `Format: ${ad.format}`,
      ad.destination ? `Where readers go: ${ad.destination}` : null,
      ad.story ? `The ad puts this published MMS PLUS story in front of readers. Headline: ${ad.story.title}${ad.story.subtitle ? `\nStandfirst: ${ad.story.subtitle}` : ''}${ad.story.summary ? `\nSummary: ${ad.story.summary}` : ''}` : null,
      ad.brief ? `\nWhat the advertiser wants to promote, in their words:\n${ad.brief}` : '\nThe advertiser gave no brief: promote the business itself.',
      drafted ? `\nThe advertiser's draft, to improve on:\nHeadline: ${ad.headline || '(none)'}\nText: ${ad.body || '(none)'}\nButton: ${ad.ctaLabel || '(none)'}` : null,
    ]
      .filter((l) => l !== null)
      .join('\n'),
  });
  const d = (out.data ?? {}) as Record<string, unknown>;
  const options = (Array.isArray(d.options) ? d.options : [])
    .map((o) => {
      const x = (o ?? {}) as Record<string, unknown>;
      return {
        headline: fitTo(cleanOption(asStr(x.headline, 400), true), 90),
        body: fitTo(cleanOption(asStr(x.body, 800), true), 240),
        ctaLabel: fitTo(cleanOption(asStr(x.ctaLabel, 80), true).replace(/[.!]+$/, ''), 24),
      };
    })
    .filter((o) => o.headline && o.body)
    .slice(0, 3);
  if (!options.length) throw new HttpError(502, 'The AI did not suggest anything this time. Try again.');
  return { options: options.map((o) => ({ ...o, ctaLabel: o.ctaLabel || 'Learn more' })), note: asStr(d.note, 300) };
}

export interface BusinessForAi {
  businessName: string;
  category: string;
  city: string;
  country: string;
  website: string;
  description: string;
}

/** Two versions of the short "About the business" text the editors read when they verify a business. */
export async function businessBlurb(ctx: AppContext, userId: string, b: BusinessForAi): Promise<{ options: string[]; note: string }> {
  const out = await callAi(ctx, {
    feature: 'ad_assist',
    userId,
    schemaName: 'business_blurb',
    schema: ASSIST_SCHEMA,
    maxTokens: 700,
    system: [
      `You help businesses set up their advertiser profile on MMS PLUS. ${READERSHIP}`,
      'Write the "About the business" text: what the business offers and who it serves, plainly and factually, in the first person plural ("We…") or about the business by name.',
      'Editors read it when they verify the business, so it must be accurate. Use only the details given. Never invent years, sizes, clients, awards, licences, locations or figures.',
      'Use the British English spelling Nigerian newspapers use. Plain text, no Markdown, no quotation marks.',
      'Write 2 options, each under 500 characters (aim for 200 to 350). If the owner wrote a draft, improve it and keep its facts. If there is little to go on, keep it short and general.',
      'note: one short sentence, for example what the owner could add (services, customers, years in business). Leave it empty if there is nothing to say.',
    ].join('\n'),
    prompt: [
      `Business: ${b.businessName}`,
      `What it does: ${b.category}`,
      [b.city, b.country].filter(Boolean).length ? `Based in: ${[b.city, b.country].filter(Boolean).join(', ')}` : null,
      b.website ? `Website: ${b.website}` : null,
      b.description ? `\nThe owner's draft:\n${b.description}` : '\nThe owner has not written anything yet.',
    ]
      .filter((l) => l !== null)
      .join('\n'),
  });
  const d = (out.data ?? {}) as Record<string, unknown>;
  const options = (Array.isArray(d.options) ? d.options : [])
    .map((o) => (typeof o === 'string' ? fitTo(cleanOption(o, true), 500) : ''))
    .filter(Boolean)
    .slice(0, 2);
  if (!options.length) throw new HttpError(502, 'The AI did not suggest anything this time. Try again.');
  return { options, note: asStr(d.note, 300) };
}

// ---------------------------------------------------------------------------
// The editors' first assessment of a Premium submission
// ---------------------------------------------------------------------------

const ASSESSMENT_SCHEMA = {
  type: 'object',
  properties: {
    score: { type: 'integer', minimum: 0, maximum: 100 },
    recommendation: { type: 'string', enum: ['approve', 'revise', 'decline'] },
    summary: str,
    strengths: strList,
    concerns: strList,
    policyFlags: strList,
    factChecks: strList,
  },
  required: ['score', 'recommendation', 'summary', 'strengths', 'concerns', 'policyFlags', 'factChecks'],
  additionalProperties: false,
};

export async function assessSubmission(ctx: AppContext, articleId: string, actorId: string | null): Promise<AiAssessment> {
  const a = await ctx.db.one<{
    title: string;
    subtitle: string;
    summary: string;
    preview_content: string;
    full_content: string;
    category: ArticleCategory;
    content_type: string;
    source_references: string;
    tags: string[];
  }>('SELECT title, subtitle, summary, preview_content, full_content, category, content_type, source_references, tags FROM articles WHERE id = $1', [articleId]);
  if (!a) throw new HttpError(404, 'Story not found.');
  let assessment: AiAssessment;
  try {
    const out = await callAi(ctx, {
      feature: 'editorial_assessment',
      userId: actorId,
      articleId,
      schemaName: 'editorial_assessment',
      schema: ASSESSMENT_SCHEMA,
      maxTokens: 2500,
      system: [
        `You assist the editorial desk of MMS PLUS with a first quality assessment of a submitted story. ${READERSHIP}`,
        'Human editors make every decision; your job is to help them see quickly what needs attention.',
        'Judge the writing, structure, news value for this readership, sourcing, factual risk, legal risk (defamation, privacy, copyright) and whether it reads as original work.',
        'policyFlags: anything that may break publishing rules, such as hate, harassment, explicit content, undisclosed advertising or personal data. Leave it empty when there is nothing.',
        'recommendation: approve, revise or decline. summary: three or four sentences for the editor. strengths and concerns: up to 5 each. factChecks: up to 6 claims to verify.',
      ].join('\n'),
      prompt: storyPrompt({
        title: a.title,
        subtitle: a.subtitle,
        summary: a.summary,
        previewContent: a.preview_content,
        fullContent: a.full_content,
        category: a.category,
        contentType: a.content_type,
        sourceReferences: a.source_references,
        tags: a.tags,
      }),
    });
    const d = (out.data ?? {}) as Record<string, unknown>;
    assessment = {
      status: 'ok',
      ranAt: new Date().toISOString(),
      provider: out.provider,
      model: out.model,
      score: clampScore(d.score),
      recommendation: ['approve', 'revise', 'decline'].includes(String(d.recommendation)) ? (d.recommendation as AiAssessment['recommendation']) : 'revise',
      summary: asStr(d.summary, 1500),
      strengths: asList(d.strengths, 5, 300),
      concerns: asList(d.concerns, 5, 300),
      policyFlags: asList(d.policyFlags, 5, 300),
      factChecks: asList(d.factChecks, 6, 300),
    };
  } catch (err) {
    assessment = {
      status: 'failed',
      ranAt: new Date().toISOString(),
      provider: '',
      model: '',
      score: 0,
      recommendation: 'revise',
      summary: '',
      strengths: [],
      concerns: [],
      policyFlags: [],
      factChecks: [],
      error: err instanceof Error ? err.message : 'The assessment could not run.',
    };
  }
  await ctx.db.query('UPDATE articles SET ai_assessment = $1::jsonb WHERE id = $2', [JSON.stringify(assessment), articleId]);
  return assessment;
}

/** A tiny request that proves the key, model and endpoint work together. */
export async function testProvider(ctx: AppContext, p: AiProviderRow, userId: string): Promise<{ ok: boolean; message: string }> {
  try {
    const out = await callAi(
      ctx,
      {
        feature: 'connection_test',
        userId,
        schemaName: 'connection_test',
        schema: { type: 'object', properties: { ok: { type: 'boolean' }, reply: { type: 'string' } }, required: ['ok', 'reply'], additionalProperties: false },
        maxTokens: 200,
        system: 'You are checking that an API connection works.',
        prompt: 'Reply with ok set to true and reply set to a five-word greeting for MMS PLUS editors.',
      },
      p
    );
    const reply = asStr((out.data as Record<string, unknown>)?.reply, 120);
    return { ok: true, message: reply ? `Connected. The model replied: “${reply}”` : 'Connected.' };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'The test failed.' };
  }
}
