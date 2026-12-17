// Entry point behind scripts/skydive. Prints one JSON object; its "exit" is the exit code.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { SHARED, blocked, kept, parse, refusal, took } from "./state.mjs";

const MARK = "@@SKYDIVE ";
const CUT = 1000; // an ocu query cuts a field's value there, so one that long cannot be checked
const USAGE = `usage: skydive state
       skydive open
       skydive fill   --text-file <path|-> [--reply-to <message_id>] [--over <draft_id>]
       skydive submit --text-file <path|-> [--reply-to <message_id>] [--return <command>]
       skydive watch  [--seconds <1-90>]
       skydive stop
       skydive quit
--reply-to <message_id>  the standing message the text answers; without it the text is a new task
--over <draft_id>        the draft in the bar that the text replaces
--return <command>       presses Return once on the Mac Skydive runs on; without it submit waits
                         90 s for the user to press it
--ocu <command>          runs ocu JavaScript from stdin on that Mac (default: ocu js on this one);
                         a run takes up to 120 s, or 135 s for submit without --return`;

const out = obj => {
  fs.writeSync(1, JSON.stringify({ ok: obj.exit === 0, ...obj }) + "\n");
  process.exit(obj.exit);
};
const usage = reason => out({ exit: 2, status: "usage", reason, usage: USAGE });

const [command, ...rest] = process.argv.slice(2);
if (command === "--help") { console.log(USAGE); process.exit(0); }
const ALLOWED = { state: [], open: [], fill: ["text-file", "reply-to", "over"], submit: ["text-file", "reply-to", "return"], watch: ["seconds"], stop: [], quit: [] };
if (!Object.hasOwn(ALLOWED, command ?? "")) usage("unknown command");
const opt = {};
for (let i = 0; i < rest.length; i += 2) {
  const name = rest[i].replace(/^--/, "");
  if (!rest[i].startsWith("--") || ![...ALLOWED[command], "ocu"].includes(name)) usage(`unexpected ${rest[i]}`);
  if (!rest[i + 1]) usage(`${rest[i]} needs a value`);
  opt[name] = rest[i + 1];
}
const replyTo = opt["reply-to"] ?? null;

let text;
if (ALLOWED[command].includes("text-file")) {
  if (!opt["text-file"]) usage("--text-file is required");
  try { text = fs.readFileSync(opt["text-file"] === "-" ? 0 : opt["text-file"], "utf8").replace(/\n+$/, ""); }
  catch (e) { usage(e.message); }
  if (!text.trim()) usage("the text is empty");
  if (text.length >= CUT) usage(`the text must be under ${CUT} characters`);
  // Line breaks were never tried in Skydive's field, where Return submits.
  if (/[\u0000-\u001f\u007f]/.test(text)) usage("the text must be one line without control characters");
}
const seconds = Number(opt.seconds ?? 60);
if (!(seconds >= 1 && seconds <= 90)) usage("--seconds takes 1 to 90");

// Runs on the Mac Skydive runs on, inside ocu.
const REMOTE = `
const { execFileSync } = await import("node:child_process");
${SHARED}
const jxa = s => execFileSync("/usr/bin/osascript", ["-l", "JavaScript", "-e", s], { timeout: 10000 }).toString().trim();
const sky = await cua.getApp(BUNDLE, { initialState: false });
const chat = await cua.getApp("com.openai.codex", { initialState: false }).catch(() => null);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const emit = v => nodeRepl.write("\\n${MARK}" + JSON.stringify(v) + "\\n");
const text = ${JSON.stringify(text ?? null)}, replyTo = ${JSON.stringify(replyTo)}, over = ${JSON.stringify(opt.over ?? null)};
// Under ocu's default budget a long chat can end a query before it reaches the sidebar button. A cut
// query counts as not read, also where it found something: that may be another button.
const ask = async (app, q) => {
  const r = await app.query({ ...q, maxNodes: 5000, limit: 100 });
  if (r.truncated) throw new Error("ocu cut the query short");
  return r.matches.map(({ index, role, title, value, bounds }) => ({ index, role, title, value, bounds }));
};
// The button beside the profile at the bottom of the sidebar: an icon 36 points wide, where the row of
// a chat or a project that names Skydive is far wider.
const sidebar = async () => {
  try {
    const icons = (await ask(chat, { role: "AXButton", text: "Skydive" })).filter(b => b.title && b.bounds?.w <= 48);
    return icons.sort((a, b) => b.bounds.y - a.bounds.y)[0];
  } catch { return undefined; }
};
const frontmost = () => {
  try { return jxa('ObjC.import("AppKit"); ObjC.unwrap($.NSWorkspace.sharedWorkspace.frontmostApplication.bundleIdentifier)'); } catch { return undefined; }
};
// While a task runs, ocu's own choice of window is Skydive's empty full-screen overlay, so the bar
// is found among the windows on screen: it is the one with a text field.
let bar = null;
const findBar = async () => {
  const ids = JSON.parse(jxa(\`ObjC.import("CoreGraphics");
    JSON.stringify(ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0)))
      .filter(w => w.kCGWindowOwnerName === "Skydive").map(w => w.kCGWindowNumber))\`));
  for (const id of [bar, ...ids].filter(id => ids.includes(id)))
    try { if ((await ask(sky, { role: "AXTextArea", windowId: id })).length) return id; } catch {}
  return null;
};
const read = async () => {
  const side = (await sidebar())?.title;
  try {
    bar = await findBar();
    if (!bar) return { window: null, sidebar: side, front: frontmost() };
    const at = role => ask(sky, { role, windowId: bar });
    return { window: bar, sidebar: side, areas: await at("AXTextArea"), buttons: await at("AXButton"), texts: await at("AXStaticText"), front: frontmost() };
  } catch (e) { return { error: e.message, sidebar: side, front: frontmost() }; }
};
`;

