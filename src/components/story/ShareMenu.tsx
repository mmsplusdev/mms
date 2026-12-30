import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Copy,
  Facebook,
  Linkedin,
  Mail,
  MessageCircle,
  Share2,
  type LucideIcon,
} from "lucide-react";

/** The X wordmark, drawn to sit alongside the line icons. */
const XLogo = (({ className }: { className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    className={className}
    fill="currentColor"
    aria-hidden="true"
  >
    <path d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.36 5.77L17.75 3Zm-1.08 16.2h1.7L7.4 4.7H5.58l11.09 14.5Z" />
  </svg>
)) as unknown as LucideIcon;
import { copyText } from "../../lib/clipboard.ts";
import { Button, type ButtonVariant } from "../ui.tsx";

/**
 * Share button that always opens a menu: copy the link, or send it to WhatsApp,
 * LinkedIn, X, Facebook or email. The device's own share sheet is offered as an
 * extra option where it exists, because desktop browsers often report it but do nothing.
 */
export function ShareMenu({
  title,
  text,
  url,
  onShare,
  heading = "Share this story",
  linkLabel = "Link to this story",
  variant = "ghost",
  size = "sm",
  className = "",
}: {
  title: string;
  text?: string;
  url: string;
  onShare?: (channel: string) => void;
  heading?: string;
  linkLabel?: string;
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  /** Where the menu sits on wider screens: under the button, or above it near the bottom of the window. */
  const [pos, setPos] = useState<{
    left: number;
    top?: number;
    bottom?: number;
  } | null>(null);
  const [copied, setCopied] = useState<"ok" | "failed" | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const menuId = useId();
  const canNativeShare =
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    window.matchMedia?.("(pointer: coarse)").matches;

  // The menu is drawn at the top of the page, so no box around the button can clip it.
  const place = useCallback(() => {
    const button = wrap.current?.querySelector("button");
    if (!button) return;
    const r = button.getBoundingClientRect();
    const width = 320;
    const left = Math.min(
      Math.max(12, r.right - width),
      window.innerWidth - width - 12,
    );
    const below = window.innerHeight - r.bottom;
    setPos(
      below < 300 && r.top > below
        ? { left, bottom: window.innerHeight - r.top + 8 }
        : { left, top: r.bottom + 8 },
    );
  }, []);

  useEffect(() => {
    if (!open) return;
    place();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!wrap.current?.contains(t) && !menu.current?.contains(t))
        setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        wrap.current
          ?.querySelector<HTMLButtonElement>("button[aria-haspopup]")
          ?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    requestAnimationFrame(() =>
      menu.current
        ?.querySelector<HTMLElement>("[data-first]")
        ?.focus({ preventScroll: true }),
    );
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, place]);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 2500);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    const ok = await copyText(url);
    setCopied(ok ? "ok" : "failed");
    if (ok) {
      onShare?.("copy");
      setOpen(false);
    } else {
      input.current?.select();
    }
  };

  const nativeShare = async () => {
    try {
      await navigator.share({ title, text, url });
      onShare?.("native");
      setOpen(false);
    } catch (err) {
      // Cancelling the sheet is fine; anything else falls back to copying the link.
      if ((err as DOMException)?.name !== "AbortError") await copy();
    }
  };

  const enc = encodeURIComponent;
  const targets: Array<{
    id: string;
    label: string;
    icon: LucideIcon;
    href: string;
  }> = [
    {
      id: "whatsapp",
      label: "WhatsApp",
      icon: MessageCircle,
      href: `https://wa.me/?text=${enc(`${title}\n${url}`)}`,
    },
    {
      id: "linkedin",
      label: "LinkedIn",
      icon: Linkedin,
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`,
    },
    {
      id: "x",
      label: "X",
      icon: XLogo,
      href: `https://x.com/intent/post?text=${enc(title)}&url=${enc(url)}`,
    },
    {
      id: "facebook",
      label: "Facebook",
      icon: Facebook,
      href: `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`,
    },
    {
      id: "email",
      label: "Email",
      icon: Mail,
      href: `mailto:?subject=${enc(title)}&body=${enc(`${text ? `${text}\n\n` : ""}${url}`)}`,
    },
  ];

  return (
    <div ref={wrap} className="relative">
      <Button
        variant={variant}
        size={size}
        className={className}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
      >
        {copied === "ok" ? (
          <Check
            className={`w-4 h-4 ${variant === "ghost" ? "text-positive" : ""}`}
          />
        ) : (
          <Share2 className="w-4 h-4" />
        )}
        {copied === "ok" ? "Link copied" : "Share"}
      </Button>
      {open &&
        createPortal(
          <>
            {/* On a phone the menu is a sheet at the bottom of the screen, whatever the button's position. */}
            <div
              className="fixed inset-0 z-[60] bg-midnight/40 sm:hidden"
              aria-hidden="true"
            />
            <div
              ref={menu}
              id={menuId}
              role="dialog"
              aria-label={heading}
              style={
                pos
                  ? ({
                      "--share-left": `${pos.left}px`,
                      "--share-top":
                        pos.top !== undefined ? `${pos.top}px` : "auto",
                      "--share-bottom":
                        pos.bottom !== undefined ? `${pos.bottom}px` : "auto",
                    } as React.CSSProperties)
                  : undefined
              }
              className="fixed inset-x-3 bottom-3 z-[61] rounded-xl border border-line bg-surface p-4 text-left font-sans text-ink shadow-[0_18px_40px_-12px_rgb(11_25_51/0.28)] animate-fade-up [animation-duration:180ms] sm:inset-x-auto sm:left-(--share-left) sm:top-(--share-top) sm:bottom-(--share-bottom) sm:w-[320px] sm:p-3"
            >
              <div className="flex items-center justify-between">
                <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-3 px-1">
                  {heading}
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="sm:hidden rounded-md px-2 py-1 text-[13px] font-medium text-ink-3 hover:text-ink cursor-pointer"
                >
                  Close
                </button>
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <input
                  ref={input}
                  readOnly
                  value={url}
                  aria-label={linkLabel}
                  onFocus={(e) => e.currentTarget.select()}
                  className="min-w-0 flex-1 h-9 rounded-md border border-line bg-surface-2/60 px-2.5 text-[12.5px] text-ink-2 font-mono"
                />
                <Button size="sm" onClick={copy} data-first="">
                  <Copy className="w-3.5 h-3.5" /> Copy
                </Button>
              </div>
              {copied === "failed" && (
                <p className="mt-1.5 px-1 text-xs text-caution">
                  Your browser blocked copying. The link is selected: press
                  Ctrl+C or ⌘C.
                </p>
              )}
              <ul className="mt-3 grid grid-cols-2 gap-1">
                {targets.map((t) => (
                  <li key={t.id}>
                    <a
                      href={t.href}
                      target={t.id === "email" ? undefined : "_blank"}
                      rel="noopener noreferrer"
                      onClick={() => {
                        onShare?.(t.id);
                        setOpen(false);
                      }}
                      className="flex items-center gap-2 rounded-md px-2.5 py-2.5 sm:py-2 text-[14px] sm:text-[13.5px] text-ink-2 hover:bg-surface-2 hover:text-ink"
                    >
                      <t.icon
                        className="w-4 h-4 text-ink-3"
                        aria-hidden="true"
                      />
                      {t.label}
                    </a>
                  </li>
                ))}
                {canNativeShare && (
                  <li>
                    <button
                      type="button"
                      onClick={nativeShare}
                      className="w-full flex items-center gap-2 rounded-md px-2.5 py-2.5 sm:py-2 text-[14px] sm:text-[13.5px] text-ink-2 hover:bg-surface-2 hover:text-ink cursor-pointer"
                    >
                      <Share2
                        className="w-4 h-4 text-ink-3"
                        aria-hidden="true"
                      />
                      More options
                    </button>
                  </li>
                )}
              </ul>
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}
