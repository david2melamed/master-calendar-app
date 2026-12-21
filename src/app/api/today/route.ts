import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { eventsInRange } from "@/lib/events/query";
import { dateKeyET, etWallTime, nextDateKey } from "@/lib/time";
import { addDayTask, getDay } from "@/lib/today/service";
import { listTodos } from "@/lib/todo/service";

const DateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** GET /api/today?date=YYYY-MM-DD — that day's tasks, schedule, and Urgent to-dos due by then. */
export async function GET(req: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const q = new URL(req.url).searchParams.get("date");
  const date = q && DateKey.safeParse(q).success ? q : dateKeyET(new Date());
  const from = etWallTime(date);
  const to = etWallTime(nextDateKey(date));
  const [tasks, ev, todos] = await Promise.all([getDay(date), eventsInRange(from, to), listTodos()]);
  const events = ev.events
    .filter((e) => e.source !== "todo") // Urgent to-dos are listed separately below
    .map((e) => ({ id: e.id, title: e.title, start: e.start, end: e.end, allDay: e.allDay, color: e.color, location: e.location, source: e.sourceLabel }));
  const urgent = todos.items
    .filter((i) => i.section === "urgent" && !i.doneAt && i.dueAt && +i.dueAt < +to)
    .map((i) => ({ id: i.id, title: i.title, dueAt: i.dueAt, rolledDays: i.rolledDays }));
  return NextResponse.json({ date, today: dateKeyET(new Date()), tasks, events, urgent }, { headers: { "Cache-Control": "private, no-store" } });
}

const Body = z.object({ date: DateKey, text: z.string().trim().min(1).max(300) });

/** POST /api/today { date, text } — add a task for that day only. */
export async function POST(req: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return NextResponse.json(await addDayTask(b.data.date, b.data.text));
}
