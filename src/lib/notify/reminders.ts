import "server-only";
import { and, asc, eq, gt, isNull, lte, ne } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { events } from "@/lib/db/schema";
import { runOnce } from "@/lib/jobs/runner";
import { fmtET } from "@/lib/time";
import { getLeadMinutes, sendToAll, subscriptionCount, type PushMessage } from "./push";

type Send = (msg: PushMessage, opts: { ttlSeconds: number }) => Promise<unknown>;

/**
 * Called every cron tick (~5 min). Finds timed events starting within the
 * next `leadMinutes` and sends one notification each.
 * Idempotent: each (event, start time) is claimed once in job_runs, so a
 * repeated tick never re-sends. If an event is moved to a new time, it gets
 * a fresh reminder for the new time.
 */
export async function sendDueReminders({ now = new Date(), send = sendToAll as Send } = {}) {
  if ((await subscriptionCount()) === 0) return { due: 0, sent: 0 };
  const lead = await getLeadMinutes();
  const db = await getDb();
  const due = await db
    .select({ id: events.id, title: events.title, location: events.location, startAt: events.startAt })
    .from(events)
    .where(
      and(
        eq(events.allDay, false),
        isNull(events.deletedAt),
        isNull(events.hiddenAt),
        ne(events.status, "cancelled"),
        eq(events.done, false),
        gt(events.startAt, now),
        lte(events.startAt, new Date(+now + lead * 60_000)),
      ),
    )
    .orderBy(asc(events.startAt))
    .limit(20);

  let sent = 0;
  for (const e of due) {
    const r = await runOnce(`reminder:${e.id}:${e.startAt.toISOString()}`, () =>
      send(reminderMessage(e, now), { ttlSeconds: Math.max(60, Math.round((+e.startAt - +now) / 1000)) }),
    ).catch(() => ({ ran: false })); // failed → retried next tick (while still upcoming)
    if (r.ran) sent++;
  }
  return { due: due.length, sent };
}

export function reminderMessage(
  e: { id: string; title: string; location: string | null; startAt: Date },
  now: Date,
): PushMessage {
  const mins = Math.max(1, Math.round((+e.startAt - +now) / 60_000));
  const parts = [`${fmtET(e.startAt, "h:mm a")} · in ${mins} min`];
  if (e.location) parts.push(e.location);
  return { title: e.title, body: parts.join(" · "), url: "/calendar", tag: `event-${e.id}` };
}
