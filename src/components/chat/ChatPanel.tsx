"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { ChatIcon, ClockIcon, MailIcon, PinIcon, SendIcon } from "@/components/ui/icons";
import { describeDraft } from "@/lib/chat/draft";
import type { Draft } from "@/lib/chat/schema";

/**
 * "Add an event by typing it." Claude reads the message and shows a preview;
 * nothing is saved until you tap Add. The chat lives in this browser tab only.
 */
type Msg =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; draft?: Draft; previewId?: string; added?: boolean };

const HELLO: Msg = {
  role: "assistant",
  text: "Tell me what to add, like “dentist next Tuesday at 3” or “Maya’s party Saturday 7–10 PM at her house”.",
};

export function ChatPanel({ onAdded }: { onAdded: (dateKey: string) => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([HELLO]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  // Braces matter: newer browsers return a Promise from scrollIntoView, and an effect may only return a cleanup function.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs, open]);

  // The newest preview that hasn't been added yet — corrections apply to it.
  const lastDraft = [...msgs].reverse().find((m) => m.role === "assistant" && m.draft) as
    | Extract<Msg, { role: "assistant" }>
    | undefined;
  const pending = lastDraft && !lastDraft.added ? lastDraft : undefined;

  async function send() {
    const message = text.trim();
    if (!message || busy) return;
    setText("");
    const history = msgs.slice(1).map((m) => ({ role: m.role, text: m.text.slice(0, 1000) }));
    setMsgs((m) => [...m, { role: "user", text: message }]);
    setBusy(true);
    try {
      const res = await fetch("/api/chat/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, history, draft: pending?.draft ?? null }),
      });
      if (res.status === 401) return void (window.location.href = "/login");
      const r = await res.json().catch(() => ({ message: "Something went wrong." }));
      setMsgs((m) => [
        ...m,
        r.kind === "event"
          ? { role: "assistant", text: r.message, draft: r.draft, previewId: crypto.randomUUID() }
          : { role: "assistant", text: r.message ?? "Something went wrong." },
      ]);
    } catch {
      setMsgs((m) => [...m, { role: "assistant", text: "No connection. Try again?" }]);
    } finally {
      setBusy(false);
    }
  }

  async function add(m: Extract<Msg, { role: "assistant" }>) {
    if (!m.draft || !m.previewId || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/chat/add", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: m.previewId, draft: m.draft }),
      });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsgs((all) => [...all, { role: "assistant", text: r.error ?? "Couldn't add it. Try again?" }]);
        return;
      }
      setMsgs((all) => [
        ...all.map((x) => (x === m ? { ...m, added: true } : x)),
        { role: "assistant", text: `Added “${m.draft!.title}”. Anything else?` },
      ]);
      await qc.invalidateQueries({ queryKey: ["events"] });
      onAdded(r.dateKey);
    } catch {
      setMsgs((all) => [...all, { role: "assistant", text: "No connection. Try again?" }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Add an event by chat"
        className="fixed bottom-[calc(env(safe-area-inset-bottom)+84px)] right-4 z-30 flex size-13 items-center justify-center rounded-full bg-accent text-white shadow-lg transition-transform hover:scale-105 active:scale-95 md:bottom-6 md:right-6"
      >
        <ChatIcon size={24} />
      </button>

      <Sheet open={open} onOpenChange={setOpen} title="Add with Chat" side="bottom">
        <div className="flex h-[70dvh] flex-col md:mx-auto md:w-full md:max-w-xl">
          <h2 className="mb-3 text-lg font-semibold">Add with Chat</h2>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pb-2" aria-live="polite">
            {msgs.map((m, i) =>
              m.role === "user" ? (
                <p key={i} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-accent px-3.5 py-2 text-[14px] text-white">
                  {m.text}
                </p>
              ) : (
                <div key={i} className="max-w-[90%]">
                  <p className="w-fit rounded-2xl rounded-bl-md bg-surface-2 px-3.5 py-2 text-[14px]">{m.text}</p>
                  {m.draft && (
                    <div className="mt-2 rounded-xl border border-border bg-surface p-3.5">
                      <p className="font-semibold">{m.draft.title}</p>
                      <p className="mt-1 flex items-center gap-2 text-[13px] text-muted">
                        <ClockIcon size={15} /> {describeDraft(m.draft)}
                      </p>
                      {m.draft.location && (
                        <p className="mt-1 flex items-center gap-2 text-[13px] text-muted">
                          <PinIcon size={15} /> {m.draft.location}
                        </p>
                      )}
                      {m.draft.notes && <p className="mt-1 text-[13px] text-muted">{m.draft.notes}</p>}
                      {!!m.draft.guests?.length && (
                        <p className="mt-1 flex items-center gap-2 text-[13px] text-muted">
                          <MailIcon size={15} /> Invite {m.draft.guests.join(" & ")}
                          {!m.added && " (Google emails them when you tap Add)"}
                        </p>
                      )}
                      {m.added ? (
                        <p className="mt-3 text-[13px] font-medium text-accent">✓ Added to your calendar</p>
                      ) : m === pending ? (
                        <div className="mt-3 flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => void add(m)}
                            disabled={busy}
                            className="rounded-lg bg-accent px-4 py-1.5 text-[13px] font-semibold text-white disabled:opacity-50"
                          >
                            Add
                          </button>
                          <span className="text-[12px] text-faint">or type a correction</span>
                        </div>
                      ) : (
                        <p className="mt-3 text-[12px] text-faint">Replaced by a newer version</p>
                      )}
                    </div>
                  )}
                </div>
              ),
            )}
            {busy && <p className="w-fit rounded-2xl bg-surface-2 px-3.5 py-2 text-[14px] text-faint">…</p>}
            <div ref={endRef} />
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            className="flex shrink-0 items-center gap-2 border-t border-border pt-3"
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={500}
              placeholder={pending ? "Add it, or type a change…" : "What should I add?"}
              aria-label="Message"
              className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-[16px] outline-none focus:border-accent"
            />
            <button
              type="submit"
              disabled={busy || !text.trim()}
              aria-label="Send"
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-white disabled:opacity-40"
            >
              <SendIcon size={18} />
            </button>
          </form>
        </div>
      </Sheet>
    </>
  );
}
