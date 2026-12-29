// `node session.mjs <helper> <args…>`: runs the helper inside an `ocu js` session (hold.mjs), which a locked
// Mac needs for every command and `full` needs for its click. On a locked Mac it turns the display on first,
// lets the session open the lock, and returns once the Mac is locked again, so that the next command does not
// start in a session that is closing.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [bin, ...args] = process.argv.slice(2);
const HOLD = path.join(path.dirname(fileURLToPath(import.meta.url)), "hold.mjs");
const RUN_MS = 280000; // Locked Use ends a session 300 s after it opened
const WAKE_SETTLE_MS = 4000; // the user's Apple Watch may unlock the Mac on the wake; a Locked Use run must not start meanwhile
const RELOCK_MS = 45000;
const RELOCK_SETTLE_MS = 6000;
const UNSEEN = "could not observe a protected GUI session becoming unlocked";

const sleep = ms => new Promise(r => setTimeout(r, ms));
const run = (cmd, a, timeout = 15000) => spawnSync(cmd, a, { encoding: "utf8", timeout, killSignal: "SIGKILL" });
const locked = () => (run("ioreg", ["-n", "Root", "-d1"]).stdout ?? "").includes('"CGSSessionScreenIsLocked"=Yes');

function end(exit, status, reason) {
  fs.writeSync(1, JSON.stringify({ command: args[0], exit, ok: false, reason, status }) + "\n");
  process.exit(exit);
}

async function relocked(ms) {
  for (const until = Date.now() + ms; Date.now() < until; await sleep(500)) if (locked()) return true;
  return false;
}

async function wake(force) {
  if (!force && run("pgrep", ["-f", "caffeinate -u"]).status === 0) return;
  // Gone with this process, or after the longest run.
  spawn("caffeinate", ["-u", "-t", "300", "-w", String(process.pid)], { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
  await sleep(WAKE_SETTLE_MS);
}

/// The helper's result, without a `code` where it was cut off; `not_opened` with the reason where the helper
/// never ran; or null where the ocu run gave neither.
function inOpenSession(stdin) {
  const r = spawnSync("ocu", ["js", "--timeout", String(RUN_MS), "--file", HOLD], {
    stdio: ["ignore", "pipe", "inherit"], encoding: "utf8", timeout: RUN_MS + 15000, maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, KAKAO_RUN: JSON.stringify({ bin, args, stdin }) },
  });
  const line = (r.stdout ?? "").split("\n").reverse().find(l => l.startsWith("KAKAO_RESULT "));
  if (line) return JSON.parse(line.slice("KAKAO_RESULT ".length));
  if (r.error?.code === "ENOENT") return { not_opened: "ocu not found" };
  return null;
}

const wasLocked = locked();
const st = wasLocked ? run("ocu", ["locked-use", "status", "--json"]) : null;
let use = null;
try { use = JSON.parse(st.stdout); } catch {}
if (wasLocked && !use?.available) {
  const why = st.error?.code === "ENOENT" ? "ocu is not installed" : use ? String(use.blockers?.[0] ?? "Locked Use is not enabled") : "ocu gave no Locked Use status";
  end(9, "screen_locked", `the Mac is locked and ocu cannot open it: ${why}`);
}

const stdin = args.some((a, i) => a === "-" && args[i - 1] === "--text-file") ? fs.readFileSync(0, "utf8") : null;
if (wasLocked) await wake(false);
let r = inOpenSession(stdin);
// While another session holds the Mac open it does not read locked, but Locked Use refuses `full`.
const lockedUse = wasLocked || !!r?.not_opened?.includes("Locked Use");
// The helper has not run, so once more changes nothing twice: after a dark display at once, and after another
// session's run once that one has locked the Mac again. Twice, as that run may still have been opening it.
for (let n = 0; n < 2 && r?.not_opened && lockedUse; n++) {
  if (!r.not_opened.includes(UNSEEN) && await relocked(RELOCK_MS)) await sleep(RELOCK_SETTLE_MS);
  await wake(true);
  r = inOpenSession(stdin);
}
if (r?.not_opened) {
  const why = r.not_opened.slice(0, 400);
  if (lockedUse) end(9, "screen_locked", `the Mac is locked and ocu did not open it: ${why}`);
  end(9, "unavailable", `ocu gave no session: ${why}`);
}
if (r?.code == null) {
  const failed = "the run ended without the helper's result";
  if (args[0] === "send") end(7, "send_unconfirmed", failed);
  end(9, "unavailable", failed);
}
fs.writeSync(1, r.out);
if (lockedUse) await relocked(10000);
process.exit(r.code);
