"use client";
import { useEffect, useState } from "react";

type State = "loading" | "unsupported" | "denied" | "off" | "on";

/** Turn phone notifications on/off for THIS device, pick the lead time, send a test. */
export function NotificationsCard({ publicKey, lead, morning }: { publicKey: string; lead: number; morning: number | null }) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [leadMin, setLeadMin] = useState(lead);
  const [morningHour, setMorningHour] = useState<number | null>(morning);

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        return setState("unsupported");
      }
      if (Notification.permission === "denied") return setState("denied");
      const reg = await registration();
      setState((await reg.pushManager.getSubscription()) ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  async function enable() {
    setBusy(true);
    setMsg(null);
    let step = "permission";
    try {
      // iPhone only allows this right after a tap, so it's the first thing we do.
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
      step = "service worker";
      const reg = await registration();
      step = "subscribe";
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }));
      step = "save";
      const r = await fetch("/api/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${((await r.json().catch(() => ({}))) as { error?: string }).error ?? ""}`);
      setState("on");
    } catch (e) {
      const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
      setMsg(`Couldn't turn on notifications (step: ${step} — ${detail.slice(0, 160)}). Try again.`);
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    const sub = await (await registration()).pushManager.getSubscription();
    if (sub) {
      await fetch("/api/push", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      }).catch(() => null);
      await sub.unsubscribe().catch(() => false);
    }
    setState("off");
    setBusy(false);
  }

  async function test() {
    setBusy(true);
    const r = await fetch("/api/push/test", { method: "POST" }).catch(() => null);
    setMsg(r?.ok ? "Test sent — it should pop up in a few seconds." : "Test failed.");
    setBusy(false);
  }

  async function save(body: { leadMinutes?: number; morningHour?: number | null }) {
    await fetch("/api/push/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
  }
  function changeLead(v: number) {
    setLeadMin(v);
    void save({ leadMinutes: v });
  }
  function changeMorning(v: number | null) {
    setMorningHour(v);
    void save({ morningHour: v });
  }

  const btn = "rounded-lg border border-border px-3 py-1.5 text-sm font-medium transition-colors hover:bg-surface-2 disabled:opacity-50";

  return (
    <div className="space-y-3 px-5 py-4 text-sm">
      {state === "loading" && <p className="text-muted">Checking this device…</p>}
      {state === "unsupported" && (
        <p className="text-muted">
          This browser can&apos;t get notifications. On iPhone: open the app in Safari, tap Share → <b>Add to Home
          Screen</b>, then open it from the Home Screen icon and come back here.
        </p>
      )}
      {state === "denied" && (
        <p className="text-muted">
          Notifications are blocked for this app. On iPhone: Settings → Notifications → Master Calendar → Allow.
        </p>
      )}
      {state === "off" && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-muted">Off on this device.</p>
          <button type="button" disabled={busy} onClick={enable} className={btn}>
            Turn on notifications
          </button>
        </div>
      )}
      {state === "on" && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2">
            <span className="font-medium text-success">On</span>
            <span className="text-muted">· remind me</span>
            <select
              value={leadMin}
              onChange={(e) => changeLead(Number(e.target.value))}
              className="rounded-md border border-border bg-bg px-2 py-1"
            >
              {[10, 15, 30, 60].map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
            <span className="text-muted">before</span>
          </label>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={test} className={btn}>
              Send test
            </button>
            <button type="button" disabled={busy} onClick={disable} className={btn}>
              Turn off
            </button>
          </div>
        </div>
      )}
      {busy && <p className="text-xs text-muted">Working…</p>}
      {state === "on" && (
        <label className="flex items-center gap-2">
          <span className="text-muted">Morning summary of today&apos;s tasks</span>
          <select
            value={morningHour ?? "off"}
            onChange={(e) => changeMorning(e.target.value === "off" ? null : Number(e.target.value))}
            className="rounded-md border border-border bg-bg px-2 py-1"
          >
            <option value="off">Off</option>
            {[6, 7, 8, 9, 10].map((h) => (
              <option key={h} value={h}>
                {h}:00 AM
              </option>
            ))}
          </select>
        </label>
      )}
      {msg && <p className="text-xs text-muted">{msg}</p>}
    </div>
  );
}

async function registration() {
  // Subscribing needs an *active* worker, so register if needed and wait until it's ready.
  if (!(await navigator.serviceWorker.getRegistration("/"))) await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  return navigator.serviceWorker.ready;
}

function b64ToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob((b64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
