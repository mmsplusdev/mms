import { type Request, type Response, Router } from 'express';
import { isAiCover } from '../../src/lib/aiCover.ts';
import type { AppContext } from '../context.ts';
import { HttpError } from '../http.ts';
import { bylineOf } from '../services/profile.ts';
import { renderShareCard } from '../services/shareImage.ts';

/**
 * Server-rendered <head> tags for shareable pages (articles and author profiles),
 * plus sitemap.xml and robots.txt. The React app still renders the page body.
 */

export type TemplateLoader = (url: string) => Promise<string>;

interface PageMeta {
  title: string;
  description: string;
  url: string;
  image?: string | null;
  /** Set for pictures whose size is known, such as the story cards made here. */
  imageSize?: { width: number; height: number };
  imageAlt?: string;
  type?: 'website' | 'article' | 'profile';
  jsonLd?: Record<string, unknown>;
  noindex?: boolean;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const clip = (s: string, n: number) => {
  const flat = s.replace(/[#*_>`~[\]()!]/g, '').replace(/\s+/g, ' ').trim();
  return flat.length > n ? `${flat.slice(0, n - 1).trimEnd()}…` : flat;
};

export function injectMeta(template: string, meta: PageMeta): string {
  const stripped = template
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<link rel="canonical"[^>]*>\s*/gi, '')
    .replace(/<!-- Tells search engines[^>]*-->\s*/gi, '')
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>\s*/gi, '')
    .replace(/<meta (name|property)="(description|og:[^"]+|twitter:[^"]+|robots)"[^>]*>\s*/gi, '');
  const tags = [
    `<title>${esc(meta.title)}</title>`,
    `<link rel="canonical" href="${esc(meta.url)}" />`,
    `<meta name="description" content="${esc(meta.description)}" />`,
    `<meta property="og:site_name" content="MMS PLUS" />`,
    `<meta property="og:title" content="${esc(meta.title)}" />`,
    `<meta property="og:description" content="${esc(meta.description)}" />`,
    `<meta property="og:url" content="${esc(meta.url)}" />`,
    `<meta property="og:type" content="${meta.type ?? 'website'}" />`,
    meta.image ? `<meta property="og:image" content="${esc(meta.image)}" />` : '',
    meta.image && meta.imageSize ? `<meta property="og:image:width" content="${meta.imageSize.width}" />` : '',
    meta.image && meta.imageSize ? `<meta property="og:image:height" content="${meta.imageSize.height}" />` : '',
    meta.image && meta.imageAlt ? `<meta property="og:image:alt" content="${esc(meta.imageAlt)}" />` : '',
    `<meta name="twitter:card" content="${meta.image ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${esc(meta.title)}" />`,
    `<meta name="twitter:description" content="${esc(meta.description)}" />`,
    meta.image ? `<meta name="twitter:image" content="${esc(meta.image)}" />` : '',
    meta.noindex ? '<meta name="robots" content="noindex" />' : '',
    meta.jsonLd
      ? `<script type="application/ld+json">${JSON.stringify(meta.jsonLd).replace(/</g, '\\u003c')}</script>`
      : '',
  ].filter(Boolean);
  return stripped.replace('</head>', `    ${tags.join('\n    ')}\n  </head>`);
}

/** The story card's address: it changes whenever the story is edited, so shared links pick up a new headline. */
export function storyCardPath(slug: string, updatedAt: string | Date): string {
  return `/api/og/articles/${encodeURIComponent(slug)}.png?v=${Math.floor(new Date(updatedAt).getTime() / 1000).toString(36)}`;
}

/**
 * The share picture for a story without a cover: a branded card with its headline, made on request
 * and then served from Vercel's cache. An outdated or made-up version is sent to the current one, so
 * varying the address cannot make the server draw the card over and over.
 */
export function createShareImageRouter(ctx: AppContext): Router {
  const router = Router();
  const recent = new Map<string, Buffer>();
  router.get('/og/articles/:file', async (req, res) => {
    const m = /^([\w-]{1,220})\.png$/.exec(String(req.params.file));
    if (!m) throw new HttpError(404, 'Not found.');
    const a = await ctx.db.one<{ slug: string; title: string; subtitle: string; category: string; author_name: string; content_type: string; updated_at: string }>(
      "SELECT slug, title, subtitle, category, author_name, content_type, updated_at FROM articles WHERE slug = $1 AND status = 'published'",
      [m[1]]
    );
    if (!a) throw new HttpError(404, 'Story not found.');
    const path = storyCardPath(a.slug, a.updated_at);
    if (`${req.baseUrl}${req.url}` !== path) {
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=60');
      res.redirect(302, path);
      return;
    }
    let png = recent.get(path);
    if (!png) {
      png = await renderShareCard({
        title: a.title,
        subtitle: a.subtitle,
        category: a.category,
        authorName: a.author_name,
        photoStory: a.content_type === 'photo',
      });
      recent.set(path, png);
      if (recent.size > 40) recent.delete(recent.keys().next().value!);
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=31536000, immutable');
    res.send(png);
  });
  return router;
}

export function createSeoRouter(ctx: AppContext, loadTemplate: TemplateLoader): Router {
  const router = Router();
  const base = ctx.config.appUrl;
  const logo = `${base}/logo-512.png`;
  const shareImage = `${base}/og-image.png?v=2`;

  const send = async (req: Request, res: Response, meta: PageMeta, status = 200) => {
    const html = injectMeta(await loadTemplate(req.originalUrl), meta);
    res.status(status).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=600');
    res.send(html);
  };

  router.get('/articles/:slug', async (req, res) => {
    const slug = String(req.params.slug);
    const a = await ctx.db.one<{
      slug: string;
      title: string;
      subtitle: string;
      category: string;
      author_id: string;
      author_name: string;
      cover_image_url: string | null;
      published_at: string | null;
      updated_at: string;
      preview_content: string;
      first_photo: string | null;
    }>(
      `SELECT slug, title, subtitle, category, author_id, author_name, cover_image_url, published_at, updated_at, preview_content,
              gallery -> 0 ->> 'url' AS first_photo
       FROM articles WHERE (slug = $1 OR id = $1) AND status = 'published'`,
      [slug]
    );
    if (!a) {
      await send(req, res, { title: 'Story not found — MMS PLUS', description: 'This story is not available.', url: `${base}/articles/${slug}`, noindex: true }, 404);
      return;
    }
    const url = `${base}/articles/${a.slug}`;
    // The story's own cover, else its first photo (free to see anyway), else a card made from its headline.
    const picture = a.cover_image_url || a.first_photo;
    await send(req, res, {
      title: `${a.title} — MMS PLUS`,
      description: clip(a.subtitle || a.preview_content, 200),
      url,
      image: picture || `${base}${storyCardPath(a.slug, a.updated_at)}`,
      imageSize: picture ? undefined : { width: 1200, height: 630 },
      imageAlt: isAiCover(picture) ? `${a.title} (illustration made with AI)` : a.title,
      type: 'article',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'NewsArticle',
        headline: a.title,
        description: clip(a.subtitle, 300),
        image: [picture || `${base}${storyCardPath(a.slug, a.updated_at)}`],
        datePublished: a.published_at,
        dateModified: a.updated_at,
        articleSection: a.category,
        author: { '@type': 'Person', name: a.author_name, url: `${base}/authors/${a.author_id}` },
        publisher: { '@type': 'Organization', name: 'MMS PLUS', logo: { '@type': 'ImageObject', url: logo } },
        isAccessibleForFree: false,
        hasPart: { '@type': 'WebPageElement', isAccessibleForFree: false, cssSelector: '.paywalled-content' },
        mainEntityOfPage: url,
      },
    });
  });

  router.get('/authors/:id', async (req, res) => {
    const id = String(req.params.id);
    const row = await ctx.db.one<{ id: string; name: string; pen_name: string; bio: string; avatar_url: string | null }>(
      "SELECT id, name, pen_name, bio, avatar_url FROM users WHERE id = $1 AND role IN ('creator', 'publisher') AND status = 'active'",
      [id]
    );
    const u = row && { ...row, name: bylineOf(row) };
    if (!u) {
      await send(req, res, { title: 'Author not found — MMS PLUS', description: 'This author profile is not available.', url: `${base}/authors/${id}`, noindex: true }, 404);
      return;
    }
    await send(req, res, {
      title: `${u.name} — MMS PLUS`,
      description: clip(u.bio || `Read stories by ${u.name} on MMS PLUS.`, 200),
      url: `${base}/authors/${u.id}`,
      image: u.avatar_url ?? shareImage,
      type: 'profile',
      jsonLd: { '@context': 'https://schema.org', '@type': 'Person', name: u.name, description: u.bio || undefined, url: `${base}/authors/${u.id}` },
    });
  });

  router.get('/sitemap.xml', async (_req, res) => {
    const articles = await ctx.db.query<{ slug: string; updated_at: string }>(
      "SELECT slug, updated_at FROM articles WHERE status = 'published' ORDER BY published_at DESC LIMIT 5000"
    );
    const authors = await ctx.db.query<{ id: string }>(
      `SELECT DISTINCT u.id FROM users u JOIN articles a ON a.author_id = u.id
       WHERE a.status = 'published' AND u.status = 'active'`
    );
    const urls = [
      `<url><loc>${base}/</loc><changefreq>hourly</changefreq></url>`,
      ...articles.map((a) => `<url><loc>${esc(`${base}/articles/${a.slug}`)}</loc><lastmod>${a.updated_at}</lastmod></url>`),
      ...authors.map((u) => `<url><loc>${esc(`${base}/authors/${u.id}`)}</loc></url>`),
    ];
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
  });

  router.get('/robots.txt', (_req, res) => {
    const isLive = process.env.VERCEL_ENV ? process.env.VERCEL_ENV === 'production' : ctx.config.isProduction;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    // Keep preview deployments out of search results.
    res.send(
      isLive
        ? `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\nDisallow: /studio\nDisallow: /wallet\n\nSitemap: ${base}/sitemap.xml\n`
        : 'User-agent: *\nDisallow: /\n'
    );
  });

  return router;
}