// The reads `body` emitted, and why there are none where ocu failed. ocu drops what a run emitted
// when it times out.
function remote(body, budget = 45) {
  const run = spawnSync("/bin/sh", ["-c", opt.ocu ?? `ocu js --timeout ${budget * 1000} -`], { input: REMOTE + body, encoding: "utf8", timeout: (budget + 15) * 1000, maxBuffer: 1 << 26 });
  const reads = [];
  for (const line of (run.stdout ?? "").split("\n"))
    if (line.startsWith(MARK)) try { reads.push(JSON.parse(line.slice(MARK.length))); } catch {}
  const reason = (run.error?.message || run.stderr || run.stdout || "ocu returned nothing").trim().slice(-400);
  return { reads, reason };
}
// For a command that has touched nothing yet, or whose only answer is the reading.
function need(body, budget) {
  const { reads, reason } = remote(body, budget);
  return reads.length ? reads : out({ exit: 9, status: "unavailable", reason });
}
const unread = reason => ({ bar: false, running: null, reason });
const readState = () => parse(need("emit(await read());")[0]);

if (command === "state") out({ exit: 0, status: "read", state: readState() });

if (command === "open") {
  // Reopening, as the Dock icon does, puts the cursor in the field. Activating the app alone leaves
  // a field that takes no text. Where Skydive was quit, the first call only launches it: its window
  // comes after some 11 s, behind, with no field, until it is reopened once more.
  // ChatGPT holds the button that stops a task, and is closed on a guest that has just started.
  const state = parse(need(`
    const launch = (...args) => { try { execFileSync("/usr/bin/open", args, { timeout: 15000 }); } catch {} return Date.now(); };
    if (!await sidebar()) launch("-g", "-b", "com.openai.codex");
    const end = Date.now() + 40000; let sent = launch("-b", BUNDLE), r, s;
    for (;;) {
      await sleep(1500); r = await read(); s = parse(r);
      if ((s.bar && s.frontmost && s.stop_button) || Date.now() >= end) break;
      if (!(s.bar && s.frontmost) && Date.now() - sent >= 6000) sent = launch("-b", BUNDLE);
    }
    emit(r);`, 90)[0]);
  const reason = !state.bar ? "bar_not_open" : !state.frontmost ? "not_frontmost" : !state.stop_button ? "stop_button_not_seen" : null;
  out(reason ? { exit: 6, status: "not_ready", reason, state } : { exit: 0, status: "open", state });
}

if (command === "fill") {
  // The text goes in within the run that looked, and only over the field as it was read. ocu can
  // report an error on a value that landed, so only the read after it counts.
  const [before, after] = need(`
    const r = await read(), s = parse(r); emit(r);
    if (!refusal(s, replyTo) && !kept(s, text, over)) {
      const [area] = await ask(sky, { role: "AXTextArea", windowId: bar });
      const typed = (area?.value ?? "") === s.draft;
      if (typed) { try { await sky.setValue(area.index, text); } catch {} await sleep(700); }
      emit({ ...await read(), typed });
    }`);
  const first = parse(before), state = after ? parse(after) : first;
  const reason = refusal(first, replyTo);
  if (reason) out({ exit: 6, status: "not_ready", reason, state });
  if (kept(first, text, opt.over) || after?.typed === false) out({ exit: 5, status: "draft_present", state });
  const block = blocked(state, text, replyTo);
  out(block ? { exit: 6, status: "not_ready", reason: block, state } : { exit: 0, status: "ready", state });
}

