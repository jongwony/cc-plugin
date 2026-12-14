// Runs inside one `ocu js` session (globals: cua, nodeRepl; top-level await).
// Reads the request from the JSON file named by MUSE_REQ, records its phase in
// "<MUSE_REQ>.phase" ("typing", then "returned" from the first line break or
// the final Return, whichever comes first), and writes one line
// "MUSE_RESULT <json>" as its last output. cli.mjs is the only caller.
const fs = await import("node:fs");
const { spawnSync } = await import("node:child_process");
const req = JSON.parse(fs.readFileSync(process.env.MUSE_REQ, "utf8"));
const PHASE_FILE = `${process.env.MUSE_REQ}.phase`;

const APP = "com.meta.endo";
const MAIN_CHAT = "기본 채팅";
const MAIN_ORIGIN = "https://muse.ai";
const COMPOSER_LABEL = "파일 첨부";
// The composer button's whole first title line, as measured: side chat
// `Message in <chat> 파일 첨부`, main thread `메시지 보내기 파일 첨부`, each
// followed by DICTATION_SUFFIX or by nothing (the dictation word was absent
// during a Zoom call).
const DICTATION_SUFFIX = " 메시지 받아쓰기";
const SIDE_PREFIX = "Message in ";
const MAIN_BASE = `메시지 보내기 ${COMPOSER_LABEL}`;
const headingIs = (first, base) => first === base || first === `${base}${DICTATION_SUFFIX}`;
const DRAFT_MARK = "보내기";
const RUNNING_MARK = "중지";
// What ocu actually runs: it clamps maxNodes to 5000 and limit to 100.
const MAX_NODES = 5000;
const COUNT_LIMIT = 100;
const FRAGMENT_MAX = 120;
const SELECT_MS = 6000;
const CONFIRM_MS = 15000;
const CLEAR_MS = 2000;
const DRAFT_SETTLE_MS = 1500;

const T0 = Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const collapse = s => (s ?? "").replace(/\s+/g, " ").trim();
const app = await cua.getApp(APP, { initialState: false });

// Once "returned" is recorded it stands for the rest of the run. Each write goes
// to a temporary file renamed over the phase file, so a kill never leaves it empty.
let phase = null;
function setPhase(p) {
  if (phase === "returned") return;
  phase = p;
  const tmp = `${PHASE_FILE}.tmp`;
  fs.writeFileSync(tmp, p);
  fs.renameSync(tmp, PHASE_FILE);
}

// cli.mjs's pid: a run whose caller has ended presses no further key.
const CALLER = Number(process.env.MUSE_CLI_PID) || null;
function callerAlive() {
  if (!CALLER) return true;
  try { process.kill(CALLER, 0); return true; } catch (e) { return e.code === "EPERM"; }
}
function requireCaller(when) {
  if (!callerAlive()) throw new Stop(9, "caller_gone", `the helper's caller ended ${when}; no further key was pressed`);
}

class Stop extends Error {
  constructor(exit, status, reason, extra = {}) { super(reason); Object.assign(this, { exit, status, reason, extra }); }
}

// True when Muse is the frontmost app, and when the front app cannot be read.
function museInFront() {
  const asn = spawnSync("lsappinfo", ["front"], { encoding: "utf8", timeout: 5000 }).stdout?.trim();
  if (!asn) return true;
  const info = spawnSync("lsappinfo", ["info", asn], { encoding: "utf8", timeout: 5000 }).stdout ?? "";
  const bundle = (info.match(/bundleID="([^"]*)"/) || [])[1];
  if (!bundle) return true;
  return bundle === APP;
}

// The composer query counts as finished when the traversal completed, or
// stopped only because a long visible field was bounded (a long Muse answer).
// The sidebar query, whose uniqueness decides the click, and the text count
// accept only a completed traversal.
const FINISHED = new Set(["complete", "text_limit", "textLimit"]);
const incomplete = r => !FINISHED.has(r.stop_reason);

