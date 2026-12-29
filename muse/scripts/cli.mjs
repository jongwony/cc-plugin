// Entry point behind scripts/muse: argument checks, preflight (ocu, screen
// lock, Muse running), then one `ocu js` run of driver.mjs
// under a kernel lock (lockf). Prints one JSON object; its "exit" is the
// process exit code.
import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const T_START = Date.now();
// The whole helper ends within this ceiling, under the 600 s Bash timeout
// SKILL.md sets, so its JSON reaches the caller.
const RUN_CEILING_MS = 570000;
const BUNDLE = "com.meta.endo";
const MAX_CHARS = 4000;
const OCU_MIN = [1, 1, 5];
const OCU_CAP_MS = 300000;
const LOCK_WAIT_S = 60;
// A watch that unlocks the Mac does so within this time of the display coming on.
// An ocu run still getting ready then is stopped, and Locked Use refuses later ones.
const WAKE_SETTLE_MS = 4000;
// A run without its --wait: selection, settling, setting the text, confirming.
const BASE_MS = 60000;
const USAGE = `usage: muse send [--chat <name>] (--text <text> | --text-file <path|->) [--wait <seconds>]
       muse check [--chat <name>]
--chat defaults to "To Muse"; "기본 채팅" is the main thread.
--wait takes at most ${(OCU_CAP_MS - BASE_MS) / 1000} s: a run is ${BASE_MS / 1000} s plus the wait, and ocu caps it at ${OCU_CAP_MS / 1000} s.`;

// Writes all of `text` to stdout before returning, even into a slow pipe:
// process.exit() right after an asynchronous write can cut the JSON short.
function writeAll(text) {
  const buf = Buffer.from(text);
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (let off = 0; off < buf.length;) {
    try { off += fs.writeSync(1, buf, off); }
    catch (e) { if (e.code !== "EAGAIN") throw e; Atomics.wait(pause, 0, 0, 5); }
  }
}

function out(obj) {
  writeAll(JSON.stringify({ ok: obj.exit === 0, ...obj }) + "\n");
  process.exit(obj.exit);
}
const usage = reason => out({ exit: 2, status: "usage", reason, usage: USAGE });

const TEXT_FILE_MAX = 64 * 1024;
const readPause = new Int32Array(new SharedArrayBuffer(4));
// Reads at most TEXT_FILE_MAX bytes from a path or fd 0; null when there is more.
function readCapped(src) {
  const fd = src === 0 ? 0 : fs.openSync(src, "r");
  try {
    const buf = Buffer.alloc(TEXT_FILE_MAX + 1);
    let n = 0;
    for (;;) {
      let r;
      try { r = fs.readSync(fd, buf, n, buf.length - n, null); }
      catch (e) {
        if (e.code === "EAGAIN") { Atomics.wait(readPause, 0, 0, 10); continue; }
        if (e.code === "EOF") break;
        throw e;
      }
      if (r === 0) break;
      n += r;
      if (n > TEXT_FILE_MAX) return null;
    }
    return buf.subarray(0, n);
  } finally { if (fd !== 0) fs.closeSync(fd); }
}

const budgetMs = o => Math.ceil(BASE_MS + o.waitSeconds * 1000);

