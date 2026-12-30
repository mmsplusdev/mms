/**
 * The verified mark: a solid blue badge with a white tick. Drawn here rather than taken from the
 * icon set, whose badge is an outline.
 */
export function VerifiedMark({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`text-verified shrink-0 ${className}`} aria-hidden="true" focusable="false">
      <path
        d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="m8.6 12.1 2.4 2.4 4.4-4.6" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The verified badge Premium members carry beside their name. It means the writer holds an
 * active Premium (verification) subscription; it is not an endorsement of what they write.
 */
export function VerifiedBadge({ size = 'sm', className = '' }: { size?: 'xs' | 'sm' | 'md'; className?: string }) {
  const px = size === 'xs' ? 'w-3.5 h-3.5' : size === 'md' ? 'w-5 h-5' : 'w-4 h-4';
  return (
    <span className={`inline-flex items-center align-[-0.15em] ${className}`} title="Verified: MMS PLUS Premium member">
      <VerifiedMark className={px} />
      <span className="sr-only">Verified</span>
    </span>
  );
}
