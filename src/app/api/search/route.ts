import type { SearchJob } from '@/lib/types';
import { runJobs } from '@/server/search';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Runs search jobs and streams results as NDJSON (one JSON event per line) while providers answer,
 * so the page can update prices live. Body: { jobs: SearchJob[], providers?: string[] }.
 */
export async function POST(req: Request) {
  const { jobs, providers } = (await req.json()) as { jobs: SearchJob[]; providers?: string[] };
  if (!Array.isArray(jobs) || !jobs.length) return Response.json({ error: 'no jobs' }, { status: 400 });
  if (jobs.length > 60) return Response.json({ error: 'at most 60 jobs per request' }, { status: 400 });
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const ev of runJobs(jobs, providers)) controller.enqueue(enc.encode(`${JSON.stringify(ev)}\n`));
        controller.enqueue(enc.encode(`${JSON.stringify({ type: 'done' })}\n`));
      } catch (e) {
        controller.enqueue(enc.encode(`${JSON.stringify({ type: 'fatal', error: String(e) })}\n`));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' } });
}
