import { z } from "zod";

/**
 * What Claude returns for one chat message (guaranteed-valid JSON via
 * structured outputs). Like the email AI, Claude gives wall-clock values;
 * the code turns them into exact instants (see draftFromReply).
 */
export const ChatEvent = z.object({
  title: z.string().describe("Short calendar title, e.g. 'Dentist' or 'Soccer practice'"),
  date: z.string().describe("YYYY-MM-DD, taken from the date table"),
  start_time: z.string().nullable().describe("HH:MM 24-hour in the user's current time zone, or null for an all-day event"),
  end_time: z.string().nullable().describe("HH:MM 24-hour, or null (the app then uses 1 hour)"),
  end_date: z.string().nullable().describe("YYYY-MM-DD for multi-day events, else null"),
  location: z.string().nullable(),
  notes: z.string().nullable().describe("Extra details the user gave, or null"),
  invite: z.array(z.string()).describe("Names (exactly as written in 'People you can invite') to invite; [] if none"),
});

export const ChatReply = z.object({
  kind: z
    .enum(["event", "question", "not_event"])
    .describe("event = enough info for an event; question = you need one missing detail; not_event = the message isn't about adding an event"),
  message: z.string().describe("One short, friendly sentence: the question to ask, or what you understood"),
  event: ChatEvent.nullable().describe("The event (kind=event), else null"),
});

export type ChatEvent = z.infer<typeof ChatEvent>;
export type ChatReply = z.infer<typeof ChatReply>;

/** The preview card the user sees (and sends back to add or correct). Dates are ISO strings. */
export const Draft = z.object({
  title: z.string().trim().min(1).max(200),
  start: z.string().datetime(),
  end: z.string().datetime(),
  allDay: z.boolean(),
  location: z.string().max(300).nullable(),
  notes: z.string().max(1000).nullable(),
  /** Display names of people to invite (emails are looked up on the server when adding). */
  guests: z.array(z.string().max(60)).max(10).default([]),
});
export type Draft = z.infer<typeof Draft>;

export const Turn = z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(1000) });
export type Turn = z.infer<typeof Turn>;
