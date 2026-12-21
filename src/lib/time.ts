import { TZDate } from "@date-fns/tz";
import { addDays, format, startOfDay } from "date-fns";

/**
 * Time zones.
 *
 * The app shows everything in ONE "app time zone": by default US Eastern, and
 * (with "Automatic" on in Settings) whatever zone your phone is in. Servers run
 * in UTC, so EVERY date calculation must go through these helpers. Never use
 * `new Date().getHours()` etc. directly.
 *
 * All-day events are dates, not moments. They are STORED as midnight Eastern
 * (STORE_TZ) forever, and read back with `allDayKey()`, so changing the app
 * zone never moves a holiday to the wrong day.
 *
 * (Function names still say "ET" from when the app was Eastern-only; they now
 * mean "in the app time zone".)
 */
export const DEFAULT_TZ = "America/New_York";
/** Fixed zone used to store all-day dates. Never changes. */
export const STORE_TZ = "America/New_York";

let zone = DEFAULT_TZ;

/** The current app time zone (IANA name, e.g. "America/Chicago"). */
export function appZone(): string {
  return zone;
}

/** Switch the app time zone for this process (server: loaded from the DB; browser: from the page). */
export function setAppZone(z: string | null | undefined) {
  zone = z && isValidZone(z) ? z : DEFAULT_TZ;
}

export function isValidZone(z: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: z });
    return z.includes("/") || z === "UTC";
  } catch {
    return false;
  }
}

/** "Central Time (Chicago)"-style label for a zone. */
export function zoneLabel(z = zone): string {
  try {
    const name = new Intl.DateTimeFormat("en-US", { timeZone: z, timeZoneName: "long" })
      .formatToParts(new Date())
      .find((p) => p.type === "timeZoneName")?.value;
    const city = z.split("/").pop()?.replace(/_/g, " ");
    return name ? `${name.replace(/ (Standard|Daylight) /, " ")} (${city})` : z;
  } catch {
    return z;
  }
}

/** "Now" as a date that answers getHours()/getDate() in the app time zone. */
export function nowET(): TZDate {
  return new TZDate(Date.now(), zone);
}

/** Wrap any instant so its calendar fields are read in the app time zone. */
export function inET(d: Date | number | string): TZDate {
  return new TZDate(new Date(d).getTime(), zone);
}

/** Midnight at the start of the given instant's day (app time zone). */
export function startOfDayET(d: Date | number): Date {
  return new Date(startOfDay(inET(d)).getTime());
}

/** The calendar date "YYYY-MM-DD" containing this instant (app time zone). */
export function dateKeyET(d: Date | number): string {
  return format(inET(d), "yyyy-MM-dd");
}

/** Build an instant from a wall-clock time in the app time zone, e.g. etWallTime("2026-11-20", 23, 59). */
export function etWallTime(dateKey: string, hours = 0, minutes = 0): Date {
  return wallTimeIn(zone, dateKey, hours, minutes);
}

/** Wall-clock time in a specific zone → exact instant. */
export function wallTimeIn(z: string, dateKey: string, hours = 0, minutes = 0): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  // Returned as a plain Date (an exact instant) so it stores/serializes uniformly.
  return new Date(new TZDate(y, m - 1, d, hours, minutes, 0, 0, z).getTime());
}

/** 11:59 PM on the given date (app time zone) — our default time for deadlines. */
export function endOfDayDeadlineET(dateKey: string): Date {
  return etWallTime(dateKey, 23, 59);
}

/** Next calendar date key (pure date math; the zone doesn't matter). */
export function nextDateKey(dateKey: string): string {
  return format(addDays(new TZDate(...ymd(dateKey), 12, 0, 0, 0, "UTC"), 1), "yyyy-MM-dd");
}

/** Human formatting in the app time zone, e.g. fmtET(d, "EEEE, MMMM d") → "Thursday, November 19". */
export function fmtET(d: Date | number, pattern: string): string {
  return format(inET(d), pattern);
}

// ---------- all-day dates (stored in STORE_TZ, independent of the app zone) ----------

/** The stored instant for the start of an all-day date. */
export function allDayInstant(dateKey: string): Date {
  return wallTimeIn(STORE_TZ, dateKey);
}

/** The date an all-day instant stands for. */
export function allDayKey(d: Date | number | string): string {
  return format(new TZDate(new Date(d).getTime(), STORE_TZ), "yyyy-MM-dd");
}

function ymd(k: string): [number, number, number] {
  const [y, m, d] = k.split("-").map(Number);
  return [y, m - 1, d];
}
