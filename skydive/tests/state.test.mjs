// States recorded from Skydive in a guest Mac on 2026-12-16 and 17, replayed offline.
// ocu and the Return command are stubbed: nothing here reaches Skydive.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { blocked, parse } from "../scripts/state.mjs";

const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), "../scripts/skydive");
const ASK = "Do not type yet. First ask me which word to type, apple or banana.";
const stop = w => ({ title: "Stop Skydive", bounds: { w } });
const placeholder = { value: "Control computer" };

const ready = { window: 313, front: "com.openai.sky.dive", sidebar: "Skydive 숨기기", areas: [{ value: ASK }], buttons: [stop(8)], texts: [] };
const idle = { ...ready, areas: [{}], texts: [placeholder] };
// The state in which Return went into TextEdit.
const missed = { ...ready, front: "com.apple.TextEdit", texts: [placeholder] };
const asking = { ...idle, front: "com.apple.TextEdit", sidebar: "Skydive 중지", buttons: [stop(24)], texts: [placeholder, { value: "Which word: apple or banana?" }] };
const closed = { window: null, sidebar: "Skydive 열기" };

test("Return is allowed only with the exact text accepted and Skydive in front", () => {
  assert.equal(blocked(parse(ready), ASK), null);
  assert.equal(blocked(parse(ready), ASK + " "), "draft_differs");
  assert.equal(blocked(parse(missed), ASK), "draft_not_accepted");
  assert.equal(blocked(parse({ ...ready, front: "com.apple.TextEdit" }), ASK), "not_frontmost");
  assert.equal(blocked(parse(closed), ASK), "bar_not_open");
  assert.equal(blocked(parse({ error: "cgWindowNotFound" }), ASK), "bar_not_open");
});

test("a running task is told by either button, and its message is read", () => {
  for (const s of [idle, closed, { ...idle, sidebar: undefined }]) assert.equal(parse(s).running, false);
  for (const s of [asking, { ...asking, sidebar: undefined }, { ...asking, buttons: [stop(8)] }, { ...closed, sidebar: "Skydive 중지" }])
    assert.equal(parse(s).running, true);
  assert.equal(parse(asking).message, "Which word: apple or banana?");
});

// Replays one recorded list of states per ocu call, and counts Return presses.
function run(calls, ...args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skydive-"));
  calls.forEach((c, i) => fs.writeFileSync(path.join(dir, `${i}`), [c].flat().map(x => "@@SKYDIVE " + JSON.stringify(x)).join("\n") + "\n"));
  const ocu = `cat >/dev/null; n=$(cat '${dir}/n' 2>/dev/null || echo 0); echo $((n+1)) > '${dir}/n'; cat "${dir}/$n"`;
  fs.writeFileSync(path.join(dir, "text"), ASK + "\n");
  const extra = args[0] === "submit" ? ["--return", `echo x >> '${dir}/pressed'`] : [];
  const p = spawnSync(cli, [...args, "--ocu", ocu, ...extra].map(a => a.replace("TEXT", path.join(dir, "text"))), { encoding: "utf8" });
  const pressed = fs.existsSync(path.join(dir, "pressed")) ? fs.readFileSync(path.join(dir, "pressed"), "utf8").length / 2 : 0;
  fs.rmSync(dir, { recursive: true });
  return { ...JSON.parse(p.stdout), code: p.status, pressed };
}

test("submit presses Return once, and never from the state that lost it", () => {
  const good = run([ready, asking], "submit", "--text-file", "TEXT");
  assert.deepEqual([good.status, good.code, good.pressed], ["submitted", 0, 1]);
  const lost = run([missed], "submit", "--text-file", "TEXT");
  assert.deepEqual([lost.status, lost.reason, lost.pressed], ["not_ready", "draft_not_accepted", 0]);
  const stuck = run([ready, ready], "submit", "--text-file", "TEXT");
  assert.deepEqual([stuck.status, stuck.code, stuck.pressed], ["submit_unconfirmed", 8, 1]);
});

test("fill keeps a draft that is not its own and reports a bar it cannot submit from", () => {
  assert.equal(run([{ ...ready, areas: [{ value: "a draft of the user's" }] }], "fill", "--text-file", "TEXT").status, "draft_present");
  assert.equal(run([idle, missed], "fill", "--text-file", "TEXT").status, "not_ready");
  assert.equal(run([idle, ready], "fill", "--text-file", "TEXT").status, "ready");
});

test("watch tells a standing message, a running task and an idle bar apart", () => {
  assert.equal(run([[{ ...asking, steady: 9000 }]], "watch").status, "message_standing");
  assert.equal(run([[{ ...asking, steady: 2000 }]], "watch").status, "running");
  const ended = run([[{ ...asking, steady: 2000 }, { ...idle, steady: 0 }]], "watch");
  assert.deepEqual([ended.status, ended.messages], ["idle", ["Which word: apple or banana?"]]);
});

test("stop reports what it could confirm", () => {
  assert.equal(run([[asking, idle]], "stop").status, "stopped");
  assert.equal(run([[idle, idle]], "stop").status, "already_idle");
  assert.equal(run([[asking, asking]], "stop").status, "stop_unconfirmed");
});

test("bad arguments exit 2 before ocu is reached", () => {
  const long = path.join(os.tmpdir(), `skydive-long-${process.pid}`);
  fs.writeFileSync(long, "a".repeat(1001));
  for (const args of [[], ["nope"], ["toString"], ["fill"], ["fill", "--text-file", long], ["submit", "--text-file", cli], ["watch", "--seconds", "500"], ["state", "--return", "x"]])
    assert.equal(spawnSync(cli, args).status, 2, args.join(" "));
  fs.rmSync(long);
});
