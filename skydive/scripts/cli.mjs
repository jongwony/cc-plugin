// Entry point behind scripts/skydive. Prints one JSON object; its "exit" is the exit code.
// It reports what it did, what the bar's field and the frontmost app read as, and what Skydive's own
// record of a request says: taken, and ended. Whether a task asks something, a screenshot shows.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";

const MARK = "@@SKYDIVE ";
const CUT = 1000; // an ocu query cuts a field's value there, so one that long cannot be checked
const HOST = "ocu js --timeout 120000 -";
const PLAIN = `"${process.execPath}" --input-type=module -`; // for what needs no ocu: a stuck one must not hold it up
const USAGE = `usage: skydive state  <where>
       skydive open   <where>
       skydive fill   <where> --text-file <path|-> [--over <path>]
       skydive submit <where> --text-file <path|->
       skydive task   --ocu <command> --text-file <path|-> --after <n> [--wait <seconds>]
       skydive quit   <where>
<where> is one of
  --ocu <command>   a guest: runs ocu JavaScript from stdin in it; a run takes up to 120 s
  --host            the user's own Mac: runs it with "${HOST}", unless --ocu says otherwise (quit
                    without ocu), reads none of the records Skydive keeps, and but for quit stops
                    once the Mac is locked
--over <path>       holds the text in the bar that the new one replaces
--after <n>         as submit printed it: the last record there was before that text's Return
--wait <seconds>    returns when the record of that text has ended, or after so many seconds, at most 90`;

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
if (command === "task") {
  if (!/^\d{1,16}$/.test(opt.after ?? "")) usage("--after takes the number submit printed");
  if (!/^\d+$/.test(opt.wait ?? "0") || Number(opt.wait ?? 0) > 90) usage("--wait takes 0 to 90 seconds");
}

if (!opt.ocu && !opt.host) usage("--ocu or --host is required");

