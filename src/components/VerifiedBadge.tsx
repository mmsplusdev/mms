import { BadgeCheck } from 'lucide-react';

/**
 * The verified badge Premium members carry beside their name. It means the writer holds an
 * active Premium (verification) subscription; it is not an endorsement of what they write.
 */
export function VerifiedBadge({ size = 'sm', className = '' }: { size?: 'xs' | 'sm' | 'md'; className?: string }) {
  const px = size === 'xs' ? 'w-3.5 h-3.5' : size === 'md' ? 'w-5 h-5' : 'w-4 h-4';
  return (
    <span className={`inline-flex items-center align-[-0.15em] text-info ${className}`} title="Verified: MMS PLUS Premium member">
      <BadgeCheck className={px} aria-hidden="true" />
      <span className="sr-only">Verified</span>
    </span>
  );
}
