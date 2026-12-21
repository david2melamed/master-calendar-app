// Master Calendar — "Today" widget for the free iPhone app Scriptable.
//
// Home Screen (medium/large): today's tasks + next events, with two buttons:
//   ＋ Event → type it like Chat ("dinner with dad fri 7pm"), check the preview, tap Add.
//   ＋ Task  → adds a task to TODAY's list only (it carries over if you don't finish it).
// Small widget and Lock Screen: tap to pick Event or Task.
//
// Setup: `npm run widget:script` on the Mac copies this script with the two lines below filled in.

const APP_URL = "https://YOUR-APP.vercel.app";
const TOKEN = "PASTE-YOUR-WIDGET-TOKEN";

// ---------- look ----------
const PURPLE = new Color("#7559d6");
const BG = Color.dynamic(new Color("#ffffff"), new Color("#16161d"));
const TEXT = Color.dynamic(new Color("#111827"), new Color("#f3f4f6"));
const MUTED = Color.dynamic(new Color("#6b7280"), new Color("#9ca3af"));
const PILL = Color.dynamic(new Color("#efebfc"), new Color("#2a2540"));

const action = (args.queryParameters || {}).action;
const runUrl = (a) => `scriptable:///run/${encodeURIComponent(Script.name())}?action=${a}`;

if (config.runsInWidget) {
  const family = config.widgetFamily || "medium";
  const data = await load();
  const w = family.startsWith("accessory") ? lockScreen(data, family) : homeScreen(data, family);
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  Script.setWidget(w);
} else if (action === "event") {
  await addEvent();
} else if (action === "task") {
  await addTask();
} else {
  await menu(action !== "menu");
}
Script.complete();

