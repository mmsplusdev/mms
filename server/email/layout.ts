import type { SocialLinks, SocialNetwork } from '../../src/types/mms.ts';
import { EMAIL_CATEGORIES, isOptional, type EmailCategory } from './categories.ts';

/**
 * The MMS PLUS email layout: a white card on a warm off-white page, the logo on top and the
 * social links, reasons and unsubscribe links underneath. Table-based with inline styles so
 * it holds together in Gmail, Outlook and Apple Mail; every image has an absolute URL.
 */

export type Tone = 'info' | 'success' | 'warning' | 'danger';

export type Block =
  | { type: 'p'; text: string }
  | { type: 'button'; label: string; href: string; secondary?: boolean }
  | { type: 'buttons'; items: Array<{ label: string; href: string; secondary?: boolean }> }
  | { type: 'details'; title?: string; rows: Array<[string, string]>; total?: [string, string] }
  | {
      type: 'story';
      title: string;
      href: string;
      category?: string;
      color?: string;
      excerpt?: string;
      meta?: string;
      coverUrl?: string | null;
      cta?: string;
    }
  | { type: 'callout'; tone: Tone; title?: string; text: string }
  | { type: 'quote'; text: string; by?: string }
  | { type: 'stats'; items: Array<{ label: string; value: string }> }
  | { type: 'steps'; items: Array<{ title: string; text: string }> }
  | { type: 'list'; items: string[] }
  | { type: 'share'; url: string; text: string; heading?: string }
  | { type: 'link'; href: string; label?: string }
  | { type: 'divider' }
  | { type: 'small'; text: string };

export interface EmailSpec {
  subject: string;
  /** The grey preview line inboxes show after the subject. */
  preheader: string;
  category: EmailCategory;
  /** A file in /email/icons, without the extension. */
  icon: string;
  eyebrow: string;
  title: string;
  intro?: string;
  blocks: Block[];
  /** Defaults to "The MMS PLUS team"; false hides it. */
  signoff?: string | false;
}

export const SOCIAL_NETWORKS: Array<{ id: SocialNetwork; label: string }> = [
  { id: 'x', label: 'X' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'whatsapp', label: 'WhatsApp' },
];

export interface RenderEnv {
  appUrl: string;
  social: SocialLinks;
  /** Postal line for the footer, such as "Lagos, Nigeria". */
  address: string;
  /** Personal links for this recipient; absent in previews and for addresses without an account. */
  preferencesUrl?: string | null;
  unsubscribeUrl?: string | null;
  year?: number;
}

const C = {
  page: '#F4F1EA',
  card: '#FFFFFF',
  line: '#E8E2D4',
  soft: '#FBF9F4',
  ink: '#0B1933',
  ink2: '#33415C',
  ink3: '#5B6B85',
  gold: '#D4AF37',
  goldDark: '#8A6A12',
  goldLight: '#F5D061',
  link: '#1D4F91',
};
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',Times,serif";

const TONES: Record<Tone, { bg: string; bar: string; ink: string }> = {
  info: { bg: '#EEF3FB', bar: '#2F5DA8', ink: '#1E3A66' },
  success: { bg: '#ECF7F0', bar: '#1F7A4D', ink: '#165C3A' },
  warning: { bg: '#FDF6E3', bar: '#B7791F', ink: '#7A4F0E' },
  danger: { bg: '#FCEEEE', bar: '#B42318', ink: '#8A1C13' },
};

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Escapes text and turns **bold** into <strong>. */
function rich(s: string): string {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, `<strong style="color:${C.ink};font-weight:700">$1</strong>`)
    .replace(/\n/g, '<br>');
}
const plain = (s: string) => s.replace(/\*\*(.+?)\*\*/g, '$1');

export function absolute(appUrl: string, href: string): string {
  if (/^(https?:|mailto:)/.test(href)) return href;
  return `${appUrl.replace(/\/$/, '')}${href.startsWith('/') ? '' : '/'}${href}`;
}

