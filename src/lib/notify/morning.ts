import "server-only";
import { eventsInRange } from "@/lib/events/query";
import { runOnce } from "@/lib/jobs/runner";
import { dateKeyET, etWallTime, fmtET, inET, nextDateKey } from "@/lib/time";
import { openTasks } from "@/lib/today/service";
import { getNotifySettings, sendToAll, subscriptionCount, type PushMessage } from "./push";

type Send = (msg: PushMessage, opts: { ttlSeconds: number }) => Promise<unknown>;

/**
 * Once a day at your chosen time (default 7 AM): "5 tasks today: Gym, Read, … · First up: WRIT 120 at 11:00 AM".
 * Sent only within 2 hours of that time (so a late deploy at night doesn't send a "morning" message),
 * and at most once per day (job key "morning:<date>").
 */
export async function sendMorningSummary({ now = new Date(), send = sendToAll as Send } = {}) {
  const { morningHour } = await getNotifySettings();
  if (morningHour === null) return "off";
  const hour = inET(now).getHours();
  if (hour < morningHour || hour >= morningHour + 2) return "not now";
  if ((await subscriptionCount()) === 0) return "no devices";
  const day = dateKeyET(now);
  const r = await runOnce(`morning:${day}`, async () => {
    const msg = await morningMessage(day, now);
    await send(msg, { ttlSeconds: 4 * 3600 });
    return { sent: 1 };
  });
  return r.ran ? r.result : "sent today";
}

export async function morningMessage(day: string, now: Date): Promise<PushMessage> {
  const [tasks, ev] = await Promise.all([openTasks(day, now), eventsInRange(etWallTime(day), etWallTime(nextDateKey(day)))]);
  const timed = ev.events.filter((e) => !e.allDay && e.source !== "todo" && +new Date(e.start) >= +now);
  const shown = tasks.slice(0, 4).map((t) => t.title);
  const more = tasks.length > shown.length ? ` +${tasks.length - shown.length} more` : "";
  const lines = [
    tasks.length ? `${tasks.length} task${tasks.length === 1 ? "" : "s"}: ${shown.join(", ")}${more}` : "No tasks on your list.",
    timed.length ? `First up: ${timed[0].title} at ${fmtET(new Date(timed[0].start), "h:mm a")}${timed.length > 1 ? ` (${timed.length} events today)` : ""}` : "No events today.",
  ];
  return { title: `Good morning — ${fmtET(now, "EEEE, MMM d")}`, body: lines.join("\n"), url: "/today", tag: `morning-${day}` };
}
