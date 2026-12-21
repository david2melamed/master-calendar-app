import "server-only";
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { events, senderRules } from "@/lib/db/schema";
import { deleteAppEvent, ensureAppCalendar } from "@/lib/google/app-calendar";
import { logActivity } from "@/lib/status";

/**
 * Delete an event this app added (AI or Chat), from its Google app calendar too.
 * Never touches your own calendars (use hideEvent for those).
 */
export async function deleteAppOwnedEvent(id: string): Promise<"deleted" | "not_found" | "not_allowed"> {
  const db = await getDb();
  const [row] = await db.select().from(events).where(eq(events.id, id));
  if (!row || row.deletedAt) return "not_found";
  if (row.source !== "ai" && row.source !== "chat") return "not_allowed";
  const calName = row.source === "ai" ? "Auto-added" : "Chat-added";
  if (row.googleEventId) await deleteAppEvent(await ensureAppCalendar(calName), row.googleEventId);
  await db.update(events).set({ deletedAt: new Date(), updatedAt: new Date() }).where(eq(events.id, id));
  await logActivity(row.source, `You deleted “${row.title}”`, { eventId: id });
  return "deleted";
}

/**
 * "Hide": remove an event from this app only. Google / Populi are not
 * touched, and re-syncs keep it hidden. Un-hide from Settings.
 */
export async function setEventHidden(id: string, hidden: boolean): Promise<"ok" | "not_found" | "not_allowed"> {
  const db = await getDb();
  const [row] = await db.select().from(events).where(eq(events.id, id));
  if (!row || row.deletedAt) return "not_found";
  if (row.source !== "google" && row.source !== "uatx") return "not_allowed"; // app events are deleted instead
  await db.update(events).set({ hiddenAt: hidden ? new Date() : null, updatedAt: new Date() }).where(eq(events.id, id));
  return "ok";
}

export async function hiddenEvents(limit = 200) {
  const db = await getDb();
  return db
    .select({ id: events.id, title: events.title, startAt: events.startAt, allDay: events.allDay, source: events.source })
    .from(events)
    .where(and(isNotNull(events.hiddenAt), isNull(events.deletedAt)))
    .orderBy(desc(events.hiddenAt))
    .limit(limit);
}

/** "Ignore this sender": future emails from them skip the AI entirely. */
export async function blockSender(address: string) {
  const pattern = address.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(pattern)) throw new Error("not an email address");
  const db = await getDb();
  await db
    .insert(senderRules)
    .values({ pattern, rule: "deny" })
    .onConflictDoUpdate({ target: senderRules.pattern, set: { rule: "deny" } });
  await logActivity("ai", `Emails from ${pattern} will be ignored from now on`);
}
