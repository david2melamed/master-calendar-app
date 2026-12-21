import { beforeAll, describe, expect, it } from "vitest";
import { createPgliteDb, getDb, type DB } from "@/lib/db/client";
import { events } from "@/lib/db/schema";
import { saveSubscription, setLeadMinutes } from "@/lib/notify/push";
import { reminderMessage, sendDueReminders } from "@/lib/notify/reminders";
import type { PushMessage } from "@/lib/notify/push";

beforeAll(async () => {
  (globalThis as unknown as { __mcDb?: Promise<DB> }).__mcDb = createPgliteDb();
}, 30_000);

const now = new Date("2026-12-14T20:00:00Z"); // 3:00 PM ET
const min = (m: number) => new Date(+now + m * 60_000);

async function addEvent(key: string, startMin: number, extra: Partial<typeof events.$inferInsert> = {}) {
  const db = await getDb();
  await db.insert(events).values({
    source: "chat", externalKey: key, title: key, startAt: min(startMin), endAt: min(startMin + 60), ...extra,
  });
}

describe("phone reminders", () => {
  it("does nothing when no device has turned notifications on", async () => {
    await addEvent("early", 10);
    const sent: PushMessage[] = [];
    const r = await sendDueReminders({ now, send: async (m) => void sent.push(m) });
    expect(r).toEqual({ due: 0, sent: 0 });
  });

  it("sends once per event inside the lead window, skipping all-day / hidden / later", async () => {
    await saveSubscription({ endpoint: "https://push.example/abc", keys: { p256dh: "p".repeat(20), auth: "a".repeat(10) } });
    await addEvent("soon", 25, { location: "Gym" });
    await addEvent("later", 45);
    await addEvent("allday", 20, { allDay: true });
    await addEvent("hidden", 20, { hiddenAt: now });
    await addEvent("past", -5);

    const sent: PushMessage[] = [];
    const send = async (m: PushMessage) => void sent.push(m);
    await sendDueReminders({ now, send });
    await sendDueReminders({ now: min(5), send }); // next tick: no repeats
    expect(sent.map((m) => m.title).sort()).toEqual(["early", "soon"]);
    expect(sent.find((m) => m.title === "soon")!.body).toBe("3:25 PM · in 25 min · Gym");
  });

  it("respects a changed lead time", async () => {
    await setLeadMinutes(60);
    const sent: PushMessage[] = [];
    await sendDueReminders({ now, send: async (m) => void sent.push(m) });
    expect(sent.map((m) => m.title)).toEqual(["later"]);
  });

  it("retries next tick if sending failed", async () => {
    await addEvent("flaky", 50);
    let calls = 0;
    const send = async () => { calls++; if (calls === 1) throw new Error("down"); };
    const a = await sendDueReminders({ now, send });
    const b = await sendDueReminders({ now: min(5), send });
    expect([a.sent, b.sent]).toEqual([0, 1]);
  });

  it("formats the message", () => {
    const m = reminderMessage({ id: "x", title: "Dentist", location: null, startAt: min(30) }, now);
    expect(m).toMatchObject({ title: "Dentist", body: "3:30 PM · in 30 min", tag: "event-x" });
  });
});

describe("morning summary", () => {
  it("sends once, only in the 2 hours after the chosen time, listing open tasks", async () => {
    const { sendMorningSummary } = await import("@/lib/notify/morning");
    const { addDaily } = await import("@/lib/today/service");
    const { saveNotifySettings } = await import("@/lib/notify/push");
    await saveNotifySettings({ morningHour: 7 });
    const at = (h: number) => new Date(`2026-12-15T${String(h + 5).padStart(2, "0")}:00:00Z`); // ET = UTC-5
    await addDaily("Gym", at(6));
    const sent: PushMessage[] = [];
    const send = async (m: PushMessage) => void sent.push(m);
    expect(await sendMorningSummary({ now: at(6), send })).toBe("not now");
    await sendMorningSummary({ now: at(7), send });
    await sendMorningSummary({ now: at(8), send });
    expect(await sendMorningSummary({ now: at(10), send })).toBe("not now");
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toContain("1 task: Gym");
    expect(sent[0].url).toBe("/today");
  });
});
