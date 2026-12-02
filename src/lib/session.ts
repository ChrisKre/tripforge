// Signed session cookie for the single-user login (Web Crypto: works in middleware and route handlers).
export const SESSION_COOKIE = 'tp_session';
const DAYS = 90;

function secret(): string {
  return process.env.SESSION_SECRET || process.env.APP_PASSWORD || '';
}

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

export const authEnabled = () => !!process.env.APP_PASSWORD;

export async function makeSession(): Promise<{ value: string; maxAge: number }> {
  const exp = Date.now() + DAYS * 86_400_000;
  return { value: `${exp}.${await hmac(String(exp))}`, maxAge: DAYS * 86_400 };
}

export async function verifySession(value: string | undefined): Promise<boolean> {
  if (!authEnabled()) return true;
  if (!value) return false;
  const [exp, sig] = value.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = await hmac(exp);
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

/** Constant-time string comparison for passwords and bearer tokens. */
export function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function bearerOk(header: string | null, token: string | undefined): boolean {
  return !!token && !!header && safeEqual(header.replace(/^Bearer\s+/i, ''), token);
}
