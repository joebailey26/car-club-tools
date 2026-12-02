/**
 * One-off session import for owners whose Facebook account cannot finish
 * signing in inside the collector's browser (e.g. it insists on confirming
 * through Google, which refuses automated browsers). The owner signs in in
 * their own browser and pastes their Facebook cookies; they go straight to
 * the container's profile and are never stored, logged or returned.
 *
 * Accepts either a JSON array (Cookie-Editor style export, or DevTools'
 * cookie list) or a raw `Cookie:` request header ("c_user=…; xs=…").
 */

export interface ImportCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number; // unix seconds; -1 = session cookie
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'Strict' | 'Lax' | 'None';
}

const NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]{1,128}$/;
const MAX = 60;
const DEFAULT_DAYS = 90;

export function isFacebookDomain(d: string): boolean {
  return /^\.?(www\.|m\.)?facebook\.com$/i.test(d.trim());
}

function sameSite(v: unknown): ImportCookie['sameSite'] {
  const s = String(v ?? '').toLowerCase();
  if (s === 'strict') return 'Strict';
  if (s === 'lax') return 'Lax';
  return 'None'; // no_restriction / unspecified / none
}

/** Normalise pasted cookies. Returns an error code instead of throwing; never echoes values. */
export function parseCookieImport(raw: unknown, nowSec = Math.floor(Date.now() / 1000)): { ok: true; cookies: ImportCookie[] } | { ok: false; error: string } {
  const text = typeof raw === 'string' ? raw.trim().replace(/^cookie:\s*/i, '') : '';
  if (!text) return { ok: false, error: 'EMPTY' };
  if (text.length > 32_000) return { ok: false, error: 'TOO_LARGE' };
  const fallbackExpiry = nowSec + DEFAULT_DAYS * 86_400;
  let out: ImportCookie[] = [];

  if (text.startsWith('[') || text.startsWith('{')) {
    let arr: unknown;
    try {
      arr = JSON.parse(text);
    } catch {
      return { ok: false, error: 'INVALID_JSON' };
    }
    const list = Array.isArray(arr) ? arr : (arr as { cookies?: unknown }).cookies;
    if (!Array.isArray(list)) return { ok: false, error: 'NOT_A_COOKIE_LIST' };
    for (const c of list as Array<Record<string, unknown>>) {
      const name = typeof c.name === 'string' ? c.name : '';
      const value = typeof c.value === 'string' ? c.value : '';
      const domain = typeof c.domain === 'string' ? c.domain : '.facebook.com';
      if (!NAME.test(name) || !value || value.length > 4096 || /[;\r\n]/.test(value)) continue;
      if (!isFacebookDomain(domain)) continue; // only Facebook cookies, whatever else was pasted
      const exp = Number(c.expirationDate ?? c.expires ?? NaN);
      out.push({
        name,
        value,
        domain: domain.startsWith('.') ? domain : `.${domain.replace(/^www\./i, '')}`,
        path: typeof c.path === 'string' && c.path.startsWith('/') ? c.path : '/',
        expires: Number.isFinite(exp) && exp > nowSec ? Math.floor(exp) : fallbackExpiry,
        httpOnly: c.httpOnly === true,
        secure: c.secure !== false,
        sameSite: sameSite(c.sameSite),
      });
    }
  } else {
    for (const part of text.split(';')) {
      const i = part.indexOf('=');
      if (i <= 0) continue;
      const name = part.slice(0, i).trim();
      const value = part.slice(i + 1).trim();
      if (!NAME.test(name) || !value || value.length > 4096) continue;
      out.push({ name, value, domain: '.facebook.com', path: '/', expires: fallbackExpiry, httpOnly: name === 'xs' || name === 'datr' || name === 'sb' || name === 'fr', secure: true, sameSite: 'None' });
    }
  }
  // Last occurrence wins for duplicate names on the same domain/path.
  const byKey = new Map(out.map((c) => [`${c.domain}|${c.path}|${c.name}`, c] as const));
  out = [...byKey.values()].slice(0, MAX);
  if (!out.length) return { ok: false, error: 'NO_FACEBOOK_COOKIES' };
  if (!out.some((c) => c.name === 'c_user') || !out.some((c) => c.name === 'xs')) return { ok: false, error: 'MISSING_SESSION_COOKIES (need c_user and xs)' };
  return { ok: true, cookies: out };
}
