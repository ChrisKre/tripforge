import { NextResponse } from 'next/server';
import { SESSION_COOKIE, authEnabled, makeSession, safeEqual } from '@/lib/session';

export async function POST(req: Request) {
  const { password } = (await req.json().catch(() => ({}))) as { password?: string };
  if (authEnabled() && !safeEqual(password ?? '', process.env.APP_PASSWORD!)) {
    await new Promise((r) => setTimeout(r, 800));
    return NextResponse.json({ error: 'wrong password' }, { status: 401 });
  }
  const s = await makeSession();
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, s.value, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: s.maxAge, path: '/' });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
