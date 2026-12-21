"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { AddBox, api, Card, EditInput, Empty } from "@/components/todo/TodoApp";
import { CheckIcon, TrashIcon } from "@/components/ui/icons";
import { Skeleton } from "@/components/ui/Skeleton";
import { dateKeyET, etWallTime, fmtET, nextDateKey } from "@/lib/time";

type Task = { id: string; title: string; fixed: boolean; doneAt: string | null; carriedFrom: string | null };
type Ev = { id: string; title: string; start: string; end: string; allDay: boolean; color: string; location: string | null; source: string };
type Urgent = { id: string; title: string; dueAt: string; rolledDays: number };
type Data = { date: string; today: string; tasks: Task[]; events: Ev[]; urgent: Urgent[] };

const prevDateKey = (k: string) => dateKeyET(new Date(+etWallTime(k, 12) - 86400_000));
const nice = (k: string, pattern: string) => fmtET(etWallTime(k, 12), pattern);

/** The home screen: today's tasks (Daily + extras), today's schedule, and Urgent to-dos due. */
export function TodayApp() {
  const qc = useQueryClient();
  const [date, setDate] = useState<string | null>(null); // null = today
  const key = ["today", date ?? "today"];
  const q = useQuery<Data>({
    queryKey: key,
    queryFn: () => api(`/api/today${date ? `?date=${date}` : ""}`, "GET"),
    refetchOnWindowFocus: true,
  });
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>, optimistic?: (d: Data) => Data) => {
    setError(null);
    if (optimistic) qc.setQueryData<Data>(key, (d) => (d ? optimistic(d) : d));
    await fn().catch(() => setError("Couldn't save that — please try again."));
    await qc.invalidateQueries({ queryKey: ["today"] });
  };
  const patchTask = (id: string, patch: { title?: string; done?: boolean }) =>
    run(
      () => api(`/api/today/${id}`, "PATCH", patch),
      (d) => ({
        ...d,
        tasks: d.tasks.map((t) =>
          t.id === id ? { ...t, ...(patch.title ? { title: patch.title } : {}), ...(patch.done !== undefined ? { doneAt: patch.done ? new Date().toISOString() : null } : {}) } : t,
        ),
      }),
    );

  const d = q.data;
  const shown = d?.date ?? date;
  const isToday = !!d && d.date === d.today;
  const isPast = !!d && d.date < d.today;
  const done = d?.tasks.filter((t) => t.doneAt).length ?? 0;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-2xl px-4 pb-28 pt-[max(1.5rem,env(safe-area-inset-top))] sm:px-6 md:pb-16">
        <header className="mb-5 flex items-end justify-between gap-3">
          <div>
            <p className="text-[13px] font-semibold uppercase tracking-wider text-faint">{isToday ? "Today" : shown ? nice(shown, "yyyy") : ""}</p>
            <h1 className="text-2xl font-semibold tracking-tight">{shown ? nice(shown, "EEEE, MMMM d") : "Today"}</h1>
          </div>
          <div className="flex items-center gap-1">
            <NavBtn label="Previous day" onClick={() => d && setDate(prevDateKey(d.date))}>‹</NavBtn>
            {!isToday && d && (
              <button type="button" onClick={() => setDate(null)} className="rounded-lg border border-border px-2.5 py-1 text-sm font-medium hover:bg-surface-2">
                Today
              </button>
            )}
            <NavBtn label="Next day" onClick={() => d && setDate(nextDateKey(d.date))}>›</NavBtn>
          </div>
        </header>

        {error && <p role="alert" className="mb-4 rounded-xl bg-danger-soft px-4 py-2.5 text-sm text-danger">{error}</p>}

        {!d ? (
          [0, 1].map((i) => <Skeleton key={i} className="mb-4 h-40 w-full rounded-2xl" />)
        ) : (
          <>
            <Card
              title={isToday ? "Today's tasks" : "Tasks"}
              hint={d.tasks.length ? `${done} of ${d.tasks.length} done` : undefined}
              accent="#7559d6"
              count={d.tasks.length - done}
            >
              {!isPast && (
                <AddBox
                  placeholder={isToday ? "Add a task just for today…" : `Add a task for ${nice(d.date, "EEE, MMM d")}…`}
                  onAdd={(text) => run(() => api("/api/today", "POST", { date: d.date, text }))}
                />
              )}
              {d.tasks.length ? (
                d.tasks.map((t) => (
                  <TaskRow
                    key={t.id}
                    task={t}
                    onPatch={(p) => patchTask(t.id, p)}
                    onRemove={() => run(() => api(`/api/today/${t.id}`, "DELETE"), (x) => ({ ...x, tasks: x.tasks.filter((y) => y.id !== t.id) }))}
                  />
                ))
              ) : (
                <Empty>{isPast ? "Nothing was planned." : "Nothing yet. Add your every-day tasks in To-Do → Daily."}</Empty>
              )}
            </Card>
            <p className="-mt-2 mb-5 px-1 text-xs text-muted">
              ↻ = every day (edit in <Link href="/todo" className="text-accent hover:underline">To-Do → Daily</Link>). Changes here only affect this day.
            </p>

            <Card title="Schedule" accent="#3b6fe0" count={d.events.length}>
              {d.events.length ? d.events.map((e) => <EventRow key={e.id} e={e} />) : <Empty>No events.</Empty>}
            </Card>

            {d.urgent.length > 0 && (
              <Card title="Urgent to-dos" hint="Due by the end of this day" accent="#d0475f" count={d.urgent.length}>
                {d.urgent.map((u) => (
                  <div key={u.id} className="flex items-center gap-3 px-4 py-2.5">
                    <Check done={false} label={u.title} onClick={() => run(() => api(`/api/todos/${u.id}`, "PATCH", { done: true }), (x) => ({ ...x, urgent: x.urgent.filter((y) => y.id !== u.id) }))} />
                    <span className="min-w-0 flex-1 truncate text-[15px]">{u.title}</span>
                    {u.rolledDays > 0 && <span className="shrink-0 text-xs font-medium text-danger">overdue {u.rolledDays}d</span>}
                  </div>
                ))}
              </Card>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function NavBtn({ label, onClick, children }: { label: string; onClick: () => void; children: string }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="flex size-8 items-center justify-center rounded-lg border border-border text-lg leading-none hover:bg-surface-2">
      {children}
    </button>
  );
}

function Check({ done, label, onClick }: { done: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={done ? `Mark “${label}” not done` : `Mark “${label}” done`}
      onClick={onClick}
      className={`flex size-5 shrink-0 items-center justify-center rounded-md border-[1.5px] transition-colors ${done ? "border-accent bg-accent text-white" : "border-border hover:border-accent"}`}
    >
      {done && <CheckIcon size={12} className="[stroke-width:3]" />}
    </button>
  );
}

function TaskRow({ task: t, onPatch, onRemove }: { task: Task; onPatch: (p: { title?: string; done?: boolean }) => void; onRemove: () => void }) {
  const [editing, setEditing] = useState(false);
  const done = !!t.doneAt;
  return (
    <div className="group flex items-center gap-3 px-4 py-2.5">
      <Check done={done} label={t.title} onClick={() => onPatch({ done: !done })} />
      <div className="min-w-0 flex-1">
        {editing ? (
          <EditInput value={t.title} onDone={(v) => { setEditing(false); if (v && v !== t.title) onPatch({ title: v }); }} />
        ) : (
          <button type="button" onClick={() => setEditing(true)} className={`block w-full truncate text-left text-[15px] ${done ? "text-faint line-through" : ""}`}>
            {t.fixed && <span aria-label="every day" className="mr-1.5 text-faint">↻</span>}
            {t.title}
          </button>
        )}
        {t.carriedFrom && !done && <p className="mt-0.5 text-xs text-muted">from {nice(t.carriedFrom, "EEE, MMM d")}</p>}
      </div>
      <button
        type="button"
        aria-label={t.fixed ? `Remove “${t.title}” for this day only` : `Delete “${t.title}”`}
        title={t.fixed ? "Remove for this day only" : "Delete"}
        onClick={onRemove}
        className="shrink-0 rounded-md p-1 text-faint opacity-60 hover:bg-surface-2 hover:text-danger group-hover:opacity-100"
      >
        <TrashIcon size={15} />
      </button>
    </div>
  );
}

function EventRow({ e }: { e: Ev }) {
  const time = e.allDay ? "All day" : `${fmtET(new Date(e.start), "h:mm")}–${fmtET(new Date(e.end), "h:mm a")}`;
  return (
    <Link href="/calendar" className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface">
      <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: e.color }} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px]">{e.title}</p>
        <p className="truncate text-xs text-muted">
          {time}
          {e.location && ` · ${e.location}`}
        </p>
      </div>
    </Link>
  );
}
