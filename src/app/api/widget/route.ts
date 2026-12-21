import { NextResponse } from "next/server";
import { eventsInRange } from "@/lib/events/query";
import { dateKeyET, etWallTime, fmtET, nextDateKey } from "@/lib/time";
import { getDay } from "@/lib/today/service";
import { widgetAuthorized } from "@/lib/widget/token";
import { loadAppZone } from "@/lib/zone";

/**
 * GET /api/widget?token=… — read-only data for the iPhone widget (Scriptable):
 * today's tasks and the next few events. Public path; the token is checked here.
 */
export async function GET(req: Request) {
  if (!widgetAuthorized(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  await loadAppZone();
  const now = new Date();
  const day = dateKeyET(now);
  const [tasks, ev] = await Promise.all([getDay(day, now), eventsInRange(etWallTime(day), etWallTime(nextDateKey(day)))]);
  const upcoming = ev.events
    .filter((e) => e.source !== "todo" && (e.allDay || +new Date(e.end) > +now))
    .slice(0, 6)
    .map((e) => ({ title: e.title, time: e.allDay ? "All day" : fmtET(new Date(e.start), "h:mm a"), color: e.color }));
  return NextResponse.json(
    {
      date: fmtET(now, "EEE, MMM d"),
      weekday: fmtET(now, "EEEE"),
      short: fmtET(now, "MMM d"),
      tasks: tasks.map((t) => ({ title: t.title, done: !!t.doneAt, daily: t.fixed })),
      events: upcoming,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