function shareLinks(url: string, text: string): Array<{ id: SocialNetwork; label: string; href: string }> {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(text);
  return [
    { id: 'whatsapp', label: 'WhatsApp', href: `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}` },
    { id: 'linkedin', label: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { id: 'x', label: 'X', href: `https://x.com/intent/post?text=${t}&url=${u}` },
    { id: 'facebook', label: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
  ];
}

function button(label: string, href: string, secondary = false): string {
  const bg = secondary ? C.card : C.gold;
  const border = secondary ? `border:1px solid ${C.ink};` : `border:1px solid ${C.gold};`;
  return `<td align="center" bgcolor="${bg}" style="border-radius:10px;${border}">
    <a href="${esc(href)}" target="_blank" style="display:inline-block;padding:14px 26px;font-family:${SANS};font-size:15px;line-height:18px;font-weight:700;color:${C.ink};text-decoration:none;border-radius:10px">${esc(label)}</a>
  </td>`;
}

function blockHtml(b: Block, env: RenderEnv): string {
  const url = (h: string) => absolute(env.appUrl, h);
  const wrap = (inner: string, gap = 20) => `<tr><td style="padding:0 40px ${gap}px" class="px">${inner}</td></tr>`;
  switch (b.type) {
    case 'p':
      return wrap(`<p style="margin:0;font-family:${SANS};font-size:16px;line-height:26px;color:${C.ink2}">${rich(b.text)}</p>`, 18);
    case 'button':
      return wrap(
        `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:6px 0 4px"><tr>${button(b.label, url(b.href), b.secondary)}</tr></table>`,
        24
      );
    case 'buttons':
      return wrap(
        `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:6px 0 4px"><tr>${b.items
          .map((i, n) => `${n ? '<td style="width:10px;font-size:0">&nbsp;</td>' : ''}${button(i.label, url(i.href), i.secondary)}`)
          .join('')}</tr></table>`,
        24
      );
    case 'details': {
      const rows = b.rows
        .map(
          ([k, v], n) => `<tr>
            <td style="padding:11px 0;${n ? `border-top:1px solid ${C.line};` : ''}font-family:${SANS};font-size:14px;line-height:20px;color:${C.ink3}">${esc(k)}</td>
            <td align="right" style="padding:11px 0 11px 16px;${n ? `border-top:1px solid ${C.line};` : ''}font-family:${SANS};font-size:14px;line-height:20px;color:${C.ink};font-weight:600">${esc(v)}</td>
          </tr>`
        )
        .join('');
      const total = b.total
        ? `<tr>
            <td style="padding:14px 0 2px;border-top:2px solid ${C.ink};font-family:${SANS};font-size:15px;color:${C.ink};font-weight:700">${esc(b.total[0])}</td>
            <td align="right" style="padding:14px 0 2px 16px;border-top:2px solid ${C.ink};font-family:${SERIF};font-size:22px;color:${C.ink};font-weight:700">${esc(b.total[1])}</td>
          </tr>`
        : '';
      const title = b.title
        ? `<tr><td colspan="2" style="padding:0 0 6px;font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${C.goldDark};font-weight:700">${esc(b.title)}</td></tr>`
        : '';
      return wrap(
        `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${C.soft};border:1px solid ${C.line};border-radius:12px">
          <tr><td style="padding:18px 22px">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${title}${rows}${total}</table>
          </td></tr></table>`,
        24
      );
    }
    case 'story': {
      const color = b.color ?? C.gold;
      const top = b.coverUrl
        ? `<tr><td style="padding:0;line-height:0;font-size:0"><a href="${esc(url(b.href))}" target="_blank"><img src="${esc(b.coverUrl)}" width="518" alt="" style="display:block;width:100%;max-width:518px;height:auto;border:0;border-radius:12px 12px 0 0"></a></td></tr>`
        : `<tr><td bgcolor="${color}" style="height:6px;line-height:6px;font-size:0;background:${color};border-radius:12px 12px 0 0">&nbsp;</td></tr>`;
      return wrap(
        `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid ${C.line};border-radius:12px;background:${C.card}">
          ${top}
          <tr><td style="padding:20px 22px 22px">
            ${b.category ? `<div style="font-family:${SANS};font-size:11px;letter-spacing:1.6px;text-transform:uppercase;font-weight:700;color:${color};margin:0 0 8px">${esc(b.category)}</div>` : ''}
            <a href="${esc(url(b.href))}" target="_blank" style="text-decoration:none"><div style="font-family:${SERIF};font-size:21px;line-height:28px;color:${C.ink};margin:0 0 8px">${esc(b.title)}</div></a>
            ${b.excerpt ? `<div style="font-family:${SANS};font-size:14.5px;line-height:23px;color:${C.ink2};margin:0 0 12px">${esc(b.excerpt)}</div>` : ''}
            ${b.meta ? `<div style="font-family:${SANS};font-size:13px;line-height:20px;color:${C.ink3};margin:0 0 14px">${esc(b.meta)}</div>` : ''}
            <a href="${esc(url(b.href))}" target="_blank" style="font-family:${SANS};font-size:14px;font-weight:700;color:${C.link};text-decoration:none">${esc(b.cta ?? 'Read the story')} &rarr;</a>
          </td></tr></table>`,
        24
      );
    }
    case 'callout': {
      const t = TONES[b.tone];
      return wrap(
        `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${t.bg};border-left:4px solid ${t.bar};border-radius:8px">
          <tr><td style="padding:14px 18px;font-family:${SANS};font-size:14.5px;line-height:22px;color:${t.ink}">
            ${b.title ? `<div style="font-weight:700;margin:0 0 4px">${esc(b.title)}</div>` : ''}${rich(b.text).replace(new RegExp(`color:${C.ink}`, 'g'), `color:${t.ink}`)}
          </td></tr></table>`,
        22
      );
    }
    case 'quote':
      return wrap(
        `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
          <td style="border-left:3px solid ${C.gold};padding:4px 0 4px 18px">
            <div style="font-family:${SERIF};font-style:italic;font-size:17px;line-height:27px;color:${C.ink2}">&ldquo;${esc(b.text)}&rdquo;</div>
            ${b.by ? `<div style="font-family:${SANS};font-size:13px;color:${C.ink3};margin-top:8px">${esc(b.by)}</div>` : ''}
          </td></tr></table>`,
        22
      );
    case 'stats': {
      const w = Math.floor(100 / b.items.length);
      return wrap(
        `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${C.soft};border:1px solid ${C.line};border-radius:12px"><tr>
          ${b.items
            .map(
              (i, n) => `<td width="${w}%" align="center" style="padding:18px 8px;${n ? `border-left:1px solid ${C.line};` : ''}">
                <div style="font-family:${SERIF};font-size:26px;line-height:30px;color:${C.ink}">${esc(i.value)}</div>
                <div style="font-family:${SANS};font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:${C.ink3};margin-top:6px">${esc(i.label)}</div>
              </td>`
            )
            .join('')}
        </tr></table>`,
        24
      );
    }
    case 'steps':
      return wrap(
        `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${b.items
          .map(
            (s, n) => `<tr>
              <td width="40" valign="top" style="padding:${n ? '16px' : '0'} 0 0">
                <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td width="28" height="28" align="center" bgcolor="${C.ink}" style="border-radius:14px;font-family:${SANS};font-size:13px;font-weight:700;color:${C.goldLight};line-height:28px">${n + 1}</td></tr></table>
              </td>
              <td valign="top" style="padding:${n ? '16px' : '0'} 0 0">
                <div style="font-family:${SANS};font-size:15px;line-height:22px;font-weight:700;color:${C.ink}">${esc(s.title)}</div>
                <div style="font-family:${SANS};font-size:14.5px;line-height:22px;color:${C.ink2};margin-top:2px">${rich(s.text)}</div>
              </td></tr>`
          )
          .join('')}</table>`,
        26
      );
    case 'list':
      return wrap(
        `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${b.items
          .map(
            (i) => `<tr><td width="22" valign="top" style="font-family:${SANS};font-size:16px;line-height:25px;color:${C.gold};font-weight:700">&bull;</td>
              <td style="font-family:${SANS};font-size:15px;line-height:25px;color:${C.ink2};padding-bottom:6px">${rich(i)}</td></tr>`
          )
          .join('')}</table>`,
        20
      );
    case 'share': {
      const links = shareLinks(b.url, b.text);
      return wrap(
        `<div style="font-family:${SANS};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${C.goldDark};font-weight:700;margin:0 0 12px">${esc(b.heading ?? 'Share it with your network')}</div>
        <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>${links
          .map(
            (l) => `<td style="padding:0 8px 8px 0"><a href="${esc(l.href)}" target="_blank" style="display:inline-block;text-decoration:none;border:1px solid ${C.line};border-radius:999px;padding:6px 14px 6px 6px;font-family:${SANS};font-size:13px;font-weight:600;color:${C.ink}"><img src="${esc(url(`/email/social/${l.id}.png`))}" width="22" height="22" alt="" style="display:inline-block;vertical-align:middle;border:0;margin-right:7px">${esc(l.label)}</a></td>`
          )
          .join('')}</tr></table>`,
        22
      );
    }
    case 'link':
      return wrap(
        `<p style="margin:0;font-family:${SANS};font-size:12.5px;line-height:19px;color:${C.ink3}">${esc(b.label ?? 'Button not working? Copy this link into your browser:')}<br><a href="${esc(url(b.href))}" style="color:${C.link};word-break:break-all">${esc(url(b.href))}</a></p>`,
        22
      );
    case 'divider':
      return wrap(`<div style="border-top:1px solid ${C.line};height:1px;line-height:1px;font-size:0">&nbsp;</div>`, 22);
    case 'small':
      return wrap(`<p style="margin:0;font-family:${SANS};font-size:13px;line-height:20px;color:${C.ink3}">${rich(b.text)}</p>`, 18);
  }
}

function blockText(b: Block, env: RenderEnv): string {
  const url = (h: string) => absolute(env.appUrl, h);
  switch (b.type) {
    case 'p':
    case 'small':
      return plain(b.text);
    case 'button':
      return `${b.label}: ${url(b.href)}`;
    case 'buttons':
      return b.items.map((i) => `${i.label}: ${url(i.href)}`).join('\n');
    case 'details':
      return [b.title?.toUpperCase(), ...b.rows.map(([k, v]) => `${k}: ${v}`), b.total ? `${b.total[0]}: ${b.total[1]}` : null].filter(Boolean).join('\n');
    case 'story':
      return [b.category?.toUpperCase(), b.title, b.excerpt, b.meta, `${b.cta ?? 'Read the story'}: ${url(b.href)}`].filter(Boolean).join('\n');
    case 'callout':
      return [b.title, plain(b.text)].filter(Boolean).join(': ');
    case 'quote':
      return `"${b.text}"${b.by ? `\n${b.by}` : ''}`;
    case 'stats':
      return b.items.map((i) => `${i.label}: ${i.value}`).join(' | ');
    case 'steps':
      return b.items.map((s, n) => `${n + 1}. ${s.title}: ${plain(s.text)}`).join('\n');
    case 'list':
      return b.items.map((i) => `- ${plain(i)}`).join('\n');
    case 'share':
      return `${b.heading ?? 'Share it with your network'}: ${b.url}`;
    case 'link':
      return url(b.href);
    case 'divider':
      return '---';
  }
}

export function renderEmail(spec: EmailSpec, env: RenderEnv): { subject: string; html: string; text: string } {
  const url = (h: string) => absolute(env.appUrl, h);
  const info = EMAIL_CATEGORIES[spec.category];
  const optional = isOptional(spec.category);
  const year = env.year ?? new Date().getFullYear();
  const signoff = spec.signoff === false ? null : (spec.signoff ?? 'The MMS PLUS team');

  const social = SOCIAL_NETWORKS.filter((s) => env.social[s.id]);
  const socialRow = social.length
    ? `<tr><td align="center" style="padding:0 0 18px">
        <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>${social
          .map(
            (s) => `<td style="padding:0 5px"><a href="${esc(env.social[s.id]!)}" target="_blank" title="MMS PLUS on ${s.label}"><img src="${esc(url(`/email/social/${s.id}.png`))}" width="36" height="36" alt="${s.label}" style="display:block;border:0"></a></td>`
          )
          .join('')}</tr></table>
      </td></tr>`
    : '';

  const link = (label: string, href: string) => `<a href="${esc(href)}" target="_blank" style="color:${C.ink2};text-decoration:underline">${esc(label)}</a>`;
  const prefs = env.preferencesUrl ?? url('/account#email');
  const unsubscribe = optional
    ? `${link(`Unsubscribe from ${info.label.toLowerCase()}`, env.unsubscribeUrl ?? prefs)} &nbsp;&middot;&nbsp; ${link('Email preferences', prefs)}`
    : `${link('Email preferences', prefs)} &nbsp;&middot;&nbsp; ${link('Unsubscribe from optional emails', env.unsubscribeUrl ?? prefs)}`;

  const footerText = (t: string) => `<p style="margin:0 0 10px;font-family:${SANS};font-size:12px;line-height:19px;color:${C.ink3}">${t}</p>`;

  const html = `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>${esc(spec.subject)}</title>
<style>
  :root { color-scheme: light only; }
  body { margin:0; padding:0; -webkit-text-size-adjust:100%; }
  a { color:${C.link}; }
  @media (max-width:620px) {
    .wrap { width:100% !important; }
    .px { padding-left:22px !important; padding-right:22px !important; }
    .title { font-size:24px !important; line-height:31px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${C.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${esc(spec.preheader)}${'&#847;&zwnj;&nbsp;'.repeat(60)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${C.page}" style="background:${C.page}">
<tr><td align="center" style="padding:28px 12px 36px">
  <table role="presentation" class="wrap" width="600" cellspacing="0" cellpadding="0" border="0" style="width:600px;max-width:600px">
    <tr><td align="center" style="padding:4px 0 22px">
      <a href="${esc(url('/'))}" target="_blank"><img src="${esc(url('/email/logo.png'))}" width="240" height="60" alt="MMS PLUS" style="display:block;border:0;width:240px;height:auto;font-family:${SERIF};font-size:22px;color:${C.goldDark}"></a>
    </td></tr>
    <tr><td style="background:${C.card};border:1px solid ${C.line};border-radius:16px" bgcolor="${C.card}">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
        <tr><td bgcolor="${C.gold}" style="height:4px;line-height:4px;font-size:0;background:${C.gold};border-radius:16px 16px 0 0">&nbsp;</td></tr>
        <tr><td class="px" style="padding:34px 40px 6px">
          <img src="${esc(url(`/email/icons/${spec.icon}.png`))}" width="60" height="60" alt="" style="display:block;border:0">
          <div style="font-family:${SANS};font-size:11px;letter-spacing:2.2px;text-transform:uppercase;font-weight:700;color:${C.goldDark};margin:22px 0 10px">${esc(spec.eyebrow)}</div>
          <h1 class="title" style="margin:0 0 ${spec.intro ? '14px' : '24px'};font-family:${SERIF};font-weight:normal;font-size:29px;line-height:37px;color:${C.ink}">${esc(spec.title)}</h1>
          ${spec.intro ? `<p style="margin:0 0 24px;font-family:${SANS};font-size:16.5px;line-height:27px;color:${C.ink2}">${rich(spec.intro)}</p>` : ''}
        </td></tr>
        ${spec.blocks.map((b) => blockHtml(b, env)).join('\n')}
        ${
          signoff
            ? `<tr><td class="px" style="padding:4px 40px 34px"><p style="margin:0;font-family:${SANS};font-size:15px;line-height:24px;color:${C.ink2}">Warm regards,<br><strong style="color:${C.ink}">${esc(signoff)}</strong></p></td></tr>`
            : '<tr><td style="height:16px;font-size:0;line-height:0">&nbsp;</td></tr>'
        }
        <tr><td class="px" bgcolor="${C.soft}" style="background:${C.soft};border-top:1px solid ${C.line};border-radius:0 0 16px 16px;padding:16px 40px">
          <p style="margin:0;font-family:${SANS};font-size:13px;line-height:20px;color:${C.ink3}">Questions? Visit ${link('Help & support', url('/support'))}. Our team replies within one working day.</p>
        </td></tr>
      </table>
    </td></tr>
    <tr><td align="center" style="padding:28px 24px 0">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
        ${socialRow}
        <tr><td align="center">
          ${footerText(`${link('Stories', url('/'))} &nbsp;&middot;&nbsp; ${link('Wallet', url('/wallet'))} &nbsp;&middot;&nbsp; ${link('Write for us', url('/#write'))} &nbsp;&middot;&nbsp; ${link('Privacy', url('/privacy'))}`)}
          ${footerText(esc(info.reason))}
          ${footerText(unsubscribe)}
          ${footerText(`&copy; ${year} MMS PLUS${env.address ? ` &middot; ${esc(env.address)}` : ''}. Read. Engage. Monetize.`)}
        </td></tr>
      </table>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    spec.eyebrow.toUpperCase(),
    spec.title,
    spec.intro ? plain(spec.intro) : null,
    ...spec.blocks.map((b) => blockText(b, env)),
    signoff ? `Warm regards,\n${signoff}` : null,
    '---',
    info.reason,
    optional
      ? `Unsubscribe from ${info.label.toLowerCase()}: ${env.unsubscribeUrl ?? prefs}\nEmail preferences: ${prefs}`
      : `Email preferences: ${prefs}\nUnsubscribe from optional emails: ${env.unsubscribeUrl ?? prefs}`,
    `MMS PLUS${env.address ? ` · ${env.address}` : ''}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { subject: spec.subject, html, text };
}
