import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { addChatEvent } from "@/lib/chat/service";
import { Draft } from "@/lib/chat/schema";
import { log } from "@/lib/log";

const Body = z.object({ id: z.string().uuid(), draft: Draft });

/** POST /api/chat/add { id, draft } — saves to the "Chat-added" Google calendar. Same id = same event. */
export async function POST(req: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  try {
    return NextResponse.json(await addChatEvent(b.data.id, b.data.draft));
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    log.error("chat add failed", { error: msg });
    return NextResponse.json({ error: /Reconnect|isn't connected/.test(msg) ? msg : "Couldn't add it to Google Calendar." }, { status: 502 });
  }
}
