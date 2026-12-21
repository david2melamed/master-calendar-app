"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** Brings a hidden Google / UATX event back onto the calendar. */
export function UnhideButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch(`/api/events/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hidden: false }),
        }).catch(() => null);
        router.refresh();
      }}
      className="shrink-0 rounded-lg border border-border px-2.5 py-1 text-xs font-medium transition-colors hover:bg-surface-2 disabled:opacity-50"
    >
      Bring back
    </button>
  );
}
