// The launcher and its ocu session, on a locked and an unlocked Mac, with stand-ins for the helper, ioreg, ocu and caffeinate.
// The Mac "is locked" while the file `lock` exists; the stand-in helper answers as the real one does then.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const launcher = path.join(here, "kakao");

const HELPER = `#!/bin/bash
echo "$*" >> "$STUB/helper-runs"
[ ! -e "$STUB/lock" ] || { echo '{"status":"screen_locked"}'; exit 9; }
case "$*" in *"--text-file -"*) cat > "$STUB/stdin" ;; esac
case "$1" in
  full-find) echo '{"begins":"The beginning","window_id":5,"known":[5,6],"from_end":120,"button":{"x":10,"y":20,"w":250,"h":35}}'; exit 0 ;;
esac
[ -z "$HELPER_DIES" ] || kill -9 $$
echo '{"status":"stand-in"}'; exit "\${HELPER_EXIT:-0}"
`;
const OCU = `#!/usr/bin/env node
const fs = require("node:fs"), S = process.env.STUB, a = process.argv.slice(2);
fs.appendFileSync(S + "/ocu-runs", a[0] + "\\n");
if (a[0] === "locked-use") { console.log(JSON.stringify({ available: !process.env.NO_LOCKED_USE, blockers: ["a blocker"] })); process.exit(0); }
if (process.env.OCU_DIES) process.exit(1);
const nth = fs.readFileSync(S + "/ocu-runs", "utf8").split("\\n").filter(l => l === "js").length;
globalThis.nodeRepl = { write: s => process.stdout.write(s) };
const at = (index, y) => ({ index, bounds: { x: 10, y, w: 250, h: 35 } });
globalThis.cua = { getApp: async () => ({ click: async (...a) => fs.appendFileSync(S + "/clicks", JSON.stringify(a) + "\\n"), query: async q => {
  if (q.role === "AXButton") return { matches: process.env.TWO_BUTTONS ? [at(3, 20), at(4, 21)] : [at(3, 20), at(4, 90)] };
  if (process.env.NO_APP) throw new Error('appNotFound("com.kakao.KakaoTalkMac")');
  if (nth <= Number(process.env.HELD ?? 0)) throw new Error("Locked Use belongs to another connection; GUI access is unavailable.");
  if (nth <= Number(process.env.FAIL_OPENS ?? 0)) throw new Error("Locked Use could not observe a protected GUI session becoming unlocked");
  fs.rmSync(S + "/lock", { force: true });
} }) };
import(a[a.indexOf("--file") + 1]).finally(() => fs.writeFileSync(S + "/lock", ""));
`;

function kakao(args, { locked = true, env = {}, stdin = "" } = {}) {
  const S = fs.mkdtempSync(path.join(os.tmpdir(), "kakao-locked-"));
  const put = (name, text) => fs.writeFileSync(path.join(S, name), text, { mode: 0o755 });
  put("ioreg", `#!/bin/sh\nif [ -e "$STUB/lock" ]; then echo '"CGSSessionScreenIsLocked"=Yes'; fi\n`);
  put("ocu", OCU);
  put("caffeinate", `#!/bin/sh\necho "$*" >> "$STUB/wakes"\n`);
  put("pgrep", "#!/bin/sh\nexit 1\n");
  if (locked) put("lock", "");
  const hash = execFileSync("bash", ["-c", 'cat "$0"/Core/*.swift "$0"/AX/*.swift "$0"/CLI/main.swift | shasum -a 256 | cut -c1-16',
    path.join(path.dirname(launcher), "../helper/Sources")], { encoding: "utf8" }).trim();
  put(`kakao-${hash}`, HELPER);
  return new Promise(done => {
    const c = spawn(launcher, args, { env: { ...process.env, PATH: `${S}:${process.env.PATH}`, STUB: S, KAKAO_CACHE: S, ...env } });
    let out = "";
    c.stdout.on("data", d => { out += d; });
    c.stdin.end(stdin);
    c.on("close", code => {
      const lines = f => { try { return fs.readFileSync(path.join(S, f), "utf8").split("\n").filter(Boolean); } catch { return []; } };
      const r = { code, json: JSON.parse(out), helper: lines("helper-runs"), ocu: lines("ocu-runs"), wakes: lines("wakes"), stdin: lines("stdin"), clicks: lines("clicks"), locked: fs.existsSync(path.join(S, "lock")) };
      fs.rmSync(S, { recursive: true, force: true });
      done(r);
    });
  });
}

