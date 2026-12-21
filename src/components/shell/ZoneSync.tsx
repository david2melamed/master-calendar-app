"use client";
import { useEffect, useState } from "react";
import { setAppZone } from "@/lib/time";

/**
 * Keeps the app time zone in step with your device.
 *  - The browser remembers the zone in a small cookie ("mc-tz") so pages draw in the right zone at once.
 *  - With Automatic on (Settings), if your phone is in a new zone, the app switches and tells you.
 */
const COOKIE = "mc-tz";

export function readZoneCookie(): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(/(?:^|;\s*)mc-tz=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

function writeZoneCookie(zone: string) {
  document.cookie = `${COOKIE}=${encodeURIComponent(zone)}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`;
}

/** Call during render, before any dates are drawn. */
export function applyZoneFromCookie() {
  const z = readZoneCookie();
  if (z) setAppZone(z);
}

export function ZoneSync() {
  const [note, setNote] = useState<string | null>(null);

  // A "switched zones" note saved just before the reload: show it once, for 7 seconds (after hydration).
  useEffect(() => {
    const n = sessionStorage.getItem("mc-tz-note");
    if (!n) return;
    sessionStorage.removeItem("mc-tz-note");
    const show = setTimeout(() => setNote(n), 0);
    const hide = setTimeout(() => setNote(null), 7000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, []);

  useEffect(() => {
    (async () => {
      const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const r = await fetch("/api/timezone", { cache: "no-store" });
      if (!r.ok) return;
      let s = (await r.json()) as { zone: string; auto: boolean; label: string };
      if (s.auto && device && device !== s.zone) {
        const p = await fetch("/api/timezone", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ zone: device }),
        });
        if (p.ok) {
          s = await p.json();
          sessionStorage.setItem("mc-tz-note", `Times now shown in ${s.label}`);
        }
      }
      if (readZoneCookie() !== s.zone) {
        writeZoneCookie(s.zone);
        // Redraw once with the new zone (guarded so a blocked cookie can't cause a reload loop).
        if (!sessionStorage.getItem("mc-tz-reloaded")) {
          sessionStorage.setItem("mc-tz-reloaded", "1");
          window.location.reload();
        }
      }
    })().catch(() => {});
  }, []);

  if (!note) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-50 mx-auto w-fit max-w-[90vw] rounded-full bg-text px-4 py-2 text-sm text-bg shadow-lg">
      🌎 {note}
    </div>
  );
}
