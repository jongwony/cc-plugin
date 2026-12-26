// The driver against a stand-in for ocu and Skydive (fake-ocu.mjs), whose states were recorded in a
// guest Mac on 2026-12-16, 17 and 19. Nothing here reaches Skydive.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, "../scripts/skydive");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skydive-"));
after(() => fs.rmSync(dir, { recursive: true }));
const SKYDIVE = "com.openai.sky.dive", TEXTEDIT = "com.apple.TextEdit";
const ASK = "In TextEdit, type 1 2 3 and \"it's 네\". Then stop.";

const file = path.join(dir, "world.json");
const fake = `"${process.execPath}" "${path.join(here, "fake-ocu.mjs")}" "${file}"`;
const world = w => fs.writeFileSync(file, JSON.stringify({ front: TEXTEDIT, draft: "", ...w }));
const now = () => JSON.parse(fs.readFileSync(file, "utf8"));
const call = (args, input, ocu = fake, more) => {
  const p = spawnSync(cli, [...args, "--ocu", ocu], { input, encoding: "utf8", env: { ...process.env, SKYDIVE_KEY_STAND_IN: "", ...more } });
  const r = JSON.parse(p.stdout);
  assert.equal(p.status, r.exit);
  return r;
};
// quit --host takes no --ocu, and `by` stands in for what would reach the Skydive of the Mac the tests run
// on: every such call has one. An `ocu` looked for on PATH is the one here, which leaves `reached`.
const bin = path.join(dir, "bin"), reached = path.join(dir, "ocu-reached");
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, "ocu"), `#!/bin/sh\ntouch "${reached}"\nexit 1\n`, { mode: 0o755 });
const quitHost = (by = fake, ...more) => {
  const p = spawnSync(cli, ["quit", "--host", ...more], { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, SKYDIVE_QUIT_STAND_IN: by } });
  const r = JSON.parse(p.stdout);
  assert.equal(p.status, r.exit);
  return r;
};
const fill = text => call(["fill", "--text-file", "-"], text);
const submit = (text, ocu) => call(["submit", "--text-file", "-"], text, ocu);
const task = (text, after, ...more) => call(["task", "--text-file", "-", "--after", String(after), ...more], text);

test("a request and then an answer go in, each by its own record, and Skydive is turned off", () => {
  world({ late: 3000 });
  assert.deepEqual([call(["open"]).status, call(["state"]).state.records], ["open", true]);
  assert.equal(fill(ASK).status, "ready");
  const sent = submit(ASK);
  assert.deepEqual([sent.status, sent.after, sent.task, sent.state.draft], ["taken", 0, { id: 54, title: "", state: "active", ended: false }, ""]);
  assert.deepEqual([now().took, now().pressed, now().front], [ASK, 1, TEXTEDIT]);
  call(["open"]);
  fill("Blue.");
  const answer = submit("Blue.");
  assert.deepEqual([answer.after, answer.task], [54, { id: 55, title: "", state: "queued", ended: false }]);
  assert.deepEqual([task("Blue.", 54, "--wait", "10").task.ended, task(ASK, 0, "--wait", "2").task.ended], [true, false]);
  assert.equal(call(["quit"]).status, "quit");
  assert.equal(call(["quit"]).status, "already_quit");
  assert.deepEqual(task(ASK, 0).task, { id: 54, title: "", state: "done", reason: "appQuit", ended: true });
  const off = call(["state"]).state;
  assert.deepEqual([off.bar, off.front], [false, TEXTEDIT]);
  assert.equal(fill(ASK).reason, "bar_not_open");
});

