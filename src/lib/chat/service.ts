import "server-only";
import { getDb } from "@/lib/db/client";
import { events } from "@/lib/db/schema";
import { ensureAppCalendar, upsertAppEvent } from "@/lib/google/app-calendar";
import { logActivity } from "@/lib/status";
import { emailsFor } from "./contacts";
import { allDayKey, dateKeyET } from "@/lib/time";
import type { Draft } from "./schema";

/**
 * Save a confirmed chat draft to the "Chat-added" Google calendar and our DB.
 * Idempotent: the browser makes one id per preview, so tapping Add twice
 * (or a network retry) updates the same event instead of making a copy.
 */
export async function addChatEvent(clientId: string, d: Draft) {
  const mcId = `chat-${clientId}`;
  const start = new Date(d.start);
  let end = new Date(d.end);
  if (+end < +start) end = new Date(+start + 3600_000);

  const guests = emailsFor(d.guests ?? []);
  const cal = await ensureAppCalendar("Chat-added");
  const g = await upsertAppEvent(
    cal,
    {
      mcId,
      title: d.title,
      description: [d.notes, "Added by Master Calendar from Chat."].filter(Boolean).join("\n\n"),
      location: d.location,
      start,
      end,
      allDay: d.allDay,
      attendees: guests.map((g) => ({ email: g.email, displayName: g.name })),
    },
  );

  const values = {
    source: "chat" as const,
    externalKey: mcId,
    accountId: cal.account.id,
    googleEventId: g.id ?? null,
    title: d.title,
    description: d.notes,
    location: d.location,
    startAt: start,
    endAt: end,
    allDay: d.allDay,
    status: "confirmed" as const,
    htmlLink: g.htmlLink ?? null,
    meta: { mcId, ...(guests.length ? { guests: guests.map((g) => g.name) } : {}) },
    deletedAt: null,
    updatedAt: new Date(),
  };
  const db = await getDb();
  const [row] = await db
    .insert(events)
    .values(values)
    .onConflictDoUpdate({ target: [events.source, events.externalKey], set: values })
    .returning();
  const who = guests.length ? ` and invited ${guests.map((g) => g.name).join(" & ")}` : "";
  await logActivity("chat", `You added “${d.title}” in Chat${who}`, { eventId: row.id });
  return { id: row.id, dateKey: d.allDay ? allDayKey(start) : dateKeyET(start) };
}
