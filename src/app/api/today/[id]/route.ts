import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { removeDayTask, updateDayTask } from "@/lib/today/service";

const Patch = z.object({ title: z.string().trim().min(1).max(300).optional(), done: z.boolean().optional() });

/** PATCH /api/today/:id { title?, done? } — changes this day's task only. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/today/[id]">) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const b = Patch.safeParse(await req.json().catch(() => null));
  if (!b.success || !z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const row = await updateDayTask(id, b.data);
  return row ? NextResponse.json(row) : NextResponse.json({ error: "not found" }, { status: 404 });
}

/** DELETE /api/today/:id — remove from this day (a Daily item comes back tomorrow). */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/today/[id]">) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  await removeDayTask(id);
  return NextResponse.json({ ok: true });
}