// ---------- server ----------
async function api(path, body) {
  const req = new Request(APP_URL + path);
  req.timeoutInterval = 30;
  req.headers = { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" };
  if (body) {
    req.method = "POST";
    req.body = JSON.stringify(body);
  }
  try {
    const json = await req.loadJSON();
    if (req.response.statusCode === 401) return { error: "The widget key wasn't accepted. Run npm run widget:script again." };
    return json;
  } catch (e) {
    return { error: "Can't reach the app. Check your internet and try again." };
  }
}

async function load() {
  const d = await api("/api/widget");
  return d.error ? { error: d.error } : d;
}

// ---------- quick add ----------
async function menu(withPreview) {
  const a = new Alert();
  a.title = "Quick add";
  a.addAction("＋ Event on my calendar");
  a.addAction("＋ Task for today");
  if (withPreview) a.addAction("Preview widget");
  a.addCancelAction("Cancel");
  const i = await a.presentSheet();
  if (i === 0) await addEvent();
  else if (i === 1) await addTask();
  else if (i === 2) {
    const w = homeScreen(await load(), "medium");
    await w.presentMedium();
  }
}

async function ask(title, message, placeholder, okLabel, text) {
  const a = new Alert();
  a.title = title;
  if (message) a.message = message;
  a.addTextField(placeholder, text || "");
  a.addAction(okLabel);
  a.addCancelAction("Cancel");
  const i = await a.presentAlert();
  if (i === -1) return null;
  const v = a.textFieldValue(0).trim();
  return v || null;
}

async function say(title, message, buttons) {
  const a = new Alert();
  a.title = title;
  if (message) a.message = message;
  for (const b of buttons || ["OK"]) a.addAction(b);
  return a.presentAlert();
}

async function addTask() {
  while (true) {
    const title = await ask("Add to today", "Just for today. If you don't finish it, it moves to tomorrow.", "e.g. Call the bank", "Add");
    if (!title) return;
    const r = await api("/api/widget/task", { title });
    if (r.error) return say("Couldn't add it", r.error);
    const again = await say("Added ✓", title, ["Add another", "Done"]);
    if (again !== 0) return;
  }
}

async function addEvent() {
  const history = [];
  let draft = null;
  let text = await ask("New event", "Type it like you'd say it.", "e.g. Dinner with dad fri 7pm", "Next");
  while (text) {
    const r = await api("/api/widget/chat", { message: text, history, draft });
    if (r.error) return say("Couldn't do that", r.error);
    history.push({ role: "user", text }, { role: "assistant", text: r.message || "" });
    if (history.length > 20) history.splice(0, history.length - 20);

    if (r.kind === "event") {
      draft = r.draft;
      const lines = [r.when];
      if (draft.location) lines.push(`📍 ${draft.location}`);
      if (draft.guests && draft.guests.length) lines.push(`✉️ Invite ${draft.guests.join(" & ")}`);
      const choice = await say(draft.title, lines.join("\n"), ["Add to calendar", "Change something", "Cancel"]);
      if (choice === 0) {
        const added = await api("/api/widget/event", { id: UUID.string().toLowerCase(), draft });
        if (added.error) return say("Couldn't add it", added.error);
        return say("Added ✓", `${draft.title}\n${r.when}`);
      }
      if (choice !== 1) return;
      text = await ask("What should change?", `${draft.title}\n${r.when}`, "e.g. make it 8pm", "Update");
    } else if (r.kind === "question") {
      text = await ask("One question", r.message, "Your answer", "Next");
    } else {
      return say("Hmm", r.message);
    }
  }
}

// ---------- widget layouts ----------
function homeScreen(d, family) {
  const w = new ListWidget();
  w.backgroundColor = BG;
  w.setPadding(14, 14, 12, 14);
  w.url = runUrl("menu");

  // Header: day + date on the left, buttons on the right
  const head = w.addStack();
  head.layoutHorizontally();
  head.centerAlignContent();
  const title = head.addStack();
  title.layoutVertically();
  const day = title.addText(d.error ? "TODAY" : d.weekday.toUpperCase());
  day.font = Font.semiboldSystemFont(10);
  day.textColor = PURPLE;
  const date = title.addText(d.error ? "—" : d.short);
  date.font = Font.boldSystemFont(family === "small" ? 18 : 20);
  date.textColor = TEXT;
  head.addSpacer();
  if (family !== "small") {
    pill(head, "calendar.badge.plus", "Event", runUrl("event"));
    head.addSpacer(6);
    pill(head, "checklist", "Task", runUrl("task"));
  }

  w.addSpacer(10);
  if (d.error) {
    const t = w.addText(d.error);
    t.font = Font.systemFont(12);
    t.textColor = MUTED;
    w.addSpacer();
    return w;
  }

  const open = d.tasks.filter((t) => !t.done);
  const doneCount = d.tasks.length - open.length;

  if (family === "small") {
    line(w, open.length ? `${open.length} to do` : d.tasks.length ? "All done ✓" : "No tasks", 13, TEXT, true);
    for (const t of open.slice(0, 2)) line(w, `○ ${t.title}`, 12, TEXT);
    w.addSpacer();
    if (d.events[0]) line(w, `${d.events[0].time} · ${d.events[0].title}`, 11, MUTED);
    return w;
  }

  const rows = family === "large" ? 9 : 4;
  const cols = w.addStack();
  cols.layoutHorizontally();
  cols.topAlignContent();

  // Left column: tasks
  const left = cols.addStack();
  left.layoutVertically();
  left.size = new Size(family === "large" ? 150 : 145, 0);
  label(left, doneCount ? `TO DO · ${doneCount}/${d.tasks.length} DONE` : "TO DO");
  if (!open.length) line(left, d.tasks.length ? "All done ✓" : "Nothing yet", 12, MUTED);
  for (const t of open.slice(0, rows)) {
    const r = left.addStack();
    r.centerAlignContent();
    const c = r.addImage(SFSymbol.named("circle").image);
    c.imageSize = new Size(10, 10);
    c.tintColor = PURPLE;
    r.addSpacer(5);
    const x = r.addText(t.title);
    x.font = Font.systemFont(12);
    x.textColor = TEXT;
    x.lineLimit = 1;
    left.addSpacer(3);
  }
  if (open.length > rows) line(left, `+${open.length - rows} more`, 10, MUTED);

  cols.addSpacer(10);

  // Right column: next events
  const right = cols.addStack();
  right.layoutVertically();
  label(right, "UP NEXT");
  if (!d.events.length) line(right, "Free the rest of today", 12, MUTED);
  for (const e of d.events.slice(0, family === "large" ? 6 : 3)) {
    const r = right.addStack();
    r.centerAlignContent();
    const bar = r.addStack();
    bar.size = new Size(3, 24);
    bar.cornerRadius = 1.5;
    bar.backgroundColor = new Color(e.color || "#7559d6");
    r.addSpacer(6);
    const txt = r.addStack();
    txt.layoutVertically();
    const tm = txt.addText(e.time);
    tm.font = Font.mediumSystemFont(10);
    tm.textColor = MUTED;
    const ti = txt.addText(e.title);
    ti.font = Font.systemFont(12);
    ti.textColor = TEXT;
    ti.lineLimit = 1;
    right.addSpacer(4);
  }
  w.addSpacer();
  return w;
}

function pill(parent, symbol, text, url) {
  const p = parent.addStack();
  p.backgroundColor = PILL;
  p.cornerRadius = 12;
  p.setPadding(5, 9, 5, 10);
  p.centerAlignContent();
  p.url = url;
  const img = p.addImage(SFSymbol.named(symbol).image);
  img.imageSize = new Size(12, 12);
  img.tintColor = PURPLE;
  p.addSpacer(4);
  const t = p.addText(text);
  t.font = Font.semiboldSystemFont(12);
  t.textColor = PURPLE;
}

function label(parent, text) {
  const t = parent.addText(text);
  t.font = Font.semiboldSystemFont(9);
  t.textColor = MUTED;
  parent.addSpacer(5);
}

function line(parent, text, size, color, bold) {
  const t = parent.addText(text);
  t.font = bold ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = 1;
  parent.addSpacer(3);
  return t;
}

function lockScreen(d, family) {
  const w = new ListWidget();
  w.url = runUrl("menu");
  const open = d.error ? [] : d.tasks.filter((t) => !t.done);
  if (family === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true;
    const n = w.addText(d.error ? "!" : String(open.length));
    n.font = Font.boldSystemFont(22);
    n.centerAlignText();
    const l = w.addText("to do");
    l.font = Font.systemFont(9);
    l.centerAlignText();
    return w;
  }
  if (family === "accessoryInline") {
    w.addText(d.error ? "Today: —" : open.length ? `${open.length} to do · ${open[0].title}` : "All done ✓");
    return w;
  }
  const head = w.addText(d.error ? "Can't load" : open.length ? `${open.length} to do today` : "All done ✓");
  head.font = Font.semiboldSystemFont(13);
  if (!d.error && d.events[0]) {
    const e = w.addText(`${d.events[0].time} ${d.events[0].title}`);
    e.font = Font.systemFont(12);
    e.lineLimit = 1;
  }
  for (const t of open.slice(0, d.events[0] ? 1 : 2)) {
    const x = w.addText(`○ ${t.title}`);
    x.font = Font.systemFont(12);
    x.lineLimit = 1;
  }
  return w;
}
