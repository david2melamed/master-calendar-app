import { eventTimes } from "@/lib/pipeline/when";
import { allDayKey, dateKeyET, etWallTime, fmtET } from "@/lib/time";
import type { ChatEvent, Draft } from "./schema";

/**
 * Claude's wall-clock answer → a preview card with exact times (pure, tested).
 * Same rules as the email AI: app time zone; no time → all-day; no end → 1 hour.
 * Returns null if the date doesn't parse (never guess).
 */
export function draftFromEvent(ev: ChatEvent, knownNames: string[] = []): Draft | null {
  const t = eventTimes({ ...ev, is_deadline: false });
  if (!t) return null;
  return {
    title: ev.title.trim().slice(0, 200) || "Event",
    start: t.start.toISOString(),
    end: t.end.toISOString(),
    allDay: t.allDay,
    location: ev.location?.trim() || null,
    notes: ev.notes?.trim() || null,
    // Only people on your list can be invited; anything else the AI says is dropped.
    guests: [...new Set((ev.invite ?? []).map((n) => knownNames.find((k) => k.toLowerCase() === n.trim().toLowerCase())).filter((n): n is string => !!n))],
  };
}

/** The draft written the way Claude reads it (wall-clock in the app time zone), for corrections like "make it 4pm". */
export function draftForPrompt(d: Draft): string {
  const s = new Date(d.start);
  const e = new Date(d.end);
  const first = d.allDay ? allDayKey(s) : dateKeyET(s);
  const lastDay = d.allDay ? allDayKey(new Date(+e - 1)) : dateKeyET(e);
  return JSON.stringify({
    title: d.title,
    date: first,
    start_time: d.allDay ? null : fmtET(s, "HH:mm"),
    end_time: d.allDay ? null : fmtET(e, "HH:mm"),
    end_date: lastDay !== first ? lastDay : null,
    location: d.location,
    notes: d.notes,
    invite: d.guests ?? [],
  });
}

/** "Tue, Nov 24 · 3:00–4:00 PM" — used in the chat reply and tests. */
export function describeDraft(d: Draft): string {
  const s = new Date(d.start);
  const e = new Date(d.end);
  if (d.allDay) {
    // All-day dates are stored as fixed dates; show them as dates (noon avoids zone edges).
    const first = allDayKey(s);
    const last = allDayKey(new Date(+e - 1)); // all-day ends are exclusive (midnight after)
    const show = (k: string) => fmtET(etWallTime(k, 12), "EEE, MMM d");
    return last > first ? `${show(first)} – ${show(last)} · All day` : `${show(first)} · All day`;
  }
  const sameDay = dateKeyET(s) === dateKeyET(e);
  return sameDay
    ? `${fmtET(s, "EEE, MMM d · h:mm a")} – ${fmtET(e, "h:mm a")}`
    : `${fmtET(s, "EEE, MMM d, h:mm a")} – ${fmtET(e, "EEE, MMM d, h:mm a")}`;
}
