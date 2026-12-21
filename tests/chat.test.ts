import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createPgliteDb, getDb, type DB } from "@/lib/db/client";
import { accounts, events } from "@/lib/db/schema";
import { describeDraft, draftForPrompt, draftFromEvent } from "@/lib/chat/draft";
import type { ChatEvent } from "@/lib/chat/schema";
import { addChatEvent } from "@/lib/chat/service";
import { eventsInRange } from "@/lib/events/query";
import { deleteAppOwnedEvent, hiddenEvents, setEventHidden } from "@/lib/pipeline/manage";

const google = vi.hoisted(() => ({ calls: [] as string[], upserts: [] as { mcId: string }[], deletes: 0 }));
vi.mock("@/lib/google/app-calendar", () => ({
  ensureAppCalendar: async (name: string) => {
    google.calls.push(name);
    return { account: { id: "00000000-0000-0000-0000-000000000001" }, calendarId: name };
  },
  upsertAppEvent: async (_c: unknown, ev: { mcId: string }) => {
    google.upserts.push(ev);
    return { id: `g-${ev.mcId}`, htmlLink: null };
  },
  deleteAppEvent: async () => {
    google.deletes++;
  },
  appCalendarIds: async () => [],
}));

const ev = (o: Partial<ChatEvent>): ChatEvent => ({
  title: "Dentist",
  date: "2026-11-24",
  start_time: null,
  end_time: null,
  end_date: null,
  location: null,
  notes: null,
  invite: [],
  ...o,
});

describe("chat draft times (Eastern)", () => {
  it("time, no end → 1 hour", () => {
    const d = draftFromEvent(ev({ start_time: "15:00" }))!;
    expect(describeDraft(d)).toBe("Tue, Nov 24 · 3:00 PM – 4:00 PM");
    expect(d.start).toBe("2026-11-24T20:00:00.000Z"); // 3 PM EST = 20:00 UTC
  });
  it("start + end, and an end written before the start is fixed", () => {
    expect(describeDraft(draftFromEvent(ev({ date: "2026-11-21", start_time: "19:00", end_time: "21:00" }))!)).toBe(
      "Sat, Nov 21 · 7:00 PM – 9:00 PM",
    );
    expect(describeDraft(draftFromEvent(ev({ start_time: "19:00", end_time: "09:00" }))!)).toBe("Tue, Nov 24 · 7:00 PM – 8:00 PM");
  });
  it("no time → all day; multi-day range", () => {
    expect(describeDraft(draftFromEvent(ev({ date: "2026-12-05" }))!)).toBe("Sat, Dec 5 · All day");
    expect(describeDraft(draftFromEvent(ev({ date: "2026-12-21", end_date: "2026-12-23" }))!)).toBe(
      "Mon, Dec 21 – Wed, Dec 23 · All day",
    );
  });
  it("daylight saving: a June time is EDT", () => {
    expect(draftFromEvent(ev({ date: "2027-06-10", start_time: "09:30" }))!.start).toBe("2027-06-10T13:30:00.000Z");
  });
  it("bad dates → null (never guess)", () => {
    expect(draftFromEvent(ev({ date: "2026-02-30" }))).toBeNull();
    expect(draftFromEvent(ev({ date: "next tuesday" }))).toBeNull();
  });
  it("draft round-trips into the prompt as Eastern wall-clock", () => {
    const d = draftFromEvent(ev({ start_time: "15:00", location: "Main St" }))!;
    expect(JSON.parse(draftForPrompt(d))).toMatchObject({ date: "2026-11-24", start_time: "15:00", end_time: "16:00", location: "Main St" });
  });
});

