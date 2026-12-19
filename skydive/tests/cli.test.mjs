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
const task = (id, ...more) => call(["task", "--id", String(id), ...more]);

test("a request and then an answer go in, each by its own record, and Skydive is turned off", () => {
  world({ late: 3000 });
  assert.deepEqual([call(["open"]).status, call(["state"]).state.records], ["open", true]);
  assert.equal(fill(ASK).status, "ready");
  const sent = submit(ASK);
  assert.deepEqual([sent.status, sent.task, sent.state.draft], ["taken", { id: 54, state: "active", reason: null, ended: false }, ""]);
  assert.deepEqual([now().took, now().pressed, now().front], [ASK, 1, TEXTEDIT]);
  call(["open"]);
  fill("Blue.");
  assert.deepEqual(submit("Blue.").task, { id: 55, state: "queued", reason: null, ended: false });
  assert.deepEqual([task(55, "--wait", "10").task.ended, task(54, "--wait", "2").task.ended], [true, false]);
  assert.equal(call(["quit"]).status, "quit");
  assert.equal(call(["quit"]).status, "already_quit");
  assert.deepEqual(task(54).task, { id: 54, state: "done", reason: "appQuit", ended: true });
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
  ]) {
    world({ front: SKYDIVE, draft: ASK, ...w });
    const r = submit(ASK);
    assert.deepEqual([r.status, now().pressed], [status, 1], JSON.stringify(w));
    if (reason) assert.match(r.reason, reason);
    else assert.equal(r.reason, undefined);
  }
  // The user clears the field, so nothing went in although it is empty.
  world({ front: SKYDIVE, draft: ASK, deaf: true, userTypes: { after: 2, text: "" } });
  assert.deepEqual([submit(ASK).status, now().took], ["unconfirmed", undefined]);
});

test("a submit whose answer is cut off is unconfirmed, and a later look finds the record", () => {
  world({ front: SKYDIVE, draft: ASK });
  const r = submit(ASK, `${fake} >/dev/null; echo '@@SKYDIVE {'`);
  assert.deepEqual([r.status, now().pressed, task(54).status], ["unconfirmed", 1, "read"]);
});

test("task waits for the end, no longer than asked, and reads the records with Skydive off", () => {
  world({ front: SKYDIVE, draft: ASK, runs: 30000 });
  submit(ASK);
  assert.equal(task(54, "--wait", "5").task.ended, false);
  assert.equal(task(54, "--wait", "90").task.ended, true);
  assert.equal(task(99, "--wait", "90").status, "no_record");
  world({ off: true, tasks: [{ id: 54, request: ASK, state: "done", reason: "success", due: 0 }] });
  assert.deepEqual(task(54).task, { id: 54, state: "done", reason: "success", ended: true });
});

test("a store of another shape is not read, and open and state say so", () => {
  for (const [w, reason] of [
    [{ store: [] }, /found 0/], [{ store: ["a7".repeat(32), "b8".repeat(32)] }, /found 2/], [{ version: 5 }, /version 5/],
    [{ storeError: "unable to open database file" }, /unable to open/], [{ tasks: [{ id: 1, status: "done", due: 0 }] }, /no state/],
  ]) {
    world({ front: SKYDIVE, ...w });
    for (const command of ["state", "open"]) {
      const { records, records_reason } = call([command]).state;
      assert.equal(records, false);
      assert.match(records_reason, reason);
    }
  }
  world({ version: 5 });
  assert.equal(task(54).status, "records_unreadable");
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

test("bad arguments exit 2 before ocu is reached, a missing --ocu among them", () => {
  const long = path.join(dir, "long"), short = path.join(dir, "short"), reached = path.join(dir, "reached");
  fs.writeFileSync(long, "a".repeat(1000));
  fs.writeFileSync(short, ASK);
  for (const [args, reason] of [
    [[], /unknown command/], [["toString"], /unknown command/], [["stop"], /unknown command/],
    [["fill"], /--text-file is required/], [["fill", "--text-file", long], /under 1000/],
    [["fill", "--text-file", short, "--over", long], /under 1000/], [["fill", "--text-file", short, "--over", path.join(dir, "none")], /ENOENT/],
    [["submit", "--text-file", short, "--return", "x"], /unexpected --return/], [["submit"], /--text-file is required/],
    [["task"], /--id takes/], [["task", "--id", "1 OR 1"], /--id takes/], [["task", "--id", "1", "--wait", "91"], /--wait takes/],
  ]) {
    const r = call(args, "", `touch "${reached}"`);
    assert.deepEqual([r.exit, reason.test(r.reason)], [2, true], args.join(" "));
  }
  // Should one of them get through, it meets a stub and not the ocu of the Mac the tests run on.
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "ocu"), `#!/bin/sh\ntouch "${reached}"\nexit 1\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  for (const args of [["state"], ["open"], ["quit"], ["fill", "--text-file", short], ["submit", "--text-file", short], ["task", "--id", "1"]])
    assert.equal(JSON.parse(spawnSync(cli, args, { encoding: "utf8", env }).stdout).reason, "--ocu is required");
  assert.equal(fs.existsSync(reached), false);
});
