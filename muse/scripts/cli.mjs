// Entry point behind scripts/muse: argument checks, preflight (ocu, screen
// lock, Muse running), a machine-wide lock, then one `ocu js` run of driver.mjs.
// Prints one JSON object; its "exit" is the process exit code.
import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const BUNDLE = "com.meta.endo";
const MAX_CHARS = 4000;
const USAGE = `usage: muse send [--chat <name>] (--text <text> | --text-file <path|->) [--wait <seconds>]
       muse check [--chat <name>]
--chat defaults to "To Muse"; "기본 채팅" is the main thread.`;

function out(obj) {
  process.stdout.write(JSON.stringify({ ok: obj.exit === 0, ...obj }) + "\n");
  process.exit(obj.exit);
}
const usage = reason => out({ exit: 2, status: "usage", reason, usage: USAGE });

function parse(argv) {
  const [command, ...rest] = argv;
  if (command === "--help" || command === "-h" || command === "help") { process.stdout.write(USAGE + "\n"); process.exit(0); }
  if (command !== "send" && command !== "check") usage(`unknown command: ${command ?? "(none)"}`);
  const o = { command, chat: "To Muse", waitSeconds: 0 };
  for (let i = 0; i < rest.length; i++) {
    const k = rest[i], v = rest[i + 1];
    if (!["--chat", "--text", "--text-file", "--wait"].includes(k)) usage(`unknown option: ${k}`);
    if (v === undefined) usage(`${k} needs a value`);
    i++;
    if (k === "--chat") o.chat = v;
    else if (k === "--text") o.text = v;
    else if (k === "--text-file") {
      try { o.text = fs.readFileSync(v === "-" ? 0 : v, "utf8").replace(/\n+$/, ""); } catch (e) { usage(`cannot read --text-file ${v}: ${e.code ?? e.message}`); }
    }
    else if (k === "--wait") {
      o.waitSeconds = Number(v);
      if (!Number.isFinite(o.waitSeconds) || o.waitSeconds < 0 || o.waitSeconds > 240) usage("--wait takes 0-240 seconds");
    }
  }
  if (!o.chat.trim()) usage("--chat is empty");
  if (command === "send") {
    if (o.text === undefined) usage("send needs --text or --text-file");
    if (!o.text.trim()) usage("the text is empty");
    if ([...o.text].length > MAX_CHARS) usage(`the text is over ${MAX_CHARS} characters; send something shorter`);
  } else if (o.text !== undefined) usage("check takes no text");
  return o;
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", ...opts });
  return { code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", error: r.error };
}

function frontApp() {
  const asn = run("lsappinfo", ["front"]).stdout.trim();
  if (!asn) return null;
  const info = run("lsappinfo", ["info", asn]).stdout;
  return { name: (info.match(/^"([^"]*)"/) || [])[1] ?? null, bundle_id: (info.match(/bundleID="([^"]*)"/) || [])[1] ?? null };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function preflight() {
  if (run("ocu", ["--version"]).error) out({ exit: 9, status: "unavailable", reason: "ocu not found; install open-computer-use (npm i -g open-computer-use)" });
  const lock = run("ocu", ["locked-use", "status", "--json"]);
  let st;
  try { st = JSON.parse(lock.stdout); } catch { out({ exit: 9, status: "unavailable", reason: "ocu locked-use status gave no JSON", stderr: lock.stderr.slice(-400) }); }
  if (st.session?.state === "locked") {
    if (!st.available) out({ exit: 9, status: "screen_locked", reason: "the Mac is locked and ocu Locked Use is unavailable; a person must unlock it", blockers: st.blockers });
    if (run("pgrep", ["-f", "caffeinate -u"]).code !== 0) spawn("caffeinate", ["-u", "-t", "180"], { detached: true, stdio: "ignore" }).unref();
    await sleep(2000);
  }
  if (!run("lsappinfo", ["find", `bundleid=${BUNDLE}`]).stdout.trim()) {
    out({ exit: 9, status: "muse_not_running", reason: "Muse is not running; this helper does not launch it (launching brings it to the front)" });
  }
  return st.session?.state ?? null;
}

async function withLock(fn) {
  const base = process.env.MUSE_STATE_DIR || path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local/state"), "muse");
  fs.mkdirSync(base, { recursive: true });
  const dir = path.join(base, "send.lock");
  const deadline = Date.now() + 60000;
  for (;;) {
    try { fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, "pid"), String(process.pid)); break; } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let pid = NaN;
      try { pid = Number(fs.readFileSync(path.join(dir, "pid"), "utf8")); } catch {}
      let alive = false;
      try { if (pid) { process.kill(pid, 0); alive = true; } } catch {}
      if (!alive && pid) { fs.rmSync(dir, { recursive: true, force: true }); continue; }
      if (Date.now() > deadline) out({ exit: 5, status: "lock_busy", reason: "another session is driving Muse; retry later", holder_pid: pid || null });
      await sleep(1000);
    }
  }
  try { return await fn(); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const req = parse(process.argv.slice(2));
const lockState = await preflight();
const result = await withLock(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "muse-"));
  try {
    const reqFile = path.join(tmp, "req.json");
    fs.writeFileSync(reqFile, JSON.stringify(req), { mode: 0o600 });
    const front_before = frontApp();
    const timeout = 60000 + req.waitSeconds * 1000 + [...(req.text ?? "")].length * 60;
    const r = run("ocu", ["js", "--timeout", String(Math.min(timeout, 300000)), "--file", path.join(here, "driver.mjs")],
      { env: { ...process.env, MUSE_REQ: reqFile }, maxBuffer: 16 * 1024 * 1024 });
    const front_after = frontApp();
    const line = r.stdout.split("\n").reverse().find(l => l.startsWith("MUSE_RESULT "));
    const body = line ? JSON.parse(line.slice("MUSE_RESULT ".length))
      : { command: req.command, chat: req.chat, exit: 9, status: "ocu_failed", reason: "ocu js ended without a result", stderr: (r.stderr || r.stdout).slice(-600) };
    return { ...body, lock_state: lockState, front_before, front_after };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
out(result);