if (command === "submit") {
  let key, ran = false;
  if (opt.return) {
    const before = readState();
    const reason = blocked(before, text, replyTo);
    if (reason) out({ exit: 6, status: "not_ready", reason, state: before });
    ran = before.running === true;
    key = spawnSync("/bin/sh", ["-c", opt.return], { encoding: "utf8", timeout: 60000 });
  }
  // While the user's Return is awaited, a task or message that came over the text still in the bar ends
  // the wait, since a Return then would go to it. One such read can be the text just leaving.
  const wait = opt.return ? 12 : 90;
  const after = remote(`
    const end = Date.now() + ${wait * 1000}; let r, s, ran = ${ran}, strays = 0;
    do {
      if (r) await sleep(500);
      r = await read(); s = parse(r);
      if (took(s, replyTo, ran)) break;
      ran ||= s.running === true;
      strays = s.draft && refusal(s, replyTo) ? strays + 1 : 0;
    } while (Date.now() < end && (${Boolean(opt.return)} || strays < 2));
    emit({ ...r, ran });`, wait + 45);
  const state = after.reads.length ? parse(after.reads[0]) : unread(after.reason);
  if (took(state, replyTo, after.reads[0]?.ran)) out({ exit: 0, status: "submitted", state });
  if (key && key.status !== 0) out({ exit: 7, status: "return_failed", reason: (key.stderr || key.error?.message || `exit ${key.status}`).trim().slice(-400), state });
  out({ exit: 8, status: "submit_unconfirmed", state });
}

if (command === "watch") {
  // Ends after three reads in a row with no task, whatever text the bar still shows, or when a message
  // has stood unchanged for 8 s.
  const reads = need(`
    const end = Date.now() + ${seconds * 1000}; let last, since, quiet = 0;
    while (Date.now() < end) {
      const r = await read(), s = parse(r), k = JSON.stringify([s.running, s.message]);
      if (k !== last) { last = k; since = Date.now(); }
      const steady = Date.now() - since; emit({ ...r, steady });
      quiet = s.running === false ? quiet + 1 : 0;
      if (quiet >= 3 || (s.message && steady >= 8000)) break;
      await sleep(700);
    }`, seconds + 30);
  const states = reads.map(parse), state = states.at(-1);
  const quiet = states.length >= 3 && states.slice(-3).every(s => s.running === false);
  const status = quiet ? "idle"
    : state.message && reads.at(-1).steady >= 8000 ? "message_standing"
    : state.running === null ? "unreadable" : "running";
  out({ exit: status === "unreadable" ? 9 : 0, status, messages: [...new Set(states.map(s => s.message).filter(Boolean))], state });
}

if (command === "stop") {
  // ChatGPT's sidebar button is the one Stop that was seen to work from outside while Skydive acts.
  // It turns into the button that hides Skydive, so it is clicked once, and only under its Stop title.
  const { reads, reason } = remote(`
    emit(await read());
    const end = Date.now() + 8000; let clicked = false, r;
    do {
      const b = clicked ? null : await sidebar();
      if (b && new RegExp(STOPPABLE, "i").test(b.title)) { clicked = true; try { await chat.click(b.index); } catch {} }
      await sleep(1500); r = await read(); emit(r);
    } while (parse(r).running !== false && Date.now() < end);`);
  const states = reads.map(parse), state = states.length > 1 ? states.at(-1) : { ...(states[0] ?? unread()), running: states[0]?.running || null, reason };
  if (state.running !== false) out({ exit: 8, status: "stop_unconfirmed", state });
  out({ exit: 0, status: states.every(s => s.running === false) ? "already_idle" : "stopped", state });
}

if (command === "quit") {
  // The ordinary quit, which the app may refuse or ask about; it is never forced.
  const { reads, reason } = remote(`
    const apps = act => Number(jxa(\`ObjC.import("AppKit");
      const all = $.NSRunningApplication.runningApplicationsWithBundleIdentifier("\${BUNDLE}");
      for (let i = 0; \${act} && i < all.count; i++) all.objectAtIndex(i).terminate;
      String(all.count)\`));
    const ran = apps(true), end = Date.now() + 10000; let left = ran;
    while (left !== 0 && Date.now() < end) { await sleep(1000); left = apps(false); }
    emit({ ran, left });`);
  if (reads[0]?.left !== 0) out({ exit: 8, status: "quit_unconfirmed", reason: reads.length ? "Skydive still runs" : reason });
  out({ exit: 0, status: reads[0].ran ? "quit" : "already_quit" });
}
