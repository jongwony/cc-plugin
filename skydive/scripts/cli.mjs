// Entry point behind scripts/skydive. Prints one JSON object; its "exit" is the exit code.
// It reports only what the bar's field and the frontmost app read as. Whether a task runs, asks
// something or has ended is not told here: a screenshot shows it.
import { spawnSync } from "node:child_process";
import fs from "node:fs";

const MARK = "@@SKYDIVE ";
const CUT = 1000; // an ocu query cuts a field's value there, so one that long cannot be checked
const USAGE = `usage: skydive state
       skydive open
       skydive fill   --text-file <path|->
       skydive submit --text-file <path|-> [--return <command>]
       skydive quit
--return <command>  presses Return once on the Mac Skydive runs on; without it submit waits 90 s
                    for the user to press it
--ocu <command>     runs ocu JavaScript from stdin on that Mac (default: ocu js on this one); a run
                    takes up to 120 s`;

const out = obj => {
  fs.writeSync(1, JSON.stringify({ ok: obj.exit === 0, ...obj }) + "\n");
  process.exit(obj.exit);
};
const usage = reason => out({ exit: 2, status: "usage", reason, usage: USAGE });

const [command, ...rest] = process.argv.slice(2);
if (command === "--help") { console.log(USAGE); process.exit(0); }
const ALLOWED = { state: [], open: [], fill: ["text-file"], submit: ["text-file", "return"], quit: [] };
if (!Object.hasOwn(ALLOWED, command ?? "")) usage("unknown command");
const opt = {};
for (let i = 0; i < rest.length; i += 2) {
  const name = rest[i].replace(/^--/, "");
  if (!rest[i].startsWith("--") || ![...ALLOWED[command], "ocu"].includes(name)) usage(`unexpected ${rest[i]}`);
  if (!rest[i + 1]) usage(`${rest[i]} needs a value`);
  opt[name] = rest[i + 1];
}

let text = null;
if (ALLOWED[command].includes("text-file")) {
  if (!opt["text-file"]) usage("--text-file is required");
  try { text = fs.readFileSync(opt["text-file"] === "-" ? 0 : opt["text-file"], "utf8").replace(/\n+$/, ""); }
  catch (e) { usage(e.message); }
  if (!text.trim()) usage("the text is empty");
  if (text.length >= CUT) usage(`the text must be under ${CUT} characters`);
  // Line breaks were never tried in Skydive's field, where Return submits.
  if (/[\u0000-\u001f\u007f]/.test(text)) usage("the text must be one line without control characters");
}

// Runs on the Mac Skydive runs on, inside ocu.
const REMOTE = `
const { execFileSync } = await import("node:child_process");
const BUNDLE = "com.openai.sky.dive", PLACEHOLDER = "Control computer", text = ${JSON.stringify(text)};
const jxa = s => execFileSync("/usr/bin/osascript", ["-l", "JavaScript", "-e", s], { timeout: 10000 }).toString().trim();
const sky = await cua.getApp(BUNDLE, { initialState: false });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const emit = v => nodeRepl.write("\\n${MARK}" + JSON.stringify(v) + "\\n");
// While a task runs, ocu's own choice of window is Skydive's empty full-screen overlay, so the bar
// is found among the windows on screen: it is the one with a text field.
const find = async () => {
  const ids = JSON.parse(jxa(\`ObjC.import("CoreGraphics");
    JSON.stringify(ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0)))
      .filter(w => w.kCGWindowOwnerName === "Skydive").map(w => w.kCGWindowNumber))\`));
  for (const windowId of ids) {
    const [field] = (await sky.query({ role: "AXTextArea", windowId })).matches;
    if (field) return { windowId, field };
  }
  return null;
};
const look = async () => {
  try {
    const bar = await find();
    if (!bar) return { bar: false, reason: "no bar with a text field on screen" };
    const texts = (await sky.query({ role: "AXStaticText", windowId: bar.windowId })).matches.map(t => t.value ?? t.title).filter(Boolean);
    const front = jxa('ObjC.import("AppKit"); ObjC.unwrap($.NSWorkspace.sharedWorkspace.frontmostApplication.bundleIdentifier)');
    const draft = bar.field.value ?? "";
    // Keys go to the frontmost app; the ring around the bar shows either way. The placeholder stays
    // listed while the bar has not taken the text in, even where the field's value reads as the text.
    return { bar: true, front, frontmost: front === BUNDLE, draft, accepted: Boolean(draft) && !texts.includes(PLACEHOLDER) };
  } catch (e) { return { bar: false, reason: e.message }; }
};
`;

