// Stands in for ocu and for Skydive's bar, so that the program cli.mjs sends is itself run.
// `node fake-ocu.mjs <world.json>` takes that program on stdin. It reaches no app; the one process it
// starts is sqlite3, so that the program's own SQL runs, over an in-memory store made of `tasks`.
// `node fake-ocu.mjs <world.json> key` stands in for osascript and the keyboard: it runs the script that
// presses the own Mac's Return, and the key goes to the app in front.
import { execFileSync as start } from "node:child_process";
import fs from "node:fs";
import vm from "node:vm";

const SKYDIVE = "com.openai.sky.dive";
const [file, mode] = process.argv.slice(2);
const load = () => JSON.parse(fs.readFileSync(file, "utf8"));
const change = f => { const w = load(); f(w); fs.writeFileSync(file, JSON.stringify(w)); };

// Waiting moves this clock on and takes no time; the next run goes on from there.
let skew = load().skew ?? 0;
process.on("exit", () => change(w => { w.skew = skew; }));
const clock = () => Date.now() + skew;

// The key reaches Skydive whatever app is in front, and goes in only with the cursor in the field. The
// record comes `late` ms after it. A text sent during a task is queued and ends once that task has it.
const press = w => {
  w.pressed = (w.pressed ?? 0) + 1;
  if (!w.draft || w.refusesText || w.deaf) return;
  const due = clock() + (w.late ?? 0), running = (w.tasks ?? []).some(t => t.state === "active");
  const task = { id: 54 + (w.tasks ?? []).length, request: w.draft, due, state: running ? "queued" : "active", ends: running ? due + 1000 : w.runs ? due + w.runs : null };
  if (!w.unrecorded) w.tasks = [...(w.tasks ?? []), task];
  Object.assign(w, { took: w.draft, draft: "", front: "com.apple.TextEdit" });
};
if (mode === "key") {
  change(w => { skew += w.slowKey ?? 0; if (w.leavesBeforeKey) w.front = "com.apple.TextEdit"; });
  const $ = Object.assign(() => null, {
    kCGHIDEventTap: "hid",
    CGPreflightPostEventAccess: () => !load().noKeys,
    NSWorkspace: { sharedWorkspace: { frontmostApplication: { get bundleIdentifier() { return load().front; } } } },
    CGEventCreateKeyboardEvent: (source, code, down) => ({ code, down }),
    CGEventSetFlags: (event, flags) => { event.flags = flags; },
    CGEventPost: (tap, { code, down, flags }) => {
      if (tap !== "hid" || code !== 36 || flags !== 0) throw new Error("not a plain Return from the keyboard");
      change(w => { if (!down) w.released = (w.released ?? 0) + 1; else if (w.front === SKYDIVE) press(w); else w.stray = (w.stray ?? 0) + 1; });
    },
  });
  const ObjC = { import() {}, bindFunction() {}, unwrap: v => v };
  console.log(vm.runInNewContext(fs.readFileSync(0, "utf8"), { $, ObjC, delay: s => { skew += s * 1000; }, Date: { now: clock } }));
  if (load().quitsAfterKey) change(w => { w.off = true; });
  process.exit();
}
const settle = w => w.tasks?.forEach(t => { if (t.ends && clock() >= t.ends) t.state = "done"; });

