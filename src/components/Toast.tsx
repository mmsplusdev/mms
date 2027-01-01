import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

type Tone = 'success' | 'error' | 'info' | 'warning';
interface ToastItem {
  id: number;
  tone: Tone;
  message: string;
}
type ShowToast = (message: string, tone?: Tone) => void;

const ToastContext = createContext<ShowToast>(() => undefined);

const STYLE: Record<Tone, { icon: string; Icon: typeof Info; bar: string }> = {
  success: { icon: 'text-positive', Icon: CheckCircle2, bar: 'bg-positive' },
  error: { icon: 'text-negative', Icon: XCircle, bar: 'bg-negative' },
  warning: { icon: 'text-caution', Icon: AlertTriangle, bar: 'bg-caution' },
  info: { icon: 'text-info', Icon: Info, bar: 'bg-info' },
};

/** How long a message stays up: long enough to read it, longer for errors. */
const lifetime = (t: ToastItem) => Math.min(12_000, (t.tone === 'error' ? 7_000 : 4_500) + t.message.length * 35);

/**
 * Messages that pop up over the page wherever the reader has scrolled to, instead of an alert at
 * the top of the page. They outlive page changes, so "Submitted" still shows after the editor
 * moves on to the studio.
 */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const show = useCallback<ShowToast>((message, tone = 'success') => {
    const id = next.current++;
    // The same message twice in a row replaces the first, so a double press does not stack copies.
    setItems((list) => [...list.filter((t) => t.message !== message).slice(-2), { id, tone, message }]);
  }, []);
  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {createPortal(
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 top-3 sm:top-5 z-[100] flex flex-col items-center gap-2 px-3"
        >
          {items.map((t) => (
            <Toast key={t.id} item={t} onClose={() => dismiss(t.id)} />
          ))}
        </div>,
        document.body
      )}
    </ToastContext.Provider>
  );
}

function Toast({ item, onClose }: { item: ToastItem; onClose: () => void }) {
  const { icon, Icon, bar } = STYLE[item.tone];
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(onClose, lifetime(item));
    return () => clearTimeout(timer);
  }, [item, paused, onClose]);
  return (
    <div
      role={item.tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="pointer-events-auto relative w-full max-w-md overflow-hidden rounded-lg border border-line bg-surface shadow-lg shadow-ink/10 animate-toast-in"
    >
      <span className={`absolute inset-y-0 left-0 w-1 ${bar}`} aria-hidden="true" />
      <div className="flex gap-3 py-3 pl-4 pr-2 text-sm leading-relaxed text-ink">
        <Icon className={`w-[18px] h-[18px] mt-px shrink-0 ${icon}`} aria-hidden="true" />
        <p className="min-w-0 flex-1">{item.message}</p>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 -my-1 grid place-items-center w-8 h-8 rounded-md text-ink-3 hover:text-ink hover:bg-ink/5"
          aria-label="Close message"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

/** Shows a message over the page: toast('Draft saved.'), toast('Could not save.', 'error'). */
export function useToast(): ShowToast {
  return useContext(ToastContext);
}
