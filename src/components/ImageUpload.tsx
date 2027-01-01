import { useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { useSession } from '../lib/session.tsx';
import { Button, errorMessage } from './ui.tsx';

const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Uploads an image straight from the browser to Vercel Blob (the server only signs
 * a short-lived token). Returns the public URL. Hidden when uploads are not set up.
 */
export function ImageUploadButton({
  kind,
  onUploaded,
  label = 'Upload image',
}: {
  kind: 'article' | 'avatar';
  onUploaded: (url: string, alt: string) => void;
  label?: string;
}) {
  const { user, settings } = useSession();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!settings?.uploadsEnabled || !user) return null;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!file.type.startsWith('image/')) return setError('Choose a JPG, PNG, WebP, GIF or AVIF image.');
    if (file.size > MAX_BYTES) return setError('Images must be 5 MB or smaller.');
    setBusy(true);
    try {
      // Loaded on demand so readers never download the upload client.
      const { upload } = await import('@vercel/blob/client');
      const safeName = file.name.toLowerCase().replace(/[^a-z0-9.]+/g, '-').slice(-80);
      const folder = kind === 'avatar' ? 'avatars' : 'articles';
      const blob = await upload(`${folder}/${user.id}/${safeName}`, file, {
        access: 'public',
        handleUploadUrl: '/api/uploads/image',
        clientPayload: JSON.stringify({ kind: kind === 'avatar' ? 'avatar' : 'article-image' }),
        contentType: file.type,
      });
      onUploaded(blob.url, file.name.replace(/\.[^.]+$/, ''));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <span className="inline-flex flex-col gap-1">
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      <Button variant="secondary" size="sm" loading={busy} onClick={() => input.current?.click()}>
        <ImagePlus className="w-3.5 h-3.5" />
        {label}
      </Button>
      {error && <span className="text-xs text-negative">{error}</span>}
    </span>
  );
}
