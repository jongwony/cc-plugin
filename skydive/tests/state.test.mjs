// States recorded from Skydive in a guest Mac on 2026-12-16 and 17, replayed offline.
// ocu and the Return command are stubbed: nothing here reaches Skydive.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { blocked, idOf, parse } from "../scripts/state.mjs";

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
  assert.equal(id, idOf(QUESTION));
  // Two questions that shared a name of 32 bits.
  assert.notEqual(idOf("Use Bf?"), idOf("Use EA?"));
  assert.equal(blocked(parse(answering), ASK, id), null);
  assert.equal(blocked(parse({ ...answering, texts: [{ value: "Continue?" }] }), ASK, id), "message_changed");
  assert.equal(blocked(parse({ ...answering, texts: [] }), ASK, id), "message_changed");
});

test("a running task is told by either button, and its message is read", () => {
  assert.equal(parse(idle).running, false);
  // What was not read is not an idle bar.
  for (const s of [closed, blind, { window: null }, { ...idle, areas: [] }, { ...idle, sidebar: undefined }]) assert.equal(parse(s).running, null);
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
const fill = (calls, ...more) => run(calls, ["fill", "--text-file", "TEXT", ...more]);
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
  const prompt = submit([{ ...answering, texts: [{ value: "Continue?" }] }], "true", "--reply-to", idOf(QUESTION));
  assert.deepEqual([prompt.reason, prompt.pressed, prompt.state.message], ["message_changed", 0, "Continue?"]);
  const working = { ...asking, texts: [placeholder, { value: "Type apple in TextEdit" }] };
  for (const after of [working, { ...idle, ran: true }]) {
    const reply = submit([answering, after], "true", "--reply-to", idOf(QUESTION));
    assert.deepEqual([reply.status, reply.pressed], ["submitted", 1]);
  }
});

test("a field that only changed, and a read that failed, are not a submission", () => {
  for (const value of [ASK + "\n", ASK + " and"]) assert.equal(submit([ready, { ...ready, areas: [{ value }] }]).status, "submit_unconfirmed");
  assert.equal(submit([ready, { ...ready, areas: [] }]).status, "submit_unconfirmed");
  assert.equal(submit([ready, idle]).status, "submit_unconfirmed");
  const dead = submit([ready]);
  assert.deepEqual([dead.status, dead.pressed, dead.state.running], ["submit_unconfirmed", 1, null]);
  assert.equal(submit([ready], "exit 1").status, "return_failed");
  // An answer that was edited, or whose question still stands, did not go in.
  for (const after of [{ ...answering, areas: [{ value: "Do not" }] }, { ...answering, areas: [] }, asking])
    assert.equal(submit([answering, after], "exit 1", "--reply-to", idOf(QUESTION)).status, "return_failed");
});

test("fill keeps a draft that is not its own and reports a bar it cannot submit from", () => {
  assert.equal(fill([{ ...ready, areas: [{ value: "a draft of the user's" }] }]).status, "draft_present");
  assert.equal(fill([[idle, { ...ready, areas: [{ value: "typed meanwhile" }], typed: false }]]).status, "draft_present");
  assert.equal(fill([[idle, missed]]).status, "not_ready");
  assert.equal(fill([asking]).reason, "task_running");
  assert.equal(fill([[idle, ready]]).status, "ready");
  // Claude's own earlier text goes by its name, and only by that.
  const stale = { ...ready, areas: [{ value: "apple" }] };
  assert.equal(fill([[stale, ready]], "--over", idOf("apple")).status, "ready");
  assert.equal(fill([stale], "--over", idOf("banana")).status, "draft_present");
});

