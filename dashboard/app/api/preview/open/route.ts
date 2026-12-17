import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { localPreviewEnabled } from '@/lib/preview-server';
import type { Activity } from '@/lib/model';

export const dynamic = 'force-dynamic';
const directory = path.resolve(process.cwd(), '..', 'artifacts');
const logFile = path.join(directory, 'local-admin-activity.ndjson');
const input = z
  .object({
    requestId: z.uuid(),
    type: z.enum(['ADMIN_OPEN', 'ADMIN_CLOSE']).default('ADMIN_OPEN'),
    reason: z.string().trim().min(3).max(500).optional(),
    areaClear: z.boolean().optional(),
  })
  .strict()
  .refine((x) => (x.type === 'ADMIN_OPEN' ? Boolean(x.reason) : x.areaClear === true));

async function activities(): Promise<Record<string, Activity>> {
  let contents: string;
  try {
    contents = await readFile(logFile, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
  const entries = contents
    .split('\n')
    .filter(Boolean)
    .slice(-50)
    .map((line) => JSON.parse(line) as Activity);
  return Object.fromEntries(entries.map((entry) => [entry.id, entry]));
}

export async function GET() {
  if (!localPreviewEnabled()) return new NextResponse(null, { status: 404 });
  try {
    return NextResponse.json(await activities(), { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not load the local activity log.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!localPreviewEnabled()) return new NextResponse(null, { status: 404 });
  // Preview requests stay on this development site and never reach a device or Firebase.
  const origin = request.headers.get('origin');
  let sameSite = false;
  try {
    sameSite = Boolean(origin && new URL(origin).host === request.headers.get('host'));
  } catch {
    /* Malformed origins are rejected. */
  }
  if (!sameSite)
    return NextResponse.json({ error: 'Submit requests from this site.' }, { status: 403 });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json(
      { error: 'Enter a reason between 3 and 500 characters.' },
      { status: 400 },
    );
  try {
    const logs = await activities();
    const previous = logs[parsed.data.requestId];
    if (previous) return NextResponse.json(previous);
    const opened =
      Object.values(logs)
        .filter((entry) => ['Manual open (preview)', 'Manual close (preview)'].includes(entry.type))
        .at(-1)?.type === 'Manual open (preview)';
    if (parsed.data.type === 'ADMIN_CLOSE' ? !opened : opened)
      return NextResponse.json(
        {
          error: opened
            ? 'Close the current opening first.'
            : 'There is no manual opening to close.',
        },
        { status: 409 },
      );
    const entry: Activity = {
      id: parsed.data.requestId,
      at: Date.now(),
      actor: 'Local preview',
      type: parsed.data.type === 'ADMIN_OPEN' ? 'Manual open (preview)' : 'Manual close (preview)',
      lockerId: 1,
      detail: `Locker 01 — ${parsed.data.reason ?? 'Area clear confirmed; parcel assignment preserved'}. Preview only; no hardware command sent.`,
    };
    await mkdir(directory, { recursive: true });
    await appendFile(logFile, JSON.stringify(entry) + '\n', 'utf8');
    return NextResponse.json(entry, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: 'Could not save the reason. Please try again.' },
      { status: 503 },
    );
  }
}
