import { TZDate } from "@date-fns/tz";
import ICAL from "ical.js";
import { clean } from "@/lib/text/clean";
import { allDayInstant } from "@/lib/time";

/**
 * Turns a UATX (Populi) calendar feed (.ics) into simple event rows.
 * Pure function: no network, no database, so it is easy to test.
 *
 * Time zones: Populi writes times like "DTSTART:20270104T100000" with NO zone
 * on the time itself; the zone is declared once for the whole file
 * (VTIMEZONE America/Chicago). So a time without its own zone uses the
 * file's zone (Austin), never Eastern and never the server's UTC.
 *
 * Each event is keyed by UID (+ RECURRENCE-ID), so re-reading the feed
 * updates events instead of duplicating them.
 */
export type IcsEvent = {
  key: string;
  title: string;
  startAt: Date;
  endAt: Date;
  allDay: boolean;
  location: string | null;
  description: string | null;
  url: string | null;
};

export function parseUatxIcs(text: string): IcsEvent[] {
  const comp = new ICAL.Component(ICAL.parse(text));
  const fileZone = calendarZone(comp);
  const out = new Map<string, IcsEvent>();

  for (const ve of comp.getAllSubcomponents("vevent")) {
    const ev = new ICAL.Event(ve);
    if (!ev.uid || !ev.startDate) continue;
    if (String(ve.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED") continue;
    const rid = ve.getFirstPropertyValue("recurrence-id");
    const key = rid ? `${ev.uid}#${String(rid)}` : ev.uid;

    const s = ev.startDate;
    const e = ev.endDate;
    let startAt: Date;
    let endAt: Date;
    const allDay = s.isDate;
    if (allDay) {
      // Stored like the rest of the app: 00:00 ET of the first day → 00:00 ET of the day after the last.
      startAt = allDayInstant(dateKeyOf(s));
      const endDay = e && e.isDate && e.compare(s) > 0 ? e : nextDay(s);
      endAt = allDayInstant(dateKeyOf(endDay));
    } else {
      startAt = toInstant(s, zoneOf(ve, "dtstart") ?? fileZone);
      const end = e && !e.isDate ? toInstant(e, zoneOf(ve, ve.getFirstProperty("dtend") ? "dtend" : "dtstart") ?? fileZone) : null;
      endAt = end && +end > +startAt ? end : new Date(+startAt + 60 * 60_000); // no end → 1 hour
    }

    const url = ve.getFirstPropertyValue("url");
    out.set(key, {
      key,
      title: tidyTitle(clean(ev.summary ?? "")) || "(Untitled)",
      startAt,
      endAt,
      allDay,
      location: ev.location ? clean(ev.location) || null : null,
      description: ev.description ? clean(ev.description).slice(0, 4000) || null : null,
      url: url && /^https?:\/\//i.test(String(url)) ? String(url) : null,
    });
  }
  return [...out.values()];
}

/** "WRIT 120-2: [WRIT 120-2] Seminar" → "WRIT 120-2: Seminar" (Populi repeats the course code). */
export function tidyTitle(t: string): string {
  return t.replace(/^(.+?): \[\1\] /, "$1: ");
}

/** The zone the whole file is in: X-WR-TIMEZONE, else its only VTIMEZONE, else Eastern. */
function calendarZone(comp: ICAL.Component): string {
  const wr = comp.getFirstPropertyValue("x-wr-timezone");
  if (typeof wr === "string" && isIanaZone(wr)) return wr;
  const zones = comp
    .getAllSubcomponents("vtimezone")
    .map((z) => String(z.getFirstPropertyValue("tzid") ?? ""))
    .filter(isIanaZone);
  return zones.length === 1 ? zones[0] : "America/New_York";
}

function zoneOf(ve: ICAL.Component, prop: string): string | null {
  const v = ve.getFirstProperty(prop)?.getParameter("tzid");
  const z = typeof v === "string" ? v.replace(/^\/+/, "") : null;
  return z && isIanaZone(z) ? z : null;
}

function toInstant(t: ICAL.Time, zone: string): Date {
  if (t.zone?.tzid === "UTC") return t.toJSDate(); // "...Z" times are already exact
  return new Date(new TZDate(t.year, t.month - 1, t.day, t.hour, t.minute, t.second, 0, zone).getTime());
}

function isIanaZone(z: string): boolean {
  if (!z) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: z });
    return true;
  } catch {
    return false;
  }
}

function dateKeyOf(t: ICAL.Time): string {
  return `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;
}

function nextDay(t: ICAL.Time): ICAL.Time {
  const n = t.clone();
  n.adjust(1, 0, 0, 0);
  return n;
}
