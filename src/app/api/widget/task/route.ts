import { NextResponse } from "next/server";
import { z } from "zod";
import { dateKeyET } from "@/lib/time";
import { addDayTask } from "@/lib/today/service";
import { widgetAuthorized } from "@/lib/widget/token";
import { loadAppZone } from "@/lib/zone";

const Body = z.object({ title: z.string().trim().min(1).max(300) });

/** POST /api/widget/task { title } — adds a task to TODAY's list only (not the every-day Daily list). */
export async function POST(req: Request) {
  if (!widgetAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  await loadAppZone();
  const task = await addDayTask(dateKeyET(new Date()), b.data.title);
  return NextResponse.json({ ok: true, id: task.id });
}
