import { NextResponse } from "next/server";
import { z } from "zod";
import { describeDraft } from "@/lib/chat/draft";
import { parseChat } from "@/lib/chat/parse";
import { Draft, Turn } from "@/lib/chat/schema";
import { log } from "@/lib/log";
import { widgetAuthorized } from "@/lib/widget/token";
import { loadAppZone } from "@/lib/zone";

const Body = z.object({
  message: z.string().trim().min(1).max(500),
  history: z.array(Turn).max(20).default([]),
  draft: Draft.nullable().default(null),
});

/** POST /api/widget/chat — the widget's "+ Event" box. Preview only; writes nothing. */
export async function POST(req: Request) {
  if (!widgetAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  await loadAppZone();
  try {
    const r = await parseChat(b.data.message, b.data.history, b.data.draft);
    return NextResponse.json(r.kind === "event" ? { ...r, when: describeDraft(r.draft) } : r);
  } catch (e) {
    log.error("widget chat failed", { error: String((e as Error)?.message ?? e) });
    return NextResponse.json({ kind: "error", message: "The AI isn't reachable right now. Try again in a moment." }, { status: 502 });
  }
}
