/**
 * Response headers applied to every page and API response. The Vercel build
 * writes the same set into the static route config, so CDN-served files get them too.
 */
export function securityHeaders(opts: { https: boolean; dev?: boolean }): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    // Paystack's checkout frame may offer Apple Pay or Google Pay.
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.paystack.com")',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
  if (opts.https) headers['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains';
  // Vite's dev server injects inline scripts, so the policy only applies to built pages.
  if (!opts.dev) {
    headers['Content-Security-Policy'] = [
      "default-src 'self'",
      // Paystack's checkout popup: its loader script, and the checkout page it opens in a frame.
      "script-src 'self' https://js.paystack.co https://checkout.paystack.com",
      // Fonts are self-hosted (bundled from @fontsource).
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self'",
      // Cover images may be pasted links from any https site.
      "img-src 'self' data: blob: https:",
      // Image uploads go straight from the browser to Vercel Blob.
      "connect-src 'self' https://vercel.com https://*.blob.vercel-storage.com https://api.paystack.co https://checkout.paystack.com wss://*.pusher.com https://*.pusher.com",
      // Videos, report files and captions stream from Blob; linked videos embed from YouTube or Vimeo.
      "media-src 'self' blob: https://*.blob.vercel-storage.com",
      "frame-src https://www.youtube-nocookie.com https://player.vimeo.com https://checkout.paystack.com https://standard.paystack.co",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join('; ');
  }
  return headers;
}
