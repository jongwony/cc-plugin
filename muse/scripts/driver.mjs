// Runs inside one `ocu js` session (globals: cua, nodeRepl; top-level await).
// Reads the request from the JSON file named by MUSE_REQ, records its phase in
// "<MUSE_REQ>.phase" ("typing", then "returned" from the first line break or
// the final Return, whichever comes first), and writes one line
// "MUSE_RESULT <json>" as its last output. cli.mjs is the only caller.
const fs = await import("node:fs");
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
// A sidebar row's title is the chat name, then optional badges (measured,
// Muse 16.1): an unread badge (`기본 채팅 읽지 않은 업데이트`) and, on the open
// chat's row, an age and an options label (`To Muse 36m 대화 옵션 더 보기`).
const ROW_UNREAD_SUFFIX = "읽지 않은 업데이트";
const ROW_OPTIONS_SUFFIX = "대화 옵션 더 보기";
const ROW_BADGES = new RegExp(`^(?: ${ROW_UNREAD_SUFFIX})?(?:(?: \\S+)? ${ROW_OPTIONS_SUFFIX})?$`);
// The row of this chat: its title is the name, or the name followed by exactly
// those badges, so a chat whose name only starts with this one never matches.
const isChatRow = title => {
  const t = title ?? "";
  return t === req.chat || (t.startsWith(`${req.chat} `) && ROW_BADGES.test(t.slice(req.chat.length)));
};
const RUNNING_MARK = "중지";
// What ocu actually runs: it clamps maxNodes to 5000 and limit to 100.
const MAX_NODES = 5000;
const COUNT_LIMIT = 100;
// The match cap passed to the composer and sidebar queries; a result that
// fills it may have left a match out, so it counts as incomplete.
const QUERY_LIMIT = 100;
const FRAGMENT_MAX = 120;
const SELECT_MS = 6000;
const CONFIRM_MS = 15000;
// Return is pressed only while the confirmation window and this margin still fit.
const RETURN_MARGIN_MS = 5000;
const CLEAR_MS = 2000;
// The composer can still change after selection (a saved draft rendering late,
// also after an earlier run switched chats): it counts as settled once its
// state has held across reads spanning SETTLE_MS, read for at most
// SETTLE_CAP_MS, on every run. Muse does restore a chat's saved draft on
// reopening it; one observation saw it at the first read, within 1.2 s of the
// click.
const SETTLE_MS = 1500;
const SETTLE_CAP_MS = 4000;
const DRAFT_SETTLE_MS = 1500;

