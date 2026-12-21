import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { syncState } from "@/lib/db/schema";
import { DEFAULT_TZ, isValidZone, setAppZone } from "@/lib/time";

/**
 * The app time zone setting: { zone, auto }. With auto on, the app follows the
 * zone your phone/computer reports (see components/shell/ZoneSync.tsx).
 * Loaded at the start of every signed-in request and scheduled job.
 */
export type ZoneSetting = { zone: string; auto: boolean };
const KEY = "timezone";
let cache: { at: number; val: ZoneSetting } | null = null;

export async function getZoneSetting(): Promise<ZoneSetting> {
  if (cache && Date.now() - cache.at < 30_000) return cache.val;
  const db = await getDb();
  const [row] = await db.select().from(syncState).where(eq(syncState.key, KEY));
  const v = row?.value ?? {};
  const val = { zone: typeof v.zone === "string" && isValidZone(v.zone) ? v.zone : DEFAULT_TZ, auto: v.auto !== false };
  cache = { at: Date.now(), val };
  return val;
}

/** Make this process use the saved app time zone. Never throws (falls back to Eastern). */
export async function loadAppZone(): Promise<string> {
  try {
    const { zone } = await getZoneSetting();
    setAppZone(zone);
    return zone;
  } catch {
    setAppZone(DEFAULT_TZ);
    return DEFAULT_TZ;
  }
}

export async function saveZoneSetting(patch: Partial<ZoneSetting>): Promise<ZoneSetting> {
  const cur = await getZoneSetting();
  const val: ZoneSetting = {
    zone: patch.zone && isValidZone(patch.zone) ? patch.zone : cur.zone,
    auto: patch.auto ?? cur.auto,
  };
  const db = await getDb();
  await db
    .insert(syncState)
    .values({ key: KEY, value: val })
    .onConflictDoUpdate({ target: syncState.key, set: { value: val, updatedAt: new Date() } });
  cache = { at: Date.now(), val };
  setAppZone(val.zone);
  return val;
}
