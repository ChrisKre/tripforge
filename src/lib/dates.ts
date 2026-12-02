// Date helpers on plain YYYY-MM-DD strings (UTC, no time zones involved).

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function diffDays(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export function fmtDate(date: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-AU', { ...opts, timeZone: 'UTC' });
}

export function ageHours(iso: string, now = Date.now()): number {
  return Math.max(0, (now - Date.parse(iso)) / 3_600_000);
}

export function fmtAge(iso: string, now = Date.now()): string {
  const h = ageHours(iso, now);
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min ago`;
  if (h < 48) return `${Math.round(h)} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
