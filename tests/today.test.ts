import { beforeAll, describe, expect, it } from "vitest";
import { createPgliteDb, type DB } from "@/lib/db/client";
import { etWallTime } from "@/lib/time";
import { addDaily, addDayTask, carryOver, deleteDaily, getDay, removeDayTask, renameDaily, updateDayTask } from "@/lib/today/service";

beforeAll(async () => {
  (globalThis as unknown as { __mcDb?: Promise<DB> }).__mcDb = createPgliteDb();
}, 30_000);

const at = (k: string) => etWallTime(k, 9); // 9 AM ET on that day
const titles = async (k: string) => (await getDay(k, at(k))).map((t) => `${t.title}${t.doneAt ? "✓" : ""}`);

describe("Today page tasks", () => {
  it("Daily items show up fresh every day; unfinished ones don't carry over", async () => {
    await addDaily("Gym", at("2026-12-15"));
    await addDaily("Read", at("2026-12-15"));
    const day1 = await getDay("2026-12-15", at("2026-12-15"));
    expect(day1.map((t) => t.title)).toEqual(["Gym", "Read"]);
    await updateDayTask(day1[0].id, { done: true });
    expect(await titles("2026-12-16")).toEqual(["Gym", "Read"]); // fresh, not duplicated "Read"
    expect(await titles("2026-12-15")).toEqual(["Gym✓", "Read"]); // past day kept as it was
  });

  it("extras for a day carry over until done", async () => {
    await addDayTask("2026-12-16", "Call bank");
    await addDayTask("2026-12-16", "Buy milk");
    const d16 = await getDay("2026-12-16", at("2026-12-16"));
    await updateDayTask(d16.find((t) => t.title === "Buy milk")!.id, { done: true });
    const d17 = await getDay("2026-12-17", at("2026-12-17"));
    expect(d17.map((t) => t.title)).toEqual(["Gym", "Read", "Call bank"]);
    expect(d17.find((t) => t.title === "Call bank")!.carriedFrom).toBe("2026-12-16");
    expect(await carryOver("2026-12-17")).toEqual({ carried: 0 }); // idempotent
  });

  it("removing a Daily item for one day doesn't bring it back that day, and it returns the next day", async () => {
    const d17 = await getDay("2026-12-17", at("2026-12-17"));
    await removeDayTask(d17.find((t) => t.title === "Gym")!.id);
    expect(await titles("2026-12-17")).toEqual(["Read", "Call bank"]);
    expect((await titles("2026-12-18")).slice(0, 2)).toEqual(["Gym", "Read"]);
  });

  it("renaming a Daily item changes today on, but not a day you renamed yourself or the past", async () => {
    const d18 = await getDay("2026-12-18", at("2026-12-18"));
    await updateDayTask(d18.find((t) => t.title === "Read")!.id, { title: "Read ch. 4" });
    const [, read] = (await (await import("@/lib/today/service")).listDaily());
    await renameDaily(read.id, "Read 20 min", at("2026-12-17"));
    expect(await titles("2026-12-17")).toContain("Read 20 min");
    expect(await titles("2026-12-18")).toContain("Read ch. 4");
    expect(await titles("2026-12-15")).toContain("Read");
  });

  it("deleting a Daily item removes it from today on; past copies never start carrying over", async () => {
    const [gym] = await (await import("@/lib/today/service")).listDaily();
    await deleteDaily(gym.id, at("2026-12-19"));
    expect(await titles("2026-12-19")).not.toContain("Gym");
    expect(await titles("2026-12-15")).toContain("Gym✓");
    expect((await getDay("2026-12-20", at("2026-12-20"))).filter((t) => t.carriedFrom && t.fixed)).toHaveLength(0);
  });
});