// What \`body\` emitted last, or why there is nothing. ocu drops what a run emitted when it times out.
function remote(body, budget = 45) {
  const run = spawnSync("/bin/sh", ["-c", opt.ocu ?? `ocu js --timeout ${budget * 1000} -`], { input: REMOTE + body, encoding: "utf8", timeout: (budget + 15) * 1000, maxBuffer: 1 << 26 });
  const line = (run.stdout ?? "").split("\n").filter(l => l.startsWith(MARK)).at(-1);
  if (line) return { value: JSON.parse(line.slice(MARK.length)) };
  return { reason: (run.error?.message || run.stderr || run.stdout || "ocu returned nothing").trim().slice(-400) };
}
// For a command that has touched nothing yet, or whose only answer is the reading.
const need = (body, budget) => {
  const { value, reason } = remote(body, budget);
  return value ?? out({ exit: 9, status: "unavailable", reason });
};

// Why Return must not be pressed now, or null.
const blocked = s => !s.bar ? "bar_not_open" : s.draft !== text ? "draft_differs" : !s.accepted ? "draft_not_accepted" : null;

if (command === "state") out({ exit: 0, status: "read", state: need("emit(await look());") });

if (command === "open") {
  // Reopening, as the Dock icon does, puts the cursor in the field. Activating the app alone leaves
  // a field that takes no text. Where Skydive was quit, the first call only launches it: its window
  // comes after some 11 s, behind, with no field, until it is reopened once more.
  const state = need(`
    const launch = () => { try { execFileSync("/usr/bin/open", ["-b", BUNDLE], { timeout: 15000 }); } catch {} return Date.now(); };
    const end = Date.now() + 40000; let sent = launch(), s;
    for (;;) {
      await sleep(1500); s = await look();
      if (s.frontmost || Date.now() >= end) break;
      if (Date.now() - sent >= 6000) sent = launch();
    }
    emit(s);`, 90);
  out(state.frontmost ? { exit: 0, status: "open", state } : { exit: 6, status: "not_ready", reason: state.bar ? "not_frontmost" : "bar_not_open", state });
}

if (command === "fill") {
  // ocu can report an error on a value that landed, so only the read after it counts.
  const { kept, ...state } = need(`
    let s = await look(); const kept = Boolean(s.draft) && s.draft !== text;
    if (s.bar && !kept) {
      const bar = await find();
      if ((bar?.field.value ?? "") === s.draft) { try { await sky.setValue(bar.field.index, text); } catch {} await sleep(700); }
      s = await look();
    }
    emit({ ...s, kept: kept || (Boolean(s.draft) && s.draft !== text) });`);
  if (kept) out({ exit: 5, status: "draft_present", state });
  const reason = blocked(state) ?? (state.frontmost ? null : "not_frontmost");
  out(reason ? { exit: 6, status: "not_ready", reason, state } : { exit: 0, status: "ready", state });
}

if (command === "submit") {
  const before = need("emit(await look());");
  const reason = blocked(before) ?? (opt.return && !before.frontmost ? "not_frontmost" : null);
  if (reason) out({ exit: 6, status: "not_ready", reason, state: before });
  const key = opt.return && spawnSync("/bin/sh", ["-c", opt.return], { encoding: "utf8", timeout: 60000 });
  const wait = opt.return ? 12 : 90;
  const { value, reason: unread } = remote(`
    const end = Date.now() + ${wait * 1000}; let s;
    for (;;) { s = await look(); if ((s.bar && s.draft !== text) || Date.now() >= end) break; await sleep(500); }
    emit(s);`, wait + 30);
  const state = value ?? { bar: false, reason: unread };
  // A field that held exactly this text and is empty now has given it to Skydive.
  if (state.bar && !state.draft) out({ exit: 0, status: "sent", state });
  const failed = key && key.status !== 0;
  out({ exit: failed ? 7 : 8, status: failed ? "return_failed" : "not_confirmed", ...(failed && { reason: (key.stderr || key.error?.message || `exit ${key.status}`).trim().slice(-400) }), state });
}

if (command === "quit") {
  // The ordinary quit, which the app may refuse or ask about; it is never forced.
  const { value, reason } = remote(`
    const apps = act => Number(jxa(\`ObjC.import("AppKit");
      const all = $.NSRunningApplication.runningApplicationsWithBundleIdentifier("\${BUNDLE}");
      for (let i = 0; \${act} && i < all.count; i++) all.objectAtIndex(i).terminate;
      String(all.count)\`));
    const ran = apps(true), end = Date.now() + 10000; let left = ran;
    while (left !== 0 && Date.now() < end) { await sleep(1000); left = apps(false); }
    emit({ ran, left });`);
  if (value?.left !== 0) out({ exit: 8, status: "quit_unconfirmed", reason: value ? "Skydive still runs" : reason });
  out({ exit: 0, status: value.ran ? "quit" : "already_quit" });
}
