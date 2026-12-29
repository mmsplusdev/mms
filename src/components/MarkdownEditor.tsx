import { useRef, useState } from 'react';
import { Bold, Heading2, Italic, Link2, List, ListOrdered, Quote } from 'lucide-react';
import { type AiAssistApi, AiButton, WRITE_ACTIONS } from './AiAssist.tsx';
import { ImageUploadButton } from './ImageUpload.tsx';
import { Markdown } from './Markdown.tsx';
import { Alert, Button, errorMessage } from './ui.tsx';
import type { AiAssistAction, AiAssistResult } from '../types/mms.ts';

const countWords = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);

/** What an AI suggestion would change: the passage it rewrites, or where new text goes. */
interface Pending {
  action: AiAssistAction;
  start: number;
  end: number;
  original: string;
}

/**
 * Markdown textarea with a small formatting toolbar, image upload and live preview.
 * Markdown keeps stored articles safe: no raw HTML ever reaches readers.
 */
export function MarkdownEditor({
  id,
  value,
  onChange,
  rows = 14,
  placeholder,
  allowImages = true,
  ai,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
  allowImages?: boolean;
  /** Adds the AI writing tools to the toolbar. */
  ai?: AiAssistApi;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<'write' | 'preview'>('write');
  const [aiOpen, setAiOpen] = useState(false);
  const [sel, setSel] = useState<[number, number] | null>(null);
  const [busy, setBusy] = useState<Pending | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [result, setResult] = useState<AiAssistResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ before: string; label: string } | null>(null);

  /** Whether the writer has been in the box: until then the AI works on all of it, from the end. */
  const touched = useRef(false);
  const trackSelection = () => {
    const el = ref.current;
    if (!el) return;
    touched.current = true;
    setSel([el.selectionStart, el.selectionEnd]);
  };
  const hasSelection = Boolean(sel && sel[1] > sel[0] && value.slice(sel[0], sel[1]).trim());

  const askAi = async (action: AiAssistAction, again?: Pending) => {
    if (!ai) return;
    let target = again;
    if (!target) {
      // Read the selection from the box itself: it keeps it after the button takes focus.
      const el = ref.current;
      const [s0, s1] = el && touched.current ? [el.selectionStart, el.selectionEnd] : [value.length, value.length];
      if (action === 'continue') {
        // From the cursor (or the end of the selection) if the writer has put it somewhere, otherwise from the end.
        const at = s1 > 0 ? s1 : value.length;
        target = { action, start: at, end: at, original: value.slice(0, at) };
      } else if (s1 > s0 && value.slice(s0, s1).trim()) {
        target = { action, start: s0, end: s1, original: value.slice(s0, s1) };
      } else {
        target = { action, start: 0, end: value.length, original: value };
      }
    }
    setBusy(target);
    setAiError(null);
    setUndo(null);
    try {
      const r = await ai.run(action, target.original);
      if (r) {
        setPending(target);
        setResult(r);
      }
    } catch (err) {
      setAiError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const discard = () => {
    setPending(null);
    setResult(null);
  };

  /** Puts the suggestion in, as long as the text it replaces has not been edited since. */
  const apply = (how: 'replace' | 'below') => {
    if (!pending || !result) return;
    const text = result.options[0];
    let { start, end } = pending;
    if (pending.action !== 'continue' && value.slice(start, end) !== pending.original) {
      const at = value.indexOf(pending.original);
      if (at < 0) {
        setAiError('That text has changed since you asked, so nothing was replaced. Copy what you want from the suggestion, or ask again.');
        return;
      }
      start = at;
      end = at + pending.original.length;
    }
    const before = value;
    let next: string;
    let caret: [number, number];
    if (pending.action === 'continue' || how === 'below') {
      const at = pending.action === 'continue' ? Math.min(start, value.length) : end;
      const head = value.slice(0, at).replace(/\s+$/, '');
      const tail = value.slice(at).replace(/^\s+/, '');
      const joined = head ? `${head}\n\n${text}` : text;
      next = tail ? `${joined}\n\n${tail}` : joined;
      caret = [joined.length - text.length, joined.length];
    } else {
      next = value.slice(0, start) + text + value.slice(end);
      caret = [start, start + text.length];
    }
    onChange(next);
    setUndo({ before, label: pending.action === 'continue' || how === 'below' ? 'Added.' : 'Replaced.' });
    discard();
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(caret[0], caret[1]);
      setSel(caret);
    });
  };

  const wrap = (before: string, after = before, placeholderText = 'text') => {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    const selected = value.slice(s, e) || placeholderText;
    const next = value.slice(0, s) + before + selected + after + value.slice(e);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + before.length, s + before.length + selected.length);
    });
  };

  const linePrefix = (prefix: string) => {
    const el = ref.current;
    if (!el) return;
    const start = value.lastIndexOf('\n', el.selectionStart - 1) + 1;
    onChange(value.slice(0, start) + prefix + value.slice(start));
    requestAnimationFrame(() => el.focus());
  };

  const insert = (text: string) => {
    const el = ref.current;
    const at = el ? el.selectionStart : value.length;
    onChange(value.slice(0, at) + text + value.slice(at));
  };

  const tools = [
    { label: 'Bold', icon: Bold, run: () => wrap('**') },
    { label: 'Italic', icon: Italic, run: () => wrap('_') },
    { label: 'Heading', icon: Heading2, run: () => linePrefix('## ') },
    { label: 'Quote', icon: Quote, run: () => linePrefix('> ') },
    { label: 'Bulleted list', icon: List, run: () => linePrefix('- ') },
    { label: 'Numbered list', icon: ListOrdered, run: () => linePrefix('1. ') },
    { label: 'Link', icon: Link2, run: () => wrap('[', '](https://)', 'link text') },
  ];

  return (
    <div className="rounded-lg border border-line-2 bg-surface overflow-hidden transition-[border-color,box-shadow] focus-within:border-ink-3 focus-within:ring-4 focus-within:ring-ink/5 dark:focus-within:border-brass/60 dark:focus-within:ring-brass/10">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-line px-2 py-1.5 bg-surface-2/50">
        <div className="flex rounded-md bg-surface-2 p-0.5 mr-2" role="group" aria-label="Editor mode">
          {(['write', 'preview'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              className={`px-2.5 py-1 rounded text-xs font-semibold capitalize cursor-pointer transition-colors ${mode === m ? 'bg-surface text-ink shadow-sm' : 'text-ink-3 hover:text-ink'}`}
            >
              {m}
            </button>
          ))}
        </div>
        {mode === 'write' &&
          tools.map((t) => (
            <button
              key={t.label}
              type="button"
              title={t.label}
              aria-label={t.label}
              onClick={t.run}
              className="inline-flex items-center justify-center w-8 h-8 rounded-md text-ink-3 hover:text-ink hover:bg-surface-2 cursor-pointer"
            >
              <t.icon className="w-4 h-4" />
            </button>
          ))}
        {mode === 'write' && ai && (
          <span className="ml-1">
            <AiButton assist={ai} pressed={aiOpen} onClick={() => setAiOpen((o) => !o)}>
              AI
            </AiButton>
          </span>
        )}
        {mode === 'write' && allowImages && (
          <span className="ml-auto">
            <ImageUploadButton kind="article" label="Image" onUploaded={(url, alt) => insert(`\n\n![${alt}](${url})\n\n`)} />
          </span>
        )}
      </div>
      {mode === 'write' && ai && aiOpen && (
        <div className="border-b border-line bg-brass-soft/25 px-3 py-2.5 font-sans">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="AI writing tools">
            {WRITE_ACTIONS.map((w) => (
              <Button key={w.action} size="sm" variant="secondary" className="h-7! px-2.5! text-xs!" disabled={Boolean(busy)} loading={busy?.action === w.action} onClick={() => askAi(w.action)}>
                {busy?.action === w.action ? `${w.working}…` : w.label}
              </Button>
            ))}
          </div>
          <p className="mt-1.5 text-[11.5px] text-ink-3">
            {hasSelection && sel
              ? `Works on the ${countWords(value.slice(sel[0], sel[1])).toLocaleString('en-NG')} words you selected. Continue writing picks up from the end of them.`
              : 'Select a passage to work on part of it, or the tools use the whole box. Continue writing picks up from your cursor.'}
          </p>
          {busy && <p className="mt-1 text-[11.5px] text-ink-3">This can take up to a minute for a long passage.</p>}
          {aiError && (
            <Alert tone="warning" className="mt-2">
              {aiError}
            </Alert>
          )}
          {undo && !result && (
            <div className="mt-2 flex items-center gap-2 text-[12.5px] text-ink-2">
              {undo.label}
              <button
                type="button"
                className="underline cursor-pointer hover:text-ink"
                onClick={() => {
                  onChange(undo.before);
                  setUndo(null);
                }}
              >
                Undo
              </button>
            </div>
          )}
          {result && pending && (
            <div className="mt-2.5 rounded-lg border border-brass/40 bg-surface" role="region" aria-label="AI suggestion">
              <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-ink-3">{WRITE_ACTIONS.find((w) => w.action === pending.action)?.label}</span>
                <span className="text-[11px] text-ink-4">{result.remainingToday} left today</span>
              </div>
              <div className="max-h-80 overflow-y-auto px-4 py-2 text-[15px]">
                <Markdown className="text-[15.5px]! leading-relaxed!">{result.options[0]}</Markdown>
              </div>
              {result.note && <p className="px-4 pb-2 text-xs text-ink-3">{result.note}</p>}
              <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-3 py-2">
                {pending.action === 'continue' ? (
                  <Button size="sm" variant="gold" onClick={() => apply('below')}>
                    Add to my story
                  </Button>
                ) : (
                  <>
                    <Button size="sm" variant="gold" onClick={() => apply('replace')}>
                      {pending.start === 0 && pending.end === pending.original.length && pending.original === value ? 'Replace all' : 'Replace selection'}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => apply('below')}>
                      Insert below
                    </Button>
                  </>
                )}
                <Button size="sm" variant="ghost" onClick={() => askAi(pending.action, pending)} loading={busy?.action === pending.action} disabled={result.remainingToday <= 0}>
                  Try again
                </Button>
                <Button size="sm" variant="ghost" onClick={discard}>
                  Discard
                </Button>
                <span className="ml-auto text-[11px] text-ink-4">Check facts yourself before you keep it.</span>
              </div>
            </div>
          )}
        </div>
      )}
      {mode === 'write' ? (
        <textarea
          id={id}
          ref={ref}
          rows={rows}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            trackSelection();
          }}
          onSelect={trackSelection}
          onKeyUp={trackSelection}
          onMouseUp={trackSelection}
          onTouchEnd={trackSelection}
          onFocus={() => (touched.current = true)}
          placeholder={placeholder}
          className="block w-full px-4 py-3.5 font-serif text-[17px] leading-[1.7] text-ink placeholder:text-ink-4 bg-transparent focus:outline-none resize-y"
        />
      ) : (
        <div className="px-5 py-3 min-h-[12rem]">{value.trim() ? <Markdown>{value}</Markdown> : <p className="py-6 text-sm text-ink-4">Nothing to preview yet.</p>}</div>
      )}
      <div className="flex flex-wrap justify-between gap-2 px-3 py-1.5 text-[11px] text-ink-3 border-t border-line font-mono">
        <span>**bold** · _italic_ · ## heading · &gt; quote · - list · [link](https://…)</span>
        <span>{value.trim() ? value.trim().split(/\s+/).length.toLocaleString('en-NG') : 0} words</span>
      </div>
    </div>
  );
}
