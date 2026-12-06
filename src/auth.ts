import type { Env, UserRow } from './env';
import type { Ctx } from './router';
import { nowSec, parseCookies, randomToken, serializeCookie, sha256Hex, encoder, b64url } from './util';

export const SESSION_COOKIE = 'nx_session';
export const CSRF_COOKIE = 'nx_csrf';
export const SESSION_TTL = 60 * 60 * 24 * 7; // 7 days
const LOGIN_WINDOW = 15 * 60;
const LOGIN_MAX = 8;

/**
 * PBKDF2-SHA256. The iteration count is stored inside the hash so it can be
 * raised later without breaking existing passwords (see `needsRehash`).
 *
 * Why 12k and not 600k: Workers Free allows ~10 ms of CPU per request and a
 * single PBKDF2 run is the only CPU-heavy thing this app does. 12k lands
 * around 8 ms. Set the `KDF_ITERATIONS` variable on a paid plan and existing
 * hashes are upgraded automatically on the next successful login.
 */
export const DEFAULT_ITERATIONS = 12_000;

export function targetIterations(env: Env): number {
  const raw = Number((env as unknown as Record<string, unknown>).KDF_ITERATIONS);
  if (!Number.isFinite(raw) || raw < 10_000) return DEFAULT_ITERATIONS;
  return Math.min(Math.floor(raw), 1_000_000);
}

function toB64(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromB64(value: string): Uint8Array {
  const bin = atob(value);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, iterations: number): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, iterations);
  return `pbkdf2$sha256$${iterations}$${toB64(salt)}$${toB64(hash)}`;
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 5 || parts[0] !== 'pbkdf2' || parts[1] !== 'sha256') return false;
  const iterations = parseInt(parts[2], 10);
  if (!Number.isFinite(iterations) || iterations < 1000) return false;
  try {
    const hash = await derive(password, fromB64(parts[3]), iterations);
    return safeEqual(toB64(hash), parts[4]);
  } catch {
    return false;
  }
}

export function storedIterations(stored: string): number {
  const n = parseInt(stored.split('$')[2] || '0', 10);
  return Number.isFinite(n) ? n : 0;
}

export async function createSession(env: Env, userId: number): Promise<{ token: string; expires: number }> {
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const expires = nowSec() + SESSION_TTL;
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(tokenHash, userId, expires, nowSec())
    .run();
  return { token, expires };
}

export function sessionCookie(token: string): string {
  return serializeCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    maxAge: SESSION_TTL,
    path: '/',
  });
}

export function clearSessionCookie(): string {
  return serializeCookie(SESSION_COOKIE, '', { httpOnly: true, secure: true, sameSite: 'Lax', maxAge: 0, path: '/' });
}

export async function currentUser(env: Env, req: Request): Promise<Ctx['user'] | null> {
  const token = parseCookies(req.headers.get('cookie'))[SESSION_COOKIE];
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`,
  )
    .bind(tokenHash)
    .first<{ id: number; email: string; name: string; role: string; expires_at: number }>();
  if (!row) return null;
  if (Number(row.expires_at) <= nowSec()) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

export async function destroySession(env: Env, req: Request): Promise<void> {
  const token = parseCookies(req.headers.get('cookie'))[SESSION_COOKIE];
  if (!token) return;
  const tokenHash = await sha256Hex(token);
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
}

export async function pruneSessions(env: Env): Promise<void> {
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(nowSec()).run();
}

/* ------------------------------------------------------------------ CSRF */

export function readCsrf(req: Request): string | null {
  return parseCookies(req.headers.get('cookie'))[CSRF_COOKIE] || null;
}

/** Issue (or reuse) a CSRF token; the caller must attach `cookie` to the response. */
export function issueCsrf(req: Request): { token: string; cookie?: string } {
  const existing = readCsrf(req);
  if (existing && existing.length >= 16) return { token: existing };
  const token = randomToken(24);
  return {
    token,
    cookie: serializeCookie(CSRF_COOKIE, token, { httpOnly: false, secure: true, sameSite: 'Lax', maxAge: 60 * 60 * 24 * 7, path: '/' }),
  };
}

export function checkCsrf(req: Request, submitted: string | null): boolean {
  const cookie = readCsrf(req);
  if (!cookie || !submitted) return false;
  return safeEqual(cookie, submitted);
}

/* ------------------------------------------------------------ brute force */

export async function loginBlocked(env: Env, ip: string): Promise<boolean> {
  const since = nowSec() - LOGIN_WINDOW;
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND at >= ?')
    .bind(ip, since)
    .first<{ n: number }>();
  return Number(row?.n || 0) >= LOGIN_MAX;
}

export async function recordLoginAttempt(env: Env, ip: string): Promise<void> {
  await env.DB.prepare('INSERT INTO login_attempts (ip, at) VALUES (?, ?)').bind(ip, nowSec()).run();
  if (Math.random() < 0.1) {
    await env.DB.prepare('DELETE FROM login_attempts WHERE at < ?').bind(nowSec() - 86400).run();
  }
}

export async function clearLoginAttempts(env: Env, ip: string): Promise<void> {
  await env.DB.prepare('DELETE FROM login_attempts WHERE ip = ?').bind(ip).run();
}

export function clientIp(req: Request): string {
  return req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || 'local';
}

export async function findUserByEmail(env: Env, email: string): Promise<UserRow | null> {
  return env.DB.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').bind(email.trim()).first<UserRow>();
}

export async function countUsers(env: Env): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
  return Number(row?.n || 0);
}

/** Used by the setup wizard: only one admin can ever be created this way. */
export async function createOwner(env: Env, email: string, name: string, password: string): Promise<number> {
  const password_hash = await hashPassword(password, targetIterations(env));
  const res = await env.DB.prepare('INSERT INTO users (email, name, password, role) VALUES (?, ?, ?, ?)')
    .bind(email.trim(), name.trim() || 'Owner', password_hash, 'owner')
    .run();
  return Number(res.meta.last_row_id);
}

export function newCsrfToken(): string {
  return randomToken(24);
}

export { b64url };