const T0 = Date.now();
// Set once the clear ran (BackSpace pressed) and once it was seen to empty the
// composer: every later result says which,
// and whether a draft was seen in it before the clear.
let clearAttempted = false, cleared = false, draftSeen = false;
// What the clear did, kept beside the phase so cli.mjs can report it when no
// result line arrives.
const CLEAR_FILE = `${process.env.MUSE_REQ}.clear`;
function writeClear() {
  const tmp = `${CLEAR_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ clear_attempted: clearAttempted, cleared, draft_seen: draftSeen }));
  fs.renameSync(tmp, CLEAR_FILE);
}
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

// The composer and sidebar queries count as finished when the traversal
// completed, or reported only that a long visible field was bounded (a long
// Muse answer). In ocu v1.1.5 (AccessibilitySnapshot.swift, targetedSearch) the
// reason is `result.stopReason ?? (textTruncated ? "text_limit" : nil)`:
// "text_limit" appears only when the bounded walk itself reported no stop
// reason, so the traversal finished, and a field over 1000 code units cannot
// exactly match a short chat name. The text count accepts only "complete".
const FINISHED = new Set(["complete", "text_limit", "textLimit"]);
const incomplete = r => !FINISHED.has(r.stop_reason) || r.matches.length >= QUERY_LIMIT;
const why = r => (r.matches.length >= QUERY_LIMIT ? `${r.stop_reason}, ${QUERY_LIMIT}-match cap filled` : r.stop_reason);

async function url() {
  const state = await app.getAXState({ includeScreenshot: false, maxTreeNodes: 40, textLimit: 200, emit: false });
  return (state.match(/URL: (\S+)/) || [])[1] ?? null;
}

async function composer() {
  const r = await app.query({ text: COMPOSER_LABEL, role: "AXButton", limit: QUERY_LIMIT, maxNodes: MAX_NODES });
  if (incomplete(r)) throw new Stop(9, "query_truncated", `the AX query for the composer stopped early (${why(r)}); its state could not be read`);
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

// An absolute URL: null and relative or unparseable values are not.
const parseable = pageUrl => { try { new URL(pageUrl); return true; } catch { return false; } };

// The first reads of a run, before any click: right after ocu Locked Use opens
// the session, a query can stop with "ax_error" (or the AX read can throw) and
// succeed when read again. Only these read-only reads are retried; nothing is
// retried around a click or a key.
const FIRST_READ_TRIES = 3;
const FIRST_READ_GAP_MS = 500;
const axTransient = e => (e instanceof Stop && e.status === "query_truncated" && /\(ax_error\)/.test(e.reason))
  || (!(e instanceof Stop) && /AX|accessib|stateUnavailable/i.test(String(e?.message ?? e)));
async function firstRead(read) {
  for (let i = 0; ; i++) {
    try { return await read(); } catch (e) {
      if (i >= FIRST_READ_TRIES || !axTransient(e)) throw e;
      await sleep(FIRST_READ_GAP_MS);
    }
  }
}

// The page's URL, read again up to 3 times while it is unreadable or not an
// absolute URL; still so → exit 4, nothing clicked.
async function readableUrl(u) {
  for (let i = 0; i < 3 && !parseable(u); i++) { await sleep(200); u = await url(); }
  if (!parseable(u)) throw new Stop(4, "selection_failed", "the open page's URL could not be read; nothing clicked", { url: u });
  return u;
}

// The sidebar row for the chat, read only when switching.
async function sidebarRow() {
  const r = await app.query({ text: req.chat, role: "AXButton", limit: QUERY_LIMIT, maxNodes: MAX_NODES });
  if (incomplete(r)) throw new Stop(9, "query_truncated", `the AX query for the sidebar stopped early (${why(r)}); the chat could not be shown unique`);
  const rows = r.matches.filter(m => isChatRow(m.title));
  if (rows.length !== 1) {
    throw new Stop(10, rows.length ? "chat_not_unique" : "chat_not_found",
      `expected one sidebar chat named "${req.chat}", saw ${rows.length}`, { rows: rows.map(m => m.title) });
  }
  return rows[0];
}

// With the chat already open, a second chat of the same name shows as another
// row matching the name beside the open chat's own row. Two or more such rows refuse, even from a query that stopped early;
// a query that stays incomplete after the ax_error retry (or fills the match
// cap), judged as the composer query is, exits 9 like that query would.
async function refuseOpenNamesake() {
  const r = await firstRead(async () => {
    const q = await app.query({ text: req.chat, role: "AXButton", limit: QUERY_LIMIT, maxNodes: MAX_NODES });
    if (q.stop_reason === "ax_error") throw new Stop(9, "query_truncated", "the AX query for the sidebar stopped early (ax_error); the open chat could not be shown unique; nothing clicked");
    return q;
  });
  const rows = r.matches.filter(m => isChatRow(m.title));
  if (rows.length >= 2) {
    throw new Stop(10, "chat_not_unique", `the open chat's name "${req.chat}" belongs to ${rows.length} sidebar chats; nothing clicked`,
      { rows: rows.map(m => m.title) });
  }
  if (incomplete(r)) {
    throw new Stop(9, "query_truncated", `the AX query for the sidebar stopped early (${why(r)}); the open chat could not be shown unique; nothing clicked`);
  }
}

