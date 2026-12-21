import "server-only";
import { eq } from "drizzle-orm";
import * as webpush from "web-push";
import { getDb } from "@/lib/db/client";
import { pushSubscriptions, syncState } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { log } from "@/lib/log";

/**
 * Web Push: how the server sends a notification to your phone.
 * Your phone gives us a private "address" (a subscription) once; after that
 * we can send it short messages even when the app is closed.
 */

export type PushMessage = { title: string; body: string; url?: string; tag?: string };
export type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };

export const LEAD_CHOICES = [10, 15, 30, 60] as const;
export const DEFAULT_LEAD = 30;
const SETTINGS_KEY = "notifications";

export function pushConfigured(): boolean {
  return !!(env().VAPID_PUBLIC_KEY && env().VAPID_PRIVATE_KEY);
}

/** A problem with the keys' format, in plain words (never shows the keys). Null = looks fine. */
export function vapidKeyProblem(): string | null {
  const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv } = env();
  if (pub && !/^[A-Za-z0-9_-]{86,88}$/.test(pub)) return `VAPID_PUBLIC_KEY looks wrong (${pub.length} characters; should be 87 letters/numbers).`;
  if (priv && !/^[A-Za-z0-9_-]{42,44}$/.test(priv)) return `VAPID_PRIVATE_KEY looks wrong (${priv.length} characters; should be 43 letters/numbers).`;
  return null;
}

export async function saveSubscription(sub: Subscription, userAgent?: string | null) {
  const db = await getDb();
  const ua = userAgent?.slice(0, 300) ?? null;
  await db
    .insert(pushSubscriptions)
    .values({ endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: ua })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: ua },
    });
}

export async function removeSubscription(endpoint: string) {
  const db = await getDb();
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
}

export async function subscriptionCount(): Promise<number> {
  const db = await getDb();
  return (await db.select({ id: pushSubscriptions.id }).from(pushSubscriptions)).length;
}

/** Morning summary hour (ET, 24h), or null = off. */
export const MORNING_CHOICES = [null, 6, 7, 8, 9, 10] as const;
export const DEFAULT_MORNING = 7;
export type NotifySettings = { leadMinutes: number; morningHour: number | null };

export async function getNotifySettings(): Promise<NotifySettings> {
  const db = await getDb();
  const [row] = await db.select().from(syncState).where(eq(syncState.key, SETTINGS_KEY));
  const v = row?.value ?? {};
  const lead = Number(v.leadMinutes);
  const morning = v.morningHour === null ? null : Number(v.morningHour ?? DEFAULT_MORNING);
  return {
    leadMinutes: (LEAD_CHOICES as readonly number[]).includes(lead) ? lead : DEFAULT_LEAD,
    morningHour: morning === null || !(MORNING_CHOICES as readonly (number | null)[]).includes(morning) ? null : morning,
  };
}

export async function getLeadMinutes(): Promise<number> {
  return (await getNotifySettings()).leadMinutes;
}

export async function saveNotifySettings(patch: Partial<NotifySettings>) {
  const value = { ...(await getNotifySettings()), ...patch };
  const db = await getDb();
  await db
    .insert(syncState)
    .values({ key: SETTINGS_KEY, value })
    .onConflictDoUpdate({ target: syncState.key, set: { value, updatedAt: new Date() } });
}

export async function setLeadMinutes(leadMinutes: number) {
  await saveNotifySettings({ leadMinutes });
}

/**
 * Sends one message to every subscribed device.
 * Devices the push service says are gone (404/410) are removed.
 * Throws only if there were devices and none of them got it (so the caller retries).
 */
export async function sendToAll(msg: PushMessage, { ttlSeconds = 30 * 60 } = {}) {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, PRIMARY_EMAIL } = env();
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return { sent: 0, devices: 0 };
  webpush.setVapidDetails(`mailto:${PRIMARY_EMAIL}`, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

  const db = await getDb();
  const subs = await db.select().from(pushSubscriptions);
  let sent = 0;
  let lastError: string | undefined;
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(msg),
        { TTL: ttlSeconds, urgency: "high" },
      );
      sent++;
      await db.update(pushSubscriptions).set({ lastSuccessAt: new Date() }).where(eq(pushSubscriptions.id, s.id));
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
        log.info("push device gone, removed", { status });
      } else {
        lastError = `push failed (${status ?? "network"})`;
        log.warn("push send failed", { status });
      }
    }
  }
  if (sent === 0 && lastError) throw new Error(lastError);
  return { sent, devices: subs.length };
}
