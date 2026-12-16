// States recorded from Skydive in a guest Mac on 2026-12-16 and 17, replayed offline.
// ocu and the Return command are stubbed: nothing here reaches Skydive.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { blocked, messageId, parse } from "../scripts/state.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, "../scripts/skydive");
const ASK = "Do not type yet. First ask me which word to type, apple or banana.";
const stop = w => ({ title: "Stop Skydive", bounds: { w } });
const placeholder = { value: "Control computer" };

const ready = { window: 313, front: "com.openai.sky.dive", sidebar: "Skydive 숨기기", areas: [{ value: ASK }], buttons: [stop(8)], texts: [] };
const idle = { ...ready, areas: [{}], texts: [placeholder] };
// The state in which Return went into TextEdit.
const missed = { ...ready, front: "com.apple.TextEdit", texts: [placeholder] };
const asking = { ...idle, front: "com.apple.TextEdit", sidebar: "Skydive 중지", buttons: [stop(24)], texts: [placeholder, { value: "Which word: apple or banana?" }] };
const closed = { window: null, sidebar: "Skydive 열기" };
const blind = { error: "cgWindowNotFound" };
const QUESTION = "Which word: apple or banana?";
// A field that holds the answer while the question it answers still stands.
const answering = { ...ready, sidebar: "Skydive 중지", buttons: [stop(24)], texts: [{ value: QUESTION }] };

test("Return is allowed only with the exact text accepted and Skydive in front", () => {
  assert.equal(blocked(parse(ready), ASK), null);
  assert.equal(blocked(parse(ready), ASK + " "), "draft_differs");
  assert.equal(blocked(parse(missed), ASK), "draft_not_accepted");
  assert.equal(blocked(parse({ ...ready, front: "com.apple.TextEdit" }), ASK), "not_frontmost");
  assert.equal(blocked(parse(closed), ASK), "bar_not_open");
  assert.equal(blocked(parse(blind), ASK), "bar_not_open");
  assert.equal(blocked(parse({ ...ready, sidebar: undefined }), ASK), "stop_button_not_seen");
});

test("a new task goes to an idle bar only, and an answer only to the message it answers", () => {
  assert.equal(blocked(parse(answering), ASK), "task_running");
  assert.equal(blocked(parse({ ...ready, texts: [{ value: "Continue?" }] }), ASK), "message_standing");
  const id = parse(answering).message_id;
  assert.equal(id, messageId(QUESTION));
  assert.equal(blocked(parse(answering), ASK, id), null);
  assert.equal(blocked(parse({ ...answering, texts: [{ value: "Continue?" }] }), ASK, id), "message_changed");
  assert.equal(blocked(parse({ ...answering, texts: [] }), ASK, id), "message_changed");
});

test("a running task is told by either button, and its message is read", () => {
  assert.equal(parse(idle).running, false);
  // What was not read is not an idle bar.
  for (const s of [closed, blind, { window: null }, { ...idle, sidebar: undefined }]) assert.equal(parse(s).running, null);
  for (const s of [asking, { ...asking, sidebar: undefined }, { ...asking, buttons: [stop(8)] }, { ...closed, sidebar: "Skydive 중지" }])
    assert.equal(parse(s).running, true);
  assert.equal(parse(asking).message, QUESTION);
  assert.equal(parse(asking).front, "com.apple.TextEdit");
});

// Replays one recorded list of states per ocu call, and counts Return presses.
function run(calls, args, returns = "true") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skydive-"));
  calls.forEach((c, i) => fs.writeFileSync(path.join(dir, `${i}`), [c].flat().map(x => "@@SKYDIVE " + JSON.stringify(x)).join("\n") + "\n"));
  const ocu = `cat >/dev/null; n=$(cat '${dir}/n' 2>/dev/null || echo 0); echo $((n+1)) > '${dir}/n'; cat "${dir}/$n"`;
  fs.writeFileSync(path.join(dir, "text"), ASK + "\n");
  const extra = args[0] === "submit" ? ["--return", `echo x >> '${dir}/pressed'; ${returns}`] : [];
  const p = spawnSync(cli, [...args, "--ocu", ocu, ...extra].map(a => a.replace("TEXT", path.join(dir, "text"))), { encoding: "utf8" });
  const pressed = fs.existsSync(path.join(dir, "pressed")) ? fs.readFileSync(path.join(dir, "pressed"), "utf8").length / 2 : 0;
  fs.rmSync(dir, { recursive: true });
  return { ...JSON.parse(p.stdout), code: p.status, pressed };
}

const submit = (calls, returns, ...more) => run(calls, ["submit", "--text-file", "TEXT", ...more], returns);
const fill = calls => run(calls, ["fill", "--text-file", "TEXT"]);
const watch = states => run([states], ["watch"]);

test("submit presses Return once, and never from the state that lost it", () => {
  const good = submit([ready, asking]);
  assert.deepEqual([good.status, good.code, good.pressed], ["submitted", 0, 1]);
  const lost = submit([missed]);
  assert.deepEqual([lost.status, lost.reason, lost.pressed], ["not_ready", "draft_not_accepted", 0]);
  const stuck = submit([ready, ready]);
  assert.deepEqual([stuck.status, stuck.code, stuck.pressed], ["submit_unconfirmed", 8, 1]);
});

test("submit does not press Return into a task or a message it was not told of", () => {
  const busy = submit([answering]);
  assert.deepEqual([busy.reason, busy.pressed], ["task_running", 0]);
  const prompt = submit([{ ...answering, texts: [{ value: "Continue?" }] }], "true", "--reply-to", messageId(QUESTION));
  assert.deepEqual([prompt.reason, prompt.pressed, prompt.state.message], ["message_changed", 0, "Continue?"]);
  const reply = submit([answering, idle], "true", "--reply-to", messageId(QUESTION));
  assert.deepEqual([reply.status, reply.pressed], ["submitted", 1]);
});

