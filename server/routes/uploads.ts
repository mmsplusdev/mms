import { issueSignedToken } from '@vercel/blob';
import { handleUpload, handleUploadPresigned, type HandleUploadBody, type HandleUploadPresignedBody } from '@vercel/blob/client';
import { Router } from 'express';
import { type AuthedRequest, requireAuth } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError } from '../http.ts';
import { rateLimit } from '../services/guards.ts';
import { privateStoreAuth, privateStoreMode } from '../services/media.ts';
import { getSettings } from '../services/settings.ts';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Media a creator or advertiser can upload. Video, documents and captions are paid media and stay private. */
const MEDIA_KINDS: Record<string, { types: string[]; maxBytes: number; private: boolean }> = {
  'gallery-image': { types: IMAGE_TYPES, maxBytes: MAX_IMAGE_BYTES, private: false },
  'ad-image': { types: IMAGE_TYPES, maxBytes: MAX_IMAGE_BYTES, private: false },
  // Ad videos play to every reader, so they are public; keep them short and light for phones.
  'ad-video': { types: ['video/mp4', 'video/webm'], maxBytes: 50 * 1024 * 1024, private: false },
  // A business's registration papers and ID: private, seen only by the owner and the verification desk.
  'ad-document': { types: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], maxBytes: 10 * 1024 * 1024, private: true },
  video: { types: ['video/mp4', 'video/webm', 'video/quicktime'], maxBytes: 0, private: true },
  document: { types: ['application/pdf'], maxBytes: 0, private: true },
  captions: { types: ['text/vtt'], maxBytes: 512 * 1024, private: true },
};

/** Reads what is being uploaded from the client payload. Anything unreadable is refused. */
export function uploadKind(payload: string | null): string {
  if (!payload || payload === 'article' || payload === 'article-image') return 'article-image';
  if (payload === 'avatar') return 'avatar';
  try {
    const kind = (JSON.parse(payload) as { kind?: unknown }).kind;
    if (kind === undefined) return 'article-image';
    if (typeof kind === 'string') return kind === 'article' ? 'article-image' : kind;
  } catch {
    // fall through
  }
  throw new HttpError(400, 'Unsupported upload request.');
}

/**
 * Issues short-lived Vercel Blob client tokens so the browser uploads images
 * straight to Blob storage (function bodies are capped at 4.5 MB).
 * Creators upload article images; any signed-in user can upload an avatar.
 */
export function createUploadsRouter(ctx: AppContext): Router {
  const router = Router();

  router.post('/uploads/image', requireAuth, async (req: AuthedRequest, res) => {
    if (!ctx.config.blobToken) {
      throw new HttpError(503, 'Image uploads are not configured yet. Paste an image URL instead.');
    }
    const user = req.authUser!;
    const body = req.body as HandleUploadBody | HandleUploadPresignedBody;
    if (body?.type !== 'blob.generate-client-token' && body?.type !== 'blob.generate-presigned-url') {
      throw new HttpError(400, 'Unsupported upload request.');
    }
    await rateLimit(ctx.db, `upload:${user.id}`, 40, 60 * 60);

    // clientPayload names what is being uploaded: JSON ({"kind": …}) or, from the story and profile
    // image buttons of earlier builds still open in a browser, the bare word 'article' or 'avatar'.
    const kind = uploadKind((body.payload as { clientPayload?: string | null } | undefined)?.clientPayload ?? null);
    const media = MEDIA_KINDS[kind];
    if (!media && kind !== 'avatar' && kind !== 'article-image') throw new HttpError(400, 'Unsupported upload type.');
    const settings = await getSettings(ctx.db);

    /** Who may upload what, and where; shared by both upload flows. */
    const constraints = (pathname: string) => {
      if (kind === 'ad-document') {
        // Anyone setting up a business account can attach papers, before they are an advertiser.
        if (!user.emailVerified) throw new HttpError(403, 'Please verify your email address first.');
        if (!privateStoreMode(ctx)) throw new HttpError(503, 'Document uploads are not switched on yet. You can add documents later.');
      } else if (kind !== 'avatar' && !['creator', 'publisher', 'admin'].includes(user.role) && !user.staffRoles.includes('advertiser')) {
        throw new HttpError(403, 'Only creator and advertiser accounts can upload media.');
      }
      // Keep every upload inside the user's own folder.
      const folder = kind === 'avatar' ? 'avatars' : kind === 'article-image' ? 'articles' : 'media';
      const expectedPrefix = `${folder}/${user.id}/`;
      if (!pathname.startsWith(expectedPrefix) || pathname.includes('..')) {
        throw new HttpError(400, `Uploads must go under ${expectedPrefix}`);
      }
      const maxBytes =
        kind === 'video' ? settings.maxVideoMb * 1024 * 1024 : kind === 'document' ? settings.maxDocumentMb * 1024 * 1024 : media ? media.maxBytes : MAX_IMAGE_BYTES;
      return { allowedContentTypes: media ? media.types : IMAGE_TYPES, maximumSizeInBytes: maxBytes, validUntil: Date.now() + 30 * 60 * 1000 };
    };

    // Paid media goes to the private store when one is connected. A store connected with a
    // store id (no stored secret) uses presigned uploads signed with the deployment's OIDC token.
    if (body.type === 'blob.generate-presigned-url') {
      if (!media?.private || privateStoreMode(ctx) !== 'oidc') throw new HttpError(400, 'Unsupported upload request.');
      const oidcToken = req.header('x-vercel-oidc-token') ?? undefined;
      const result = await handleUploadPresigned({
        body,
        request: req,
        webhookPublicKey: ctx.config.blobPrivateWebhookKey ?? undefined,
        getSignedToken: async (pathname) => {
          const c = constraints(pathname);
          const token = await issueSignedToken({ ...privateStoreAuth(ctx, oidcToken), pathname, operations: ['put'], ...c });
          // The browser already puts a random segment in the name, so the signed path is the final path.
          return { token, urlOptions: { ...c, cacheControlMaxAge: 60 } };
        },
      });
      res.json(result);
      return;
    }

    const token = media?.private && privateStoreMode(ctx) === 'token' ? ctx.config.blobPrivateToken : ctx.config.blobToken;
    const result = await handleUpload({
      token: token ?? undefined,
      request: req,
      body,
      onBeforeGenerateToken: async (pathname) => ({
        ...constraints(pathname),
        addRandomSuffix: true,
        cacheControlMaxAge: media?.private ? 60 : 60 * 60 * 24 * 365,
      }),
    });
    res.json(result);
  });

  return router;
}
