import { describe, expect, it } from "vitest";
import { parseUatxIcs, tidyTitle } from "@/lib/uatx/parse";

// Shaped like Populi's real feed: times have no zone of their own; the file declares America/Chicago.
const ics = (events: string) => `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Populi//EN
BEGIN:VTIMEZONE
TZID:America/Chicago
BEGIN:STANDARD
DTSTART:20261101T020000
TZOFFSETFROM:-0500
TZOFFSETTO:-0600
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:20270314T020000
TZOFFSETFROM:-0600
TZOFFSETTO:-0500
END:DAYLIGHT
END:VTIMEZONE
${events}
END:VCALENDAR`;

const ev = (uid: string, lines: string) => `BEGIN:VEVENT\nUID:${uid}\nDTSTAMP:20261215T222048Z\n${lines}\nEND:VEVENT`;

describe("UATX (Populi) feed", () => {
  it("reads zone-less times as Austin time (10:00 AM CST = 11:00 AM ET = 16:00 UTC)", () => {
    const [e] = parseUatxIcs(ics(ev("a", "SUMMARY:WRIT 120-2: [WRIT 120-2] Seminar\nDTSTART:20270104T100000\nDTEND:20270104T111500\nLOCATION:Scarbrough Building: Jefferson - Classroom 312")));
    expect(e.startAt.toISOString()).toBe("2027-01-04T16:00:00.000Z");
    expect(e.endAt.toISOString()).toBe("2027-01-04T17:15:00.000Z");
    expect(e.title).toBe("WRIT 120-2: Seminar");
    expect(e.location).toBe("Scarbrough Building: Jefferson - Classroom 312");
    expect(e.allDay).toBe(false);
  });

  it("handles daylight saving time in Austin (CDT in April)", () => {
    const [e] = parseUatxIcs(ics(ev("b", "SUMMARY:Talk\nDTSTART:20270405T100000\nDTEND:20270405T110000")));
    expect(e.startAt.toISOString()).toBe("2027-04-05T15:00:00.000Z");
  });

  it("keeps explicit UTC and TZID times exact", () => {
    const out = parseUatxIcs(ics(ev("c", "SUMMARY:UTC\nDTSTART:20270104T160000Z") + "\n" + ev("d", "SUMMARY:NY\nDTSTART;TZID=America/New_York:20270104T110000")));
    expect(out.map((e) => e.startAt.toISOString())).toEqual(["2027-01-04T16:00:00.000Z", "2027-01-04T16:00:00.000Z"]);
    expect(+out[0].endAt - +out[0].startAt).toBe(3_600_000); // no end → 1 hour
  });

  it("all-day events, cancelled events, duplicate UIDs", () => {
    const out = parseUatxIcs(
      ics(
        ev("e", "SUMMARY:Holiday\nDTSTART;VALUE=DATE:20270118") + "\n" +
        ev("f", "SUMMARY:Gone\nSTATUS:CANCELLED\nDTSTART:20270104T100000") + "\n" +
        ev("e", "SUMMARY:Holiday (again)\nDTSTART;VALUE=DATE:20270118"),
      ),
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ allDay: true, startAt: new Date("2027-01-18T05:00:00Z"), endAt: new Date("2027-01-19T05:00:00Z") });
  });

  it("tidies Populi's repeated course code", () => {
    expect(tidyTitle("ECON 102-2: [ECON 102-2] Seminar")).toBe("ECON 102-2: Seminar");
    expect(tidyTitle("Latin Reading Group")).toBe("Latin Reading Group");
  });
});
