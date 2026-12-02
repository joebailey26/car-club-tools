import { describe, expect, it } from 'vitest';
import { parseCookieImport } from '../src/marketplace/cookies';

const NOW = 1_800_000_000;

describe('session import parsing', () => {
  it('accepts a raw Cookie header copied from DevTools', () => {
    const r = parseCookieImport('cookie: c_user=100012345; xs=12%3Aabc; datr=zzz; presence=x', NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cookies.map((c) => c.name).sort()).toEqual(['c_user', 'datr', 'presence', 'xs']);
    expect(r.cookies.every((c) => c.domain === '.facebook.com' && c.secure && c.expires > NOW)).toBe(true);
    expect(r.cookies.find((c) => c.name === 'xs')!.httpOnly).toBe(true);
  });
  it('accepts a Cookie-Editor JSON export and drops non-Facebook cookies', () => {
    const r = parseCookieImport(
      JSON.stringify([
        { name: 'c_user', value: '1', domain: '.facebook.com', path: '/', expirationDate: NOW + 1000, secure: true, sameSite: 'no_restriction' },
        { name: 'xs', value: '2', domain: '.facebook.com', httpOnly: true, sameSite: 'lax' },
        { name: 'SID', value: 'google', domain: '.google.com' },
      ]),
      NOW,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cookies.map((c) => c.name)).toEqual(['c_user', 'xs']);
    expect(r.cookies[0]!.expires).toBe(NOW + 1000);
    expect(r.cookies[1]!.sameSite).toBe('Lax');
  });
  it('requires the session cookies and rejects junk without echoing values', () => {
    expect(parseCookieImport('datr=only', NOW)).toEqual({ ok: false, error: 'MISSING_SESSION_COOKIES (need c_user and xs)' });
    expect(parseCookieImport('', NOW)).toEqual({ ok: false, error: 'EMPTY' });
    expect(parseCookieImport('[not json', NOW)).toEqual({ ok: false, error: 'INVALID_JSON' });
    expect(parseCookieImport(JSON.stringify([{ name: 'c_user', value: '1', domain: 'evil.example' }]), NOW)).toEqual({ ok: false, error: 'NO_FACEBOOK_COOKIES' });
    expect(parseCookieImport(undefined, NOW).ok).toBe(false);
  });
});