test("watch tells a standing message, a running task and an idle bar apart", () => {
  assert.equal(watch([{ ...asking, steady: 9000 }]).status, "message_standing");
  assert.equal(watch([{ ...asking, steady: 2000 }]).status, "running");
  const ended = watch([{ ...asking, steady: 2000 }, idle, idle, idle]);
  assert.deepEqual([ended.status, ended.messages], ["idle", [QUESTION]]);
  assert.equal(watch([asking, idle]).status, "running");
  // A task that closes with a text has ended all the same.
  const done = { ...idle, texts: [placeholder, { value: "Done: saved the note" }], steady: 9000 };
  const closing = watch([asking, done, done, done]);
  assert.deepEqual([closing.status, closing.state.message], ["idle", "Done: saved the note"]);
});

test("watch leaves a draft in the state of an ended task, and does not call a bar it cannot read an end", () => {
  const steer = { ...ready, areas: [{ value: "a correction, half typed" }] };
  const ended = watch([asking, steer, steer, steer]);
  assert.deepEqual([ended.status, ended.state.draft], ["idle", "a correction, half typed"]);
  for (const s of [blind, { window: null }, { ...idle, sidebar: undefined }]) {
    const lost = watch([s, s, s]);
    assert.deepEqual([lost.status, lost.ok], ["unreadable", false]);
  }
});

test("open is not done while the button that stops a task is not seen", () => {
  const opening = state => { const r = run([state], ["open"]); return r.reason ?? r.status; };
  assert.deepEqual([idle, { ...idle, sidebar: undefined }, { ...idle, front: "com.apple.TextEdit" }, blind].map(s => opening({ front: "com.openai.sky.dive", ...s })),
    ["open", "stop_button_not_seen", "not_frontmost", "bar_not_open"]);
});

test("stop says a task stopped only where it read an idle bar", () => {
  const stopping = states => run(states.length ? [states] : [], ["stop"]).status;
  assert.equal(stopping([asking, idle]), "stopped");
  assert.equal(stopping([idle, idle]), "already_idle");
  for (const states of [[asking, asking], [asking, blind], [idle, asking], [blind, blind], [{ window: null }, { window: null }], [asking], [idle], []])
    assert.equal(stopping(states), "stop_unconfirmed", JSON.stringify(states.map(s => s.sidebar)));
});

test("quit says Skydive is off only where it read that none is left", () => {
  const quitting = calls => { const r = run(calls, ["quit"]); return [r.status, r.code]; };
  assert.deepEqual(quitting([{ ran: 1, left: 0 }]), ["quit", 0]);
  assert.deepEqual(quitting([{ ran: 0, left: 0 }]), ["already_quit", 0]);
  for (const calls of [[{ ran: 1, left: 1 }], [{ ran: null, left: null }], []]) assert.deepEqual(quitting(calls), ["quit_unconfirmed", 8]);
});

