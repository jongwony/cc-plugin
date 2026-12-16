// Entry point behind scripts/skydive. Prints one JSON object; its "exit" is the exit code.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { BUNDLE, STOPPABLE, blocked, parse } from "./state.mjs";

const MARK = "@@SKYDIVE ";
const MAX_CHARS = 1000; // ocu bounds a field's value there, so a longer draft cannot be checked
const USAGE = `usage: skydive state
       skydive open
       skydive fill   --text-file <path|->
       skydive submit --text-file <path|-> --return <command>
       skydive watch  [--seconds <1-90>]
       skydive stop
--ocu <command>     runs ocu JavaScript from stdin on the Mac Skydive runs on
                    (default: ocu js --timeout 120000 -)
--return <command>  presses Return once on that Mac`;

const out = obj => {
  fs.writeSync(1, JSON.stringify({ ok: obj.exit === 0, ...obj }) + "\n");
  process.exit(obj.exit);
};
const usage = reason => out({ exit: 2, status: "usage", reason, usage: USAGE });

const [command, ...rest] = process.argv.slice(2);
if (command === "--help") { console.log(USAGE); process.exit(0); }
const ALLOWED = { state: [], open: [], fill: ["text-file"], submit: ["text-file", "return"], watch: ["seconds"], stop: [] };
if (!Object.hasOwn(ALLOWED, command ?? "")) usage("unknown command");
const opt = {};
for (let i = 0; i < rest.length; i += 2) {
  const name = rest[i].replace(/^--/, "");
  if (!rest[i].startsWith("--") || ![...ALLOWED[command], "ocu"].includes(name)) usage(`unexpected ${rest[i]}`);
  if (rest[i + 1] === undefined) usage(`${rest[i]} needs a value`);
  opt[name] = rest[i + 1];
}

let text;
if (ALLOWED[command].includes("text-file")) {
  if (!opt["text-file"]) usage("--text-file is required");
  try { text = fs.readFileSync(opt["text-file"] === "-" ? 0 : opt["text-file"], "utf8").replace(/\n+$/, ""); }
  catch (e) { usage(e.message); }
  if (!text.trim()) usage("the text is empty");
  if (text.length > MAX_CHARS) usage(`the text is over ${MAX_CHARS} characters`);
  // Line breaks were never tried in Skydive's field, where Return submits.
  if (/[\u0000-\u001f\u007f]/.test(text)) usage("the text must be one line without control characters");
}
if (command === "submit" && !opt.return) usage("submit needs --return; without one, the user presses Return");
const seconds = Number(opt.seconds ?? 60);
if (!(seconds >= 1 && seconds <= 90)) usage("--seconds takes 1 to 90");

// Runs on the Mac Skydive runs on, inside ocu.
const REMOTE = `
const { execFileSync } = await import("node:child_process");
const jxa = s => execFileSync("/usr/bin/osascript", ["-l", "JavaScript", "-e", s], { timeout: 10000 }).toString().trim();
const sky = await cua.getApp("${BUNDLE}", { initialState: false });
const chat = await cua.getApp("com.openai.codex", { initialState: false }).catch(() => null);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const emit = v => nodeRepl.write("\\n${MARK}" + JSON.stringify(v) + "\\n");
const text = ${JSON.stringify(text ?? null)}, stoppable = new RegExp("${STOPPABLE}", "i");
const ask = async (app, q) => ((await app.query(q)).matches ?? []).map(({ index, role, title, value, bounds }) => ({ index, role, title, value, bounds }));
const sidebar = async () => {
  try { return (await ask(chat, { role: "AXButton", text: "Skydive" })).find(b => b.title); } catch { return undefined; }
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
    if (!bar) return { window: null, sidebar: side };
    const at = role => ask(sky, { role, windowId: bar });
    return { window: bar, sidebar: side, areas: await at("AXTextArea"), buttons: await at("AXButton"), texts: await at("AXStaticText"),
      front: jxa('ObjC.import("AppKit"); ObjC.unwrap($.NSWorkspace.sharedWorkspace.frontmostApplication.bundleIdentifier)') };
  } catch (e) { return { error: e.message, sidebar: side }; }
};
`;

