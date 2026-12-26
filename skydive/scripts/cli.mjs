// Entry point behind scripts/skydive. Prints one JSON object; its "exit" is the exit code.
// It reports what it did, what the bar's field and the frontmost app read as, and what Skydive's own
// record of a request says: taken, and ended. Whether a task asks something, a screenshot shows.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";

const MARK = "@@SKYDIVE ";
const CUT = 1000; // an ocu query cuts a field's value there, so one that long cannot be checked
const HOST = "ocu js --timeout 120000 -";
const PLAIN = `"${process.execPath}" --input-type=module -`; // what quit --host runs in
const USAGE = `usage: skydive state  <where>
       skydive open   <where>
       skydive fill   <where> --text-file <path|-> [--over <path>]
       skydive submit <where> --text-file <path|->
       skydive task   --ocu <command> --text-file <path|-> --after <n> [--wait <seconds>]
       skydive quit   <where>
<where> is one of
  --ocu <command>   a guest: runs ocu JavaScript from stdin in it; a run takes up to 120 s
  --host            the user's own Mac: runs it with "${HOST}", unless --ocu says otherwise, and
                    reads none of the records Skydive keeps; submit presses a key of this Mac there,
                    which goes to the app in front, and quit goes without ocu, so neither takes
                    an --ocu beside it
--over <path>       holds the text in the bar that the new one replaces
--after <n>         as submit printed it: the last record there was before that text's Return
--wait <seconds>    goes on reading for so many seconds, at most 60, until the record of that text has ended`;

const out = obj => {
  fs.writeSync(1, JSON.stringify({ ok: obj.exit === 0, ...obj }) + "\n");
  process.exit(obj.exit);
};
const usage = reason => out({ exit: 2, status: "usage", reason, usage: USAGE });