test("Return is not pressed unless the bar has taken in exactly that text, whatever app is in front", () => {
  for (const [w, reason] of [
    [{ front: SKYDIVE, draft: ASK + " " }, "draft_differs"],
    [{ front: SKYDIVE }, "draft_differs"],
    [{ front: SKYDIVE, draft: ASK, refusesText: true }, "draft_not_accepted"], // set while the cursor was elsewhere
    [{ front: SKYDIVE, draft: ASK, cutQuery: true }, "draft_not_accepted"],
    [{ off: true }, "bar_not_open"],
  ]) {
    world(w);
    const r = submit(ASK);
    assert.deepEqual([r.status, r.reason, now().pressed], ["not_ready", reason, undefined]);
  }
  world({ front: TEXTEDIT, draft: ASK });
  assert.equal(submit(ASK).status, "taken");
});

test("submit says taken only on a new record of exactly that text, and presses once on every path", () => {
  const old = { id: 53, request: ASK, state: "done", due: 0 };
  for (const [w, status, reason] of [
    [{ tasks: [old], deaf: true }, "not_taken", undefined],
    [{ deaf: true, keyError: "no key" }, "not_taken", /^no key$/],
    [{ tasks: [old], unrecorded: true }, "unconfirmed", /no record/],
    [{ late: 60000 }, "unconfirmed", /no record/],
    [{ version: 5 }, "unconfirmed", /version 5, not 4/],
    [{ version: 5, deaf: true }, "unconfirmed", /version 5, not 4/],
    [{ keyError: "reported late" }, "taken", undefined],
    // An earlier Return on the same text gets its record only now: Skydive has the text.
    [{ tasks: [{ ...old, id: 54, state: "active", due: Date.now() + 10000 }], deaf: true }, "taken", undefined],
    [{ tasks: [{ id: 54, request: ASK, due: Date.now() + 10000 }], deaf: true }, "unconfirmed", /no state/],
  ]) {
    world({ front: SKYDIVE, draft: ASK, ...w });
    const r = submit(ASK);
    assert.deepEqual([r.status, now().pressed, r.after], [status, 1, w.version ? undefined : w.tasks?.[0].due === 0 ? 53 : 0], JSON.stringify(w));
    if (reason) assert.match(r.reason, reason);
    else assert.equal(r.reason, undefined);
  }
  // The user clears the field, so nothing went in although it is empty.
  world({ front: SKYDIVE, draft: ASK, deaf: true, userTypes: { after: 2, text: "" } });
  assert.deepEqual([submit(ASK).status, now().took], ["unconfirmed", undefined]);
});

test("a text whose submit gave no answer is followed by what submit printed, and nothing is pressed where the first run gives none", () => {
  const second = last => `if [ -e "${dir}/first" ]; then rm "${dir}/first"; ${last}; else touch "${dir}/first"; ${fake}; fi`;
  for (const lost of [`${fake} >/dev/null; echo '@@SKYDIVE {'`, `${fake} >/dev/null; exit 1`]) {
    world({ front: SKYDIVE, draft: ASK, tasks: [{ id: 53, request: ASK, state: "done", due: 0 }], late: 5000 });
    const r = submit(ASK, second(lost));
    assert.deepEqual([r.status, now().pressed, r.after], ["unconfirmed", 1, 53]);
    assert.deepEqual(task(ASK, r.after, "--wait", "30").task, { id: 55, title: "", state: "active", ended: false });
  }
  world({ front: SKYDIVE, draft: ASK, version: 5 });
  assert.match(submit(ASK, second(`${fake} >/dev/null; exit 1`)).reason, /records could not be read: .*version 5/);
  world({ front: SKYDIVE, draft: ASK });
  assert.deepEqual([submit(ASK, "exit 1").status, now().pressed], ["unavailable", undefined]);
});

test("a run left waiting in the guest does not press once it comes to be run", () => {
  const late = `if grep -q pressKey "$(tee "${dir}/run" >/dev/null; echo "${dir}/run")"; then node -e 'const fs = require("fs"), f = process.argv[1], w = JSON.parse(fs.readFileSync(f)); w.skew = (w.skew ?? 0) + 31000; fs.writeFileSync(f, JSON.stringify(w))' "${file}"; fi; ${fake} < "${dir}/run"`;
  world({ front: SKYDIVE, draft: ASK });
  const r = submit(ASK, late);
  assert.deepEqual([r.status, r.reason, now().pressed], ["not_ready", "too_late", undefined]);
});

