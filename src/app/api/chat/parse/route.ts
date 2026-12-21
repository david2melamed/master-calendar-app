import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { parseChat } from "@/lib/chat/parse";
import { Draft, Turn } from "@/lib/chat/schema";
import { log } from "@/lib/log";

const Body = z.object({
  message: z.string().trim().min(1).max(500),
  history: z.array(Turn).max(20).default([]),
  draft: Draft.nullable().default(null),
});

/** POST /api/chat/parse — preview only; writes nothing to the calendar. */
export async function POST(req: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  try {
    return NextResponse.json(await parseChat(b.data.message, b.data.history, b.data.draft));
  } catch (e) {
    log.error("chat parse failed", { error: String((e as Error)?.message ?? e) }); // never the message text
    return NextResponse.json({ kind: "error", message: "The AI isn't reachable right now. Try again in a moment." }, { status: 502 });
  }
}
