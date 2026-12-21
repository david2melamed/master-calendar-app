import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/jobs/cron-auth";
import { sendMorningSummary } from "@/lib/notify/morning";
import { sendDueReminders } from "@/lib/notify/reminders";
import { recordError } from "@/lib/status";
import { loadAppZone } from "@/lib/zone";

/**
 * Light, fast job just for phone notifications (event reminders + the morning summary). cron-job.org calls it every
 * 5 minutes (the main /api/cron/tick runs less often and also sends them,
 * as a backup). Safe to call as often as you like: each reminder sends once.
 */
async function handle(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await loadAppZone(); // day boundaries, morning time, etc. follow your current time zone
  const out: Record<string, unknown> = {};
  try {
    out.reminders = await sendDueReminders();
  } catch (e) {
    out.reminders = "error";
    await recordError("notifications", e instanceof Error ? e.message : String(e));
  }
  try {
    out.morning = await sendMorningSummary();
  } catch (e) {
    out.morning = "error";
    await recordError("notifications:morning", e instanceof Error ? e.message : String(e));
  }
  return NextResponse.json({ ok: true, ...out });
}

export const GET = handle;
export const POST = handle;
