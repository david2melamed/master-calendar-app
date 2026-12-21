import "server-only";
import { and, asc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { dailyTasks, dayTasks } from "@/lib/db/schema";
import { dateKeyET } from "@/lib/time";

/**
 * The Today page's tasks.
 *  - Daily items (To-Do tab → Daily) are copied onto each day fresh. Unfinished
 *    copies are NOT carried over: tomorrow simply gets its own fresh copy.
 *  - Extras you add on a day ARE carried over to today until done or removed.
 *  - Edits on a day only change that day. Edits to a Daily item change it from
 *    today on (past days keep what happened).
 */
export type DayTask = typeof dayTasks.$inferSelect;
export type DailyTask = typeof dailyTasks.$inferSelect;

// ---------- the Daily list (template) ----------

export async function listDaily() {
  const db = await getDb();
  return db.select().from(dailyTasks).orderBy(asc(dailyTasks.position), asc(dailyTasks.createdAt));
}

export async function addDaily(title: string, now = new Date()) {
  const db = await getDb();
  const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${dailyTasks.position}), 0)` }).from(dailyTasks);
  const [row] = await db.insert(dailyTasks).values({ title: title.slice(0, 300), position: Number(max) + 1 }).returning();
  await materialize(dateKeyET(now)); // shows up on today's page right away
  return row;
}

export async function renameDaily(id: string, title: string, now = new Date()) {
  const db = await getDb();
  const [old] = await db.select().from(dailyTasks).where(eq(dailyTasks.id, id));
  if (!old) return null;
  const t = title.slice(0, 300);
  await db.update(dailyTasks).set({ title: t }).where(eq(dailyTasks.id, id));
  // Today and later copies follow the rename, unless you renamed that day's copy yourself.
  await db
    .update(dayTasks)
    .set({ title: t, updatedAt: new Date() })
    .where(and(eq(dayTasks.templateId, id), gte(dayTasks.dateKey, dateKeyET(now)), eq(dayTasks.title, old.title)));
  return { ...old, title: t };
}

export async function deleteDaily(id: string, now = new Date()) {
  const db = await getDb();
  // Gone from today on (unless already checked off today); past days keep their record.
  await db
    .delete(dayTasks)
    .where(and(eq(dayTasks.templateId, id), gte(dayTasks.dateKey, dateKeyET(now)), isNull(dayTasks.doneAt)));
  await db.delete(dailyTasks).where(eq(dailyTasks.id, id));
}

// ---------- one day ----------

/** Give a day its copies of the Daily items (only missing ones; idempotent). */
export async function materialize(dateKey: string) {
  const db = await getDb();
  const templates = await listDaily();
  if (!templates.length) return;
  await db
    .insert(dayTasks)
    .values(templates.map((t) => ({ dateKey, templateId: t.id, title: t.title, fixed: true, position: t.position })))
    .onConflictDoNothing({ target: [dayTasks.dateKey, dayTasks.templateId] });
}

/** Move unfinished extras from earlier days onto `today` (idempotent). */
export async function carryOver(today: string) {
  const db = await getDb();
  const moved = await db
    .update(dayTasks)
    .set({ carriedFrom: sql`coalesce(${dayTasks.carriedFrom}, ${dayTasks.dateKey})`, dateKey: today, updatedAt: new Date() })
    .where(and(eq(dayTasks.fixed, false), isNull(dayTasks.doneAt), isNull(dayTasks.skippedAt), lt(dayTasks.dateKey, today)))
    .returning({ id: dayTasks.id });
  return { carried: moved.length };
}

/** A day's task list. Today and future days get their Daily copies; past days are shown as they were. */
export async function getDay(dateKey: string, now = new Date()) {
  const today = dateKeyET(now);
  if (dateKey >= today) {
    await carryOver(today);
    await materialize(dateKey);
  }
  const db = await getDb();
  return db
    .select()
    .from(dayTasks)
    .where(and(eq(dayTasks.dateKey, dateKey), isNull(dayTasks.skippedAt)))
    .orderBy(sql`${dayTasks.fixed} desc`, asc(dayTasks.position), asc(dayTasks.createdAt));
}

export async function addDayTask(dateKey: string, title: string) {
  const db = await getDb();
  const [{ max }] = await db
    .select({ max: sql<number>`coalesce(max(${dayTasks.position}), 0)` })
    .from(dayTasks)
    .where(eq(dayTasks.dateKey, dateKey));
  const [row] = await db.insert(dayTasks).values({ dateKey, title: title.slice(0, 300), position: Number(max) + 1 }).returning();
  return row;
}

export async function updateDayTask(id: string, patch: { title?: string; done?: boolean }) {
  const db = await getDb();
  const set: Partial<typeof dayTasks.$inferInsert> = { updatedAt: new Date() };
  if (patch.title !== undefined) set.title = patch.title.slice(0, 300);
  if (patch.done !== undefined) set.doneAt = patch.done ? new Date() : null;
  const [row] = await db.update(dayTasks).set(set).where(eq(dayTasks.id, id)).returning();
  return row ?? null;
}

/** Extras are deleted; a Daily copy is only removed for that day (so it isn't re-added). */
export async function removeDayTask(id: string) {
  const db = await getDb();
  const [row] = await db.select().from(dayTasks).where(eq(dayTasks.id, id));
  if (!row) return;
  if (row.fixed) await db.update(dayTasks).set({ skippedAt: new Date(), updatedAt: new Date() }).where(eq(dayTasks.id, id));
  else await db.delete(dayTasks).where(eq(dayTasks.id, id));
}

/** Unfinished tasks for a day (for the morning notification and the widget). */
export async function openTasks(dateKey: string, now = new Date()) {
  return (await getDay(dateKey, now)).filter((t) => !t.doneAt);
}

