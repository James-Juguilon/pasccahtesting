import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { ApiError, requestScheme } from './http.js';

export const SESSION_COOKIE = 'pasccah_admin';
const SESSION_SECONDS = 8 * 60 * 60;

function adminCredentials() {
  return {
    username: process.env.PASCCAH_ADMIN_USERNAME || '',
    password: process.env.PASCCAH_ADMIN_PASSWORD || '',
    secret: process.env.SESSION_SECRET || '',
  };
}

/** Login stays disabled until the username, password, and a 32+ character SESSION_SECRET are set. */
export function isAuthConfigured() {
  const { username, password, secret } = adminCredentials();
  return username !== '' && password !== '' && secret.length >= 32;
}

function digest(value) {
  return createHash('sha256').update(String(value)).digest();
}

function safeEqual(a, b) {
  return timingSafeEqual(digest(a), digest(b));
}

export function credentialsMatch(username, password) {
  const expected = adminCredentials();
  if (typeof username !== 'string' || typeof password !== 'string') return false;
  // Evaluate both so timing does not reveal which field was wrong.
  const usernameOk = safeEqual(expected.username, username);
  const passwordOk = safeEqual(expected.password, password);
  return usernameOk && passwordOk;
}

function signingKey() {
  return new TextEncoder().encode(adminCredentials().secret);
}

/** Keyed fingerprint of the admin credentials: changing the password signs everyone out. */
function credentialVersion() {
  const { username, password, secret } = adminCredentials();
  return createHmac('sha256', secret).update(`${username}\0${password}`).digest('hex').slice(0, 24);
}

export async function createSessionToken() {
  return new SignJWT({ v: credentialVersion() })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('admin')
    .setIssuedAt()
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(signingKey());
}

function parseCookies(header) {
  const cookies = {};
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    if (name) cookies[name] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return cookies;
}

export async function isAdminAuthenticated(req) {
  if (!isAuthConfigured()) return false;
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, signingKey(), { algorithms: ['HS256'], subject: 'admin' });
    return typeof payload.v === 'string' && safeEqual(payload.v, credentialVersion());
  } catch {
    return false;
  }
}

export async function requireAdmin(req) {
  if (!(await isAdminAuthenticated(req))) {
    throw new ApiError('Please log in to manage archive content.', 401);
  }
}

function cookieAttributes(req, maxAge) {
  const secure = requestScheme(req) === 'https' ? '; Secure' : '';
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function setSessionCookie(req, res, token) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; ${cookieAttributes(req, SESSION_SECONDS)}`);
}

export function clearSessionCookie(req, res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; ${cookieAttributes(req, 0)}`);
}
