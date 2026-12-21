"use client";
import { useEffect, useState } from "react";

type S = { zone: string; auto: boolean; label: string };
const COMMON = ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu", "Europe/London", "Asia/Jerusalem"];

/** Settings → Time zone: follow this device automatically, or pick one. */
export function TimezoneCard() {
  const [s, setS] = useState<S | null>(null);
  const [device, setDevice] = useState("");

  useEffect(() => {
    void fetch("/api/timezone", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((v: S | null) => {
        setS(v);
        setDevice(Intl.DateTimeFormat().resolvedOptions().timeZone);
      });
  }, []);

  async function save(patch: { zone?: string; auto?: boolean }) {
    const r = await fetch("/api/timezone", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
    if (!r.ok) return;
    const v = (await r.json()) as S;
    document.cookie = `mc-tz=${encodeURIComponent(v.zone)}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`;
    window.location.reload(); // redraw every date in the new zone
  }

  if (!s) return <p className="px-5 py-4 text-sm text-muted">Loading…</p>;
  const zones = [...new Set([s.zone, device, ...COMMON].filter(Boolean))];
  return (
    <div className="space-y-3 px-5 py-4 text-sm">
      <p>
        Times are shown in <span className="font-medium">{s.label}</span>.
      </p>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={s.auto} onChange={(e) => void save({ auto: e.target.checked, ...(e.target.checked ? { zone: device } : {}) })} />
        <span>Automatic — follow the time zone of the phone or computer I&apos;m using</span>
      </label>
      {!s.auto && (
        <label className="flex items-center gap-2">
          <span className="text-muted">Time zone</span>
          <select value={s.zone} onChange={(e) => void save({ zone: e.target.value })} className="rounded-md border border-border bg-bg px-2 py-1">
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="text-xs text-muted">All-day events always stay on their date. Day boundaries, the morning summary and reminders follow this zone.</p>
    </div>
  );
}
