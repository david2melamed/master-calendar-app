import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgliteDb, getDb, type DB } from "@/lib/db/client";
import { events } from "@/lib/db/schema";
import { eventsInRange } from "@/lib/events/query";
import { eventTimes } from "@/lib/pipeline/when";
import { allDayInstant, allDayKey, dateKeyET, etWallTime, fmtET, nextDateKey, setAppZone, zoneLabel } from "@/lib/time";

beforeAll(async () => {
  (globalThis as unknown as { __mcDb?: Promise<DB> }).__mcDb = createPgliteDb();
}, 30_000);
afterAll(() => setAppZone(null)); // back to Eastern for other tests

describe("automatic time zone", () => {
  it("day math and formatting follow the app zone", () => {
    setAppZone("America/Chicago");
    expect(etWallTime("2027-01-04", 10).toISOString()).toBe("2027-01-04T16:00:00.000Z"); // 10 AM Austin
    expect(dateKeyET(new Date("2027-01-05T05:30:00Z"))).toBe("2027-01-04"); // 11:30 PM Austin is still the 4th
    expect(fmtET(new Date("2027-01-04T16:00:00Z"), "h:mm a")).toBe("10:00 AM");
    expect(zoneLabel()).toContain("Central");
    expect(nextDateKey("2027-03-13")).toBe("2027-03-14"); // across DST
    setAppZone("Not/AZone");
    expect(fmtET(new Date("2027-01-04T16:00:00Z"), "h:mm a")).toBe("11:00 AM"); // bad zone → Eastern
  });

  it("all-day dates are stored the same way in every zone", () => {
    setAppZone("Asia/Tokyo");
    expect(allDayInstant("2027-01-18").toISOString()).toBe("2027-01-18T05:00:00.000Z");
    expect(allDayKey(allDayInstant("2027-01-18"))).toBe("2027-01-18");
    expect(eventTimes({ date: "2027-01-18", start_time: null, end_time: null, end_date: null, is_deadline: false })!.start.toISOString()).toBe(
      "2027-01-18T05:00:00.000Z",
    );
  });

  it("a holiday stays on its date when the app is in Austin (and in Tokyo)", async () => {
    const db = await getDb();
    await db.insert(events).values({ source: "chat", externalKey: "holiday", title: "MLK Day", allDay: true, startAt: allDayInstant("2027-01-18"), endAt: allDayInstant("2027-01-19") });
    for (const z of ["America/Chicago", "Asia/Tokyo", "America/Los_Angeles"]) {
      setAppZone(z);
      const day = await eventsInRange(etWallTime("2027-01-18"), etWallTime("2027-01-19"));
      const h = day.events.find((e) => e.title === "MLK Day")!;
      expect(h.start).toBe(etWallTime("2027-01-18").toISOString());
      expect(h.end).toBe(etWallTime("2027-01-19").toISOString());
      const before = await eventsInRange(etWallTime("2027-01-17"), etWallTime("2027-01-18"));
      const after = await eventsInRange(etWallTime("2027-01-19"), etWallTime("2027-01-20"));
      expect([before, after].flatMap((r) => r.events).some((e) => e.title === "MLK Day")).toBe(false);
    }
  });

  it("typed times with no zone mean the app zone", () => {
    setAppZone("America/Chicago");
    const t = eventTimes({ date: "2027-01-04", start_time: "10:00", end_time: null, end_date: null, is_deadline: false })!;
    expect(t.start.toISOString()).toBe("2027-01-04T16:00:00.000Z");
  });
});