const [command, ...rest] = process.argv.slice(2);
if (command === "--help") { console.log(USAGE); process.exit(0); }
const ALLOWED = { state: [], open: [], fill: ["text-file", "over"], submit: ["text-file"], task: ["text-file", "after", "wait"], quit: [] };
if (!Object.hasOwn(ALLOWED, command ?? "")) usage("unknown command");
const opt = {};
for (let i = 0; i < rest.length; i += 2) {
  if (rest[i] === "--host") {
    if (command === "task") usage("task reads the records, so it takes no --host");
    opt.host = true; i--; continue;
  }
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
if (command === "task" && !/^\d{1,16}$/.test(opt.after ?? "")) usage("--after takes the number submit printed");
// It is counted inside a run, which has 120 s in all; a busy guest took 55 s of one besides the wait.
if (!/^\d+$/.test(opt.wait ?? "0") || Number(opt.wait ?? 0) > 60) usage("--wait takes 0 to 60 seconds");
const wait = Number(opt.wait ?? 0);

if (!opt.ocu && !opt.host) usage("--ocu or --host is required");
// The key is this Mac's own, so it never goes with an ocu that may reach elsewhere: a stand-in's included,
// which brings one for the key too.
const KEY_STAND_IN = process.env.SKYDIVE_KEY_STAND_IN || null;
if (command === "submit" && opt.host && opt.ocu && !KEY_STAND_IN) usage("submit --host presses a key of this Mac, so it takes no --ocu");
// The Skydive that quit ends there is this Mac's too. It goes without ocu: with the user away, one that
// does not answer would leave the screen going out.
const QUIT_STAND_IN = process.env.SKYDIVE_QUIT_STAND_IN || null;
if (command === "quit" && opt.host && opt.ocu && !QUIT_STAND_IN) usage("quit --host quits the Skydive of this Mac without ocu, so it takes no --ocu");

// All parts run on the Mac Skydive runs on, inside ocu but for quit --host. This one calls nothing of ocu's.
const BASE = `
const { execFileSync } = await import("node:child_process");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const emit = v => (typeof nodeRepl === "undefined" ? process.stdout : nodeRepl).write("\\n${MARK}" + JSON.stringify(v) + "\\n");
const BUNDLE = "com.openai.sky.dive";
const jxa = s => execFileSync("/usr/bin/osascript", ["-l", "JavaScript", "-e", s], { timeout: 10000 }).toString().trim();
// How many Skydives run, asked to quit first where \`act\`; null where a busy Mac did not say.
const apps = act => { try { return Number(jxa(\`ObjC.import("AppKit");
  const all = $.NSRunningApplication.runningApplicationsWithBundleIdentifier("\${BUNDLE}");
  for (let i = 0; \${act} && i < all.count; i++) all.objectAtIndex(i).terminate;
  String(all.count)\`)); } catch { return null; } };
`;
// This one needs no Skydive: it reads the store Skydive keeps of its tasks, which OpenAI documents nowhere.
// Of the records there, the content is looked at only in those that came after a given one, and returned
// only of those whose request is exactly `text`.
const RECORDS = `
let store = null;
const rows = async sql => {${opt.host ? '\n  throw new Error("not read on the user\'s own Mac");' : ""}
  const ask = q => JSON.parse(execFileSync("/usr/bin/sqlite3", ["-readonly", "-json", store, q], { timeout: 5000, stdio: ["ignore", "pipe", "pipe"] }).toString().trim() || "[]");
  if (!store) {
    const root = (await import("node:os")).homedir() + "/Library/Application Support/com.openai.sky.dive/Tasks";
    const found = (await import("node:fs")).readdirSync(root).filter(n => /^[0-9a-f]{64}$/.test(n));
    if (found.length !== 1) throw new Error("expected one task store, found " + found.length);
    store = root + "/" + found[0] + "/primary.sqlite3";
    let version;
    try { version = ask("PRAGMA user_version")[0].user_version; } catch (e) { store = null; throw e; }
    if (version !== 4) { store = null; throw new Error("the task store has version " + version + ", not 4"); }
  }
  return ask(sql);
};
const last = async () => (await rows("SELECT coalesce(max(id), 0) AS id, (SELECT record FROM tasks WHERE 0) AS shape FROM tasks"))[0].id;
// The same text can have more than one record there, and it has ended when each of them has.
const ended = r => r.state === "done" && r.reason !== "paused";
const recordOf = async after => {
  const found = (await rows("SELECT json_remove(CAST(record AS TEXT), '$.request') AS record FROM tasks WHERE id > " + after + " AND json_type(CAST(record AS TEXT), '$.request') = 'text' AND json_extract(CAST(record AS TEXT), '$.request') = CAST(X'${Buffer.from(text ?? "").toString("hex")}' AS TEXT) ORDER BY id")).map(r => JSON.parse(r.record));
  if (found.some(r => typeof r.state !== "string")) throw new Error("the record has no state");
  const r = found.find(r => !ended(r)) ?? found.at(-1);
  return r ? { ...r, ended: ended(r) } : null;
};
const why = e => e.message.trim().slice(-200);
const readable = async () => { try { await last(); return { records: true }; } catch (e) { return { records: false, records_reason: why(e) }; } };
`;
const BAR = `
const PLACEHOLDER = "Control computer", text = ${JSON.stringify(text)}, over = ${JSON.stringify(over)};
const sky = await cua.getApp(BUNDLE, { initialState: false });
// While a task runs, ocu's own choice of window is Skydive's empty full-screen overlay, so the bar
// is found among the windows on screen: it is the one with a text field.
const windows = () => JSON.parse(jxa(\`ObjC.import("CoreGraphics");
    JSON.stringify(ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0)))
      .filter(w => w.kCGWindowOwnerName === "Skydive").map(w => w.kCGWindowNumber))\`));
// A busy Mac answers a query with part of a window, so where no field is read it is asked again, up to so many tries.
const find = async (tries = 1) => {
  for (;;) {
    const ids = windows(); let failed = null;
    for (const windowId of ids) try {
      const { matches: [field] } = await sky.query({ role: "AXTextArea", windowId });
      if (field) return { windowId, field };
    } catch (e) { failed = e; } // the overlay can close between the list and its query
    if (!ids.length || --tries <= 0) { if (failed) throw failed; return null; }
    await sleep(700);
  }
};
const frontmost = () => jxa('ObjC.import("AppKit"); ObjC.unwrap($.NSWorkspace.sharedWorkspace.frontmostApplication.bundleIdentifier)');
// Which app is in front is read first: the bar is then the last thing looked at before a Return.
const look = async tries => {
  let front = null;
  try {
    front = frontmost();
    const bar = await find(tries);
    if (!bar) throw new Error("no bar with a text field on screen");
    const { matches, truncated } = await sky.query({ role: "AXStaticText", windowId: bar.windowId });
    const waiting = truncated || matches.some(t => (t.value ?? t.title) === PLACEHOLDER); // a cut query shows no absence
    const draft = bar.field.value ?? "";
    // The placeholder stays listed while the bar has not taken the text in, even where the field's
    // value reads as the text: the cursor was not in the field when the text came.
    return { bar: true, front, frontmost: front === BUNDLE, draft, accepted: Boolean(draft) && !waiting };
  } catch (e) { return { bar: false, front, reason: e.message }; }
};
// Why Return must not be pressed now, or null. In a guest it does not matter which app is in front: the
// key is posted to Skydive itself, and during a task the app being worked comes back to the front.
const blocked = s => !s.bar ? "bar_not_open" : s.draft !== text ? "draft_differs" : !s.accepted ? "draft_not_accepted" : null;
`;

// What \`body\` emitted last, or why there is nothing. ocu drops what a run emitted when it times out.
// The --ocu command may take 120 s, a wait in a busy guest's queue included; two runs fit in 300 s.
function remote(body, prelude = RECORDS + BAR, by = opt.ocu ?? HOST) {
  const run = spawnSync("/bin/sh", ["-c", by], { input: BASE + prelude + body, encoding: "utf8", timeout: 125000, maxBuffer: 1 << 26 });
  const line = (run.stdout ?? "").split("\n").filter(l => l.startsWith(MARK)).at(-1);
  if (line) try { return { value: JSON.parse(line.slice(MARK.length)) }; } catch {} // cut off on its way
  // The error can stand before a whole help text, or after a wrapper's line and ocu's preamble.
  const said = [run.error?.message, run.stderr, run.stdout].map(t => t?.trim()).filter(Boolean).join(": ") || "it returned nothing";
  return { reason: said.length > 500 ? said.slice(0, 250) + " … " + said.slice(-250) : said };
}
// For a command that has touched nothing yet, or whose only answer is the reading.
const need = (...args) => {
  const { value, reason } = remote(...args);
  return value ?? out({ exit: 9, status: "unavailable", reason });
};

if (command === "state") out({ exit: 0, status: "read", state: need("emit({ ...await look(5), ...await readable() });") });

if (command === "open") {
  // Reopening, as the Dock icon does, puts the cursor in the field. Activating the app alone leaves
  // a field that takes no text. Where Skydive was quit, the first call only launches it: its window
  // comes after some 10 s, behind, and it is reopened once more. While a task works, the app it works in
  // is in front again a second or two later, the cursor staying in the field: having been in front since
  // the last launch is enough. On the user's own Mac it has to stand in front, where submit's key goes, and
  // it is launched once, since the user can have quit it.
  const { s: state, fronted } = need(`
    const launch = () => { try { execFileSync("/usr/bin/open", ["-b", BUNDLE], { timeout: 15000 }); } catch {} return Date.now(); };
    // A window that goes on without its field shows it once the app has been hidden and shown again. That
    // is done only to a Skydive this run has started: one that ran before can be at work on a task.
    const off = apps(false) === 0;
    const hide = async () => { try { jxa(\`ObjC.import("AppKit"); $.NSRunningApplication.runningApplicationsWithBundleIdentifier("\${BUNDLE}").objectAtIndex(0).hide\`); } catch {} await sleep(400); };
    const end = Date.now() + 60000; let sent = launch(), shown = null, fronted = false, s;
    for (;;) {
      for (const till = Date.now() + 1500; Date.now() < till; await sleep(100)) try { fronted ||= frontmost() === BUNDLE; } catch {}
      s = await look(); fronted = ${opt.host ? "" : "fronted || "}Boolean(s.frontmost);
      const now = Date.now();
      if ((s.bar && fronted) || now >= end) break;
      try { shown = windows().length ? shown ?? Date.now() : null; } catch {}
      // Reopened while it starts, Skydive can go down again: once its field is there, or its window
      // has stood for 10 s without one, or nothing has come for 30 s.
      const stuck = !s.bar && shown && Date.now() - shown >= 10000;
      if (now - sent >= 3000 && (s.bar || stuck || now - sent >= 30000)) { ${opt.host ? "break; " : ""}if (off && stuck) await hide(); sent = launch(); shown = null; fronted = false; }
    }
    emit({ s, fronted });`);
  // In a run of its own, since the one above may take all the time a run has.
  const { value: records, reason: records_reason } = remote("emit(await readable());", RECORDS);
  Object.assign(state, records ?? { records: false, records_reason });
  out(state.bar && fronted ? { exit: 0, status: "open", state } : { exit: 6, status: "not_ready", reason: state.bar ? "not_frontmost" : "bar_not_open", state });
}

if (command === "fill") {
  // ocu can report an error on a value that landed, so only the read after it counts.
  const { kept, reason, state } = need(`
    const other = s => Boolean(s.draft) && s.draft !== text && s.draft !== over;
    let s = await look(5); const kept = other(s);
    if (s.bar && !kept) {
      const bar = await find(5);
      if ((bar?.field.value ?? "") === s.draft) { try { await sky.setValue(bar.field.index, text); } catch {} await sleep(700); }
      s = await look(5);
    }
    emit({ state: s, kept: kept || other(s), reason: blocked(s) });`);
  if (kept) out({ exit: 5, status: "draft_present", state });
  out(reason ? { exit: 6, status: "not_ready", reason, state } : { exit: 0, status: "ready", state });
}

if (command === "submit" && opt.host) {
  const began = Date.now();
  const { state: before, reason } = need(`
    const s = await look(5);
    emit({ state: s, reason: blocked(s) ?? (s.frontmost ? null : "not_frontmost") });`);
  if (reason) out({ exit: 6, status: "not_ready", reason, state: before });
  // A key as the keyboard makes it, once: it goes to the app in front, so that is read right before. It is
  // made here and not through ocu, whose child processes may post none.
  const key = `
    ObjC.import("AppKit"); ObjC.import("CoreGraphics");
    ObjC.bindFunction("CGPreflightPostEventAccess", ["bool", []]);
    const post = down => { const e = $.CGEventCreateKeyboardEvent($(), 36, down); $.CGEventSetFlags(e, 0); $.CGEventPost($.kCGHIDEventTap, e); delay(0.05); };
    const front = () => ObjC.unwrap($.NSWorkspace.sharedWorkspace.frontmostApplication.bundleIdentifier);
    !$.CGPreflightPostEventAccess() ? "no_key_permission" : front() !== "com.openai.sky.dive" ? "not_frontmost"
      : Date.now() > ${began + 30000} ? "too_late" : (post(true), post(false), "pressed");`;
  const run = spawnSync("/bin/sh", ["-c", KEY_STAND_IN ?? "/usr/bin/osascript -l JavaScript -"], { input: key, encoding: "utf8", timeout: 15000 });
  const said = (run.stdout ?? "").trim();
  if (["no_key_permission", "too_late", "not_frontmost"].includes(said)) out({ exit: 6, status: "not_ready", reason: said, state: before });
  const { value: state, reason: unread } = remote(`
    const end = Date.now() + 8000; let s;
    do { await sleep(500); s = await look(); } while (!(s.bar && s.draft !== text) && Date.now() < end);
    emit(s.bar ? s : await look(5));`);
  if (said !== "pressed") out({ exit: 7, status: "unconfirmed", reason: `whether Return was pressed is unknown: ${[run.error?.message, run.stderr, said].map(t => t?.trim()).filter(Boolean).join(": ") || "no answer"}`, state });
  if (!state?.bar) out({ exit: 7, status: "unconfirmed", reason: unread ?? state.reason, state });
  if (state.draft === text) out({ exit: 7, status: "not_taken", state });
  out(state.draft ? { exit: 7, status: "unconfirmed", reason: "the bar holds another text", state } : { exit: 0, status: "sent", state });
}

if (command === "submit") {
  // In a run of its own: nothing slow then stands between the last look at the bar and the Return, and
  // the number is there to follow the text by even where the run that presses gives no answer.
  const began = Date.now();
  const { now, unread, ...known } = need("try { emit({ after: await last(), now: Date.now() }); } catch (e) { emit({ unread: why(e), now: Date.now() }); }", RECORDS);
  const { value, reason } = remote(`
    const after = ${known.after ?? null}, { existsSync, mkdirSync } = await import("node:fs");
    // The --ocu command may send a run again whose result it took for a failure: the mark tells that run
    // that the Return has gone.
    const mark = (await import("node:os")).tmpdir() + "/skydive-${randomUUID()}", again = existsSync(mark);
    const before = again ? null : await look(5);
    // Neither run, left waiting in the guest, is to bring the Return long after the look at the screen
    // that allowed it. The time is the guest's clock, less what the run before took.
    const reason = again ? null : blocked(before) ?? (Date.now() > ${now + 30000 - (Date.now() - began)} ? "too_late" : null);
    if (reason) emit({ reason, state: before });
    else {
      let pressing = null, reading = null, task = null, s = null;
      emit({ pressed: true, state: { bar: false, reason: "the run ended before the bar was read again" } });
      // Once and never again: a second Return could accept a prompt that has come up since.
      if (!again) { mkdirSync(mark); try { await sky.pressKey("Return"); } catch (e) { pressing = why(e); } }
      // The record can come seconds after the field has emptied. Without records the field is all there is.
      const end = Date.now() + (after === null ? 5000 : 20000);
      for (;;) {
        await sleep(500);
        if (after === null) s = await look();
        else try { task = await recordOf(after); } catch (e) { reading = why(e); }
        if (task || reading || (s?.bar && s.draft !== text) || Date.now() >= end) break;
      }
      emit({ pressed: true, task, reading, pressing, state: s ?? await look(5) });
    }`);
  const failed = unread ?? value?.reading, unreadable = failed && `the records could not be read: ${failed}`;
  // Not answered at all, the run may still have pressed.
  if (!value) out({ exit: 7, status: "unconfirmed", reason: unreadable ?? reason, ...known });
  const { pressed, task, pressing, state } = value;
  if (!pressed) out({ exit: 6, status: "not_ready", reason: value.reason, state });
  // Whichever Return on this text made the record, Skydive has the text.
  if (task) out({ exit: 0, status: "taken", ...known, task, state });
  if (unreadable) out({ exit: 7, status: "unconfirmed", reason: unreadable, ...known, state });
  if (state.draft === text) out({ exit: 7, status: "not_taken", reason: pressing ?? undefined, ...known, state });
  out({ exit: 7, status: "unconfirmed", reason: pressing ?? state.reason ?? "the field changed and no record of the text came", ...known, state });
}

if (command === "task") {
  const { task, unread } = need(`
    const end = Date.now() + ${wait * 1000}; let task = null, unread = null;
    for (;;) {
      try { task = await recordOf(${Number(opt.after)}); } catch (e) { unread = why(e); }
      if (unread || task?.ended || Date.now() >= end) break;
      await sleep(1000);
    }
    emit({ task, unread });`, RECORDS);
  if (unread) out({ exit: 9, status: "records_unreadable", reason: unread });
  out(task ? { exit: 0, status: "read", task } : { exit: 4, status: "no_record" });
}

if (command === "quit") {
  // The ordinary quit, which the app may refuse or ask about; it is never forced.
  // Gone is only what both the system's list of apps and that of its processes no longer have.
  const { value, reason } = remote(`
    const listed = () => { try { execFileSync("/usr/bin/pgrep", ["-x", "Skydive"], { timeout: 5000 }); return true; } catch (e) { return e.status === 1 ? false : null; } };
    // A busy Mac can leave a call unanswered, and a Skydive that starts can be in one list and not yet in the
    // other, so it is asked again until one call has reached it.
    const end = Date.now() + 20000; let asked = false, ran = false, runs = null;
    for (;;) {
      const count = apps(!asked), found = listed();
      asked ||= count > 0; ran ||= count > 0 || found === true;
      runs = count > 0 || found ? true : count === 0 && found === false ? false : runs;
      if (runs === false || Date.now() >= end) break;
      await sleep(1000);
    }
    emit({ ran, runs });`, "", opt.host ? QUIT_STAND_IN ?? PLAIN : opt.ocu);
  if (value?.runs !== false) out({ exit: 8, status: "quit_unconfirmed", reason: !value ? reason : value.runs === null ? "the Mac did not say whether Skydive runs" : "Skydive ran when last seen" });
  out({ exit: 0, status: value.ran ? "quit" : "already_quit" });
}
