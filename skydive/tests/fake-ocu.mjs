// Stands in for ocu and for Skydive's bar, so that the program cli.mjs sends is itself run.
// `node fake-ocu.mjs <world.json>` takes that program on stdin; with `return` after the file it
// presses Return. It starts no process and reaches no app.
import fs from "node:fs";

const [file, act] = process.argv.slice(2);
const load = () => JSON.parse(fs.readFileSync(file, "utf8"));
const change = f => { const w = load(); f(w); fs.writeFileSync(file, JSON.stringify(w)); };

const press = w => Object.assign(w, { pressed: (w.pressed ?? 0) + 1, draft: "", front: "com.apple.TextEdit", message: w.next ?? "", running: true });
if (act === "return") { change(press); process.exit(0); }

const match = (index, role, title, value, w = 24, y = 0) => ({ index, role, title, value, bounds: { x: 0, y, w, h: 20 } });
const apps = {
  "com.openai.sky.dive": {
    async query({ role, windowId }) {
      // What happens on the Mac by itself, after so many looks at the field: the user's Return, or
      // another task.
      if (role === "AXTextArea" && windowId === 313) change(w => {
        if (w.userReturn && !--w.userReturn) press(w);
        if (w.otherTask && !--w.otherTask) w.running = true;
      });
      const w = load();
      const found = windowId !== 313 || w.off || w.launching ? [] : {
        AXTextArea: [match(1, role, "Instructions", w.draft || undefined)],
        AXButton: [match(2, role, "Stop Skydive", undefined, w.running && !w.narrow ? 24 : 8), match(3, role, "Speak to Skydive")],
        AXStaticText: [...(w.draft ? [] : ["Control computer"]), ...(w.message ? [w.message] : [])].map(v => match(4, role, undefined, v)),
      }[role];
      // The user types between the look and the write.
      if (role === "AXStaticText" && w.typing) change(x => { x.draft = x.typing; delete x.typing; });
      return { matches: found, truncated: false };
    },
    async setValue(_, value) { change(w => { w.draft = value; }); },
  },
  "com.openai.codex": {
    async query({ maxNodes = 500 }) {
      const w = load();
      const others = (w.others ?? []).map(([title, width, y], i) => match(20 + i, "AXButton", title, undefined, width, y));
      if (w.nodes > maxNodes) return { matches: others, truncated: true };
      if (w.chatOff) return { matches: [], truncated: false };
      return { matches: [...others, match(9, "AXButton", w.off ? "Skydive 열기" : w.running ? "Skydive 중지" : "Skydive 숨기기", undefined, 36, 664)], truncated: false };
    },
    async click(index) { change(w => { w.clicks = [...(w.clicks ?? []), index]; if (index === 9) Object.assign(w, { running: false, message: "" }); }); },
  },
};
const execFileSync = (path, args) => {
  const w = load();
  if (path === "/usr/bin/open" && args.includes("com.openai.codex")) { change(x => { x.chatOff = false; x.chatOpened = args[0]; }); return ""; }
  if (path === "/usr/bin/open") {
    // A launch leaves the window behind, without its field; reopening brings both.
    change(x => { x.opens = (x.opens ?? 0) + 1; if (x.off && x.cold) x.launching = true; else { x.launching = false; x.front = "com.openai.sky.dive"; } x.off = false; });
    return "";
  }
  const script = args.at(-1);
  if (w.launching && w.slow) { change(x => { x.slow--; }); throw new Error("spawnSync /usr/bin/osascript ETIMEDOUT"); }
  if (script.includes("NSRunningApplication")) {
    const count = w.off ? 0 : 1;
    if (script.includes("true &&") && !w.refuses) change(x => { Object.assign(x, { off: true, running: false, draft: "", message: "" }); });
    return String(count);
  }
  return script.includes("CGWindowList") ? (w.off ? "[]" : "[400,313]") : w.front;
};
const program = fs.readFileSync(0, "utf8").replace('await import("node:child_process")', "childProcess");
if (/(?<!ObjC\.)import\(|require\(/.test(program)) throw new Error("the program reaches for more than this stub stands in for");
const AsyncFunction = (async () => {}).constructor;
await new AsyncFunction("cua", "nodeRepl", "childProcess", "process", `{${program}\n}`)(
  { getApp: async id => apps[id] }, { write: s => fs.writeSync(1, s) }, { execFileSync }, undefined);
