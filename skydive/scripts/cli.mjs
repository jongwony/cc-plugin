// Entry point behind scripts/skydive. Prints one JSON object; its "exit" is the exit code.
// It reports only what it did and what the bar's field and the frontmost app read as. Whether Skydive
// took a text, and whether a task runs, asks something or has ended, a screenshot shows.
import { spawnSync } from "node:child_process";
import fs from "node:fs";

const MARK = "@@SKYDIVE ";
const CUT = 1000; // an ocu query cuts a field's value there, so one that long cannot be checked
const USAGE = `usage: skydive state  --ocu <command>
       skydive open   --ocu <command>
       skydive fill   --ocu <command> --text-file <path|-> [--over <path>]
       skydive submit --ocu <command> --text-file <path|-> --return <command>
       skydive quit   --ocu <command>
--ocu <command>     runs ocu JavaScript from stdin in the guest Skydive runs in; a run takes up to
                    120 s
--over <path>       holds the text in the bar that the new one replaces
--return <command>  presses Return once in that guest, from outside it`;

const out = obj => {
  fs.writeSync(1, JSON.stringify({ ok: obj.exit === 0, ...obj }) + "\n");
  process.exit(obj.exit);
};
const usage = reason => out({ exit: 2, status: "usage", reason, usage: USAGE });

const [command, ...rest] = process.argv.slice(2);
if (command === "--help") { console.log(USAGE); process.exit(0); }
const ALLOWED = { state: [], open: [], fill: ["text-file", "over"], submit: ["text-file", "return"], quit: [] };
if (!Object.hasOwn(ALLOWED, command ?? "")) usage("unknown command");
const opt = {};
for (let i = 0; i < rest.length; i += 2) {
  const name = rest[i].replace(/^--/, "");
  if (!rest[i].startsWith("--") || ![...ALLOWED[command], "ocu"].includes(name)) usage(`unexpected ${rest[i]}`);
  if (!rest[i + 1]) usage(`${rest[i]} needs a value`);
  opt[name] = rest[i + 1];
}

const read = name => {
  let s;
  try { s = fs.readFileSync(opt[name] === "-" ? 0 : opt[name], "utf8").replace(/\n+$/, ""); }
  catch (e) { usage(e.message); }
  return s.length < CUT ? s : usage(`the text must be under ${CUT} characters`);
};
const over = opt.over ? read("over") : null;
let text = null;
if (ALLOWED[command].includes("text-file")) {
  if (!opt["text-file"]) usage("--text-file is required");
  text = read("text-file");
  if (!text.trim()) usage("the text is empty");
  // Line breaks were never tried in Skydive's field, where Return submits.
  if (/[\u0000-\u001f\u007f]/.test(text)) usage("the text must be one line without control characters");
}

if (command === "submit" && !opt.return) usage("--return is required");
if (!opt.ocu) usage("--ocu is required");

// Runs in the guest, inside ocu.
const REMOTE = `
const { execFileSync } = await import("node:child_process");
const BUNDLE = "com.openai.sky.dive", PLACEHOLDER = "Control computer", text = ${JSON.stringify(text)}, over = ${JSON.stringify(over)};
const jxa = s => execFileSync("/usr/bin/osascript", ["-l", "JavaScript", "-e", s], { timeout: 10000 }).toString().trim();
const sky = await cua.getApp(BUNDLE, { initialState: false });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const emit = v => nodeRepl.write("\\n${MARK}" + JSON.stringify(v) + "\\n");
// While a task runs, ocu's own choice of window is Skydive's empty full-screen overlay, so the bar
// is found among the windows on screen: it is the one with a text field.
const windows = () => JSON.parse(jxa(\`ObjC.import("CoreGraphics");
    JSON.stringify(ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0)))
      .filter(w => w.kCGWindowOwnerName === "Skydive").map(w => w.kCGWindowNumber))\`));
const find = async () => {
  let failed = null;
  for (const windowId of windows()) try {
    const [field] = (await sky.query({ role: "AXTextArea", windowId })).matches;
    if (field) return { windowId, field };
  } catch (e) { failed = e; } // the overlay can close between the list and its query
  if (failed) throw failed;
  return null;
};
const frontmost = () => jxa('ObjC.import("AppKit"); ObjC.unwrap($.NSWorkspace.sharedWorkspace.frontmostApplication.bundleIdentifier)');
const look = async () => {
  try {
    const bar = await find();
    if (!bar) throw new Error("no bar with a text field on screen");
    const { matches, truncated } = await sky.query({ role: "AXStaticText", windowId: bar.windowId });
    const waiting = truncated || matches.some(t => (t.value ?? t.title) === PLACEHOLDER); // a cut query shows no absence
    const front = frontmost();
    const draft = bar.field.value ?? "";
    // Keys go to the frontmost app; the ring around the bar shows either way. The placeholder stays
    // listed while the bar has not taken the text in, even where the field's value reads as the text.
    return { bar: true, front, frontmost: front === BUNDLE, draft, accepted: Boolean(draft) && !waiting };
  } catch (e) {
    let front = null;
    try { front = frontmost(); } catch {}
    return { bar: false, front, reason: e.message };
  }
};
`;