async function select() {
  let c = await firstRead(composer);
  // An unreadable URL is never taken as another chat, nor as a page that moved.
  let u = await readableUrl(await firstRead(url));
  if (isTarget(c.head, u)) {
    await refuseOpenNamesake();
    return { selected: "already", composer: c, url: u };
  }
  // The heading can re-render before the URL moves: a switch counts only once
  // the page has left the thread it was on. The sidebar query is the last AX
  // read before its click, so the row index it returns is the one clicked.
  u = await readableUrl(await url());
  const fromPlace = placeOf(u);
  const row = await sidebarRow();
  requireCaller("before the sidebar click");
  await app.click(row.index, { clickMethod: "sky_click" });
  const until = Date.now() + SELECT_MS;
  let last = null, observed = false;
  while (Date.now() < until) {
    await sleep(400);
    try {
      c = await composer();
      u = await url();
      last = null;
      observed = true;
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
  // With no successful read after the click, the composer query's own failure
  // is the finding, not the heading seen before the click.
  if (!observed && last) throw last;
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

// The --wait deadline: before typing starts, a guard that finds Muse answering
// waits it out until then instead of refusing.
let waitUntil = 0;
const isAnswering = st => st === "running" || st === "draft_running";

// Run immediately before every key or click send() presses. The awaited AX
// reads come first, the page and then, last, the composer; then the chat and
// the composer state are compared and the caller is checked alive. Nothing is
// awaited between the last read and the act the caller performs on return.
async function guard(pinned, allowed, what) {
  let u = await url();
  let c = await composer();
  while (phase === null && isAnswering(c.state) && Date.now() < waitUntil) {
    await sleep(1000);
    u = await url();
    c = await composer();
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

// Every run, already-open or switched, send or check, waits until the
// composer's state holds steady (the time comes out of the run's budget), so
// a saved draft that renders late, after this run's or an earlier run's
// switch, is seen before the clear. Stability needs successful reads spanning
// SETTLE_MS; a cap reached without one, or a loop whose reads all failed,
// refuses before any click into the composer. An answer that shows up while
// settling is waited out against the --wait deadline. The heading and page
// must still name the target, at the pinned place, when it ends.
async function settleComposer(c, deadline, pinned) {
  const capAt = Date.now() + SETTLE_CAP_MS;
  let since = Date.now(), seen = c.state, lastOk = -Infinity, lastErr = null;
  while (Date.now() < capAt && lastOk - since < SETTLE_MS) {
    await sleep(250);
    try { c = await composer(); } catch (e) { if (!(e instanceof Stop)) throw e; lastErr = e; continue; }
    lastOk = Date.now();
    if (c.state !== seen) { seen = c.state; since = lastOk; }
  }
  // With no successful read at all, the composer query's own failure is the
  // finding (exit 9), not an unsettled composer.
  if (lastOk === -Infinity && lastErr && ["query_truncated", "composer_not_found"].includes(lastErr.status)) throw lastErr;
  if (lastOk - since < SETTLE_MS) {
    throw new Stop(5, "composer_busy", "the composer did not settle; nothing typed", { composer_state: c.state });
  }
  while (isAnswering(c.state) && Date.now() < deadline) { await sleep(1000); c = await composer(); }
  const u = await url();
  if (!samePlace(c.head, u, pinned)) {
    throw new Stop(4, "selection_failed", "the open chat changed while the composer settled; nothing typed",
      { composer_title: c.title, url: u, pinned_url: pinned });
  }
  return c;
}

async function send() {
  const deadline = Date.now() + (req.waitSeconds ?? 0) * 1000;
  waitUntil = deadline;
  const sel = await select();
  const pinned = sel.url;
  let c = sel.composer;
  while (isAnswering(c.state) && Date.now() < deadline) { await sleep(1000); c = await composer(); }
  c = await settleComposer(c, deadline, pinned);
  // A namesake row can render while waiting or settling: uniqueness is read
  // again once the composer has settled, before any click into it.
  await refuseOpenNamesake();

  const lines = req.text.split("\n");
  const fragment = fragmentOf(req.text);
  // The typing, its line breaks and the 15 s confirmation must fit what is left
  // of ocu's budget; cli.mjs sets the per-character and per-break costs.
  const CONFIRM_RESERVE_MS = CONFIRM_MS + RETURN_MARGIN_MS;
  // ocu's clock starts before this driver's T0; OCU_START_MS covers that gap.
  const OCU_START_MS = 3000;
  const timeLeft = () => (req.budgetMs ?? Infinity) - OCU_START_MS - (Date.now() - T0);
  const left = timeLeft();
  const need = [...req.text].length * req.perCharMs + (lines.length - 1) * req.perBreakMs + CONFIRM_RESERVE_MS;
  if (left < need) {
    throw new Stop(9, "budget_exhausted", `${Math.floor(left / 1000)} s of the run's budget are left, typing and confirming need ${Math.ceil(need / 1000)} s; nothing typed`);
  }

  c = await guard(pinned, ["empty", "draft"], "the focus click");
  await app.click(c.index, { clickMethod: "sky_click" });
  await sleep(300);
  // Text already in the target composer is discarded (choi: "이미 글이 있다면
  // 지우고 보내겠습니다."), only once guard has confirmed the chat. The clear runs whatever state the guard read: the title can lag
  // a draft (one restored on opening the chat included), and BackSpace on an
  // empty composer does nothing.
  c = await guard(pinned, ["empty", "draft"], "clearing the composer");
  draftSeen = c.state === "draft";
  // Select-all and BackSpace go back to back, as measured: an awaited check
  // between them can lose the selection, so the guard above covers the pair
  // and only the synchronous caller check runs between the two keys.
  await app.pressKey("super+a", { keyMethod: "sky_key" });
  requireCaller("before BackSpace");
  // Recorded before BackSpace goes out, so a lost response or an interruption
  // during it still reports that the clear was attempted.
  clearAttempted = true;
  writeClear();
  await app.pressKey("BackSpace", { keyMethod: "sky_key" });
  // The composer's title can lag the deletion; give it up to ~2 s to read empty.
  let clearBy = Date.now() + CLEAR_MS;
  // A read that never succeeds after the deletion reports its own failure,
  // not the state seen before it.
  let fresh = false, lastErr = null;
  do {
    await sleep(200);
    try { c = await composer(); fresh = true; lastErr = null; }
    catch (e) { if (!(e instanceof Stop)) throw e; lastErr = e; }
    // An answer that starts during the clear is waited out against --wait;
    // the poll for empty then goes on.
    if (fresh && isAnswering(c.state) && Date.now() < waitUntil) {
      while (isAnswering(c.state) && Date.now() < waitUntil) { await sleep(1000); c = await composer(); }
      clearBy = Math.max(clearBy, Date.now() + CLEAR_MS);
    }
  } while ((!fresh || c.state !== "empty") && Date.now() < clearBy);
  if (!fresh && lastErr) throw lastErr;
  if (c.state !== "empty") throw busy(c, "typing");
  cleared = true;
  writeClear();

  // A line break that reached Muse as a plain Return submits what is typed, so
  // from the first one on, delivery is uncertain.
  // submitted: a line break was pressed after nonblank text, so a draft that
  // then reads empty, or Muse answering, means that break submitted the text.
  let started = false, typedText = false, breaks = 0, submittable = false;
  const lostAfterBreak = () =>
    new Stop(7, "send_unconfirmed", "the draft was gone after a line break; that line break submitted the earlier text; do not send again");
  const expectNow = () => (typedText ? ["draft"] : started ? ["empty", "draft"] : ["empty"]);
  // A guard after a line break that reads the draft gone ends the run as 7.
  const guardAfterBreak = async what => {
    try { return await guard(pinned, expectNow(), what); }
    catch (e) {
      if (submittable && e instanceof Stop && e.extra?.composer_state === "empty") throw lostAfterBreak();
      throw e;
    }
  };
  for (let i = 0; i < lines.length; i++) {
    await guardAfterBreak(`typing line ${i + 1}`);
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
        if (submittable && s === "empty") throw lostAfterBreak();
      } while (s !== "draft" && Date.now() < settleBy);
    }
    if (i < lines.length - 1) {
      await guardAfterBreak(`the line break after line ${i + 1}`);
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
      if (typedText) submittable = true;
      await sleep(300);
      let after;
      try { after = (await composer()).state; } catch {}
      if (after === "running" || after === "draft_running") throw answeredAfterBreak();
      if (submittable && after === "empty") throw lostAfterBreak();
    }
  }

  // The baseline for the informational count is taken after the typing, with
  // the chat open the whole time, so history that rendered meanwhile is in it.
  // It runs before the Return guard so nothing awaits between that guard and
  // the key.
  const before = await count(fragment);
  c = await guardAfterBreak("Return");
  // Return is pressed only while the confirmation window still fits the budget,
  // read after the guard and with nothing awaited between this check and the key.
  if (timeLeft() < CONFIRM_RESERVE_MS) {
    const msg = `${Math.floor(timeLeft() / 1000)} s of the run's budget are left, the confirmation needs ${Math.ceil(CONFIRM_RESERVE_MS / 1000)} s; stopped before Return`;
    throw breaks > 0
      ? new Stop(7, "send_unconfirmed", `${msg}; an earlier line break may have submitted text; do not send again before looking`)
      : new Stop(6, "budget_exhausted", `${msg}; nothing submitted, and the composer holds the typed text`);
  }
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
      clear_attempted: clearAttempted, cleared, draft_seen: draftSeen,
    };
  }
  throw new Stop(7, "send_unconfirmed", "Return was pressed but for about 15 s the target chat was not seen with its composer cleared and Muse answering or the text counted; do not send again before looking",
    { fragment, matches_before: before?.n ?? null });
}

async function check() {
  const sel = await select();
  const c = await settleComposer(sel.composer, Date.now(), sel.url);
  await refuseOpenNamesake();
  return { exit: 0, status: "selected", selected: sel.selected, url: sel.url, composer_state: c.state };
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
  if (clearAttempted) {
    const note = !cleared ? "the clear was attempted (Select All, BackSpace) but the composer was not seen empty"
      : draftSeen ? "the composer was cleared and its draft discarded" : "the composer was cleared";
    result = { ...result, clear_attempted: clearAttempted, cleared, draft_seen: draftSeen,
      reason: /nothing typed/.test(result.reason ?? "") ? result.reason.replace(/nothing typed/g, `nothing typed; ${note}`) : `${result.reason}; ${note}` };
  }
}
nodeRepl.write("MUSE_RESULT " + JSON.stringify({ command: req.command, chat: req.chat, ...result }));