describe("adding, deleting and hiding", () => {
  beforeAll(async () => {
    Object.assign(process.env, {
      GOOGLE_CLIENT_ID: "test-client-id-123",
      GOOGLE_CLIENT_SECRET: "test-client-secret",
      SESSION_SECRET: "x".repeat(40),
      TOKEN_ENCRYPTION_KEYS: "1:" + Buffer.alloc(32).toString("base64"),
      CONTACTS: "Alex|mom|mother=alex@example.com,Jordan|dad|father=jordan@example.com",
    });
    (globalThis as unknown as { __mcDb?: Promise<DB> }).__mcDb = createPgliteDb();
    await (await getDb()).insert(accounts).values({ id: "00000000-0000-0000-0000-000000000001", email: "me@gmail.com", role: "personal" });
  }, 30_000);

  const draft = draftFromEvent(ev({ start_time: "15:00" }))!;
  const id = "11111111-1111-4111-8111-111111111111";
  const from = new Date("2026-11-23T00:00:00Z");
  const to = new Date("2026-11-26T00:00:00Z");

  it("Add goes to 'Chat-added'; tapping Add twice makes one event", async () => {
    const a = await addChatEvent(id, draft);
    const b = await addChatEvent(id, draft);
    expect(a.id).toBe(b.id);
    expect(a.dateKey).toBe("2026-11-24");
    expect(google.calls.every((c) => c === "Chat-added")).toBe(true);
    expect(new Set(google.upserts.map((u) => u.mcId))).toEqual(new Set([`chat-${id}`]));
    const shown = (await eventsInRange(from, to)).events.filter((e) => e.source === "chat");
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ appOwned: true, sourceKey: "chat" });
  });

  it("invites only known people, by name; emails are added on the server", async () => {
    const d = draftFromEvent(ev({ start_time: "19:00", invite: ["alex", "Jordan", "Uncle Bob", "Alex"] }), ["Alex", "Jordan"])!;
    expect(d.guests).toEqual(["Alex", "Jordan"]);
    expect(JSON.parse(draftForPrompt(d)).invite).toEqual(["Alex", "Jordan"]);
    await addChatEvent("33333333-3333-4333-8333-333333333333", d);
    const last = google.upserts.at(-1) as unknown as { attendees: { email: string }[] };
    expect(last.attendees.map((a) => a.email)).toEqual(["alex@example.com", "jordan@example.com"]);
    const { contactsForPrompt } = await import("@/lib/chat/contacts");
    expect(contactsForPrompt()).toContain("Alex (also called mom, mother)");
    expect(contactsForPrompt()).not.toContain("@");
  });

  it("Chat events are really deleted (Google too) and can't be 'hidden'", async () => {
    const { id: rowId } = await addChatEvent("22222222-2222-4222-8222-222222222222", draft);
    expect(await setEventHidden(rowId, true)).toBe("not_allowed");
    expect(await deleteAppOwnedEvent(rowId)).toBe("deleted");
    expect(google.deletes).toBe(1);
  });

  it("Google events are hidden in the app only, stay hidden after a re-sync, and come back", async () => {
    const db = await getDb();
    const [g] = await db
      .insert(events)
      .values({ source: "google", externalKey: "cal1:abc", title: "Family dinner", startAt: new Date("2026-11-24T23:00:00Z"), endAt: new Date("2026-11-25T00:00:00Z") })
      .returning();
    expect(await deleteAppOwnedEvent(g.id)).toBe("not_allowed"); // never deleted from your Google calendar
    expect(await setEventHidden(g.id, true)).toBe("ok");
    expect(google.deletes).toBe(1); // Google untouched
    expect((await eventsInRange(from, to)).events.some((e) => e.id === g.id)).toBe(false);
    expect((await hiddenEvents()).map((h) => h.title)).toContain("Family dinner");

    // A re-sync rewrites the row's fields but keeps it hidden.
    await db.update(events).set({ title: "Family dinner!" }).where(eq(events.id, g.id));
    expect((await eventsInRange(from, to)).events.some((e) => e.id === g.id)).toBe(false);

    expect(await setEventHidden(g.id, false)).toBe("ok");
    expect((await eventsInRange(from, to)).events.some((e) => e.id === g.id)).toBe(true);
  });
});
