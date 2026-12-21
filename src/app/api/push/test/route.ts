import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { sendToAll } from "@/lib/notify/push";

/** POST /api/push/test — send a test notification to every enabled device. */
export async function POST() {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const r = await sendToAll({ title: "Test notification", body: "Notifications are working 🎉", url: "/settings", tag: "test" }, { ttlSeconds: 300 });
    return NextResponse.json({ ok: true, ...r });
  } catch {
    return NextResponse.json({ error: "send failed" }, { status: 502 });
  }
}
