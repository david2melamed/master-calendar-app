import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { isValidZone, zoneLabel } from "@/lib/time";
import { getZoneSetting, saveZoneSetting } from "@/lib/zone";

/** GET /api/timezone — the app time zone and whether it follows your device. */
export async function GET() {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const s = await getZoneSetting();
  return NextResponse.json({ ...s, label: zoneLabel(s.zone) }, { headers: { "Cache-Control": "private, no-store" } });
}

const Body = z.object({ zone: z.string().max(64).refine(isValidZone).optional(), auto: z.boolean().optional() });

/** POST /api/timezone { zone?, auto? } — switch zone (the device does this itself when auto is on). */
export async function POST(req: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const s = await saveZoneSetting(b.data);
  return NextResponse.json({ ...s, label: zoneLabel(s.zone) });
}