test("a run the --ocu command sends twice presses once, and tells what became of the text", () => {
  const twice = `p=$(cat); printf '%s' "$p" | ${fake} >/dev/null; printf '%s' "$p" | ${fake}`;
  for (const [w, status] of [[{}, "taken"], [{ deaf: true }, "not_taken"], [{ version: 5 }, "unconfirmed"]]) {
    world({ front: SKYDIVE, draft: ASK, ...w });
    assert.deepEqual([submit(ASK, twice).status, now().pressed], [status, 1]);
    world({ front: SKYDIVE, draft: ASK, ...w });
    assert.deepEqual([submit(ASK).status, now().pressed], [status, 1]); // the next submit is not held by the mark
  }
});

test("task waits for the record and its end, no longer than asked, with Skydive off too, and finds no other text's record", () => {
  world({ front: SKYDIVE, draft: ASK, runs: 30000 });
  submit(ASK);
  assert.equal(task(ASK, 0, "--wait", "5").task.ended, false);
  assert.equal(task(ASK, 0, "--wait", "60").task.ended, true);
  world({ front: SKYDIVE, draft: ASK, runs: 60000 });
  submit(ASK);
  // A read that fails later in the wait is said, and at once.
  fs.writeFileSync(file, JSON.stringify({ ...now(), storeGone: Date.now() + (now().skew ?? 0) + 10000 }));
  const at = now().skew ?? 0;
  assert.equal(task(ASK, 0, "--wait", "60").status, "records_unreadable");
  assert.ok((now().skew ?? 0) - at < 12000);
  world({ tasks: [{ id: 54, request: ASK, state: "done", due: 0 }] });
  for (const [text, after] of [["Blue.", 0], [ASK, 54]]) assert.equal(task(text, after, "--wait", "60").status, "no_record");
  const known = { id: 54, title: "Numbers", state: "done", reason: "success", hidden: false, deactivated: 1797694000 };
  world({ off: true, tasks: [{ ...known, request: ASK, due: 0 }] });
  assert.deepEqual(task(ASK, 53).task, { ...known, ended: true }); // as Skydive wrote it, the request left out
});

test("a text has ended when every record of it has, and one that is paused has not", () => {
  const one = (id, more) => ({ id, request: ASK, due: 0, ...more }), done = { state: "done" };
  for (const [tasks, id, ended] of [
    [[one(54, done), one(55, { state: "active" })], 55, false],
    [[one(54, done), one(55, done)], 55, true],
    [[one(54, { ...done, reason: "paused" })], 54, false],
    [[one(54, { ...done, reason: "never seen" })], 54, true],
  ]) {
    world({ tasks });
    const r = task(ASK, 53).task;
    assert.deepEqual([r.id, r.ended], [id, ended]);
  }
  world({ tasks: [one(54, { ...done, request: ["x"] })] }); // a request that is no text is not a text Claude sent
  assert.equal(task('["x"]', 53).status, "no_record");
});

test("a store of another shape is not read, and open and state say so", () => {
  for (const [w, reason] of [
    [{ store: [] }, /found 0/], [{ store: ["a7".repeat(32), "b8".repeat(32)] }, /found 2/], [{ version: 5 }, /version 5/],
    [{ storeError: "unable to open database file" }, /unable to open/], [{ column: "task" }, /record/],
  ]) {
    world({ front: SKYDIVE, ...w });
    for (const command of ["state", "open"]) {
      const { records, records_reason } = call([command]).state;
      assert.equal(records, false);
      assert.match(records_reason, reason);
    }
  }
  world({ version: 5 });
  assert.equal(task(ASK, 53, "--wait", "60").status, "records_unreadable");
  assert.equal(now().skew ?? 0, 0); // without waiting for an end it could not read
  // A record that is not Claude's is not looked into, so its shape changes nothing.
  world({ front: SKYDIVE, draft: ASK, tasks: [{ id: 1, status: "done", due: 0 }] });
  assert.deepEqual([call(["state"]).state.records, submit(ASK).status], [true, "taken"]);
});

