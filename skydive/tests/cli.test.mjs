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
const call = (args, input, ocu = fake) => {
  const p = spawnSync(cli, [...args, "--ocu", ocu], { input, encoding: "utf8" });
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
  assert.equal(task(ASK, 0, "--wait", "90").task.ended, true);
  world({ front: SKYDIVE, draft: ASK, runs: 60000 });
  submit(ASK);
  // A read that fails later in the wait is said, and at once.
  fs.writeFileSync(file, JSON.stringify({ ...now(), storeGone: Date.now() + (now().skew ?? 0) + 10000 }));
  const at = now().skew ?? 0;
  assert.equal(task(ASK, 0, "--wait", "60").status, "records_unreadable");
  assert.ok((now().skew ?? 0) - at < 12000);
  world({ tasks: [{ id: 54, request: ASK, state: "done", due: 0 }] });
  for (const [text, after] of [["Blue.", 0], [ASK, 54]]) assert.equal(task(text, after, "--wait", "90").status, "no_record");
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
  assert.equal(task(ASK, 53, "--wait", "90").status, "records_unreadable");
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
});

test("a Skydive that does not quit, and an ocu that does not answer, are said as such", () => {
  world({ refusesQuit: true });
  assert.equal(call(["quit"]).reason, "Skydive ran when last seen");
  world({ busy: 2 });
  assert.deepEqual([call(["quit"]).status, now().off], ["quit", true]);
  assert.equal(call(["quit"], "", "exit 1").status, "quit_unconfirmed");
  assert.match(call(["state"], "", "echo no bridge >&2; exit 1").reason, /no bridge$/);
});

test("on the user's own Mac the store is not touched, and submit goes by the field, pressing once", () => {
  const reason = /not read on the user's own Mac/;
  for (const w of [{ off: true }, { deaf: true }]) {
    world(w);
    for (const command of ["open", "state"]) {
      const { records, records_reason } = call([command, "--host"]).state;
      assert.equal(records, false);
      assert.match(records_reason, reason);
    }
    assert.equal(call(["fill", "--host", "--text-file", "-"], ASK).status, "ready");
    const r = call(["submit", "--text-file", "-", "--host"], ASK);
    assert.deepEqual([r.status, r.state.draft, r.after, now().pressed], w.deaf ? ["not_taken", ASK, undefined, 1] : ["unconfirmed", "", undefined, 1]);
    if (!w.deaf) assert.match(r.reason, /the field changed/);
    assert.equal(call(["quit", "--host"]).status, "quit");
    assert.equal(now().storeTouched, undefined);
  }
  assert.equal(call(["state"]).state.records, true);
  assert.equal(now().storeTouched, true); // the mark works
  world({ front: SKYDIVE, draft: ASK, deaf: true, keyError: "no permission" });
  assert.deepEqual([call(["submit", "--text-file", "-", "--host"], ASK)].map(r => [r.status, r.reason])[0], ["not_taken", "no permission"]);
});

test("on the user's own Mac, locked, nothing calls the app, which could open the lock, and quit still quits", () => {
  for (const args of [["state"], ["open"], ["fill", "--text-file", "-"], ["submit", "--text-file", "-"]]) {
    world({ locked: true, noApp: true, draft: ASK, front: SKYDIVE });
    const r = call([...args, "--host"], ASK);
    assert.deepEqual([r.exit, r.status, now().pressed, now().opens, now().draft], [9, "locked", undefined, undefined, ASK], args[0]);
  }
  assert.deepEqual([call(["quit", "--host"]).status, now().off], ["quit", true]);
  world({ locked: true }); // a guest's bridge sees to the guest's own lock
  assert.equal(call(["open"]).status, "open");
});

test("on the user's own Mac, no app call follows a lock that falls during a command", () => {
  // The app is called once to bind it, three times to look at the bar, and twice more to find the field.
  for (const [args, w, pressed, said] of [
    [["open"], { off: true, slow: 9000, lockAt: Date.now() + 5000 }, undefined, /no Return was sent/],
    [["fill", "--text-file", "-"], { front: SKYDIVE, lockAfter: 6 }, undefined, /no Return was sent/],
    [["submit", "--text-file", "-"], { front: SKYDIVE, draft: ASK, lockAfter: 4 }, undefined, /no Return was sent/],
    [["submit", "--text-file", "-"], { front: SKYDIVE, draft: ASK, lockAfter: 5 }, 1, /the Return had been sent/],
  ]) {
    world(w);
    const r = call([...args, "--host"], ASK);
    assert.deepEqual([r.exit, r.status, now().calledLocked, now().pressed], [9, "locked", undefined, pressed], args[0]);
    assert.match(r.reason, said);
    if (args[0] === "fill") assert.equal(now().draft, "");
  }
  world({ front: SKYDIVE, busy: 1 }); // one lock read that fails is read again
  assert.equal(call(["state", "--host"]).state.bar, true);
  world({ front: SKYDIVE, busy: 2, noApp: true });
  assert.equal(call(["state", "--host"]).status, "locked");
});