function parse(argv) {
  const [command, ...rest] = argv;
  if (command === "--help" || command === "-h" || command === "help") { writeAll(USAGE + "\n"); process.exit(0); }
  if (command !== "send" && command !== "check") usage(`unknown command: ${command ?? "(none)"}`);
  const o = { command, chat: "To Muse", waitSeconds: 0 };
  let textFrom = null, waitGiven = false;
  for (let i = 0; i < rest.length; i++) {
    const k = rest[i], v = rest[i + 1];
    if (!["--chat", "--text", "--text-file", "--wait"].includes(k)) usage(`unknown option: ${k}`);
    if (v === undefined) usage(`${k} needs a value`);
    i++;
    if (k === "--text" || k === "--text-file") {
      if (textFrom && textFrom !== k) usage("give --text or --text-file, not both");
      textFrom = k;
    }
    if (k === "--chat") o.chat = v;
    else if (k === "--text") o.text = v;
    else if (k === "--text-file") {
      let bytes;
      try { bytes = readCapped(v === "-" ? 0 : v); } catch (e) { usage(`cannot read --text-file ${v}: ${e.code ?? e.message}`); }
      if (bytes === null) usage(`the text file is over ${TEXT_FILE_MAX / 1024} KiB: ${v}`);
      try { o.text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { usage(`the file is not valid UTF-8: ${v}`); }
    }
    else if (k === "--wait") {
      waitGiven = true;
      o.waitSeconds = Number(v);
      if (!Number.isFinite(o.waitSeconds) || o.waitSeconds < 0) usage("--wait takes a number of seconds, 0 or more");
    }
  }
  if (!o.chat.trim()) usage("--chat is empty");
  if (command === "send") {
    if (o.text === undefined) usage("send needs --text or --text-file");
    o.text = o.text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
    if (/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/.test(o.text)) usage("the text holds a control character other than a newline (a tab included); remove it");
    if (!o.text.trim()) usage("the text is empty");
    if (o.text.trimStart().startsWith("/")) usage("the text starts with \"/\", which Muse can run as a command, dropping the rest; put words before it");
    if ([...o.text].length > MAX_CHARS) usage(`the text is over ${MAX_CHARS} characters; send something shorter`);
  } else {
    if (o.text !== undefined) usage("check takes no text");
    if (waitGiven) usage("check takes no --wait");
  }
  if (budgetMs(o) > OCU_CAP_MS) usage(`the run would need ${Math.ceil(budgetMs(o) / 1000)} s, over ocu's ${OCU_CAP_MS / 1000} s cap; use a smaller --wait`);
  o.budgetMs = budgetMs(o);
  return o;
}

// Every preflight call is bounded; SIGKILL, since a child that traps SIGTERM
// would otherwise hold the run past its limit.
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 10000, killSignal: "SIGKILL", ...opts });
  return { code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", error: r.error };
}