test("a Skydive window that cannot be read does not hide the bar", () => {
  world({ front: SKYDIVE, draft: ASK, overlayGone: true });
  assert.equal(call(["state"]).state.draft, ASK);
});

test("fill keeps a text that is neither the one it was given nor the one it may replace", () => {
  for (const w of [{ front: SKYDIVE, draft: "a draft of the user's" }, { front: SKYDIVE, userTypes: { after: 2, text: "a draft of the user's" } }]) {
    world(w);
    assert.deepEqual([fill(ASK).status, now().draft], ["draft_present", "a draft of the user's"]);
  }
  world({ front: SKYDIVE, draft: ASK });
  assert.equal(fill(ASK).status, "ready");
  const old = path.join(dir, "old");
  fs.writeFileSync(old, "Red, then 'stop'.\n");
  const over = () => [call(["fill", "--text-file", "-", "--over", old], ASK).status, now().draft];
  world({ front: SKYDIVE, draft: "Red, then 'stop'." });
  assert.deepEqual(over(), ["ready", ASK]);
  world({ front: SKYDIVE, draft: "Red, then 'stop'. And mine." });
  assert.deepEqual(over(), ["draft_present", "Red, then 'stop'. And mine."]);
  world({ front: SKYDIVE, refusesText: true });
  assert.equal(fill(ASK).reason, "draft_not_accepted");
});

test("open brings up a Skydive that was off, on a Mac too busy to answer at first", () => {
  world({ off: true, busy: 2 });
  assert.deepEqual([call(["open"]).status, now().opens], ["open", 2]);
});

test("open during a task takes the front from it once", () => {
  world({ works: true });
  const r = call(["open"]);
  assert.deepEqual([r.status, r.state.frontmost, now().opens], ["open", false, 1]);
});

test("open leaves a Skydive that starts slowly alone until its window is there", () => {
  world({ off: true, slow: 14000 });
  assert.deepEqual([call(["open"]).status, now().opens], ["open", 2]);
  world({ off: true, slow: 29000 }); // a window that has only just come is not hidden
  assert.deepEqual([call(["open"]).status, now().hides], ["open", undefined]);
  world({ off: true, slow: 27500, slowWindows: { nth: 26, ms: 9000 } }); // nor one that comes while a busy Mac lists the windows
  assert.deepEqual([call(["open"]).status, now().hides], ["open", undefined]);
});