async function url() {
  const state = await app.getAXState({ includeScreenshot: false, maxTreeNodes: 40, textLimit: 200, emit: false });
  return (state.match(/URL: (\S+)/) || [])[1] ?? null;
}

async function composer() {
  const r = await app.query({ text: COMPOSER_LABEL, role: "AXButton", maxNodes: MAX_NODES });
  if (incomplete(r)) throw new Stop(9, "query_truncated", `the AX query for the composer stopped early (${r.stop_reason}); its state could not be read`);
  // A sidebar chat whose name holds the label matches too; only a composer
  // heading counts.
  const isComposer = m => {
    const first = (m.title ?? "").split("\n")[0];
    return headingIs(first, MAIN_BASE) || (first.startsWith(SIDE_PREFIX)
      && (first.endsWith(COMPOSER_LABEL) || first.endsWith(`${COMPOSER_LABEL}${DICTATION_SUFFIX}`)));
  };
  const found = r.matches.filter(isComposer);
  if (found.length !== 1) {
    throw new Stop(9, "composer_not_found", `expected one composer button holding "${COMPOSER_LABEL}", saw ${found.length}`,
      { candidates: r.matches.map(m => m.title) });
  }
  const title = found[0].title ?? "";
  const [head, ...rest] = title.split("\n");
  const tail = rest.map(s => s.trim()).filter(Boolean);
  const draft = tail.includes(DRAFT_MARK), running = tail.includes(RUNNING_MARK);
  const state = tail.length === 0 ? "empty"
    : draft && running ? "draft_running"
    : draft ? "draft"
    : running ? "running" : "unknown";
  return { index: found[0].index, head, title, state };
}

const isSide = () => req.chat !== MAIN_CHAT;

// Where a page is: a side chat by its thread id, the main thread by origin and
// path `/`; query and fragment are ignored for both.
function placeOf(pageUrl) {
  if (!pageUrl) return null;
  let u;
  try { u = new URL(pageUrl); } catch { return null; }
  const m = u.pathname.match(/^\/thread\/([^/]+)/);
  if (m) return `thread:${m[1]}`;
  return u.origin === MAIN_ORIGIN && u.pathname === "/" ? "main" : null;
}

function isTarget(head, pageUrl) {
  const place = placeOf(pageUrl);
  if (!isSide()) return headingIs(head, MAIN_BASE) && place === "main";
  return headingIs(head, `${SIDE_PREFIX}${req.chat} ${COMPOSER_LABEL}`) && !!place?.startsWith("thread:");
}

// Same chat as the one selected: the heading names it, and the page is the
// place pinned at selection.
const samePlace = (head, pageUrl, pinned) => isTarget(head, pageUrl) && placeOf(pageUrl) === placeOf(pinned);

// The sidebar row for the chat, read only when switching: with a chat open,
// its own row is not exposed under its bare name.
async function sidebarRow() {
  const r = await app.query({ text: req.chat, role: "AXButton", exact: true, maxNodes: MAX_NODES });
  if (r.stop_reason !== "complete") throw new Stop(9, "query_truncated", `the AX query for the sidebar stopped early (${r.stop_reason}); the chat could not be shown unique`);
  const rows = r.matches.filter(m => m.title === req.chat);
  if (rows.length !== 1) {
    throw new Stop(10, rows.length ? "chat_not_unique" : "chat_not_found",
      `expected one sidebar button titled "${req.chat}", saw ${rows.length}`);
  }
  return rows[0];
}