function frontApp() {
  const asn = run("lsappinfo", ["front"], { timeout: 5000 }).stdout.trim();
  if (!asn) return null;
  const info = run("lsappinfo", ["info", asn], { timeout: 5000 }).stdout;
  const bundle_id = (info.match(/bundleID="([^"]*)"/) || [])[1];
  if (!bundle_id) return null;
  return { name: (info.match(/^"([^"]*)"/) || [])[1] ?? null, bundle_id };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// -u alone lasts 5 s: -t covers the lock wait and the run, -w ends it with this process.
function wakeDisplay(req) {
  const awake = String(LOCK_WAIT_S + Math.ceil(req.budgetMs / 1000) + 60);
  const awaker = spawn("caffeinate", ["-u", "-t", awake, "-w", String(process.pid)], { detached: true, stdio: "ignore" });
  awaker.on("error", () => {});
  awaker.unref();
}

// The status is answered through ocu's shared app agent, which is silent while
// that agent is stuck.
function lockStatus() {
  const lock = run("ocu", ["locked-use", "status", "--json"], { timeout: 15000 });
  if (lock.error) out({ exit: 9, status: "unavailable", reason: `ocu locked-use status did not answer within 15 s (${lock.error.code ?? lock.error.message}); ocu's app agent may be stuck` });
  let st;
  try { st = JSON.parse(lock.stdout); } catch { out({ exit: 9, status: "unavailable", reason: "ocu locked-use status gave no JSON", stderr: lock.stderr.slice(-400) }); }
  const state = st?.session?.state;
  if (lock.code !== 0 || (state !== "locked" && state !== "unlocked")) {
    out({ exit: 9, status: "unavailable", reason: `ocu locked-use status exited ${lock.code} with session.state ${JSON.stringify(state ?? null)}; the lock state could not be read`, stderr: lock.stderr.slice(-400) });
  }
  return st;
}

async function preflight(req) {
  const ver = run("ocu", ["--version"], { timeout: 10000 });
  if (ver.error?.code === "ENOENT") out({ exit: 9, status: "unavailable", reason: "ocu not found; install open-computer-use (npm i -g open-computer-use)" });
  if (ver.error) out({ exit: 9, status: "unavailable", reason: `ocu --version did not answer within 10 s (${ver.error.code ?? ver.error.message})` });
  // From OCU_MIN on, set_value compares the whole text, of which the driver reads
  // only the start again, and one click presses once even where the app answers late.
  const found = ver.code !== 0 ? null : ver.stdout.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number);
  const differs = found?.findIndex((n, i) => n !== OCU_MIN[i]);
  if (!found || (differs >= 0 && found[differs] < OCU_MIN[differs])) {
    out({ exit: 9, status: "unavailable", reason: `ocu ${OCU_MIN.join(".")} or later is needed, found ${found?.join(".") ?? "no readable version"}; update it (npm i -g open-computer-use@latest)` });
  }
  let st = lockStatus();
  if (st.session.state === "locked") {
    if (!st.available) out({ exit: 9, status: "screen_locked", reason: "the Mac is locked and ocu Locked Use is unavailable; nothing typed; run again later, or once the Mac reads unlocked", blockers: st.blockers });
    wakeDisplay(req);
    await sleep(WAKE_SETTLE_MS);
    st = lockStatus();
  }
  if (!run("lsappinfo", ["find", `bundleid=${BUNDLE}`], { timeout: 5000 }).stdout.trim()) {
    out({ exit: 9, status: "muse_not_running", reason: "Muse is not running; this helper does not launch it (launching can bring it to the front)" });
  }
  return st.session.state;
}

// One lock path for every caller, whatever its environment: the runs it
// serializes all drive the same Muse window.
const LOCK_FILE = path.join(os.userInfo().homedir, ".local/state/muse/muse.lock");

let reqFile = null;
let lastPhase = null;
// A phase file that exists but cannot be read leaves delivery uncertain.
function readPhase() {
  if (!reqFile) return null;
  try { return fs.readFileSync(`${reqFile}.phase`, "utf8").trim(); } catch (e) { return e.code === "ENOENT" ? null : "unreadable"; }
}

// The result when no MUSE_RESULT could be read: the driver's phase decides
// whether the send button may have been pressed.
function fallback(phase, code, tail, failed) {
  return phase === "unreadable" ? { exit: 7, status: "send_unconfirmed", reason: `${failed}, and the driver's phase could not be read, so delivery is uncertain; do not send again before looking`, stderr: tail }
    : phase === "returned" ? { exit: 7, status: "send_unconfirmed", reason: `${failed} when the send button was being pressed or after; do not send again before looking`, stderr: tail }
    : phase === "typing" ? { exit: 6, status: "typing_failed", reason: `${failed} after setting the text had begun; the send button was not pressed and the composer may hold the text`, stderr: tail }
    : code === 75 ? { exit: 5, status: "lock_busy", reason: `another session is driving Muse (waited ${LOCK_WAIT_S} s); retry later` }
    : null;
}

// lockf and its ocu child in their own process group: on the time limit the
// whole group is killed. An action already handed to ocu's shared app agent,
// which runs outside this group, may still finish after the lock is free.
let liveChild = null;
function runGroup(cmd, args, env, timeoutMs) {
  return new Promise(resolve => {
    const child = spawn(cmd, args, { env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    liveChild = child;
    let stdout = "", stderr = "", timedOut = false;
    child.stdout.setEncoding("utf8").on("data", d => { stdout += d; });
    child.stderr.setEncoding("utf8").on("data", d => { stderr += d; });
    const timer = setTimeout(() => {
      timedOut = true;
      try { process.kill(-child.pid, "SIGKILL"); } catch {}
    }, timeoutMs);
    child.on("error", e => { clearTimeout(timer); liveChild = null; resolve({ code: null, stdout, stderr, error: e }); });
    child.on("close", code => {
      clearTimeout(timer);
      liveChild = null;
      resolve({ code, stdout, stderr, error: timedOut ? { code: "ETIMEDOUT" } : null });
    });
  });
}

const MISSED_UNLOCK = "could not observe a protected GUI session becoming unlocked";
function missedUnlock(r) {
  const body = parseResult(r.stdout);
  if (body && body.status !== "ocu_error") return false;
  return [body?.reason, r.stdout, r.stderr].some(t => typeof t === "string" && t.includes(MISSED_UNLOCK));
}

function parseResult(stdout) {
  const line = stdout.split("\n").reverse().find(l => l.startsWith("MUSE_RESULT "));
  if (!line) return null;
  try { return JSON.parse(line.slice("MUSE_RESULT ".length)); } catch { return null; }
}

const req = parse(process.argv.slice(2));

// The run's group is detached, so it would outlive this process: when the
// caller interrupts it, the group is killed and the phase decides the report.
// A SIGKILL cannot be caught; the driver then sees MUSE_CLI_PID gone.
let tmpDir = null;
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(sig, () => {
    if (liveChild) { try { process.kill(-liveChild.pid, "SIGKILL"); } catch {} }
    const phase = readPhase();
    if (tmpDir) { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {} }
    const failed = `the run was interrupted by ${sig}`;
    out({ command: req.command, chat: req.chat,
      ...(fallback(phase, null, null, failed) ?? { exit: 9, status: "interrupted", reason: `${failed} before typing; nothing typed` }) });
  });
}

let result;
try {
  const lockState = await preflight(req);
  fs.mkdirSync(path.dirname(LOCK_FILE), { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "muse-"));
  tmpDir = tmp;
  try {
    reqFile = path.join(tmp, "req.json");
    const front_before = frontApp();
    // Bounded so that a stuck run still ends with this JSON inside the caller's
    // Bash timeout; on a kill the phase file decides.
    const runTimeoutMs = (LOCK_WAIT_S + 30) * 1000 + req.budgetMs;
    // The driver deletes the request file once it has read it, so each run
    // writes it again.
    const runOnce = timeoutMs => (fs.writeFileSync(reqFile, JSON.stringify(req), { mode: 0o600 }), runGroup("/usr/bin/lockf", ["-k", "-s", "-t", String(LOCK_WAIT_S), LOCK_FILE,
      "ocu", "js", "--timeout", String(req.budgetMs), "--file", path.join(here, "driver.mjs")],
      { ...process.env, MUSE_REQ: reqFile, MUSE_CLI_PID: String(process.pid) }, timeoutMs));
    // The first run is bounded by the same ceiling, measured from T_START, so
    // time spent reading stdin or in preflight counts against it.
    const firstLeft = T_START + RUN_CEILING_MS - Date.now();
    if (firstLeft < LOCK_WAIT_S * 1000 + req.budgetMs) {
      fs.rmSync(tmp, { recursive: true, force: true });
      out({ command: req.command, chat: req.chat, exit: 9, status: "unavailable",
        reason: `not enough time left in the caller's 600 s window (${Math.floor(firstLeft / 1000)} s left, the lock wait and the run need ${Math.ceil((LOCK_WAIT_S * 1000 + req.budgetMs) / 1000)} s); nothing typed`,
        lock_state: lockState, front_before });
    }
    let r = await runOnce(Math.min(runTimeoutMs, firstLeft));
    // ocu-agent references/locked-session.md §Failures: when Locked Use did not
    // see the session open, wake the display again and retry once. Only a run
    // that set no text (no phase) is retried, and only while the lock wait and a
    // full run still fit before RUN_CEILING_MS; the retry gets just the time
    // left, otherwise the first failure is reported.
    if (lockState === "locked" && missedUnlock(r) && readPhase() === null) {
      const remaining = T_START + RUN_CEILING_MS - Date.now() - WAKE_SETTLE_MS;
      if (remaining >= LOCK_WAIT_S * 1000 + req.budgetMs) {
        wakeDisplay(req);
        await sleep(WAKE_SETTLE_MS);
        r = await runOnce(Math.min(runTimeoutMs, remaining));
      }
    }
    const front_after = frontApp();
    const tail = (r.stderr || r.stdout).slice(-600);
    const failed = r.error?.code === "ETIMEDOUT" ? "the run was stopped at its time limit" : "ocu js ended without a readable result";
    const body = parseResult(r.stdout)
      ?? fallback(readPhase(), r.error ? null : r.code, tail, failed)
      ?? { exit: 9, status: "ocu_failed", reason: failed, stderr: tail };
    result = { command: req.command, chat: req.chat, ...body, lock_state: lockState, front_before, front_after };
  } finally { lastPhase = readPhase(); fs.rmSync(tmp, { recursive: true, force: true }); }
} catch (e) {
  const failed = `the helper failed (${String(e?.message ?? e)})`;
  result = { command: req.command, chat: req.chat,
    ...(fallback(lastPhase ?? readPhase(), null, null, failed) ?? { exit: 9, status: "helper_error", reason: failed }) };
}
out(result);