test("on the user's own Mac no record is read, and submit presses Return as the keyboard does, once, with Skydive in front", () => {
  const host = (args, input) => call([...args, "--host"], input);
  const press = key => call(["submit", "--text-file", "-", "--host"], ASK, fake, { SKYDIVE_KEY_STAND_IN: key ?? `${fake} key` });
  const seen = r => [r.status, r.exit, r.reason, now().pressed, now().stray];
  world({ front: SKYDIVE, storeError: "the store was reached" });
  for (const command of ["open", "state"]) assert.match(host([command]).state.records_reason, /^not read on the user's own Mac$/);
  assert.equal(host(["fill", "--text-file", "-"], ASK).status, "ready");
  assert.deepEqual([seen(press()), now().took, now().released], [["sent", 0, undefined, 1, undefined], ASK, 1]);
  const held = [
    [{ front: TEXTEDIT }, "not_frontmost"], [{ leavesBeforeKey: true }, "not_frontmost"], [{ noKeys: true }, "no_key_permission"],
    [{ slowKey: 31000 }, "too_late"], [{ slowFront: 31000 }, "too_late"], [{ draft: "" }, "draft_differs"], [{ off: true }, "bar_not_open"],
  ];
  for (const [w, reason] of held) {
    world({ front: SKYDIVE, draft: ASK, ...w });
    assert.deepEqual(seen(press()), ["not_ready", 6, reason, undefined, undefined], reason);
  }
  world({ front: SKYDIVE, draft: ASK, deaf: true });
  assert.deepEqual(seen(press()), ["not_taken", 7, undefined, 1, undefined]);
  assert.ok(now().skew < 12000);
  world({ front: SKYDIVE, draft: ASK, deaf: true, userTypes: { after: 2, text: "Use the second one." } });
  assert.deepEqual(seen(press()), ["unconfirmed", 7, "the bar holds another text", 1, undefined]);
  world({ front: SKYDIVE, draft: ASK, quitsAfterKey: true });
  assert.deepEqual([press().status, now().pressed], ["unconfirmed", 1]);
  for (const [key, pressed] of [[`${fake} key >/dev/null`, 1], ["echo broken >&2; exit 1", undefined]]) {
    world({ front: SKYDIVE, draft: ASK });
    const r = press(key);
    assert.deepEqual([r.status, r.exit, now().pressed], ["unconfirmed", 7, pressed]);
    assert.match(r.reason, /^whether Return was pressed is unknown: /);
  }
  // Without a stand-in for the key nothing reaches the keyboard of the Mac the tests run on. There is no
  // bar here, so that this holds too where that refusal is broken.
  world({ off: true });
  assert.deepEqual([host(["submit", "--text-file", "-"], ASK).status, now().pressed], ["usage", undefined]);
});

test("a bar whose field a busy Mac leaves out of some answers is read again, and one that has none is said so", () => {
  for (const act of [() => call(["state"]).state.bar, () => fill(ASK).ok, () => submit(ASK).ok]) {
    world({ front: SKYDIVE, draft: ASK, fieldless: 4 });
    assert.equal(act(), true);
  }
  world({ front: SKYDIVE, draft: ASK, fieldless: 99 });
  assert.deepEqual([submit(ASK).reason, now().pressed], ["bar_not_open", undefined]);
});

test("open hides and shows a Skydive it has started whose window goes on without its field, and never one that ran before", () => {
  world({ off: true, stale: true });
  assert.deepEqual([call(["open"]).status, now().opens, now().hides], ["open", 2, 1]);
  world({ works: true, stale: true });
  assert.deepEqual([call(["open"]).reason, now().hides], ["bar_not_open", undefined]);
});

test("open --host launches Skydive once, and leaves another try to the caller", () => {
  const open = () => call(["open", "--host"]);
  world({ works: true }); // another app takes the front back, and submit's key would go there
  assert.deepEqual([open().reason, now().opens], ["not_frontmost", 1]);
  world({ off: true });
  assert.deepEqual([open().status, now().opens], ["not_ready", 1]);
  assert.deepEqual([open().status, now().opens], ["open", 2]);
  for (const off of [true, false]) { // the user quits it while open waits
    world({ off, quitAt: Date.now() + 1000 });
    assert.deepEqual([open().status, now().opens, now().off], ["not_ready", 1, true]);
  }
});

test("a Skydive that does not quit, and an ocu that does not answer, are said as such", () => {
  world({ refusesQuit: true });
  assert.equal(call(["quit"]).reason, "Skydive ran when last seen");
  world({ busy: 2 });
  assert.deepEqual([call(["quit"]).status, now().off], ["quit", true]);
  assert.equal(call(["quit"], "", "exit 1").status, "quit_unconfirmed");
  world({ off: true, noProcessList: true });
  assert.equal(call(["quit"]).reason, "the Mac did not say whether Skydive runs");
  const said = ocu => call(["state"], "", ocu).reason;
  assert.match(said("echo no bridge >&2; exit 1"), /no bridge$/);
  assert.match(said("echo agent did not start >&2; seq 1 900 >&2; exit 1"), /^agent did not start/); // ocu's error, then its help
  assert.match(said("echo guest 339ms >&2; seq 1 900; echo Error: no such query"), /^guest 339ms.*Error: no such query$/s);
});

test("quit says that Skydive is gone only once its process has ended too, and asks it once", () => {
  world({ lingers: 5000 });
  assert.deepEqual([call(["quit"]).status, now().asked, now().skew >= 5000], ["quit", 1, true]);
  world({ lingers: 60000 });
  assert.deepEqual([call(["quit"]).reason, now().asked], ["Skydive ran when last seen", 1]);
});

test("quit on the user's own Mac goes without ocu, so that one that does not answer leaves no Skydive on", () => {
  world({ front: SKYDIVE });
  assert.deepEqual([quitHost().status, now().off, quitHost().status], ["quit", true, "already_quit"]);
  world({ refusesQuit: true });
  assert.deepEqual([quitHost().status, now().asked], ["quit_unconfirmed", 1]);
  assert.equal(quitHost("exit 1").status, "quit_unconfirmed");
  assert.deepEqual([quitHost(`touch "${reached}"`, "--ocu", `touch "${reached}"`).status, fs.existsSync(reached)], ["usage", false]);
});

test("what quit --host sends runs in node alone, and calls osascript and pgrep only", () => {
  const program = path.join(dir, "program.mjs");
  world({});
  quitHost(`cat > "${program}"; exit 1`);
  const sent = fs.readFileSync(program, "utf8");
  // An app that nobody has stands in for Skydive.
  const none = sent.replaceAll("com.openai.sky.dive", "invalid.no.such.app").replaceAll('"Skydive"', '"no-such-process"');
  const p = spawnSync(process.execPath, ["--input-type=module", "-"], { input: none, encoding: "utf8" });
  assert.match(p.stdout, /^@@SKYDIVE \{"ran":false,"runs":false\}$/m, p.stderr);
  assert.deepEqual([...new Set(sent.match(/\/usr\/bin\/\w+/g))].sort(), ["/usr/bin/osascript", "/usr/bin/pgrep"]);
  assert.doesNotMatch(sent, /cua/);
});

test("bad arguments exit 2 before ocu is reached, a missing place among them", () => {
  const long = path.join(dir, "long"), short = path.join(dir, "short");
  fs.writeFileSync(long, "a".repeat(1000));
  fs.writeFileSync(short, ASK);
  for (const [args, reason] of [
    [[], /unknown command/], [["toString"], /unknown command/], [["stop"], /unknown command/],
    [["fill"], /--text-file is required/], [["fill", "--text-file", long], /under 1000/],
    [["fill", "--text-file", short, "--over", long], /under 1000/], [["fill", "--text-file", short, "--over", path.join(dir, "none")], /ENOENT/],
    [["submit", "--text-file", short, "--return", "x"], /unexpected --return/], [["submit"], /--text-file is required/],
    [["task", "--after", "1"], /--text-file is required/], [["task", "--text-file", short], /--after takes/],
    [["task", "--text-file", short, "--after", "1 OR 1"], /--after takes/], [["task", "--text-file", short, "--after", "1", "--wait", "61"], /--wait takes/],
    [["task", "--text-file", short, "--after", "1", "--host"], /takes no --host/],
    [["submit", "--text-file", short, "--host"], /takes no --ocu/], [["submit", "--host"], /--text-file is required/],
  ]) {
    const r = call(args, "", `touch "${reached}"`);
    assert.deepEqual([r.exit, reason.test(r.reason)], [2, true], args.join(" "));
  }
  // Should one of them get through, it meets a stub and not the ocu of the Mac the tests run on.
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  for (const args of [["state"], ["open"], ["quit"], ["fill", "--text-file", short], ["submit", "--text-file", short], ["task", "--text-file", short, "--after", "1"]])
    assert.equal(JSON.parse(spawnSync(cli, args, { encoding: "utf8", env }).stdout).reason, "--ocu or --host is required");
  assert.equal(fs.existsSync(reached), false);
});
