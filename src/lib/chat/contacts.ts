import "server-only";
import { env } from "@/lib/env";

/**
 * People Chat can invite, from the CONTACTS env var:
 *   "Alex|mom|mother=alex@example.com,Jordan|dad|father=jordan@example.com"
 * The AI only ever sees names and nicknames; emails stay on the server.
 */
export type Contact = { name: string; nicknames: string[]; email: string };

export function contacts(): Contact[] {
  return (env().CONTACTS ?? "")
    .split(",")
    .map((entry) => {
      const [names, email] = entry.split("=").map((s) => s?.trim());
      const [name, ...nicknames] = (names ?? "").split("|").map((s) => s.trim()).filter(Boolean);
      return name && email && /^[^\s@]+@[^\s@]+$/.test(email) ? { name, nicknames, email: email.toLowerCase() } : null;
    })
    .filter((c): c is Contact => !!c);
}

/** For the AI prompt: names + nicknames only. */
export function contactsForPrompt(): string {
  const list = contacts();
  if (!list.length) return "People you can invite: none (if they ask to invite someone, say you can't yet).";
  return [
    `People you can invite: ${list.map((c) => (c.nicknames.length ? `${c.name} (also called ${c.nicknames.join(", ")})` : c.name)).join("; ")}.`,
    `"My parents", "both of them" or "everyone" means all of them. Put their names exactly as written here in "invite". Only invite people the user asks for.`,
  ].join("\n");
}

/** Names → emails (unknown names are skipped). */
export function emailsFor(names: string[]): { name: string; email: string }[] {
  const byName = new Map(contacts().map((c) => [c.name.toLowerCase(), c]));
  return names.map((n) => byName.get(n.toLowerCase())).filter((c): c is Contact => !!c).map((c) => ({ name: c.name, email: c.email }));
}
