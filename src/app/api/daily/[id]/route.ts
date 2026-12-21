import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { deleteDaily, renameDaily } from "@/lib/today/service";

/** PATCH /api/daily/:id { title } — rename an every-day task (from today on). */
export async function PATCH(req: Request, ctx: RouteContext<"/api/daily/[id]">) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const b = z.object({ title: z.string().trim().min(1).max(300) }).safeParse(await req.json().catch(() => null));
  if (!b.success || !z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const row = await renameDaily(id, b.data.title);
  return row ? NextResponse.json(row) : NextResponse.json({ error: "not found" }, { status: 404 });
}

/** DELETE /api/daily/:id — stop it appearing every day (past days keep their record). */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/daily/[id]">) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  await deleteDaily(id);
  return NextResponse.json({ ok: true });
}