test("on the user's own Mac, a lock read that takes too long holds the Return back", () => {
  world({ front: SKYDIVE, draft: ASK, slowLock: 4 }); // the read right before the key
  const r = call(["submit", "--text-file", "-", "--host"], ASK);
  assert.deepEqual([r.exit, r.status, r.reason, r.state.draft, now().pressed], [6, "not_ready", "too_late", ASK, undefined]);
  world({ front: SKYDIVE, draft: ASK, slowLock: 4 }); // no lock is read in a guest
  assert.deepEqual([submit(ASK).status, now().pressed], ["taken", 1]);
});

test("on the user's own Mac, open does not bring back a Skydive the user quits meanwhile", () => {
  const w = () => ({ launching: true, quitAt: Date.now() + 1000 });
  world(w());
  const r = call(["open", "--host"]);
  assert.deepEqual([r.exit, r.status, now().off, now().opens], [6, "not_ready", true, 1]);
  assert.match(r.reason, /^quit_by_user/);
  world(w());
  assert.equal(call(["open"]).status, "open");
  world({ off: true });
  assert.equal(call(["open", "--host"]).status, "open");
});

test("what needs no bar runs in plain node too, as --host runs it", () => {
  // In a home without a store, so that nothing of this Mac's is read. `quit` is not run this way here:
  // it would reach the Skydive of the Mac the tests run on.
  const p = spawnSync(cli, ["task", "--text-file", "-", "--after", "0", "--ocu", `"${process.execPath}" --input-type=module -`], { input: ASK, encoding: "utf8", env: { ...process.env, HOME: dir } });
  const r = JSON.parse(p.stdout);
  assert.deepEqual([r.exit, r.status], [9, "records_unreadable"]);
  assert.match(r.reason, /ENOENT/);
});

