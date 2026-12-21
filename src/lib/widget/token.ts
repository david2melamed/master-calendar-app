import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

/**
 * The phone widget can't sign in, so it uses a long secret key in its link.
 * The key is derived from SESSION_SECRET (nothing new to set up in Vercel).
 * To revoke an old widget, bump VERSION and paste the new script.
 */
const VERSION = "widget-v1";

export function widgetToken(): string {
  return createHmac("sha256", env().SESSION_SECRET).update(VERSION).digest("base64url").slice(0, 32);
}

export function isWidgetToken(t: string | null): boolean {
  if (!t) return false;
  const a = Buffer.from(t);
  const b = Buffer.from(widgetToken());
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The widget sends its key as "Authorization: Bearer …" (or ?token= for the read-only GET). */
export function widgetAuthorized(req: Request): boolean {
  const h = req.headers.get("authorization");
  const bearer = h?.startsWith("Bearer ") ? h.slice(7).trim() : null;
  return isWidgetToken(bearer ?? new URL(req.url).searchParams.get("token"));
}
