import { NextResponse } from "next/server";
import { z } from "zod";
import { addChatEvent } from "@/lib/chat/service";
import { Draft } from "@/lib/chat/schema";
import { log } from "@/lib/log";
import { widgetAuthorized } from "@/lib/widget/token";
import { loadAppZone } from "@/lib/zone";

const Body = z.object({ id: z.string().uuid(), draft: Draft });

/** POST /api/widget/event { id, draft } — adds the previewed event (same as Chat's Add button). */
export async function POST(req: Request) {
  if (!widgetAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  await loadAppZone();
  try {
    await addChatEvent(b.data.id, b.data.draft);
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    log.error("widget add event failed", { error: msg });
    return NextResponse.json({ error: /Reconnect|isn't connected/.test(msg) ? msg : "Couldn't add it to Google Calendar." }, { status: 502 });
  }
}
