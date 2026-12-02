'use client';
import { useState } from 'react';

export default function Login() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    setBusy(false);
    if (res.ok) window.location.href = '/';
    else setError('Wrong password');
  }
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-line bg-panel p-6 shadow-sm">
        <h1 className="mb-1 text-xl font-semibold">Trip Planner</h1>
        <p className="mb-4 text-sm text-muted">Enter the app password.</p>
        <input className="field mb-3 w-full" type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" />
        {error && <p className="mb-3 text-sm text-bad">{error}</p>}
        <button className="btn btn-primary w-full justify-center" disabled={busy || !password}>{busy ? 'Checking…' : 'Sign in'}</button>
      </form>
    </main>
  );
}