async function select(deadline) {
  let c = await composer();
  let u = await url();
  if (isTarget(c.head, u)) return { selected: "already", composer: c, url: u };
  while (c.state === "running" && Date.now() < deadline) { await sleep(1000); c = await composer(); }
  if (c.state !== "empty") {
    throw new Stop(5, "composer_busy", c.state === "running"
      ? "Muse is answering in the chat open now; nothing clicked"
      : "the chat open now holds text in its composer (a draft someone is writing); nothing clicked",
      { composer_state: c.state, composer_title: c.title, url: u });
  }
  const row = await sidebarRow();
  // The heading can re-render before the URL moves: a switch counts only once
  // the page has left the thread it was on.
  // An unreadable URL is never taken as a page that already moved.
  for (let i = 0; i < 3 && u === null; i++) { await sleep(200); u = await url(); }
  if (u === null) throw new Stop(4, "selection_failed", "the open page's URL could not be read; nothing clicked");
  const fromPlace = placeOf(u);
  if (museInFront()) throw new Stop(5, "muse_in_front", "Muse is the frontmost app, or the front app could not be read, so a person may be using it; nothing clicked");
  requireCaller("before the sidebar click");
  await app.click(row.index, { clickMethod: "sky_click" });
  const until = Date.now() + SELECT_MS;
  let last = null;
  while (Date.now() < until) {
    await sleep(400);
    try {
      c = await composer();
      u = await url();
      last = null;
    } catch (e) {
      // The page re-renders after the click; a missing or doubled composer is
      // read again until the deadline.
      if (!(e instanceof Stop) || !["composer_not_found", "query_truncated"].includes(e.status)) throw e;
      last = e;
      continue;
    }
    const moved = !fromPlace?.startsWith("thread:") || placeOf(u) !== fromPlace;
    if (isTarget(c.head, u) && moved) return { selected: "switched", composer: c, url: u };
  }
  throw new Stop(4, "selection_failed", `clicked "${req.chat}" but the composer and page still name another chat`,
    { composer_title: c.title, url: u, last_error: last ? { status: last.status, reason: last.reason } : null });
}

// How often the first line shows in the open chat before and after the send.
// A count is evidence only from a query that completed under ocu's match cap;
// otherwise it is null and proves nothing.
const fragmentOf = text => Array.from(collapse(text.split("\n").find(l => l.trim()) ?? "")).slice(0, FRAGMENT_MAX).join("");

async function count(fragment) {
  try {
    const r = await app.query({ text: fragment, role: "AXStaticText", limit: COUNT_LIMIT, maxNodes: MAX_NODES });
    if (r.stop_reason !== "complete" || r.matches.length >= COUNT_LIMIT) return null;
    const hits = r.matches.filter(m => collapse(m.value).includes(fragment));
    return { n: hits.length, hits };
  } catch { return null; }
}

// A refusal raised before any key has typed text, or the one that says the
// composer may hold the typed text once typing has started. After a line break
// the catch-all below turns either into exit 7.
const refuse = (pre, during) => (phase === null ? pre : during);

const answeredAfterBreak = () =>
  new Stop(7, "send_unconfirmed", "Muse started answering after a line break; that line break submitted text; do not send again");

function busy(c, what) {
  const answering = c.state === "running" || c.state === "draft_running";
  const pre = new Stop(5, "composer_busy", answering
    ? `Muse is answering in this chat; stopped before ${what}, nothing typed`
    : c.state === "draft"
      ? `the composer's text did not clear; stopped before ${what}, nothing typed`
      : `the composer shows a state this helper does not expect (${c.state}); stopped before ${what}, nothing typed`,
    { composer_state: c.state, composer_title: c.title });
  const during = new Stop(6, "draft_not_seen", c.state === "draft_running"
    ? `Muse started answering while typing; stopped before ${what}; Return was not pressed and the composer holds the typed text`
    : `the composer of the target chat shows no draft (${c.state}); stopped before ${what}; Return was not pressed`,
    { composer_state: c.state, composer_title: c.title });
  return refuse(pre, during);
}

