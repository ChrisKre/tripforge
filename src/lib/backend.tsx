'use client';
// The UI talks to a Backend, so the same components can run against different engines:
//  - today: the Next.js server routes (Postgres + price providers), see httpBackend in client.ts
//  - planned: an in-process market simulator for offline demos and benchmarks (docs/ROADMAP.md)
import { createContext, useCallback, useContext, useRef, useState } from 'react';
import type { ProviderInfo, QuoteBundle, SearchJob, Trip, TripDoc } from './types';

export type Bundle = QuoteBundle & { providers: ProviderInfo[] };
export type TripSummary = { id: string; name: string; primary: boolean; updatedAt: string; stops: number; startDate: string };
export type StreamEvent = Record<string, unknown> & { type: string };
export interface Place { name: string; detail: string; lat: number; lon: number; airports: string[]; resolve?: () => Promise<Place | null> }
export interface HistoryPoint { fetchedAt: string; provider: string; minAud: number; pax: number }

export interface Backend {
  /** Shown in the trip menu (e.g. "Sign out" only exists for the web app). */
  kind: 'web' | 'simulator';
  trips(): Promise<TripSummary[]>;
  createTrip(body: { name: string; copyFrom?: Trip }): Promise<Trip>;
  saveTrip(id: string, patch: { name?: string; doc?: TripDoc; primary?: boolean }): Promise<void>;
  deleteTrip(id: string): Promise<void>;
  openTrip(id: string): void;
  quotes(doc: TripDoc): Promise<Bundle>;
  providers(): Promise<ProviderInfo[]>;
  history(origins: string[], dests: string[], date: string): Promise<HistoryPoint[]>;
  geocode(q: string): Promise<Place[]>;
  /** `explicit`: started by a button press (may spend scarce daily searches), not by auto-search. */
  search(jobs: SearchJob[], onEvent: (ev: StreamEvent) => void, opts?: { explicit?: boolean }): Promise<void>;
  logout?(): Promise<void>;
  /** Small print under "Price sources". */
  sourcesNote?: string;
  /** Draw land outlines (rings of [lat, lon]) instead of map tiles, for pages that cannot load tiles. */
  mapLand?: Array<Array<[number, number]>>;
}

const BackendContext = createContext<Backend | null>(null);
export const BackendProvider = BackendContext.Provider;
export function useBackend(): Backend {
  const b = useContext(BackendContext);
  if (!b) throw new Error('BackendProvider missing');
  return b;
}

export const aud = (n: number | undefined | null, digits = 0) =>
  n === undefined || n === null || Number.isNaN(n)
    ? '–'
    : `A$${n.toLocaleString('en-AU', { maximumFractionDigits: digits, minimumFractionDigits: digits })}`;

// ------------------------------------------------------------------ in-page dialogs
// In-page replacements for alert/confirm/prompt (blocked in sandboxed frames, and nicer on phones).

type DialogState = { kind: 'alert' | 'confirm' | 'prompt'; message: string; value: string; danger?: boolean; ok: string; resolve: (v: string | boolean | null) => void };
interface Dialogs {
  alert(message: string): Promise<void>;
  confirm(message: string, opts?: { ok?: string; danger?: boolean }): Promise<boolean>;
  prompt(message: string, initial?: string): Promise<string | null>;
}
const DialogContext = createContext<Dialogs | null>(null);
export function useDialogs(): Dialogs {
  const d = useContext(DialogContext);
  if (!d) throw new Error('DialogProvider missing');
  return d;
}

export function DialogProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<DialogState | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const open = useCallback((s: Omit<DialogState, 'resolve'>) => new Promise<string | boolean | null>((resolve) => setState({ ...s, resolve })), []);
  const api = useRef<Dialogs>({
    alert: async (message) => { await open({ kind: 'alert', message, value: '', ok: 'OK' }); },
    confirm: async (message, o) => (await open({ kind: 'confirm', message, value: '', ok: o?.ok ?? 'OK', danger: o?.danger })) === true,
    prompt: async (message, initial = '') => {
      const v = await open({ kind: 'prompt', message, value: initial, ok: 'OK' });
      return typeof v === 'string' ? v : null;
    },
  }).current;
  const close = (v: string | boolean | null) => { state?.resolve(v); setState(null); };
  return (
    <DialogContext.Provider value={api}>
      {children}
      {state && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true"
          onKeyDown={(e) => { if (e.key === 'Escape') close(state.kind === 'confirm' ? false : null); }}>
          <form className="w-full max-w-sm rounded-2xl border border-line bg-panel p-5 shadow-xl"
            onSubmit={(e) => { e.preventDefault(); close(state.kind === 'prompt' ? (input.current?.value ?? '') : true); }}>
            <p className="mb-3 text-sm">{state.message}</p>
            {state.kind === 'prompt' && <input id="dialog-input" ref={input} className="field mb-3 w-full" autoFocus defaultValue={state.value} />}
            <div className="flex justify-end gap-2">
              {state.kind !== 'alert' && <button type="button" className="btn" onClick={() => close(state.kind === 'confirm' ? false : null)}>Cancel</button>}
              <button className={`btn ${state.danger ? 'border-bad bg-bad text-white' : 'btn-primary'}`} autoFocus={state.kind !== 'prompt'}>{state.ok}</button>
            </div>
          </form>
        </div>
      )}
    </DialogContext.Provider>
  );
}
