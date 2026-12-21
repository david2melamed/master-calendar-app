import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { removeSubscription, saveSubscription } from "@/lib/notify/push";

const Sub = z.object({
  endpoint: z.string().url().startsWith("https://").max(1000),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});

/** POST /api/push — save this device so it can get notifications. */
export async function POST(req: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Sub.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: `bad subscription: ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}` }, { status: 400 });
  await saveSubscription(parsed.data, req.headers.get("user-agent"));
  return NextResponse.json({ ok: true });
}

/** DELETE /api/push { endpoint } — stop notifications on this device. */
export async function DELETE(req: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = z.object({ endpoint: z.string().max(1000) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  await removeSubscription(parsed.data.endpoint);
  return NextResponse.json({ ok: true });
}