// What \`body\` emitted last, or why there is nothing. ocu drops what a run emitted when it times out.
function remote(body, budget = 45) {
  const run = spawnSync("/bin/sh", ["-c", opt.ocu], { input: REMOTE + body, encoding: "utf8", timeout: (budget + 15) * 1000, maxBuffer: 1 << 26 });
  const line = (run.stdout ?? "").split("\n").filter(l => l.startsWith(MARK)).at(-1);
  if (line) try { return { value: JSON.parse(line.slice(MARK.length)) }; } catch {} // cut off on its way
  return { reason: ([run.error?.message, run.stderr].filter(Boolean).join(": ") || run.stdout || "ocu returned nothing").trim().slice(-400) };
}
// For a command that has touched nothing yet, or whose only answer is the reading.
const need = (body, budget) => {
  const { value, reason } = remote(body, budget);
  return value ?? out({ exit: 9, status: "unavailable", reason });
};

// Why Return must not be pressed now, or null.
const blocked = s => !s.bar ? "bar_not_open" : s.draft !== text ? "draft_differs" : !s.accepted ? "draft_not_accepted" : !s.frontmost ? "not_frontmost" : null;

if (command === "state") out({ exit: 0, status: "read", state: need("emit(await look());") });

if (command === "open") {
  // Reopening, as the Dock icon does, puts the cursor in the field. Activating the app alone leaves
  // a field that takes no text. Where Skydive was quit, the first call only launches it: its window
  // comes after some 10 s, behind, and it is reopened once more.
  const state = need(`
    const launch = () => { try { execFileSync("/usr/bin/open", ["-b", BUNDLE], { timeout: 15000 }); } catch {} return Date.now(); };
    const end = Date.now() + 60000; let sent = launch(), shown = null, s;
    for (;;) {
      await sleep(1500); s = await look();
      const now = Date.now();
      if (s.frontmost || now >= end) break;
      try { shown = windows().length ? shown ?? now : null; } catch {}
      // Reopened while it starts, Skydive can go down again: once its field is there, or its window
      // has stood for 10 s without one, or nothing has come for 30 s.
      if (now - sent >= 3000 && (s.bar || (shown && now - shown >= 10000) || now - sent >= 30000)) { sent = launch(); shown = null; }
    }
    emit(s);`, 105);
  out(state.frontmost ? { exit: 0, status: "open", state } : { exit: 6, status: "not_ready", reason: state.bar ? "not_frontmost" : "bar_not_open", state });
}

if (command === "fill") {
  // ocu can report an error on a value that landed, so only the read after it counts.
  const { kept, ...state } = need(`
    const other = s => Boolean(s.draft) && s.draft !== text && s.draft !== over;
    let s = await look(); const kept = other(s);
    if (s.bar && !kept) {
      const bar = await find();
      if ((bar?.field.value ?? "") === s.draft) { try { await sky.setValue(bar.field.index, text); } catch {} await sleep(700); }
      s = await look();
    }
    emit({ ...s, kept: kept || other(s) });`);
  if (kept) out({ exit: 5, status: "draft_present", state });
  const reason = blocked(state);
  out(reason ? { exit: 6, status: "not_ready", reason, state } : { exit: 0, status: "ready", state });
}

if (command === "submit") {
  const before = need("emit(await look());");
  const reason = blocked(before);
  if (reason) out({ exit: 6, status: "not_ready", reason, state: before });
  const key = spawnSync("/bin/sh", ["-c", opt.return], { encoding: "utf8", timeout: 60000 });
  // The field empties shortly after a Return that went in. What it reads as is passed on, not judged.
  const { value, reason: unread } = remote(`
    const end = Date.now() + 5000; let s;
    for (;;) { s = await look(); if ((s.bar && s.draft !== text) || Date.now() >= end) break; await sleep(500); }
    emit(s);`);
  const state = value ?? { bar: false, reason: unread };
  if (key.status === 0) out({ exit: 0, status: "pressed", state });
  out({ exit: 7, status: "return_failed", reason: (key.stderr || key.error?.message || `exit ${key.status}`).trim().slice(-400), state });
}

if (command === "quit") {
  // The ordinary quit, which the app may refuse or ask about; it is never forced.
  const { value, reason } = remote(`
    // A busy Mac can leave a call unanswered, so the app is asked again until one call has reached it.
    const apps = act => { try { return Number(jxa(\`ObjC.import("AppKit");
      const all = $.NSRunningApplication.runningApplicationsWithBundleIdentifier("\${BUNDLE}");
      for (let i = 0; \${act} && i < all.count; i++) all.objectAtIndex(i).terminate;
      String(all.count)\`)); } catch { return null; } };
    const end = Date.now() + 20000; let ran = null, left = null;
    for (;;) {
      left = apps(ran === null) ?? left; ran ??= left;
      if (left === 0 || Date.now() >= end) break;
      await sleep(1000);
    }
    emit({ ran, left });`);
  if (value?.left !== 0) out({ exit: 8, status: "quit_unconfirmed", reason: !value ? reason : value.left === null ? "the Mac did not say whether Skydive runs" : "Skydive ran when last seen" });
  out({ exit: 0, status: value.ran ? "quit" : "already_quit" });
}