// scripts/screen itself, its macOS calls answered by a made-up Mac: no app here is hidden or shown.
const screen = (apps, ...args) => screenOn(apps, () => assert.fail("no dialog"), ...args);
const screenOn = (apps, displayDialog, ...args) => {
  const wrap = a => ({
    processIdentifier: a.pid, bundleIdentifier: a.id, localizedName: a.id, activationPolicy: a.accessory ? 1 : 0, terminated: false,
    get hidden() { return Boolean(a.hidden); }, get hide() { a.hidden = !a.stuck; return true; }, get unhide() { a.hidden = Boolean(a.stuck); return true; },
  });
  let printed = null;
  const $ = Object.assign(s => ({ dataUsingEncoding: () => s }), {
    NSFileHandle: { fileHandleWithStandardOutput: { writeData: s => { printed = JSON.parse(s); } } }, exit() {},
    NSRunLoop: { currentRunLoop: { runUntilDate() {} } }, NSDate: { dateWithTimeIntervalSinceNow() {} },
    NSWorkspace: { sharedWorkspace: { runningApplications: { count: apps.length, objectAtIndex: i => wrap(apps[i]) } } },
    CGWindowListCopyWindowInfo: () => apps.filter(a => a.window && !a.hidden).map(a => ({ kCGWindowLayer: 0, kCGWindowAlpha: 1, kCGWindowOwnerPID: a.pid })),
    CGSessionCopyCurrentDictionary: () => ({}),
  });
  const ObjC = { import() {}, unwrap: v => v, deepUnwrap: v => v, castRefToObject: v => v };
  const source = fs.readFileSync(path.join(here, "../scripts/screen"), "utf8").replace(/^#!.*/, "");
  new Function("ObjC", "$", "Application", source + "\nreturn run;")(ObjC, $, { currentApplication: () => ({ displayDialog }) })(args);
  return printed;
};

test("screen hides what list names, and shows that again", () => {
  const apps = [
    { id: "task", pid: 1, window: true }, { id: "chat", pid: 2, window: true }, { id: "twice", pid: 3, hidden: true }, { id: "twice", pid: 4, window: true },
    { id: "windowless", pid: 5 }, { id: "panel", pid: 6, window: true, accessory: true }, { id: "agent", pid: 7, accessory: true }, { id: SKYDIVE, pid: 8, window: true },
  ];
  const listed = screen(apps, "list");
  assert.deepEqual([listed.skydive_running, listed.locked, listed.apps.map(a => [a.entry, a.windows, a.regular])],
    [true, false, [["task:1", 1, true], ["chat:2", 1, true], ["twice:4", 1, true], ["windowless:5", 0, true], ["panel:6", 1, false]]]);
  const refused = screen(apps, "hide", "task", "Chat");
  assert.deepEqual([refused.exit, refused.status, refused.not_running, apps.filter(a => a.hidden).length], [2, "not_running", ["Chat"], 1]);
  const { exit, not_hidden } = screen(apps, "hide", "task");
  assert.deepEqual([exit, not_hidden, screen(apps, "list").apps.map(a => a.id)], [0, [], ["task", "panel"]]);
  assert.deepEqual([screen(apps, "show").exit, apps.filter(a => a.hidden).length], [0, 4]);
  apps[1].hidden = false; // one comes up again, beside an app the task opened
  apps.push({ id: "opened", pid: 9, window: true });
  const again = screen(apps, "rehide", "chat:2", "over:10");
  assert.deepEqual([again.exit, apps[1].hidden, again.gone, apps[8].hidden], [0, true, ["over:10"], undefined]);
  // Everything the list named, the app that stayed and the one hide leaves included.
  const left = apps.filter(a => a.id !== "windowless"), shown = screen(left, "show", ...listed.apps.map(a => a.entry));
  assert.deepEqual([shown.exit, shown.not_shown, shown.gone, left.filter(a => a.hidden).map(a => a.pid)], [0, [], ["windowless:5"], [3]]);
});

test("screen says which apps did not hide or show, and refuses what it cannot read", () => {
  const apps = [{ id: "task", pid: 1 }, { id: "chat", pid: 2, stuck: true }];
  const hide = screen(apps, "hide", "task");
  assert.deepEqual([hide.exit, hide.status, hide.not_hidden], [8, "incomplete", ["chat:2"]]);
  assert.deepEqual([screen(apps, "rehide", "chat:2").exit, screen(apps, "rehide", "chat:2").not_hidden], [8, ["chat:2"]]);
  apps[1].hidden = true;
  const show = screen(apps, "show", "chat:2");
  assert.deepEqual([show.exit, show.status, show.not_shown], [8, "incomplete", ["chat:2"]]);
  for (const args of [[], ["hide"], ["show", "chat"], ["rehide"], ["rehide", "chat"], ["tell"], ["tell", " "], ["tell", "a", "b"], ["list", "x"], ["quit", "x"]]) assert.deepEqual([screen(apps, ...args).exit, screen(apps, ...args).status], [2, "usage"], args.join(" "));
});

test("screen tell shows the text alone, and says how the dialog ended", () => {
  const shown = [], dialog = gaveUp => (text, options) => { shown.push([text, options]); return { gaveUp }; };
  assert.deepEqual([screenOn([], dialog(false), "tell", "Press Return.").status, screenOn([], dialog(true), "tell", "Press Return.").status], ["closed", "gave_up"]);
  assert.deepEqual(shown[0], ["Press Return.", { withTitle: "Claude", buttons: ["OK"], givingUpAfter: 300 }]);
  const failed = screenOn([], () => { throw new Error("no window server"); }, "tell", "x");
  assert.deepEqual([failed.exit, failed.status, failed.reason], [8, "not_told", "no window server"]);
});

test("bad arguments exit 2 before ocu is reached, neither --ocu nor --host among them", () => {
  const long = path.join(dir, "long"), short = path.join(dir, "short"), reached = path.join(dir, "reached");
  fs.writeFileSync(long, "a".repeat(1000));
  fs.writeFileSync(short, ASK);
  for (const [args, reason] of [
    [[], /unknown command/], [["toString"], /unknown command/], [["stop"], /unknown command/],
    [["fill"], /--text-file is required/], [["fill", "--text-file", long], /under 1000/],
    [["fill", "--text-file", short, "--over", long], /under 1000/], [["fill", "--text-file", short, "--over", path.join(dir, "none")], /ENOENT/],
    [["submit", "--text-file", short, "--return", "x"], /unexpected --return/], [["submit"], /--text-file is required/],
    [["task", "--after", "1"], /--text-file is required/], [["task", "--text-file", short], /--after takes/],
    [["task", "--text-file", short, "--after", "1 OR 1"], /--after takes/], [["task", "--text-file", short, "--after", "1", "--wait", "91"], /--wait takes/],
    [["task", "--text-file", short, "--after", "1", "--host"], /takes no --host/],
  ]) {
    const r = call(args, "", `touch "${reached}"`);
    assert.deepEqual([r.exit, reason.test(r.reason)], [2, true], args.join(" "));
  }
  // Should one of them get through, it meets a stub and not the ocu of the Mac the tests run on.
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "ocu"), `#!/bin/sh\ntouch "${reached}"\nexit 1\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  for (const args of [["state"], ["open"], ["quit"], ["fill", "--text-file", short], ["submit", "--text-file", short], ["task", "--text-file", short, "--after", "1"]])
    assert.equal(JSON.parse(spawnSync(cli, args, { encoding: "utf8", env }).stdout).reason, "--ocu or --host is required");
  assert.equal(fs.existsSync(reached), false);
});
