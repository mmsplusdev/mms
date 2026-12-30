import React, { createContext, useContext, useEffect, useId, useRef } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';

/**
 * Shared building blocks. Colours come from the tokens in index.css
 * (canvas, surface, ink, line, brass…), so every piece works in light and dark mode.
 */

export type ButtonVariant = 'primary' | 'gold' | 'secondary' | 'ghost' | 'danger' | 'light' | 'outlineLight';
type ButtonSize = 'sm' | 'md' | 'lg';

const BUTTON_STYLES: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover shadow-[0_1px_0_rgb(0_0_0/0.08)]',
  gold: 'bg-brass text-midnight hover:bg-brass-hover shadow-[0_1px_0_rgb(0_0_0/0.08)]',
  secondary: 'bg-surface text-ink border border-line-2 hover:border-ink-3 hover:bg-surface-2/60',
  ghost: 'text-ink-2 hover:text-ink hover:bg-surface-2',
  danger: 'bg-[#B42318] text-white hover:bg-[#912018]',
  light: 'bg-paper text-midnight hover:bg-white',
  outlineLight: 'text-paper border border-white/25 hover:border-white/50 hover:bg-white/5',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[13px] gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-6 text-[15px] gap-2',
};

export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className = '') {
  return `inline-flex items-center justify-center rounded-md font-semibold whitespace-nowrap transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed select-none ${BUTTON_SIZES[size]} ${BUTTON_STYLES[variant]} ${className}`;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  className = '',
  children,
  disabled,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize; loading?: boolean }) {
  return (
    <button type="button" {...rest} disabled={disabled || loading} className={buttonClass(variant, size, className)}>
      {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function IconButton({ label, className = '', children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={`inline-flex items-center justify-center w-9 h-9 rounded-md text-ink-2 hover:text-ink hover:bg-surface-2 transition-colors cursor-pointer ${className}`}
    >
      {children}
    </button>
  );
}

export function Card({ className = '', children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={`rounded-xl border border-line bg-surface ${className}`}>
      {children}
    </div>
  );
}

export function PageHeader({ title, eyebrow, actions, children }: { title: string; eyebrow?: string; actions?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pb-6 mb-8 border-b border-line">
      <div className="min-w-0 max-w-3xl">
        {eyebrow && <div className="eyebrow text-brass-ink mb-3">{eyebrow}</div>}
        <h1 className="text-[34px] sm:text-[42px] leading-[1.05] font-medium text-ink text-balance">{title}</h1>
        {children && <div className="mt-3 text-[15px] leading-relaxed text-ink-2 text-pretty">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** True inside the signed-in dashboard, which supplies the page's width and side margins itself. */
export const InDashboard = createContext(false);

export function Page({ children, narrow = false, className = '' }: { children: React.ReactNode; narrow?: boolean; className?: string }) {
  if (useContext(InDashboard)) return <div className={`${narrow ? 'max-w-[780px]' : ''} py-7 sm:py-10 ${className}`}>{children}</div>;
  return <div className={`${narrow ? 'max-w-[780px]' : 'max-w-page'} mx-auto px-5 sm:px-8 py-10 sm:py-12 ${className}`}>{children}</div>;
}

export function SectionTitle({ title, eyebrow, action, className = '' }: { title: React.ReactNode; eyebrow?: string; action?: React.ReactNode; className?: string }) {
  return (
    <div className={`flex items-end justify-between gap-4 border-b border-ink pb-2.5 mb-6 ${className}`}>
      <div>
        {eyebrow && <div className="eyebrow text-ink-3 mb-1.5">{eyebrow}</div>}
        <h2 className="text-[22px] sm:text-2xl font-medium text-ink leading-tight">{title}</h2>
      </div>
      {action}
    </div>
  );
}

const ALERT_STYLES = {
  info: { box: 'bg-info-soft border-info/20', icon: 'text-info', Icon: Info },
  success: { box: 'bg-positive-soft border-positive/25', icon: 'text-positive', Icon: CheckCircle2 },
  warning: { box: 'bg-caution-soft border-caution/25', icon: 'text-caution', Icon: AlertTriangle },
  error: { box: 'bg-negative-soft border-negative/25', icon: 'text-negative', Icon: XCircle },
};

export function Alert({ tone = 'info', children, className = '' }: { tone?: keyof typeof ALERT_STYLES; children: React.ReactNode; className?: string }) {
  const { box, icon, Icon } = ALERT_STYLES[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex gap-3 rounded-lg border px-4 py-3 text-sm leading-relaxed text-ink ${box} ${className}`}>
      <Icon className={`w-[18px] h-[18px] mt-px shrink-0 ${icon}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

const inputClass =
  'w-full rounded-md border border-line-2 bg-surface px-3 text-[15px] text-ink placeholder:text-ink-4 transition-[border-color,box-shadow] duration-150 hover:border-ink-4 focus:border-ink-2 focus:outline-none focus:ring-4 focus:ring-ink/8 dark:focus:border-brass dark:focus:ring-brass/15 disabled:opacity-60';

export function Field({ label, hint, error, children }: { label: string; hint?: React.ReactNode; error?: string | null; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[13px] font-medium text-ink-2">
        {label}
      </label>
      {children(id)}
      {error ? <p className="text-xs text-negative">{error}</p> : hint ? <p className="text-xs leading-relaxed text-ink-3">{hint}</p> : null}
    </div>
  );
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className = '', ...rest }, ref) => (
  <input ref={ref} {...rest} className={`${inputClass} h-10 ${className}`} />
));

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className = '', ...rest }, ref) => (
  <textarea ref={ref} {...rest} className={`${inputClass} py-2.5 leading-relaxed ${className}`} />
));

export function Select({ className = '', children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={`${inputClass} h-10 pr-8 cursor-pointer ${className}`}>
      {children}
    </select>
  );
}

const BADGE_TONES = {
  neutral: 'bg-surface-2 text-ink-2',
  gold: 'bg-brass-soft text-brass-ink',
  green: 'bg-positive-soft text-positive',
  blue: 'bg-info-soft text-info',
  amber: 'bg-caution-soft text-caution',
  red: 'bg-negative-soft text-negative',
};
export type BadgeTone = keyof typeof BADGE_TONES;

export function Badge({ tone = 'neutral', children, dot = false }: { tone?: BadgeTone; children: React.ReactNode; dot?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-medium whitespace-nowrap ${BADGE_TONES[tone]}`}>
      {dot && <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}

export function statusTone(status: string): BadgeTone {
  if (['published', 'paid', 'verified', 'approved', 'rewarded', 'unlocked', 'resolved', 'visible', 'active', 'completed', 'overturned', 'actioned'].includes(status)) return 'green';
  if (['pending_review', 'in_review', 'pending', 'processing', 'scheduled_thursday', 'open', 'pending_purchase', 'under_review', 'awaiting_payment', 'awaiting_reader'].includes(status)) return 'amber';
  if (['rejected', 'declined', 'failed', 'suspended', 'hidden', 'refunded', 'reversed', 'abandoned', 'taken_down', 'upheld'].includes(status)) return 'red';
  if (['draft', 'archived', 'paused', 'dismissed', 'cancelled', 'unverified'].includes(status)) return 'neutral';
  return 'blue';
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2.5 py-16 text-sm text-ink-3" role="status">
      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
      {label}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-surface-2 ${className}`} aria-hidden="true" />;
}

/** Small line drawing used by empty states: a chart circle with a dashed course. */
function EmptyArt() {
  return (
    <svg viewBox="0 0 120 80" className="w-28 h-auto mx-auto mb-4 text-ink-4" aria-hidden="true">
      <circle cx="60" cy="40" r="30" fill="none" stroke="currentColor" strokeOpacity=".5" />
      <circle cx="60" cy="40" r="20" fill="none" stroke="currentColor" strokeOpacity=".3" strokeDasharray="2 4" />
      <path d="M14 62 C 38 58, 44 30, 60 40 S 92 22, 108 18" fill="none" stroke="var(--brass)" strokeWidth="1.5" strokeDasharray="4 4" />
      <circle cx="108" cy="18" r="3" fill="var(--brass)" />
      <path d="M60 6 v8 M60 66 v8 M26 40 h-8 M102 40 h-8" stroke="currentColor" strokeOpacity=".5" />
    </svg>
  );
}

export function EmptyState({ title, children, action, art }: { title: string; children?: React.ReactNode; action?: React.ReactNode; art?: React.ReactNode }) {
  return (
    <div className="text-center py-14 px-4">
      {art ?? <EmptyArt />}
      <div className="font-serif text-[22px] font-medium text-ink">{title}</div>
      {children && <div className="mt-2 text-sm leading-relaxed text-ink-3 max-w-md mx-auto text-pretty">{children}</div>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, accent = false }: { label: string; value: React.ReactNode; hint?: React.ReactNode; accent?: boolean }) {
  return (
    <div className={`rounded-xl border p-4 sm:p-5 ${accent ? 'border-brass/50 bg-brass-soft' : 'border-line bg-surface'}`}>
      <div className="text-[12.5px] font-medium text-ink-3">{label}</div>
      <div className="mt-2 text-[26px] leading-none font-semibold tracking-tight text-ink">{value}</div>
      {hint && <div className="mt-2 text-xs text-ink-3">{hint}</div>}
    </div>
  );
}

const AVATAR_TONES = ['#1D4F91', '#7A3121', '#1D4A3A', '#562448', '#86650F', '#14406B', '#3D475B'];

export function Avatar({ name, size = 36, className = '' }: { name: string; size?: number; className?: string }) {
  const initials = name
    .replace(/^(dr|mr|mrs|ms|engr|prof|capt)\.?\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full font-semibold text-white shrink-0 ${className}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38), background: AVATAR_TONES[h % AVATAR_TONES.length] }}
      aria-hidden="true"
    >
      {initials || '·'}
    </span>
  );
}

/**
 * Closes an overlay when the backdrop itself is clicked. Ignores presses on the
 * overlay's scrollbar (outside clientWidth/clientHeight) and drags that start
 * inside the dialog and end on the backdrop.
 */
export function useBackdropClose(onClose: () => void) {
  const pressed = useRef(false);
  return {
    onMouseDown: (e: React.MouseEvent<HTMLElement>) => {
      const el = e.currentTarget;
      const rect = el.getBoundingClientRect();
      const onScrollbar = e.clientX - rect.left >= el.clientWidth || e.clientY - rect.top >= el.clientHeight;
      pressed.current = e.button === 0 && e.target === el && !onScrollbar;
    },
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      if (pressed.current && e.target === e.currentTarget) onClose();
      pressed.current = false;
    },
  };
}

