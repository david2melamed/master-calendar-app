import "server-only";
import { createHash } from "node:crypto";
import { and, eq, isNull, like, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { events, syncState } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { runOnce, withRetry } from "@/lib/jobs/runner";
import { log } from "@/lib/log";
import { logActivity, recordError, resolveErrors } from "@/lib/status";
import { dateKeyET, inET } from "@/lib/time";
import { parseUatxIcs, type IcsEvent } from "./parse";

/** The three UATX (Populi) calendars. Each is its own filter chip in the app. */
export const UATX_FEEDS = [
  { id: "courses", label: "UATX Courses", envKey: "UATX_COURSES_ICS_URL" },
  { id: "school", label: "UATX School", envKey: "UATX_SCHOOL_ICS_URL" },
  { id: "mine", label: "UATX Mine", envKey: "UATX_MY_ICS_URL" },
] as const;
export type UatxFeedId = (typeof UATX_FEEDS)[number]["id"];

type EventInsert = typeof events.$inferInsert;
type FeedState = { hash?: string; lastCheckedAt?: string; count?: number };
const MAX_BYTES = 5 * 1024 * 1024;

/** Error messages must never contain the feed link (it works like a password). */
class FeedError extends Error {}

/** Check every configured UATX feed. One failing feed never stops the others. */
export async function syncUatx({ force = false } = {}) {
  const out: Record<string, unknown> = {};
  for (const f of UATX_FEEDS) {
    const url = env()[f.envKey];
    if (!url) continue;
    const errSource = `uatx:${f.id}`;
    try {
      out[f.id] = await syncFeed(f.id, f.label, url, force);
      await resolveErrors(errSource);
    } catch (e) {
      const msg = e instanceof FeedError ? e.message : `Couldn't reach the ${f.label} feed (network error).`;
      await recordError(errSource, msg);
      out[f.id] = "error";
    }
  }
  return out;
}

/** Called by the cron tick: at most once per ET hour. */
export async function runScheduledUatx(at = new Date()) {
  const key = `uatx:${dateKeyET(at)}T${String(inET(at).getHours()).padStart(2, "0")}`;
  const r = await runOnce(key, () => syncUatx());
  return r.ran ? r.result : "done this hour";
}

/** When the app is opened: refresh if the last check is over 15 minutes old. */
export async function uatxOnOpen() {
  const states = await Promise.all(UATX_FEEDS.map((f) => getState(f.id)));
  const newest = Math.max(0, ...states.map((s) => (s.lastCheckedAt ? +new Date(s.lastCheckedAt) : 0)));
  if (Date.now() - newest < 15 * 60_000) return { skipped: "recent" };
  return syncUatx();
}

async function syncFeed(feed: UatxFeedId, label: string, rawUrl: string, force: boolean) {
  const db = await getDb();
  const state = await getState(feed);
  const now = new Date().toISOString();
  const url = rawUrl.replace(/^webcal(s?):\/\//i, "https://");

  const res = await withRetry(
    async () => {
      const r = await fetch(url, {
        headers: { "User-Agent": "MasterCalendar/1.0", Accept: "text/calendar, */*" },
        signal: AbortSignal.timeout(20_000),
        cache: "no-store",
      });
      if (r.status >= 500) throw Object.assign(new FeedError(`${label} feed error (HTTP ${r.status}).`), { code: r.status });
      return r;
    },
    { tries: 3, baseMs: 1000 },
  );
  if (res.status === 401 || res.status === 403 || res.status === 404) {
    throw new FeedError(`Populi rejected the ${label} link (HTTP ${res.status}). It may have been reset — copy a new Subscribe link into .env and Vercel.`);
  }
  if (!res.ok) throw new FeedError(`${label} feed returned HTTP ${res.status}.`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new FeedError(`${label} feed is unexpectedly large; skipped.`);
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new FeedError(`The ${label} link didn't return a calendar file (maybe a login page).`);

  // DTSTAMP changes on every download, so leave it out when deciding "did anything change?".
  const hash = createHash("sha256").update(text.replace(/^DTSTAMP:.*$/gm, "")).digest("hex");
  if (!force && hash === state.hash) {
    await saveState(feed, { ...state, lastCheckedAt: now });
    return { status: "unchanged", count: state.count ?? 0 };
  }

  let items: IcsEvent[];
  try {
    items = parseUatxIcs(text);
  } catch {
    throw new FeedError(`Couldn't read the ${label} calendar file (bad format).`);
  }
  if (items.length === 0 && (state.count ?? 0) > 3) {
    throw new FeedError(`${label} feed came back empty; kept your existing events just in case.`);
  }

  const prefix = `uatx:${feed}:`;
  const existing = await db
    .select({ key: events.externalKey, title: events.title, startAt: events.startAt, endAt: events.endAt, location: events.location, description: events.description, allDay: events.allDay })
    .from(events)
    .where(and(eq(events.source, "uatx"), like(events.externalKey, `${prefix}%`), isNull(events.deletedAt)));
  const byKey = new Map(existing.map((r) => [r.key, r]));

  const rows = items.map((i) => toRow(feed, i));
  const upserts = rows.filter((r) => {
    const o = byKey.get(r.externalKey);
    return (
      !o ||
      o.title !== r.title ||
      +o.startAt !== +r.startAt! ||
      +o.endAt !== +r.endAt! ||
      o.allDay !== r.allDay ||
      (o.location ?? null) !== (r.location ?? null) ||
      (o.description ?? null) !== (r.description ?? null)
    );
  });
  const added = upserts.filter((r) => !byKey.has(r.externalKey)).length;

  // Removed from the feed (e.g. a cancelled class) → removed here, but only within
  // the dates the feed still covers, so old events that aged out are kept.
  const keys = new Set(rows.map((r) => r.externalKey));
  const earliest = rows.length ? Math.min(...rows.map((r) => +r.endAt!)) : Infinity;
  const gone = existing.filter((r) => !keys.has(r.key) && +r.endAt >= earliest).map((r) => r.key);

  for (let i = 0; i < upserts.length; i += 200) {
    await db
      .insert(events)
      .values(upserts.slice(i, i + 200))
      .onConflictDoUpdate({
        target: [events.source, events.externalKey],
        set: {
          title: sql`excluded.title`,
          description: sql`excluded.description`,
          location: sql`excluded.location`,
          startAt: sql`excluded.start_at`,
          endAt: sql`excluded.end_at`,
          allDay: sql`excluded.all_day`,
          htmlLink: sql`excluded.html_link`,
          deletedAt: sql`NULL`,
          updatedAt: sql`now()`,
        },
      });
  }
  for (let i = 0; i < gone.length; i += 500) {
    const chunk = gone.slice(i, i + 500);
    await db
      .update(events)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(events.source, "uatx"), sql`${events.externalKey} in (${sql.join(chunk.map((k) => sql`${k}`), sql`, `)})`));
  }

  await saveState(feed, { hash, lastCheckedAt: now, count: rows.length });
  const changed = upserts.length - added;
  if (added || changed || gone.length) {
    await logActivity(
      "uatx",
      `${label}: ${[added && `${added} added`, changed && `${changed} updated`, gone.length && `${gone.length} removed`].filter(Boolean).join(" · ")}`,
      { feed, added, changed, removed: gone.length },
    );
  }
  log.info("uatx synced", { feed, count: rows.length, added, changed, removed: gone.length });
  return { status: "updated", count: rows.length, added, changed, removed: gone.length };
}

export function toRow(feed: UatxFeedId, i: IcsEvent): EventInsert & { externalKey: string } {
  return {
    source: "uatx",
    externalKey: `uatx:${feed}:${i.key}`,
    title: i.title,
    description: i.description,
    location: i.location,
    startAt: i.startAt,
    endAt: i.endAt,
    allDay: i.allDay,
    status: "confirmed",
    htmlLink: i.url,
    meta: { feed },
    deletedAt: null,
    updatedAt: new Date(),
  };
}

async function getState(feed: string): Promise<FeedState> {
  const db = await getDb();
  const [row] = await db.select().from(syncState).where(eq(syncState.key, `uatx:${feed}`));
  return (row?.value as FeedState | undefined) ?? {};
}

async function saveState(feed: string, value: FeedState) {
  const db = await getDb();
  await db
    .insert(syncState)
    .values({ key: `uatx:${feed}`, value })
    .onConflictDoUpdate({ target: syncState.key, set: { value, updatedAt: new Date() } });
}
