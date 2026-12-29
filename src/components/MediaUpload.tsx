import { useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import { api } from '../lib/api.ts';
import { useSession } from '../lib/session.tsx';
import type { MediaAssetDto } from '../types/mms.ts';
import { Button, errorMessage } from './ui.tsx';

export type MediaKind = 'gallery-image' | 'ad-image' | 'ad-video' | 'ad-document' | 'video' | 'document' | 'captions';

const ACCEPT: Record<MediaKind, string> = {
  'gallery-image': 'image/jpeg,image/png,image/webp,image/gif,image/avif',
  'ad-image': 'image/jpeg,image/png,image/webp,image/gif,image/avif',
  'ad-video': 'video/mp4,video/webm',
  'ad-document': 'application/pdf,image/jpeg,image/png,image/webp',
  video: 'video/mp4,video/webm,video/quicktime',
  document: 'application/pdf',
  captions: 'text/vtt,.vtt',
};

const PAID: MediaKind[] = ['video', 'document', 'captions', 'ad-document'];
/** Files that come back as a public link rather than a registered media asset. */
const PUBLIC_LINK: MediaKind[] = ['gallery-image', 'ad-image', 'ad-video'];

/** Reads a video file's length in the browser before upload. */
function videoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => {
      URL.revokeObjectURL(v.src);
      resolve(Number.isFinite(v.duration) ? Math.round(v.duration) : null);
    };
    v.onerror = () => resolve(null);
    v.src = URL.createObjectURL(file);
  });
}

/**
 * Uploads a file straight from the browser to Vercel Blob. Images come back as a
 * public link; video, reports and captions are registered as private media that
 * readers can only open through a signed, short-lived link after unlocking.
 */
export function MediaUploadButton({
  kind,
  label,
  onImage,
  onAsset,
  multiple = false,
}: {
  kind: MediaKind;
  label: string;
  onImage?: (url: string, name: string) => void;
  onAsset?: (asset: MediaAssetDto) => void;
  multiple?: boolean;
}) {
  const { user, settings } = useSession();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!settings?.uploadsEnabled || !user) return null;
  // Identity papers never go to the public store.
  if (kind === 'ad-document' && !settings.privateMediaEnabled) return null;

  const limitMb =
    kind === 'video'
      ? settings.maxVideoMb
      : kind === 'document'
        ? settings.maxDocumentMb
        : kind === 'captions'
          ? 0.5
          : kind === 'ad-video'
            ? 50
            : kind === 'ad-document'
              ? 10
              : 5;

  const one = async (file: File) => {
    if (file.size > limitMb * 1024 * 1024) throw new Error(`${file.name} is larger than ${limitMb} MB.`);
    const duration = kind === 'video' || kind === 'ad-video' ? await videoDuration(file) : null;
    const { upload, uploadPresigned } = await import('@vercel/blob/client');
    const safeName = file.name.toLowerCase().replace(/[^a-z0-9.]+/g, '-').slice(-80);
    const access = PAID.includes(kind) && settings.privateMediaEnabled ? 'private' : 'public';
    // A random segment keeps names unique; presigned uploads cannot add a suffix server-side.
    const unique = `${Date.now().toString(36)}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`;
    const put = access === 'private' && settings.privateUploadPresigned ? uploadPresigned : upload;
    const blob = await put(`media/${user.id}/${unique}-${safeName}`, file, {
      access,
      handleUploadUrl: '/api/uploads/image',
      clientPayload: JSON.stringify({ kind }),
      contentType: file.type || (kind === 'captions' ? 'text/vtt' : undefined),
      multipart: file.size > 20 * 1024 * 1024,
      onUploadProgress: (p) => setProgress(Math.round(p.percentage)),
    });
    if (PUBLIC_LINK.includes(kind)) {
      onImage?.(blob.url, file.name.replace(/\.[^.]+$/, ''));
      return;
    }
    const { asset } = await api.registerMedia({
      url: blob.url,
      pathname: blob.pathname,
      contentType: file.type || 'text/vtt',
      sizeBytes: file.size,
      name: file.name,
      access,
      durationSeconds: duration,
    });
    onAsset?.(asset);
  };

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    setProgress(0);
    try {
      for (const f of Array.from(files)) await one(f);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProgress(null);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <span className="inline-flex flex-col gap-1">
      <input ref={input} type="file" accept={ACCEPT[kind]} multiple={multiple} className="hidden" onChange={(e) => pick(e.target.files)} />
      <Button variant="secondary" size="sm" loading={progress !== null} onClick={() => input.current?.click()}>
        <FileUp className="w-3.5 h-3.5" />
        {progress !== null ? `Uploading ${progress}%` : label}
      </Button>
      <span className="text-[11.5px] text-ink-4">Up to {limitMb < 1 ? `${limitMb * 1000} KB` : `${limitMb} MB`}</span>
      {error && <span className="text-xs text-negative">{error}</span>}
    </span>
  );
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`;
}

export function formatDuration(s: number | null | undefined): string {
  if (!s) return '';
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}