export function Modal({
  open,
  onClose,
  title,
  children,
  width = 'max-w-lg',
  bare = false,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  width?: string;
  /** Render children edge to edge, without the title bar (the title is still announced). */
  bare?: boolean;
  /** Pinned below the body. The dialog then never grows past the screen: only the body scrolls. */
  footer?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const backdrop = useBackdropClose(onClose);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    ref.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-6 bg-[#050b16]/65 backdrop-blur-[3px] overflow-y-auto"
      {...backdrop}
    >
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative w-full ${width} my-auto rounded-2xl bg-surface border border-line shadow-[0_30px_80px_-20px_rgb(5_11_22/0.55)] focus:outline-none animate-fade-up overflow-hidden ${
          footer && !bare ? 'flex flex-col max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)]' : ''
        }`}
      >
        {bare ? (
          <>
            <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 z-10 p-2 rounded-md text-ink-3 hover:text-ink hover:bg-surface-2 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
            {children}
          </>
        ) : (
          <>
            <div className={`flex items-center justify-between gap-3 px-6 border-b border-line ${footer ? 'shrink-0 pt-4 pb-3.5' : 'pt-5 pb-4'}`}>
              <h2 className={`${footer ? 'text-[20px] sm:text-[22px]' : 'text-[22px]'} font-medium text-ink`}>{title}</h2>
              <button type="button" onClick={onClose} aria-label="Close" className="p-2 -mr-2 rounded-md text-ink-3 hover:text-ink hover:bg-surface-2 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {footer ? (
              <>
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 sm:p-6">{children}</div>
                <div className="shrink-0 border-t border-line bg-surface-2/60 px-5 sm:px-6 py-3.5">{footer}</div>
              </>
            ) : (
              <div className="p-6">{children}</div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ id: T; label: string; count?: number }>; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="flex gap-6 overflow-x-auto lg:overflow-visible lg:flex-wrap border-b border-line mb-6 [scrollbar-width:none]">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          type="button"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={`relative py-3 text-sm whitespace-nowrap cursor-pointer transition-colors ${
            value === t.id ? 'text-ink font-semibold' : 'text-ink-3 font-medium hover:text-ink'
          }`}
        >
          {t.label}
          {t.count ? <span className="ml-1.5 rounded-full bg-brass text-midnight px-1.5 py-px text-[10.5px] font-bold tabular-nums">{t.count}</span> : null}
          {value === t.id && <span className="absolute inset-x-0 -bottom-px h-0.5 bg-brass" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

/** Simple responsive table wrapper. */
export function Table({ children }: { children: React.ReactNode }) {
  return (
    // relative: keeps absolutely placed bits (such as a badge's screen-reader label) inside the scroll box on phones.
    <div className="relative overflow-x-auto -mx-1 px-1">
      <table className="w-full text-sm text-left [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-[11px] [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-[0.08em] [&_th]:text-ink-3 [&_th]:border-b [&_th]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-top [&_tbody_tr]:border-t [&_tbody_tr]:border-line [&_tbody_tr:first-child]:border-t-0 [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-surface-2/40">
        {children}
      </table>
    </div>
  );
}

/** Runs an async action and turns any thrown error into a message. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Please try again.';
}
