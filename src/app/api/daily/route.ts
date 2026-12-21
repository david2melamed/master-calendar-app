import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { addDaily, listDaily } from "@/lib/today/service";

/** GET /api/daily — the every-day list. */
export async function GET() {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await listDaily(), { headers: { "Cache-Control": "private, no-store" } });
}

/** POST /api/daily { text } — add an every-day task (appears on today's page right away). */
export async function POST(req: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = z.object({ text: z.string().trim().min(1).max(300) }).safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return NextResponse.json(await addDaily(b.data.text));
}
