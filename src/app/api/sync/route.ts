import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { uatxOnOpen } from "@/lib/uatx/sync";
import { lastCalendarSync, syncAllCalendars } from "@/lib/google/calendar-sync";

/**
 * POST /api/sync — called when the app is opened or brought to the front.
 * Skips if we synced in the last minute (the 10-minute background job covers the rest).
 */
export async function POST(req: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (process.env.DEMO_MODE === "1") return NextResponse.json({ skipped: "demo" });

  const force = new URL(req.url).searchParams.get("force") === "1";
  const last = await lastCalendarSync();
  if (!force && last && Date.now() - +last < 60_000) {
    return NextResponse.json({ skipped: "recent", lastSync: last.toISOString() });
  }
  // UATX feeds run alongside; their problems show on the Status page, never block the calendar.
  const [summary, uatx] = await Promise.all([
    syncAllCalendars(),
    uatxOnOpen().catch(() => "error"),
  ]);
  const now = await lastCalendarSync();
  return NextResponse.json({ ...summary, uatx, lastSync: now?.toISOString() ?? null });
}
