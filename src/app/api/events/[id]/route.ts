import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { deleteAppOwnedEvent, setEventHidden } from "@/lib/pipeline/manage";

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f-]{36}$/i;

/** DELETE /api/events/:id — only events the app created (AI / Chat). */
export async function DELETE(_req: Request, { params }: Ctx) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const r = await deleteAppOwnedEvent(id);
  if (r === "not_found") return NextResponse.json({ error: "not found" }, { status: 404 });
  if (r === "not_allowed") return NextResponse.json({ error: "only app-created events can be deleted here" }, { status: 403 });
  return NextResponse.json({ ok: true });
}

const Patch = z.object({ hidden: z.boolean() });

/** PATCH /api/events/:id { hidden } — hide/unhide a Google or UATX event in this app only. */
export async function PATCH(req: Request, { params }: Ctx) {
  if (!(await getSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  const b = Patch.safeParse(await req.json().catch(() => null));
  if (!UUID.test(id) || !b.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const r = await setEventHidden(id, b.data.hidden);
  if (r === "not_found") return NextResponse.json({ error: "not found" }, { status: 404 });
  if (r === "not_allowed") return NextResponse.json({ error: "app-created events are deleted, not hidden" }, { status: 403 });
  return NextResponse.json({ ok: true });
}