function remote(body) {
  const run = spawnSync("/bin/sh", ["-c", opt.ocu ?? "ocu js --timeout 120000 -"], { input: REMOTE + body, encoding: "utf8", timeout: 150000, maxBuffer: 1 << 26 });
  const lines = (run.stdout ?? "").split("\n").filter(l => l.startsWith(MARK)).map(l => JSON.parse(l.slice(MARK.length)));
  if (!lines.length) out({ exit: 9, status: "unavailable", reason: (run.error?.message || run.stderr || run.stdout || "ocu returned nothing").trim().slice(-400) });
  return lines;
}
const readState = () => parse(remote("emit(await read());")[0]);

if (command === "state") out({ exit: 0, status: "read", state: readState() });

if (command === "open") {
  // Reopening, as the Dock icon does, puts the cursor in the field. Activating the app alone leaves
  // a field that takes no text.
  const state = parse(remote(`execFileSync("/usr/bin/open", ["-b", "${BUNDLE}"], { timeout: 15000 }); await sleep(1500); emit(await read());`)[0]);
  out(state.bar && state.frontmost ? { exit: 0, status: "open", state } : { exit: 4, status: state.bar ? "not_frontmost" : "bar_not_open", state });
}

if (command === "fill") {
  const before = readState();
  if (!before.bar) out({ exit: 4, status: "bar_not_open", state: before });
  if (before.draft && before.draft !== text) out({ exit: 5, status: "draft_present", state: before });
  // ocu can report an error on a value that landed, so only the read after it counts.
  const state = parse(remote(`
    bar = await findBar(); const [area] = await ask(sky, { role: "AXTextArea", windowId: bar });
    try { await sky.setValue(area.index, text); } catch {}
    await sleep(700); emit(await read());`)[0]);
  const reason = blocked(state, text);
  out(reason ? { exit: 6, status: "not_ready", reason, state } : { exit: 0, status: "ready", state });
}

if (command === "submit") {
  const before = readState();
  const reason = blocked(before, text);
  if (reason) out({ exit: 6, status: "not_ready", reason, state: before });
  const key = spawnSync("/bin/sh", ["-c", opt.return], { encoding: "utf8", timeout: 60000 });
  const state = parse(remote(`
    let r; for (let i = 0; i < 20; i++) { r = await read(); if (r.window && r.areas[0]?.value !== text) break; await sleep(500); }
    emit(r);`)[0]);
  if (state.bar && state.draft !== text) out({ exit: 0, status: "submitted", state });
  if (key.status !== 0) out({ exit: 7, status: "return_failed", reason: (key.stderr || key.error?.message || `exit ${key.status}`).trim().slice(-400), state });
  out({ exit: 8, status: "submit_unconfirmed", state });
}

if (command === "watch") {
  // Ends when no task runs, or when a running task's message has stood unchanged for 8 s.
  const reads = remote(`
    const end = Date.now() + ${seconds * 1000}; let last, since, idle = 0;
    while (Date.now() < end) {
      const r = await read(), k = JSON.stringify([r.window, r.sidebar, r.texts?.map(t => t.value), r.buttons?.map(b => b.bounds?.w)]);
      if (k !== last) { last = k; since = Date.now(); }
      emit({ ...r, steady: Date.now() - since });
      const busy = stoppable.test(r.sidebar ?? "") || r.buttons?.some(b => b.title === "Stop Skydive" && b.bounds?.w >= 16);
      idle = busy ? 0 : idle + 1;
      if (idle >= 3 || (busy && (r.texts ?? []).length > 1 && Date.now() - since >= 8000)) break;
      await sleep(700);
    }`).map(r => ({ ...parse(r), steady: r.steady }));
  const { steady, ...state } = reads.at(-1);
  const status = !state.running ? (state.bar ? "idle" : "bar_not_open") : state.message && steady >= 8000 ? "message_standing" : "running";
  out({ exit: 0, status, messages: [...new Set(reads.map(s => s.message).filter(Boolean))], state });
}

if (command === "stop") {
  // ChatGPT's sidebar button is the one Stop that was seen to work from outside while Skydive acts.
  const [before, state] = remote(`
    emit(await read()); const b = await sidebar();
    if (b && stoppable.test(b.title)) { try { await chat.click(b.index); } catch {} await sleep(2500); }
    emit(await read());`).map(parse);
  if (!before.running) out({ exit: 0, status: "already_idle", state });
  out(state.running ? { exit: 8, status: "stop_unconfirmed", state } : { exit: 0, status: "stopped", state });
}