test("a field that only changed, and a read that failed, are not a submission", () => {
  for (const value of [ASK + "\n", ASK + " and"]) assert.equal(submit([ready, { ...ready, areas: [{ value }] }]).status, "submit_unconfirmed");
  assert.equal(submit([ready, { ...ready, areas: [] }]).status, "submit_unconfirmed");
  assert.equal(submit([ready, idle]).status, "submit_unconfirmed");
  const dead = submit([ready]);
  assert.deepEqual([dead.status, dead.pressed, dead.state.running], ["submit_unconfirmed", 1, null]);
  assert.equal(submit([ready], "exit 1").status, "return_failed");
});

test("fill keeps a draft that is not its own and reports a bar it cannot submit from", () => {
  assert.equal(fill([{ ...ready, areas: [{ value: "a draft of the user's" }] }]).status, "draft_present");
  assert.equal(fill([[idle, { ...ready, areas: [{ value: "typed meanwhile" }], typed: false }]]).status, "draft_present");
  assert.equal(fill([[idle, missed]]).status, "not_ready");
  assert.equal(fill([asking]).reason, "task_running");
  assert.equal(fill([[idle, ready]]).status, "ready");
});

test("watch tells a standing message, a running task and an idle bar apart", () => {
  assert.equal(watch([{ ...asking, steady: 9000 }]).status, "message_standing");
  assert.equal(watch([{ ...asking, steady: 2000 }]).status, "running");
  const ended = watch([{ ...asking, steady: 2000 }, idle, idle, idle]);
  assert.deepEqual([ended.status, ended.messages], ["idle", [QUESTION]]);
  assert.equal(watch([asking, idle]).status, "running");
});

test("watch does not call a request that was not sent, or a bar it cannot read, the end of a task", () => {
  assert.equal(watch([ready, ready, ready]).status, "not_submitted");
  for (const s of [blind, { window: null }, { ...idle, sidebar: undefined }]) {
    const lost = watch([s, s, s]);
    assert.deepEqual([lost.status, lost.ok], ["unreadable", false]);
  }
});

test("stop says a task stopped only where it read an idle bar", () => {
  const stopping = states => run(states.length ? [states] : [], ["stop"]).status;
  assert.equal(stopping([asking, idle]), "stopped");
  assert.equal(stopping([idle, idle]), "already_idle");
  for (const states of [[asking, asking], [asking, blind], [idle, asking], [blind, blind], [{ window: null }, { window: null }], [asking], [idle], []])
    assert.equal(stopping(states), "stop_unconfirmed", JSON.stringify(states.map(s => s.sidebar)));
});

test("the program sent to ocu runs a whole task against a stand-in for Skydive", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skydive-world-"));
  const file = path.join(dir, "world.json"), fake = `"${process.execPath}" "${path.join(here, "fake-ocu.mjs")}" "${file}"`;
  const world = w => fs.writeFileSync(file, JSON.stringify({ front: "com.apple.TextEdit", draft: "", message: "", running: false, ...w }));
  const now = () => JSON.parse(fs.readFileSync(file, "utf8"));
  const call = (args, input) => {
    const p = spawnSync(cli, [...args, "--ocu", fake, ...(args[0] === "submit" ? ["--return", `${fake} return`] : [])], { input, encoding: "utf8" });
    return JSON.parse(p.stdout);
  };
  const put = ["--text-file", "-"];
  world({ next: QUESTION });
  assert.equal(call(["open"]).status, "open");
  assert.equal(call(["fill", ...put], ASK).status, "ready");
  assert.equal(call(["submit", ...put], ASK).status, "submitted");
  const asked = call(["watch", "--seconds", "20"]);
  assert.equal(asked.status, "message_standing");
  const reply = [...put, "--reply-to", asked.state.message_id];
  assert.equal(call(["open"]).status, "open");
  assert.equal(call(["fill", ...put], "apple").reason, "task_running");
  assert.equal(call(["fill", ...reply], "apple").status, "ready");
  assert.equal(call(["submit", ...reply], "apple").status, "submitted");
  assert.equal(call(["stop"]).status, "stopped");
  assert.equal(call(["stop"]).status, "already_idle");
  assert.equal(call(["watch", "--seconds", "5"]).status, "idle");
  assert.deepEqual([now().pressed, now().clicks], [2, 1]);

  // The user types after the bar was read.
  world({ front: "com.openai.sky.dive", typing: "no, the other file" });
  assert.equal(call(["fill", ...put], ASK).status, "draft_present");
  assert.equal(now().draft, "no, the other file");
  // The sidebar button lies behind a long chat, past ocu's default budget and then past any.
  world({ front: "com.openai.sky.dive", nodes: 3000 });
  assert.equal(call(["state"]).state.stop_button, true);
  world({ running: true, nodes: 9000 });
  assert.equal(call(["stop"]).status, "stop_unconfirmed");
  fs.rmSync(dir, { recursive: true });
});

test("bad arguments exit 2 before ocu is reached", () => {
  const long = path.join(os.tmpdir(), `skydive-long-${process.pid}`);
  fs.writeFileSync(long, "a".repeat(1001));
  for (const args of [[], ["nope"], ["toString"], ["fill"], ["fill", "--text-file", long], ["submit", "--text-file", cli], ["fill", "--text-file", cli, "--reply-to", ""], ["watch", "--seconds", "500"], ["state", "--return", "x"]])
    assert.equal(spawnSync(cli, args).status, 2, args.join(" "));
  fs.rmSync(long);
});
