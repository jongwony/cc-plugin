// The driver against a stand-in for ocu and Skydive (fake-ocu.mjs), whose states were recorded in a
// guest Mac on 2026-12-16 and 17. Nothing here reaches Skydive.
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
const ASK = "In TextEdit, type 1 2 3. Then ask me on screen whether anything is left.";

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
const submit = (text, ret = `${fake} return`, ocu) => call(["submit", "--text-file", "-", "--return", ret], text, ocu);

test("a request and then an answer go in, and Skydive is turned off and on again", () => {
  world();
  assert.equal(call(["open"]).status, "open");
  assert.equal(fill(ASK).status, "ready");
  const sent = submit(ASK);
  assert.deepEqual([sent.status, sent.state.draft], ["pressed", ""]);
  assert.deepEqual([now().took, now().front], [ASK, TEXTEDIT]);
  call(["open"]);
  fill("No, that is all.");
  assert.equal(submit("No, that is all.").status, "pressed");
  assert.deepEqual([now().took, now().pressed, now().stray], ["No, that is all.", 2, undefined]);
  assert.equal(call(["quit"]).status, "quit");
  assert.equal(call(["quit"]).status, "already_quit");
  const off = call(["state"]).state;
  assert.deepEqual([off.bar, off.front], [false, TEXTEDIT]);
  assert.equal(fill(ASK).reason, "bar_not_open");
});

test("Return is not pressed unless Skydive is in front with exactly that text taken in", () => {
  for (const [w, reason] of [
    [{ front: SKYDIVE, draft: ASK + " " }, "draft_differs"],
    [{ front: SKYDIVE }, "draft_differs"],
    [{ front: SKYDIVE, draft: ASK, refusesText: true }, "draft_not_accepted"],
    [{ front: SKYDIVE, draft: ASK, cutQuery: true }, "draft_not_accepted"],
    [{ draft: ASK }, "not_frontmost"], // the state in which Return went into TextEdit
    [{ off: true }, "bar_not_open"],
  ]) {
    world(w);
    const r = submit(ASK);
    assert.deepEqual([r.status, r.reason, now().pressed], ["not_ready", reason, undefined]);
  }
});

test("submit presses once and says what it did, and what the bar then holds is only passed on", () => {
  world({ front: SKYDIVE, draft: ASK });
  let r = submit(ASK, "true");
  assert.deepEqual([r.status, r.state.draft], ["pressed", ASK]);
  r = submit(ASK, "echo the window is hidden >&2; exit 3");
  assert.deepEqual([r.status, r.reason], ["return_failed", "the window is hidden"]);
  r = submit(ASK, `${fake} return; exit 4`);
  assert.deepEqual([r.status, r.state.draft, now().pressed], ["return_failed", "", 1]);
  // The user clears the field, so nothing went in although it is empty.
  world({ front: SKYDIVE, draft: ASK, userTypes: { after: 2, text: "" } });
  r = submit(ASK, "true");
  assert.deepEqual([r.status, r.state.draft, now().took], ["pressed", "", undefined]);
});

test("an answer cut off after Return still gives one, and no second Return", () => {
  world({ front: SKYDIVE, draft: ASK });
  const cut = path.join(dir, "cut"); // ocu answers in full once, then the connection breaks in a line
  const r = submit(ASK, undefined, `if [ -e "${cut}" ]; then cat >/dev/null; echo '@@SKYDIVE {'; else touch "${cut}"; ${fake}; fi`);
  assert.deepEqual([r.status, r.state.bar, now().pressed], ["pressed", false, 1]);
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
    [["fill", "--text-file", short, "--return", "x"], /unexpected --return/], [["submit", "--text-file", short], /--return is required/],
  ]) {
    const r = call(args, "", `touch "${reached}"`);
    assert.deepEqual([r.exit, reason.test(r.reason)], [2, true], args.join(" "));
  }
  // Should one of them get through, it meets a stub and not the ocu of the Mac the tests run on.
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "ocu"), `#!/bin/sh\ntouch "${reached}"\nexit 1\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  for (const args of [["state"], ["open"], ["quit"], ["fill", "--text-file", short], ["submit", "--text-file", short, "--return", "true"]])
    assert.equal(JSON.parse(spawnSync(cli, args, { encoding: "utf8", env }).stdout).reason, "--ocu is required");
  assert.equal(fs.existsSync(reached), false);
});