// Run immediately before every key or click send() presses. The awaited AX
// reads come first, the page and then, last, the composer; then the synchronous
// checks that the caller is alive and Muse is behind; then the chat and the
// composer state are compared. Nothing is awaited between the last read and
// the act the caller performs on return.
async function guard(pinned, allowed, what) {
  const u = await url();
  const c = await composer();
  if (museInFront()) {
    throw refuse(
      new Stop(5, "muse_in_front", `Muse is the frontmost app, or the front app could not be read, so a person may be using it; stopped before ${what}, nothing typed`),
      new Stop(6, "muse_in_front_after_typing", `Muse came to the front while typing, or the front app could not be read; stopped before ${what}; the composer may hold the typed text`));
  }
  if (!samePlace(c.head, u, pinned)) {
    const extra = { composer_title: c.title, url: u, pinned_url: pinned };
    throw refuse(
      new Stop(4, "selection_failed", `the open chat changed after it was selected; stopped before ${what}, nothing typed`, extra),
      new Stop(6, "draft_not_seen", `the open chat changed while typing; stopped before ${what}; Return was not pressed`, extra));
  }
  if (!allowed.includes(c.state)) throw busy(c, what);
  requireCaller(`before ${what}`);
  return c;
}

async function send() {
  const deadline = Date.now() + (req.waitSeconds ?? 0) * 1000;
  const sel = await select(deadline);
  const pinned = sel.url;
  let c = sel.composer;
  const answering = st => st === "running" || st === "draft_running";
  while (answering(c.state) && Date.now() < deadline) { await sleep(1000); c = await composer(); }

  const lines = req.text.split("\n");
  const fragment = fragmentOf(req.text);
  // The typing, its line breaks and the 15 s confirmation must fit what is left
  // of ocu's budget; cli.mjs sets the per-character and per-break costs.
  const CONFIRM_RESERVE_MS = 20000;
  const timeLeft = () => (req.budgetMs ?? Infinity) - (Date.now() - T0);
  const left = timeLeft();
  const need = [...req.text].length * req.perCharMs + (lines.length - 1) * req.perBreakMs + CONFIRM_RESERVE_MS;
  if (left < need) {
    throw new Stop(9, "budget_exhausted", `${Math.floor(left / 1000)} s of the run's budget are left, typing and confirming need ${Math.ceil(need / 1000)} s; nothing typed`);
  }

  c = await guard(pinned, ["empty", "draft"], "the focus click");
  await app.click(c.index, { clickMethod: "sky_click" });
  await sleep(300);
  // Text already in the target composer is discarded (choi: "이미 글이 있다면
  // 지우고 보내겠습니다."), only once guard has confirmed the chat and that Muse
  // is behind.
  c = await guard(pinned, ["empty", "draft"], "clearing the composer");
  if (c.state === "draft") {
    await app.pressKey("super+a", { keyMethod: "sky_key" });
    c = await guard(pinned, ["empty", "draft"], "BackSpace");
    if (c.state === "draft") await app.pressKey("BackSpace", { keyMethod: "sky_key" });
    // The composer's title can lag the deletion; give it up to ~2 s to read empty.
    const clearBy = Date.now() + CLEAR_MS;
    do { await sleep(200); try { c = await composer(); } catch {} } while (c.state !== "empty" && Date.now() < clearBy);
    if (c.state !== "empty") throw busy(c, "typing");
  }

  // A line break that reached Muse as a plain Return submits what is typed, so
  // from the first one on, delivery is uncertain.
  let started = false, typedText = false, breaks = 0;
  const expectNow = () => (typedText ? ["draft"] : started ? ["empty", "draft"] : ["empty"]);
  for (let i = 0; i < lines.length; i++) {
    await guard(pinned, expectNow(), `typing line ${i + 1}`);
    if (!started) setPhase("typing");
    started = true;
    if (lines[i]) await app.typeText(lines[i], { keyMethod: "sky_key" });
    if (lines[i].trim()) typedText = true;
    // The composer's title can lag the typing; give it up to DRAFT_SETTLE_MS to
    // show the draft before the next guard demands it.
    if (typedText) {
      const settleBy = Date.now() + DRAFT_SETTLE_MS;
      let s;
      do {
        await sleep(200);
        try { s = (await composer()).state; } catch {}
        // Muse answering after a line break means that break submitted text.
        if (breaks > 0 && (s === "running" || s === "draft_running")) throw answeredAfterBreak();
      } while (s !== "draft" && Date.now() < settleBy);
    }
    if (i < lines.length - 1) {
      await guard(pinned, expectNow(), `the line break after line ${i + 1}`);
      // A line break may submit, so it is pressed only while the rest of the
      // text, its breaks and the confirmation still fit the budget.
      const rest = lines.slice(i + 1);
      const needRest = [...rest.join("")].length * req.perCharMs + rest.length * req.perBreakMs + CONFIRM_RESERVE_MS;
      if (timeLeft() < needRest) {
        throw new Stop(6, "budget_exhausted", `${Math.floor(timeLeft() / 1000)} s of the run's budget are left, the rest needs ${Math.ceil(needRest / 1000)} s; stopped before the line break after line ${i + 1}${phase === "returned" ? "" : "; nothing submitted"}, and the composer holds the typed part`);
      }
      setPhase("returned");
      await app.pressKey("shift+Return", { keyMethod: "sky_key" });
      breaks++;
      await sleep(300);
      let after;
      try { after = (await composer()).state; } catch {}
      if (after === "running" || after === "draft_running") throw answeredAfterBreak();
    }
  }

  // The baseline for the informational count is taken after the typing, with
  // the chat open the whole time, so history that rendered meanwhile is in it.
  // It runs before the Return guard so nothing awaits between that guard and
  // the key.
  const before = await count(fragment);
  c = await guard(pinned, ["draft"], "Return");
  setPhase("returned");
  await app.pressKey("Return", { keyMethod: "sky_key" });
  // Arrival: in the pinned chat, the composer no longer holds the draft and
  // there is a sign of a new message: Muse is answering, or the first line's
  // count rose. A composer cleared with neither sign stays unconfirmed.
  const until = Date.now() + CONFIRM_MS;
  while (Date.now() < until) {
    await sleep(500);
    let c2, u2;
    try { c2 = await composer(); u2 = await url(); } catch { continue; }
    if (c2.state !== "empty" && c2.state !== "running") continue;
    if (!samePlace(c2.head, u2, pinned)) continue;
    const after = await count(fragment);
    const rose = !!(before && after && after.n > before.n);
    if (c2.state === "empty" && !rose) continue;
    return {
      exit: 0, status: "sent", selected: sel.selected, url: u2, composer_after: c2.state,
      fragment, matches_before: before?.n ?? null, matches_after: after?.n ?? null,
      landed: rose ? after.hits.at(-1)?.value ?? null : null,
    };
  }
  throw new Stop(7, "send_unconfirmed", "Return was pressed but for about 15 s the target chat was not seen with its composer cleared and Muse answering or the text counted; do not send again before looking",
    { fragment, matches_before: before?.n ?? null });
}

async function check() {
  const sel = await select(Date.now());
  return { exit: 0, status: "selected", selected: sel.selected, url: sel.url, composer_state: sel.composer.state };
}

let result;
try {
  result = req.command === "send" ? await send() : await check();
} catch (e) {
  const base = e instanceof Stop
    ? { exit: e.exit, status: e.status, reason: e.reason, ...e.extra }
    : { exit: 9, status: "ocu_error", reason: String(e?.message ?? e) };
  if (phase === "returned" && base.exit !== 7) {
    const inner = String(base.reason ?? "").replace(/;?\s*Return was not pressed( and the composer (may hold|holds) the typed text)?/g, "");
    result = { ...base, exit: 7, status: "send_unconfirmed", cause: base.status,
      reason: `a line break or Return may have submitted text, then: ${inner}; do not send again before looking` };
  } else if (phase === "typing" && base.exit !== 6) {
    result = { ...base, exit: 6, status: "typing_failed", cause: base.status,
      reason: `typing had started, then: ${base.reason}; Return was not pressed and the composer may hold the typed text` };
  } else result = base;
}
nodeRepl.write("MUSE_RESULT " + JSON.stringify({ command: req.command, chat: req.chat, ...result }));
