/**
 * Rules for business details, shared by the sign-up form (live hints) and the server
 * (the final check), so both always agree. Each returns the cleaned value or a message
 * written for the person filling in the form.
 */

export type Check = { ok: true; value: string } | { ok: false; error: string };

const ok = (value: string): Check => ({ ok: true, value });
const fail = (error: string): Check => ({ ok: false, error });

const HOST = /^(?=.{4,253}$)(?:(?!-)[a-z0-9-]{1,63}(?<!-)\.)+(?:[a-z]{2,24}|xn--[a-z0-9-]{2,59})$/i;

/**
 * A website address. People type "www.example.com", "example.com.ng" or paste a full link;
 * all of these work. A missing scheme becomes https://.
 */
export function checkWebsite(raw: string, opts: { required?: boolean } = {}): Check {
  const t = raw.trim();
  if (!t) return opts.required ? fail('Enter the website address.') : ok('');
  if (/\s/.test(t)) return fail('A web address cannot contain spaces.');
  if (/^(mailto|tel|whatsapp|sms):/i.test(t)) return fail('Enter a web address such as www.yourbusiness.com, not an email or phone link.');
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return fail('Enter a web address such as www.yourbusiness.com');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return fail('Enter a web address such as www.yourbusiness.com');
  if (u.username || u.password) return fail('Enter the web address without a user name or password.');
  if (!HOST.test(u.hostname)) return fail('That address is missing its ending, such as .com or .com.ng');
  const path = u.pathname === '/' ? '' : u.pathname;
  return ok(`${u.protocol}//${u.hostname.toLowerCase()}${u.port ? `:${u.port}` : ''}${path}${u.search}`);
}

/** A link an ad sends readers to. Like a website, but it must be https. */
export function checkAdLink(raw: string, opts: { required?: boolean } = {}): Check {
  const t = raw.trim();
  if (!t) return opts.required ? fail('Add the link readers go to.') : ok('');
  if (/^http:\/\//i.test(t)) return fail('Use a secure link that starts with https://');
  // WhatsApp click-to-chat and similar app links are fine as https.
  const r = checkWebsite(t, opts);
  if (!r.ok) return r;
  if (r.value && !r.value.startsWith('https://')) return fail('Use a secure link that starts with https://');
  return r;
}

/**
 * A phone number, stored as +<country code><number>. Nigerian numbers may be typed the usual
 * way (0803 123 4567, 234 803 123 4567 or +234 803 123 4567); other countries need the + code.
 */
export function checkPhone(raw: string, country = 'NG'): Check {
  const t = raw.trim();
  if (!t) return fail('Enter a phone number we can reach.');
  if (/[a-z]/i.test(t)) return fail('Use digits only, for example 0803 123 4567.');
  let d = t.replace(/[\s().-]/g, '');
  if (d.startsWith('00')) d = `+${d.slice(2)}`;
  if (!/^\+?\d+$/.test(d)) return fail('Use digits only, for example 0803 123 4567.');
  // A number that starts with + carries its own country; without one, Nigerian rules apply in Nigeria.
  if (d.startsWith('+234') || (!d.startsWith('+') && (country === 'NG' || d.startsWith('234')))) {
    let local = d;
    if (local.startsWith('+234')) local = local.slice(4);
    else if (local.startsWith('234') && local.length >= 12) local = local.slice(3);
    else if (local.startsWith('0')) local = local.slice(1);
    // Mobile numbers have 10 digits after the 0; landlines 8 or 9.
    if (/^[789][01]\d{8}$/.test(local) || /^[1-9]\d{7,8}$/.test(local)) return ok(`+234${local}`);
    return fail('That is not a complete Nigerian number. Mobile numbers have 11 digits, for example 0803 123 4567.');
  }
  if (/^\+[1-9]\d{7,14}$/.test(d)) return ok(d);
  return fail('Start with the country code, for example +233 24 123 4567.');
}

/** Groups a stored number for display: +234 803 123 4567. */
export function formatPhone(e164: string): string {
  const m = /^\+234(\d{3})(\d{3})(\d{3,4})$/.exec(e164);
  if (m) return `+234 ${m[1]} ${m[2]} ${m[3]}`;
  return e164;
}

/**
 * A registration number. Nigerian businesses use their CAC number (RC for companies, BN for
 * business names, IT for incorporated trustees, LP/LLP for partnerships); it is optional.
 */
export function checkRegistration(raw: string, country = 'NG'): Check {
  const t = raw.trim();
  if (!t) return ok('');
  if (country !== 'NG') return t.length >= 3 && t.length <= 40 ? ok(t) : fail('Enter the registration number as it appears on the certificate.');
  const m = /^(RC|BN|IT|LLP|LP)\s*[-:/.]?\s*(\d{4,8})$/i.exec(t.replace(/\s+/g, ' '));
  if (!m) return fail('Enter the CAC number with its prefix, for example RC 1234567 or BN 2345678.');
  return ok(`${m[1].toUpperCase()} ${m[2]}`);
}

export function checkEmail(raw: string, opts: { required?: boolean } = {}): Check {
  const t = raw.trim().toLowerCase();
  if (!t) return opts.required ? fail('Enter an email address.') : ok('');
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,24}$/i.test(t)) return fail('Enter an email address such as hello@yourbusiness.com');
  return ok(t);
}

export function checkBusinessName(raw: string): Check {
  const t = raw.trim().replace(/\s+/g, ' ');
  if (t.length < 2) return fail('Enter the business name.');
  if (t.length > 120) return fail('Keep the business name under 120 characters.');
  if (!/[a-z]/i.test(t)) return fail('The business name needs at least one letter.');
  return ok(t);
}

export const BUSINESS_COUNTRIES: Array<{ code: string; name: string }> = [
  { code: 'NG', name: 'Nigeria' },
  { code: 'GH', name: 'Ghana' },
  { code: 'KE', name: 'Kenya' },
  { code: 'ZA', name: 'South Africa' },
  { code: 'CI', name: 'Côte d’Ivoire' },
  { code: 'SN', name: 'Senegal' },
  { code: 'CM', name: 'Cameroon' },
  { code: 'BJ', name: 'Benin' },
  { code: 'TG', name: 'Togo' },
  { code: 'EG', name: 'Egypt' },
  { code: 'MA', name: 'Morocco' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'US', name: 'United States' },
  { code: 'CN', name: 'China' },
  { code: 'IN', name: 'India' },
];

/** Countries offered for ad audiences, most-used first. */
export const AUDIENCE_COUNTRIES = BUSINESS_COUNTRIES.map((c) => c.code);

export const countryName = (code: string) => BUSINESS_COUNTRIES.find((c) => c.code === code)?.name ?? code;
