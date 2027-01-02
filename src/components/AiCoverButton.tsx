import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Button, errorMessage } from './ui.tsx';
import { usePremiumAi } from './AiAssist.tsx';
import { useToast } from './Toast.tsx';
import { api } from '../lib/api.ts';

interface StoryForCover {
  articleId?: string | null;
  title: string;
  subtitle: string;
  category: string;
}

/**
 * "Create with AI" beside "Upload cover". Every writer sees it; only Premium members can use it,
 * and anyone else is asked to upgrade. The picture is an illustration, labelled as made with AI.
 */
export function AiCoverButton({ story, onCreated }: { story: StoryForCover; onCreated: (url: string, alt: string) => void }) {
  const { premium, gate, askToUpgrade, upgradeModal } = usePremiumAi('writer');
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [brief, setBrief] = useState('');
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState<number | null>(null);

  const toggle = () => {
    if (!premium) return askToUpgrade();
    setOpen((o) => !o);
  };

  const create = async () => {
    if (!story.title.trim() && brief.trim().split(/\s+/).filter(Boolean).length < 3) {
      toast('Add your headline first, or describe the picture you want.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const r = await gate(() => api.aiCoverImage({ ...story, brief }));
      if (!r) return;
      onCreated(r.image.url, r.image.alt);
      setLeft(r.image.remainingToday);
      toast('Your AI cover is ready. Readers will see it is an illustration made with AI. Not right? Create another, or upload your own.', 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {upgradeModal}
      <Button variant="secondary" size="sm" onClick={toggle} aria-expanded={premium ? open : undefined}>
        <Sparkles className="w-3.5 h-3.5 text-brass" />
        Create with AI
      </Button>
      {open && premium && (
        <div className="mt-2.5 w-full rounded-md border border-line bg-surface-2/60 p-3 space-y-2.5">
          <label htmlFor="ai-cover-brief" className="block text-[13px] font-medium text-ink">
            What should the picture show? <span className="font-normal text-ink-3">(optional)</span>
          </label>
          <textarea
            id="ai-cover-brief"
            value={brief}
            onChange={(e) => setBrief(e.target.value.slice(0, 300))}
            rows={2}
            placeholder="For example: container ships waiting outside Lagos port at dawn"
            className="w-full rounded-md border border-line bg-surface px-3 py-2 text-[14px] text-ink placeholder:text-ink-4 focus:outline-none focus:ring-2 focus:ring-brass/40"
          />
          <div className="flex flex-wrap items-center gap-2.5">
            <Button size="sm" loading={busy} onClick={create}>
              {busy ? 'Creating… about 20 seconds' : 'Create picture'}
            </Button>
            <span className="text-xs text-ink-3">
              Made from your headline{brief.trim() ? ' and description' : ''}. An illustration, not a photo, labelled as made with AI.
              {left !== null && ` ${left} left today.`}
            </span>
          </div>
        </div>
      )}
    </>
  );
}