const read = ["read", "--room", "A room \"with\" quotes"];
test("launcher", { concurrency: true }, async t => {
  await Promise.all([
    t.test("locked: one command opens the lock, runs the helper once, and passes on its JSON and exit code", async () => {
      const r = await kakao(read, { env: { HELPER_EXIT: "4" } });
      assert.deepEqual([r.json.status, r.code, r.helper, r.locked], ["stand-in", 4, [read.join(" ")], true]);
      assert.equal(r.wakes.length, 1);
    }),
    t.test("locked: an opening that Locked Use did not see is made again, with the display woken again", async () => {
      const r = await kakao(read, { env: { FAIL_OPENS: "1" } });
      assert.deepEqual([r.json.status, r.code, r.helper.length, r.wakes.length], ["stand-in", 0, 1, 2]);
    }),
    t.test("locked: an opening that goes on failing, or Locked Use that is not available, is told as screen_locked", async () => {
      const never = await kakao(read, { env: { FAIL_OPENS: "9" } });
      assert.deepEqual([never.json.status, never.code, never.helper, never.ocu], ["screen_locked", 9, [], ["locked-use", "js", "js", "js"]]);
      const none = await kakao(read, { env: { NO_LOCKED_USE: "1" } });
      assert.deepEqual([none.json.status, none.code, none.ocu], ["screen_locked", 9, ["locked-use"]]);
      assert.match(none.json.reason, /a blocker/);
    }),
    t.test("locked: an error that is not about the lock leaves the answer to the helper, and is no reason to try again", async () => {
      const r = await kakao(read, { env: { NO_APP: "1" } });
      assert.deepEqual([r.helper, r.ocu], [[read.join(" ")], ["locked-use", "js"]]);
    }),
    t.test("locked: the text of --text-file - reaches the helper", async () => {
      const r = await kakao(["draft", "--room", "R", "--window", "1", "--text-file", "-"], { stdin: "hello" });
      assert.deepEqual([r.json.status, r.stdin], ["stand-in", ["hello"]]);
    }),
    t.test("locked: a run cut off before the helper's result is no failed send", async () => {
      for (const env of [{ OCU_DIES: "1" }, { HELPER_DIES: "1" }]) {
        const s = await kakao(["send", "--room", "R", "--window", "1"], { env });
        assert.deepEqual([s.json.status, s.code], ["send_unconfirmed", 7]);
      }
    }),
    t.test("full: one click on the one button at the place the helper gave, on an unlocked Mac too; none where two match", async () => {
      const r = await kakao(["full", "--room", "R", "--cut", "c", "--state-dir", "/d"], { locked: false });
      assert.deepEqual([r.json.status, r.clicks, r.wakes], ["stand-in", ['[3,{"clickMethod":"sky_click","clickCount":1}]'], []]);
      assert.deepEqual(r.helper, ["full-find --room R --cut c --state-dir /d", "full-take --room R --cut c --state-dir /d --begins The beginning --known 5,6 --from-end 120 --wait 10"]);
      const two = await kakao(["full", "--room", "R", "--cut", "c"], { env: { TWO_BUTTONS: "1" } });
      assert.deepEqual([two.clicks, two.helper.at(-1).split(" ").at(-1)], [[], "0"]);
    }),
    t.test("full: while another session holds the Mac open, it waits for the lock and opens it itself", async () => {
      const r = await kakao(["full", "--room", "R", "--cut", "c"], { locked: false, env: { HELD: "2" } });
      assert.deepEqual([r.json.status, r.ocu, r.clicks.length, r.wakes.length], ["stand-in", ["js", "js", "js"], 1, 2]);
    }),
    t.test("unlocked: the helper runs by itself", async () => {
      const r = await kakao(read, { locked: false });
      assert.deepEqual([r.json.status, r.ocu, r.wakes], ["stand-in", [], []]);
    }),
  ]);
});