// All three parts run on the Mac Skydive runs on, inside ocu. This one needs no Skydive: it reads the
// store Skydive keeps of its tasks, which OpenAI documents nowhere. Of the records there, the content is
// looked at only in those that came after a given one, and returned only of those whose request is
// exactly `text`.
const RECORDS = `
const { execFileSync } = await import("node:child_process");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const emit = v => (typeof nodeRepl === "undefined" ? process.stdout : nodeRepl).write("\\n${MARK}" + JSON.stringify(v) + "\\n");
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
// The app from outside its windows. Nothing here goes through ocu's app calls, one of which can open a
// locked Mac.
const APP = `
const BUNDLE = "com.openai.sky.dive";
const jxa = s => execFileSync("/usr/bin/osascript", ["-l", "JavaScript", "-e", s], { timeout: 10000 }).toString().trim();
// How many Skydives run, asked to quit first where \`act\`; null where the Mac did not say.
const apps = act => { try { return Number(jxa(\`ObjC.import("AppKit");
  const all = $.NSRunningApplication.runningApplicationsWithBundleIdentifier("\${BUNDLE}");
  for (let i = 0; \${act} && i < all.count; i++) all.objectAtIndex(i).terminate;
  String(all.count)\`)); } catch { return null; } };
// Without a session that has a screen it reads "null", and that, or no answer twice, is no unlocked Mac.
const unlocked = () => { for (let i = 0; i < 2; i++) try { return jxa(\`ObjC.import("CoreGraphics"); (session => session ? Boolean(ObjC.deepUnwrap(ObjC.castRefToObject(session)).CGSSessionScreenIsLocked) : "null")($.CGSessionCopyCurrentDictionary())\`) === "false"; } catch {} return false; };
let locked = false, returned = false;
`;
const BAR = `
const PLACEHOLDER = "Control computer", text = ${JSON.stringify(text)}, over = ${JSON.stringify(over)};
// Every call of the app goes through here: on the user's own Mac, none once it is locked. Reading the
// lock can take seconds there, so a call that has a time limit is held to it after that.
const app = async (act, by) => {${opt.host ? '\n  locked ||= !unlocked(); if (locked) throw new Error("this Mac is locked");\n  if (Date.now() > by) throw new Error("too_late");\n ' : ""} return act(); };
const skydive = await app(() => cua.getApp(BUNDLE, { initialState: false }));
const sky = {
  query: q => app(() => skydive.query(q)),
  setValue: (index, value) => app(() => skydive.setValue(index, value)),
  pressKey: (key, by) => app(() => { returned = true; return skydive.pressKey(key); }, by),
};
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
    // The placeholder stays listed while the bar has not taken the text in, even where the field's
    // value reads as the text: the cursor was not in the field when the text came.
    return { bar: true, front, frontmost: front === BUNDLE, draft, accepted: Boolean(draft) && !waiting };
  } catch (e) {
    if (locked) throw e;
    let front = null;
    try { front = frontmost(); } catch {}
    return { bar: false, front, reason: e.message };
  }
};
// Why Return must not be pressed now, or null. Which app is in front does not matter: the key is
// posted to Skydive itself, and during a task the app being worked comes back to the front.
const blocked = s => !s.bar ? "bar_not_open" : s.draft !== text ? "draft_differs" : !s.accepted ? "draft_not_accepted" : null;
`;

// What \`body\` emitted last, or why there is nothing. ocu drops what a run emitted when it times out.
// With \`bar\` it can use the bar, for which the app is called. Whatever such a run emitted, a lock it met
// is its last answer.
function remote(body, budget = 45, bar = true) {
  const guarded = `try {${BAR + body}\n} catch (e) { if (!locked) throw e; }\nif (locked) emit({ locked, returned });`;
  const run = spawnSync("/bin/sh", ["-c", opt.ocu ?? (bar ? HOST : PLAIN)], { input: RECORDS + APP + (bar ? guarded : body), encoding: "utf8", timeout: (budget + 15) * 1000, maxBuffer: 1 << 26 });
  const line = (run.stdout ?? "").split("\n").filter(l => l.startsWith(MARK)).at(-1);
  let value;
  if (line) try { value = JSON.parse(line.slice(MARK.length)); } catch {} // cut off on its way
  if (value?.locked) out({ exit: 9, status: "locked", reason: "this Mac is locked, or did not say that it is not; Skydive was not called after that, " + (value.returned ? "but the Return had been sent" : "and no Return was sent") });
  if (value) return { value };
  return { reason: ([run.error?.message, run.stderr].filter(Boolean).join(": ") || run.stdout || "ocu returned nothing").trim().slice(-400) };
}
// For a command that has touched nothing yet, or whose only answer is the reading.
const need = (...args) => {
  const { value, reason } = remote(...args);
  return value ?? out({ exit: 9, status: "unavailable", reason });
};

if (command === "state") out({ exit: 0, status: "read", state: need("emit({ ...await look(), ...await readable() });") });

if (command === "open") {
  // Reopening, as the Dock icon does, puts the cursor in the field. Activating the app alone leaves
  // a field that takes no text. Where Skydive was quit, the first call only launches it: its window
  // comes after some 10 s, behind, and it is reopened once more. While a task works, the app it works in
  // is in front again a second or two later, the cursor staying in the field: having been in front since
  // the last launch is enough.
  const { s: state, fronted, gone } = need(`
    const launch = () => { try { execFileSync("/usr/bin/open", ["-b", BUNDLE], { timeout: 15000 }); } catch {} return Date.now(); };
    // On the user's own Mac one that ran and is gone was quit by the user, and stays so.
    const ran = ${Boolean(opt.host)} && apps(false) > 0; let gone = false;
    const end = Date.now() + 60000; let sent = launch(), shown = null, fronted = false, s;
    for (;;) {
      for (const till = Date.now() + 1500; Date.now() < till; await sleep(100)) try { fronted ||= frontmost() === BUNDLE; } catch {}
      s = await look(); fronted ||= Boolean(s.frontmost);
      const now = Date.now();
      gone = ran && apps(false) === 0;
      if (gone || (s.bar && fronted) || now >= end) break;
      try { shown = windows().length ? shown ?? now : null; } catch {}
      // Reopened while it starts, Skydive can go down again: once its field is there, or its window
      // has stood for 10 s without one, or nothing has come for 30 s.
      if (now - sent >= 3000 && (s.bar || (shown && now - shown >= 10000) || now - sent >= 30000)) { sent = launch(); shown = null; fronted = false; }
    }
    emit({ s, fronted, gone });`, 105);
  // In a run of its own, since the one above may take all the time a run has.
  const { value: records, reason: records_reason } = remote("emit(await readable());", 45, false);
  Object.assign(state, records ?? { records: false, records_reason });
  if (gone) out({ exit: 6, status: "not_ready", reason: "quit_by_user: Skydive ran when this began and no longer does", state });
  out(state.bar && fronted ? { exit: 0, status: "open", state } : { exit: 6, status: "not_ready", reason: state.bar ? "not_frontmost" : "bar_not_open", state });
}

if (command === "fill") {
  // ocu can report an error on a value that landed, so only the read after it counts.
  const { kept, reason, state } = need(`
    const other = s => Boolean(s.draft) && s.draft !== text && s.draft !== over;
    let s = await look(); const kept = other(s);
    if (s.bar && !kept) {
      const bar = await find();
      if ((bar?.field.value ?? "") === s.draft) { try { await sky.setValue(bar.field.index, text); } catch {} await sleep(700); }
      s = await look();
    }
    emit({ state: s, kept: kept || other(s), reason: blocked(s) });`);
  if (kept) out({ exit: 5, status: "draft_present", state });
  out(reason ? { exit: 6, status: "not_ready", reason, state } : { exit: 0, status: "ready", state });
}

if (command === "submit") {
  // In a run of its own: nothing slow then stands between the last look at the bar and the Return, and
  // the number is there to follow the text by even where the run that presses gives no answer.
  const began = Date.now();
  const { now, unread, ...known } = need("try { emit({ after: await last(), now: Date.now() }); } catch (e) { emit({ unread: why(e), now: Date.now() }); }", 45, false);
  const { value, reason } = remote(`
    const after = ${known.after ?? null}, { existsSync, mkdirSync } = await import("node:fs");
    // The --ocu command may send a run again whose result it took for a failure: the mark tells that run
    // that the Return has gone.
    const mark = (await import("node:os")).tmpdir() + "/skydive-${randomUUID()}", again = existsSync(mark);
    const before = again ? null : await look();
    // Neither run, left waiting in the guest, is to bring the Return long after the look at the screen
    // that allowed it. The time is the guest's clock, less what the run before took.
    const by = ${now + 30000 - (Date.now() - began)}, reason = again ? null : blocked(before) ?? (Date.now() > by ? "too_late" : null);
    if (reason) emit({ reason, state: before });
    else {
      let pressing = null, reading = null, task = null, s = null;
      emit({ pressed: true, state: { bar: false, reason: "the run ended before the bar was read again" } });
      // Once and never again: a second Return could accept a prompt that has come up since.
      if (!again) { mkdirSync(mark); try { await sky.pressKey("Return", by); } catch (e) { pressing = why(e); } }
      if (!again && !returned) emit({ reason: pressing, state: before });
      else {
        // The record can come seconds after the field has emptied. Without records the field is all there is.
        const end = Date.now() + (after === null ? 5000 : 20000);
        for (;;) {
          await sleep(500);
          if (after === null) s = await look();
          else try { task = await recordOf(after); } catch (e) { reading = why(e); }
          if (task || reading || (s?.bar && s.draft !== text) || Date.now() >= end) break;
        }
        emit({ pressed: true, task, reading, pressing, state: s ?? await look() });
      }
    }`, 75);
  const failed = opt.host ? null : unread ?? value?.reading, unreadable = failed && `the records could not be read: ${failed}`;
  // Not answered at all, the run may still have pressed.
  if (!value) out({ exit: 7, status: "unconfirmed", reason: unreadable ?? reason, ...known });
  const { pressed, task, pressing, state } = value;
  if (!pressed) out({ exit: 6, status: "not_ready", reason: value.reason, state });
  // Whichever Return on this text made the record, Skydive has the text.
  if (task) out({ exit: 0, status: "taken", ...known, task, state });
  if (unreadable) out({ exit: 7, status: "unconfirmed", reason: unreadable, ...known, state });
  if (state.draft === text) out({ exit: 7, status: "not_taken", reason: pressing ?? undefined, ...known, state });
  out({ exit: 7, status: "unconfirmed", reason: pressing ?? state.reason ?? (opt.host ? "the field changed; no record is read on the user's own Mac" : "the field changed and no record of the text came"), ...known, state });
}

if (command === "task") {
  const wait = Number(opt.wait ?? 0);
  const { task, unread } = need(`
    const end = Date.now() + ${wait * 1000}; let task = null, unread = null;
    for (;;) {
      try { task = await recordOf(${Number(opt.after)}); } catch (e) { unread = why(e); }
      if (unread || task?.ended || Date.now() >= end) break;
      await sleep(1000);
    }
    emit({ task, unread });`, wait + 20, false);
  if (unread) out({ exit: 9, status: "records_unreadable", reason: unread });
  out(task ? { exit: 0, status: "read", task } : { exit: 4, status: "no_record" });
}

if (command === "quit") {
  // The ordinary quit, which the app may refuse or ask about; it is never forced.
  const { value, reason } = remote(`
    // A busy Mac can leave a call unanswered, so the app is asked again until one call has reached it.
    const end = Date.now() + 20000; let ran = null, left = null;
    for (;;) {
      left = apps(ran === null) ?? left; ran ??= left;
      if (left === 0 || Date.now() >= end) break;
      await sleep(1000);
    }
    emit({ ran, left });`, 45, false);
  if (value?.left !== 0) out({ exit: 8, status: "quit_unconfirmed", reason: !value ? reason : value.left === null ? "the Mac did not say whether Skydive runs" : "Skydive ran when last seen" });
  out({ exit: 0, status: value.ran ? "quit" : "already_quit" });
}