const match = (index, value) => ({ index, value, bounds: { x: 0, y: 0, w: 24, h: 20 } });
const sky = {
  async query({ role, windowId }) {
    // The user changes the field by themselves after so many looks at it.
    if (role === "AXTextArea" && windowId === 313) change(w => {
      if (w.userTypes && !--w.userTypes.after) { w.draft = w.userTypes.text; delete w.userTypes; }
    });
    // A busy Mac leaves the field out of so many answers, a stale window until it was hidden and shown.
    const left = load().fieldless;
    if (role === "AXTextArea" && windowId === 313 && left) { change(w => { w.fieldless--; }); return { matches: [] }; }
    const w = load();
    if (w.overlayGone && windowId === 400) throw new Error("cgWindowNotFound");
    // 400 is the overlay over the whole screen. A launched bar has no field until it is reopened.
    if (windowId !== 313 || w.launching || w.stale) return { matches: [] };
    if (role === "AXTextArea") return { matches: [match(1, w.draft || undefined)] };
    if (w.cutQuery) return { matches: [], truncated: true };
    return { matches: [...(w.draft && !w.refusesText ? [] : ["Control computer"]), "Weekly usage · 11%"].map(v => match(4, v)) };
  },
  async pressKey(key) { if (key !== "Return") throw new Error("unexpected " + key); change(press); if (load().keyError) throw new Error(load().keyError); },
  // ocu can report an error on a value that landed.
  async setValue(_, value) { change(w => { w.draft = value; }); throw new Error("AXUIElementSetAttributeValue failed with -25204"); },
};
const execFileSync = (path, args) => {
  const w = load();
  if (clock() >= (w.quitAt ?? Infinity)) { change(x => { x.off = true; delete x.quitAt; }); w.off = true; }
  if (path === "/usr/bin/sqlite3") {
    if (!args.includes("-readonly")) throw new Error("the store is to be read only");
    if (w.storeError || clock() >= (w.storeGone ?? Infinity)) throw new Error(w.storeError ?? "unable to open database file");
    change(settle);
    const rows = (load().tasks ?? []).filter(t => t.due <= clock()).map(({ id, due, ends, ...record }) =>
      `INSERT INTO tasks VALUES (${id}, X'${Buffer.from(JSON.stringify({ id, title: "", ...record })).toString("hex")}');`);
    return start("sqlite3", ["-json", ":memory:", `PRAGMA user_version=${w.version ?? 4}; CREATE TABLE tasks (id INTEGER PRIMARY KEY, ${w.column ?? "record"} BLOB); ${rows.join(" ")} ${args.at(-1)}`]).toString();
  }
  if (path === "/usr/bin/open") {
    // A launch leaves the window behind, without its field; reopening brings both. Reopened before
    // its window is there, `slow` ms after the launch, it goes down again.
    change(x => {
      const starting = clock() < (x.up ?? 0);
      x.opens = (x.opens ?? 0) + 1;
      if (x.off) Object.assign(x, { off: false, launching: true, up: clock() + (x.slow ?? 0) });
      else if (starting) x.off = true;
      else if (x.hidden) Object.assign(x, { front: SKYDIVE, hidden: false, stale: false, launching: false });
      else Object.assign(x, { front: SKYDIVE, launching: false, back: x.works ? clock() + 900 : undefined });
    });
    return "";
  }
  if (path === "/usr/bin/pgrep") {
    if (args.join(" ") !== "-x Skydive") throw new Error("not the name of Skydive's process alone");
    if (w.noProcessList) throw Object.assign(new Error("Cannot get process list"), { status: 3 });
    // A Skydive that quits leaves the list of apps first, and its process ends `lingers` ms later.
    if (w.off && clock() >= (w.ended ?? 0)) throw Object.assign(new Error("Command failed"), { status: 1 });
    return "4242\n";
  }
  const script = args.at(-1);
  if (w.back && clock() >= w.back) w.front = "com.apple.TextEdit"; // the app a task works in comes to the front again
  // Which app is in front takes so many ms to read, and so does one listing of the windows, the nth.
  if (script.includes("frontmostApplication")) skew += w.slowFront ?? 0;
  if (w.slowWindows && script.includes("CGWindowList")) { change(x => { x.slowWindows.nth--; }); if (w.slowWindows.nth === 1) skew += w.slowWindows.ms; }
  if (w.busy) { change(x => { x.busy--; }); throw new Error("spawnSync /usr/bin/osascript ETIMEDOUT"); }
  if (script.includes(").hide")) { change(x => { x.hidden = true; x.hides = (x.hides ?? 0) + 1; }); return ""; }
  if (script.includes("NSRunningApplication")) {
    const asks = /true && .*\.terminate;/.test(script) && !w.off; // the ordinary quit alone, not a forced one
    if (asks) change(x => { x.asked = (x.asked ?? 0) + 1; });
    if (asks && !w.refusesQuit) change(x => {
      Object.assign(x, { off: true, draft: "", ended: clock() + (x.lingers ?? 0) });
      x.tasks?.forEach(t => { if (t.state === "active") Object.assign(t, { state: "done", reason: "appQuit" }); });
    });
    return w.off ? "0" : "1";
  }
  return script.includes("CGWindowList") ? (w.off || w.hidden || clock() < (w.up ?? 0) ? "[]" : "[400,313]") : w.front;
};
const modules = {
  "node:child_process": { execFileSync },
  "node:os": { homedir: () => "/guest", tmpdir: () => "/guest/tmp" },
  "node:fs": {
    readdirSync: () => load().store ?? [".DS_Store", "a7".repeat(32)],
    existsSync: p => Boolean(load().marks?.includes(p)),
    mkdirSync: p => change(w => { w.marks = [...(w.marks ?? []), p]; }),
  },
};
const program = fs.readFileSync(0, "utf8").replace(/await import\("(node:\w+)"\)/g, 'modules["$1"]');
if (/(?<!ObjC\.)import\(|require\(/.test(program)) throw new Error("the program reaches for more than this stub stands in for");
const AsyncFunction = (async () => {}).constructor;
await new AsyncFunction("cua", "nodeRepl", "modules", "process", "Date", "setTimeout", `{${program}\n}`)(
  { getApp: async () => sky }, { write: s => fs.writeSync(1, s) }, modules, undefined,
  { now: clock }, (f, ms) => { skew += ms; setImmediate(f); });
