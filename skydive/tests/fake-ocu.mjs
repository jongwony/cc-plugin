// Stands in for ocu and for Skydive's bar, so that the program cli.mjs sends is itself run.
// `node fake-ocu.mjs <world.json>` takes that program on stdin; with `return` after the file it
// presses Return. It starts no process and reaches no app.
import fs from "node:fs";

const SKYDIVE = "com.openai.sky.dive";
const [file, act] = process.argv.slice(2);
const load = () => JSON.parse(fs.readFileSync(file, "utf8"));
const change = f => { const w = load(); f(w); fs.writeFileSync(file, JSON.stringify(w)); };

// Return goes to the app in front, and Skydive takes it only with text its bar has taken in.
const press = w => {
  w.pressed = (w.pressed ?? 0) + 1;
  if (w.front === SKYDIVE && w.draft && !w.refusesText) Object.assign(w, { took: w.draft, draft: "", front: "com.apple.TextEdit" });
  else w.stray = w.front;
};
if (act === "return") { change(press); process.exit(0); }

const match = (index, value) => ({ index, value, bounds: { x: 0, y: 0, w: 24, h: 20 } });
const sky = {
  async query({ role, windowId }) {
    // The user changes the field by themselves after so many looks at it.
    if (role === "AXTextArea" && windowId === 313) change(w => {
      if (w.userTypes && !--w.userTypes.after) { w.draft = w.userTypes.text; delete w.userTypes; }
    });
    const w = load();
    if (w.overlayGone && windowId === 400) throw new Error("cgWindowNotFound");
    // 400 is the overlay over the whole screen. A launched bar has no field until it is reopened.
    if (windowId !== 313 || w.launching) return { matches: [] };
    if (role === "AXTextArea") return { matches: [match(1, w.draft || undefined)] };
    if (w.cutQuery) return { matches: [], truncated: true };
    return { matches: [...(w.draft && !w.refusesText ? [] : ["Control computer"]), "Weekly usage · 11%"].map(v => match(4, v)) };
  },
  // ocu can report an error on a value that landed.
  async setValue(_, value) { change(w => { w.draft = value; }); throw new Error("AXUIElementSetAttributeValue failed with -25204"); },
};
const execFileSync = (path, args) => {
  const w = load();
  if (path === "/usr/bin/open") {
    // A launch leaves the window behind, without its field; reopening brings both. Reopened before
    // its window is there, `slow` ms after the launch, it goes down again.
    change(x => {
      const starting = Date.now() < (x.up ?? 0);
      x.opens = (x.opens ?? 0) + 1;
      if (x.off) Object.assign(x, { off: false, launching: true, up: Date.now() + (x.slow ?? 0) });
      else if (starting) x.off = true;
      else Object.assign(x, { front: SKYDIVE, launching: false });
    });
    return "";
  }
  const script = args.at(-1);
  if (w.busy) { change(x => { x.busy--; }); throw new Error("spawnSync /usr/bin/osascript ETIMEDOUT"); }
  if (script.includes("NSRunningApplication")) {
    if (script.includes("true &&") && !w.refusesQuit) change(x => { Object.assign(x, { off: true, draft: "" }); });
    return w.off ? "0" : "1";
  }
  return script.includes("CGWindowList") ? (w.off || Date.now() < (w.up ?? 0) ? "[]" : "[400,313]") : w.front;
};
const program = fs.readFileSync(0, "utf8").replace('await import("node:child_process")', "childProcess");
if (/(?<!ObjC\.)import\(|require\(/.test(program)) throw new Error("the program reaches for more than this stub stands in for");
const AsyncFunction = (async () => {}).constructor;
await new AsyncFunction("cua", "nodeRepl", "childProcess", "process", `{${program}\n}`)(
  { getApp: async () => sky }, { write: s => fs.writeSync(1, s) }, { execFileSync }, undefined);