test("the program sent to ocu runs a whole task against a stand-in for Skydive", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skydive-world-"));
  const file = path.join(dir, "world.json"), fake = `"${process.execPath}" "${path.join(here, "fake-ocu.mjs")}" "${file}"`;
  const world = w => fs.writeFileSync(file, JSON.stringify({ front: "com.apple.TextEdit", draft: "", message: "", running: false, ...w }));
  const call = (args, input) => JSON.parse(spawnSync(cli, [...args, "--ocu", fake], { input, encoding: "utf8" }).stdout);
  const key = ["--return", `${fake} return`];
  const put = ["--text-file", "-"];
  world({ next: QUESTION });
  assert.equal(call(["open"]).status, "open");
  assert.equal(call(["fill", ...put], ASK).status, "ready");
  assert.equal(call(["submit", ...put, ...key], ASK).status, "submitted");
  const asked = call(["watch", "--seconds", "20"]);
  assert.equal(asked.status, "message_standing");
  const reply = [...put, "--reply-to", asked.state.message_id];
  assert.equal(call(["open"]).status, "open");
  assert.equal(call(["fill", ...put], "apple").reason, "task_running");
  assert.equal(call(["fill", ...reply], "apple").status, "ready");
  const now = () => JSON.parse(fs.readFileSync(file, "utf8"));
  world({ ...now(), next: "Type apple in TextEdit" });
  assert.equal(call(["submit", ...reply, ...key], "apple").status, "submitted");
  assert.equal(call(["stop"]).status, "stopped");
  assert.equal(call(["stop"]).status, "already_idle");
  assert.equal(call(["watch", "--seconds", "5"]).status, "idle");
  assert.deepEqual([now().pressed, now().clicks], [2, [9]]);

  // The user types after the bar was read.
  world({ front: "com.openai.sky.dive", typing: "no, the other file" });
  assert.equal(call(["fill", ...put], ASK).status, "draft_present");
  assert.equal(now().draft, "no, the other file");
  // On a Mac whose user presses Return, submit waits for it, and a task that came first is not ours.
  world({ front: "com.apple.Terminal", draft: ASK, userReturn: 3 });
  const waited = call(["submit", ...put], ASK);
  assert.deepEqual([waited.status, now().pressed], ["submitted", 1]);
  world({ draft: ASK, otherTask: 2 });
  const other = call(["submit", ...put], ASK);
  assert.deepEqual([other.status, other.state.draft, now().pressed], ["submit_unconfirmed", ASK, undefined]);
  // A project's row and a row's own small button name Skydive too, above the one that stops it.
  world({ running: true, others: [["Skydive 프로젝트", 220, 200], ["Skydive 사용법 메뉴", 24, 240]] });
  assert.deepEqual([call(["stop"]).status, now().clicks], ["stopped", [9]]);
  // Skydive is turned off after a task, and on again for the next one.
  world({ running: true });
  assert.equal(call(["quit"]).status, "quit");
  assert.equal(call(["quit"]).status, "already_quit");
  assert.deepEqual([call(["state"]).state.bar, call(["fill", ...put], ASK).reason], [false, "bar_not_open"]);
  assert.equal(call(["open"]).status, "open");
  assert.equal(call(["fill", ...put], ASK).status, "ready");
  world({ running: true, refuses: true });
  assert.deepEqual([call(["quit"]).status, now().running], ["quit_unconfirmed", true]);
  // The sidebar button lies behind a long chat, past ocu's default budget and then past any.
  world({ front: "com.openai.sky.dive", nodes: 3000 });
  assert.equal(call(["state"]).state.stop_button, true);
  // A cut query has not read the button that stops a task, though it found another small one.
  world({ running: true, narrow: true, nodes: 9000, others: [["Skydive 사용법 메뉴", 24, 240]] });
  const cut = call(["state"]).state;
  assert.deepEqual([cut.stop_button, cut.running, call(["stop"]).status, now().clicks], [false, null, "stop_unconfirmed", undefined]);
  // A guest that has just started: neither Skydive nor ChatGPT is open. Skydive launches behind, takes
  // no text until it is reopened, and the Mac is too busy at first to answer osascript.
  world({ off: true, chatOff: true, cold: true, slow: 2 });
  assert.deepEqual([call(["open"]).status, now().chatOpened, now().opens], ["open", "-g", 2]);
  assert.equal(call(["fill", ...put], ASK).status, "ready");
  fs.rmSync(dir, { recursive: true });
});

test("bad arguments exit 2 before ocu is reached", () => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "skydive-bin-")), long = path.join(bin, "long");
  fs.writeFileSync(path.join(bin, "ocu"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  fs.writeFileSync(long, "a".repeat(1000));
  for (const args of [[], ["nope"], ["toString"], ["fill"], ["fill", "--text-file", long], ["submit", "--text-file", cli], ["submit", "--text-file", cli, "--over", "x"], ["fill", "--text-file", cli, "--reply-to", ""], ["watch", "--seconds", "500"], ["state", "--return", "x"]])
    // Should one of them get through, it meets a stub and not the ocu of this Mac.
    assert.equal(spawnSync(cli, args, { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } }).status, 2, args.join(" "));
  fs.rmSync(bin, { recursive: true });
});
