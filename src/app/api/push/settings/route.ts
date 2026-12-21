import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { LEAD_CHOICES, MORNING_CHOICES, saveNotifySettings } from "@/lib/notify/push";

const Body = z.object({
  leadMinutes: z.number().refine((n) => (LEAD_CHOICES as readonly number[]).includes(n)).optional(),
  morningHour: z.number().nullable().refine((n) => (MORNING_CHOICES as readonly (number | null)[]).includes(n)).optional(),
});

/** POST /api/push/settings { leadMinutes?, morningHour? } — reminder lead time and morning summary time. */
export async function POST(req: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  await saveNotifySettings(parsed.data);
  return NextResponse.json({ ok: true });
}
