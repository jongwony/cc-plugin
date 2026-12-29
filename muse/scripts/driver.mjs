// Runs inside one `ocu js` session (globals: cua, nodeRepl; top-level await).
// Reads the request from the JSON file named by MUSE_REQ (and deletes that file
// once read, so the text does not stay on disk), records its phase in
// "<MUSE_REQ>.phase" ("typing" before the text is set in the composer, then
// "returned" before the send button is pressed), and writes one line
// "MUSE_RESULT <json>" as its last output. Callers: cli.mjs, and
// driver.test.mjs with a fake app.
const fs = await import("node:fs");
const cp = await import("node:child_process");
const req = JSON.parse(fs.readFileSync(process.env.MUSE_REQ, "utf8"));
try { fs.unlinkSync(process.env.MUSE_REQ); } catch {}
const PHASE_FILE = `${process.env.MUSE_REQ}.phase`;

const APP = "com.meta.endo";
const MAIN_CHAT = "기본 채팅";
const MAIN_ORIGIN = "https://muse.ai";
// The composer as measured on Muse 20.1: the page's one AXTextArea, titled
// `Message in <chat>` in a side chat and `메시지 보내기` in the main thread. Its
// value is the draft, and is absent while empty. The buttons beside it are
// elements of their own: `보내기` is there only while the composer holds text,
// and `중지` stands in its place while a message is on its way or Muse answers.
const SIDE_PREFIX = "Message in ";
const MAIN_TITLE = "메시지 보내기";
const SEND_BUTTON = "보내기";
const STOP_BUTTON = "중지";
// What Muse 20.1 writes under a message its server has not taken: the first
// from 5 s after the message is drawn on, the second once Muse has given up. Until
// the message is taken, STOP_BUTTON stands as well.
const MARKS = ["아직 전송 중", "전달 확인되지 않음"];
// A sidebar row's title is the chat name, or the name followed by an unread
// badge (measured, Muse 16.1: `기본 채팅 읽지 않은 업데이트`). Rows are read only
// when switching; chat names must be unique in the sidebar.
const ROW_UNREAD_SUFFIX = " 읽지 않은 업데이트";
// What can stand in place of the rows while Muse has not connected to its server.
const LIST_LOADING = "사이드 채팅 읽어들이는 중";
// The row of this chat: exactly the name, or the name plus the unread badge, so
// a chat whose name only starts with this one never matches.
const isChatRow = title => {
  const t = title ?? "";
  return t === req.chat || t === `${req.chat}${ROW_UNREAD_SUFFIX}`;
};
// How far left of the composer's box a sidebar row has to end.
const ROW_GAP = 24;
// What ocu actually runs: it clamps maxNodes to 5000 and limit to 100.
const MAX_NODES = 5000;
// The match cap passed to every query; a result that fills it may have left a
// match out, so it counts as incomplete.
const QUERY_LIMIT = 100;
// ocu 1.1.5 cuts a queried value at this many characters, counted as a reader
// sees them: an emoji is one, though JavaScript's length counts it as two or more.
const VALUE_LIMIT = 1000;
const FRAGMENT_MAX = 120;
const SELECT_MS = 6000;
// How long after the click on the composer Muse may take to connect and show the
// rows; it took 8 s at most, on a Mac busy from a restart.
const READY_MS = 15000;
const CONFIRM_MS = 20000;
// How long after the composer was first seen empty, which Muse does as it draws the
// message, a read without a mark counts: the 5 s before Muse writes one, and a
// margin.
const MARK_CLEAR_MS = 8000;
// The send button is pressed only while the confirmation window and this margin
// still fit.
const SEND_MARGIN_MS = 5000;
// Setting the text and seeing it in the composer, allowed for before it is set.
const FILL_MS = 5000;
// The composer can still change after selection (Muse restores a chat's saved
// draft on reopening it, and it can render late): it counts as settled once its
// state and value have held across reads spanning SETTLE_MS, read for at most
// SETTLE_CAP_MS, on every run.
const SETTLE_MS = 1500;
const SETTLE_CAP_MS = 4000;
const DRAFT_SETTLE_MS = 3000;

const T0 = Date.now();
// Whether the composer held a draft that the text then replaced.
let draftSeen = false;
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

// cli.mjs's pid: a run whose caller has ended presses nothing further.
const CALLER = Number(process.env.MUSE_CLI_PID) || null;
function callerAlive() {
  if (!CALLER) return true;
  try { process.kill(CALLER, 0); return true; } catch (e) { return e.code === "EPERM"; }
}
function requireCaller(when) {
  if (!callerAlive()) throw new Stop(9, "caller_gone", `the helper's caller ended ${when}; nothing further was pressed`);
}

class Stop extends Error {
  constructor(exit, status, reason, extra = {}) { super(reason); Object.assign(this, { exit, status, reason, extra }); }
}

// Runs an act on a queried element. A Muse that started without coming to the front
// can leave its page with no way up to the window in the Accessibility tree: ocu then
// refuses a queried element before acting on it, and takes the same element by its
// index in the full state. `line` is how that state writes the element.
const CUT_OFF = /no longer belongs to its window/;
const quoted = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const composerLine = title => new RegExp(`^\\t*\\d+ .*\\(settable, string\\) ${quoted(title)}(?:$| Value: )`);
const buttonLine = title => new RegExp(`^\\t*\\d+ 버튼 ${quoted(title)}$`);
async function act(index, line, run) {
  try { return await run(index); } catch (e) { if (!CUT_OFF.test(String(e?.message ?? e))) throw e; }
  const state = await app.getAXState({ includeScreenshot: false, maxTreeNodes: MAX_NODES, textLimit: 200, emit: false });
  const lines = state.split("\n").filter(l => line.test(l));
  if (lines.length !== 1) throw new Stop(9, "ocu_error", `Muse's page is cut off from its window, and its full state shows ${lines.length} elements for the one to act on, not 1`);
  requireCaller("while the page's full state was read");
  return run(Number(lines[0].match(/\d+/)[0]));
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

// The window's buttons with exactly this title that stand beside the composer:
// right of its box, and sharing some of its height. The box grows upward with a
// tall draft while the buttons stay at its bottom; one that ends above the box
// belongs to the chat.
async function buttonsBeside(box, label) {
  const r = await app.query({ text: label, role: "AXButton", limit: QUERY_LIMIT, maxNodes: MAX_NODES });
  if (incomplete(r)) throw new Stop(9, "query_truncated", `the AX query for the "${label}" button stopped early (${why(r)}); the composer's state could not be read`);
  const named = r.matches.filter(m => m.title === label);
  if (named.some(m => !m.bounds)) throw new Stop(9, "composer_not_found", `a "${label}" button has no position, so it could not be placed beside the composer or elsewhere`);
  return named.filter(({ bounds: b }) => b.x >= box.x + box.w && b.y + b.h > box.y && b.y < box.y + box.h);
}

async function composer() {
  const r = await app.query({ text: "", role: "AXTextArea", limit: QUERY_LIMIT, maxNodes: MAX_NODES });
  if (incomplete(r)) throw new Stop(9, "query_truncated", `the AX query for the composer stopped early (${why(r)}); its state could not be read`);
  // Its role finds it; the title only decides between several text areas.
  const found = r.matches.length === 1 ? r.matches
    : r.matches.filter(m => m.title === MAIN_TITLE || m.title?.startsWith(SIDE_PREFIX));
  if (found.length !== 1) {
    throw new Stop(9, "composer_not_found", `expected one text area to be the composer, saw ${r.matches.length}, ${found.length} of them titled as one`,
      { candidates: r.matches.map(m => m.title ?? null) });
  }
  const { index, bounds, title = "", value = "" } = found[0];
  if (!bounds) throw new Stop(9, "composer_not_found", "the composer has no position, so the buttons beside it could not be told from others");
  const running = (await buttonsBeside(bounds, STOP_BUTTON)).length > 0;
  const state = value ? (running ? "draft_running" : "draft") : running ? "running" : "empty";
  // cut: ocu may have cut the value (VALUE_LIMIT); a query that ended "complete" cut nothing.
  return { index, bounds, title, value: value ?? "", state, cut: r.stop_reason !== "complete" };
}

const isSide = () => req.chat !== MAIN_CHAT;
// The composer's title in the requested chat, also its placeholder while empty.
const targetTitle = () => (isSide() ? `${SIDE_PREFIX}${req.chat}` : MAIN_TITLE);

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

function isTarget(title, pageUrl) {
  const place = placeOf(pageUrl);
  return title === targetTitle() && (isSide() ? !!place?.startsWith("thread:") : place === "main");
}

// Same chat as the one selected: the composer's title fits it, and the page is
// the place pinned at selection.
const samePlace = (title, pageUrl, pinned) => isTarget(title, pageUrl) && placeOf(pageUrl) === placeOf(pinned);

// An absolute URL: null and relative or unparseable values are not.
const parseable = pageUrl => { try { new URL(pageUrl); return true; } catch { return false; } };

// The composer and the URL as a run reads them before it switches the chat: right
// after ocu Locked Use opens the session, a query can stop with "ax_error" (or the AX
// read can throw) and succeed when read again. These and the wait for an answer to end
// are read again after either; the poll that lets the composer settle reads again only
// after a query that stopped early. An act is made again only where ocu refused it
// before acting (act).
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
// absolute URL; still so → exit 4, nothing typed.
async function readableUrl(u) {
  for (let i = 0; i < 3 && !parseable(u); i++) { await sleep(200); u = await url(); }
  if (!parseable(u)) throw new Stop(4, "selection_failed", "the open page's URL could not be read; nothing typed", { url: u });
  return u;
}

// Muse 20.1 holds a TCP connection, the one to its server, only while it is connected.
const connected = () => !!cp.spawnSync("/usr/sbin/lsof", ["-nP", "-a", "-c", "Muse", "-iTCP", "-sTCP:ESTABLISHED", "-t"], { encoding: "utf8", timeout: 5000 }).stdout?.trim();

// Waits until Muse is connected and LIST_LOADING is gone.
async function museReady() {
  const until = Date.now() + READY_MS;
  for (;;) {
    const online = connected();
    if (online && !(await app.query({ text: LIST_LOADING, role: "AXGroup", limit: QUERY_LIMIT, maxNodes: MAX_NODES })).matches.length) return;
    if (Date.now() >= until) {
      throw new Stop(9, "muse_not_connected", `${READY_MS / 1000} s after the click on its composer Muse ${online ? "still loads its side chats; nothing typed: run again" : "has no connection to its server, as while other windows cover its whole window; nothing typed: run again once the Mac reads locked, where the run uncovers it, or, where it already does, look at the network"}`);
    }
    await sleep(500);
  }
}

// The sidebar row for the chat, read only when switching. A row ends
// more than ROW_GAP left of the composer; the attach button stands closer.
// A match without a position stays in: a second one refuses the run, and a lone
// one is clicked where ocu then finds it. It is read after museReady(), so a list
// still loading is not taken for one without the chat.
async function sidebarRow(box) {
  const r = await app.query({ text: req.chat, role: "AXButton", limit: QUERY_LIMIT, maxNodes: MAX_NODES });
  if (incomplete(r)) throw new Stop(9, "query_truncated", `the AX query for the sidebar stopped early (${why(r)}); the chat could not be shown unique`);
  const rows = r.matches.filter(({ title, bounds: b }) => isChatRow(title) && !(b && b.x + b.w >= box.x - ROW_GAP));
  if (rows.length !== 1) {
    throw new Stop(10, rows.length ? "chat_not_unique" : "chat_not_found",
      `expected one sidebar chat named "${req.chat}", saw ${rows.length}`, { rows: rows.map(m => m.title) });
  }
  return rows[0];
}

async function select() {
  // Muse 20.1 connects to its server only while its window had input in the last
  // minutes. While unconnected it delivers no message, and can keep its side chats
  // loading.
  const { index, title } = await firstRead(composer);
  requireCaller("before the click on the composer");
  await act(index, composerLine(title), i => app.click(i, { clickMethod: "sky_click" }));
  await museReady();
  // The open chat is read only now: until the list has loaded, Muse can title a
  // side chat's composer as the main thread's.
  let c = await firstRead(composer);
  // An unreadable URL is never taken as another chat, nor as a page that moved.
  let u = await readableUrl(await firstRead(url));
  if (isTarget(c.title, u)) return { selected: "already", composer: c, url: u };
  // The composer can re-render before the URL moves: a switch counts only once
  // the page has left the thread it was on. The sidebar query is the last one
  // before act(), so the row it returns is the one clicked.
  const fromPlace = placeOf(u);
  const row = await sidebarRow(c.bounds);
  requireCaller("before the sidebar click");
  await act(row.index, buttonLine(row.title), i => app.click(i, { clickMethod: "sky_click" }));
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
    if (isTarget(c.title, u) && moved) return { selected: "switched", composer: c, url: u };
  }
  // With no successful read after the click, the composer query's own failure
  // is the finding, not the composer seen before the click.
  if (!observed && last) throw last;
  throw new Stop(4, "selection_failed", `clicked "${req.chat}" but the composer and page still name another chat`,
    { composer_title: c.title, url: u, last_error: last ? { status: last.status, reason: last.reason } : null });
}

// How often the message shows in the open chat before and after the send, as a
// text that is a beginning of it and holds its first line.
// A count is evidence only from a query that completed under ocu's match cap;
// otherwise n is null and proves nothing. The hits of a query that stopped early
// are left out, since they can hold an older copy without this one.
// ocu looks for the line as it is written, spaces included.
const fragmentOf = text => Array.from((text.split("\n").find(l => l.trim()) ?? "").trim()).slice(0, FRAGMENT_MAX).join("");

// The composer shows its own text, or its title while empty, as one static text
// at its box: that one is left out, whatever value was last read, since ocu can
// omit the value and Muse can restore the text. Every other hit counts wherever
// it stands, since the composer's height differs between the two counts.
async function count(fragment, box) {
  try {
    const r = await app.query({ text: fragment, role: "AXStaticText", limit: QUERY_LIMIT, maxNodes: MAX_NODES });
    if (incomplete(r)) return { n: null, hits: [] };
    const hits = r.matches.filter(m => collapse(m.value).startsWith(collapse(fragment)) && collapse(req.text).startsWith(collapse(m.value)));
    const own = hits.findIndex(({ value, bounds: b }) => b && b.y < box.y + box.h && b.y + b.h > box.y
      && [req.text, targetTitle()].some(t => collapse(t) === collapse(value)));
    if (own >= 0) hits.splice(own, 1);
    return { n: r.stop_reason === "complete" ? hits.length : null, hits };
  } catch { return { n: null, hits: [] }; }
}

// Where this run's message stands: the lowest hit right of the sidebar, -Infinity
// where there is none. A short message can stand right of the composer's box.
const lineOf = (hits, box) => Math.max(...hits.filter(({ bounds: b }) => b && b.x + b.w > box.x).map(m => m.bounds.y));

// The mark Muse shows below that place: one of the two labels, null for none, or
// UNREADABLE, which proves nothing. A mark above it is an older message's; where
// the line has no place, any mark in view may be this message's. 아직 전송 중
// is read first, so a mark that turns into the other between the two reads is seen.
const UNREADABLE = Symbol("unreadable");
async function markUnder(line) {
  try {
    for (const mark of MARKS) {
      const r = await app.query({ text: mark, role: "AXStaticText", limit: QUERY_LIMIT, maxNodes: MAX_NODES });
      if (r.matches.some(m => collapse(m.value) === mark && !(m.bounds?.y < line))) return mark;
      if (incomplete(r)) return UNREADABLE;
    }
    return null;
  } catch { return UNREADABLE; }
}

// A refusal raised before the text is set, or the one that says the composer
// may hold it once setting it has begun.
const refuse = (pre, during) => (phase === null ? pre : during);

function busy(c, what) {
  const extra = { composer_state: c.state, composer_title: c.title };
  return refuse(
    new Stop(5, "composer_busy", `Muse is answering in this chat; stopped before ${what}, nothing typed`, extra),
    new Stop(6, "draft_not_seen", isAnswering(c.state)
      ? `Muse started answering; stopped before ${what}; the send button was not pressed`
      : `the composer of the target chat no longer holds the text; stopped before ${what}; the send button was not pressed`, extra));
}

// The --wait deadline: before the text is set, a guard that finds Muse answering
// waits it out until then instead of refusing.
let waitUntil = 0;
const isAnswering = st => st === "running" || st === "draft_running";

// While Muse answers, reads the composer again every second until the deadline.
// A read that fails is made again; at the deadline the last good one stands.
async function waitOut(c, deadline) {
  while (isAnswering(c.state) && Date.now() < deadline) {
    await sleep(1000);
    try { c = await composer(); } catch (e) { if (!(e instanceof Stop) && !axTransient(e)) throw e; }
  }
  return c;
}

// Run before each act of send(). The awaited AX reads come first,
// the page and then the composer; then the chat and the composer state are
// compared and the caller is checked alive.
async function guard(pinned, allowed, what) {
  let u = await url();
  let c = await composer();
  while (phase === null && isAnswering(c.state) && Date.now() < waitUntil) {
    await waitOut(c, waitUntil);
    u = await url();
    c = await composer();
  }
  if (!samePlace(c.title, u, pinned)) {
    const extra = { composer_title: c.title, url: u, pinned_url: pinned };
    throw refuse(
      new Stop(4, "selection_failed", `the open chat changed after it was selected; stopped before ${what}, nothing typed`, extra),
      new Stop(6, "draft_not_seen", `the open chat changed after the text was set; stopped before ${what}; the send button was not pressed`, extra));
  }
  if (!allowed.includes(c.state)) throw busy(c, what);
  requireCaller(`before ${what}`);
  return c;
}

// Every run, already-open or switched, send or check, waits until the
// composer's state and value hold steady (the time comes out of the run's
// budget). Stability needs successful reads spanning SETTLE_MS; a cap reached
// without one, or a loop whose reads all failed, refuses. An answer that shows
// up while settling is waited out against the --wait deadline. The composer and
// page must still name the target, at the pinned place, when it ends.
async function settleComposer(c, deadline, pinned) {
  const capAt = Date.now() + SETTLE_CAP_MS;
  const look = r => `${r.state}\n${r.value}`;
  let since = Date.now(), seen = look(c), lastOk = -Infinity, lastErr = null, lastFailed = false;
  while (Date.now() < capAt && lastOk - since < SETTLE_MS) {
    await sleep(250);
    try { c = await composer(); } catch (e) { if (!(e instanceof Stop)) throw e; lastErr = e; lastFailed = true; continue; }
    lastOk = Date.now(); lastFailed = false;
    if (look(c) !== seen) { seen = look(c); since = lastOk; }
  }
  if (lastOk - since < SETTLE_MS) {
    // When the latest read failed on the composer query, that failure is the
    // finding (exit 9), not an unsettled composer, even after earlier reads.
    if (lastFailed && ["query_truncated", "composer_not_found"].includes(lastErr?.status)) throw lastErr;
    throw new Stop(5, "composer_busy", "the composer did not settle; nothing typed", { composer_state: c.state });
  }
  c = await waitOut(c, deadline);
  const u = await url();
  if (!samePlace(c.title, u, pinned)) {
    throw new Stop(4, "selection_failed", "the open chat changed while the composer settled; nothing typed",
      { composer_title: c.title, url: u, pinned_url: pinned });
  }
  return c;
}

// The composer holds the request's text: exactly, or, where ocu cut the value,
// as its beginning. ocu's setValue (1.1.4 or later) compares the whole value
// itself and throws where it differs.
const holdsText = ({ value, cut }) => value === req.text || (cut && [...value].length >= VALUE_LIMIT && req.text.startsWith(value));

async function send() {
  const sel = await select();
  // --wait counts from the moment the target chat is selected.
  const deadline = Date.now() + (req.waitSeconds ?? 0) * 1000;
  waitUntil = deadline;
  const pinned = sel.url;
  let c = await waitOut(sel.composer, deadline);
  c = await settleComposer(c, deadline, pinned);

  const fragment = fragmentOf(req.text);
  const CONFIRM_RESERVE_MS = CONFIRM_MS + SEND_MARGIN_MS;
  // ocu's clock starts before this driver's T0; OCU_START_MS covers that gap.
  const OCU_START_MS = 3000;
  const timeLeft = () => (req.budgetMs ?? Infinity) - OCU_START_MS - (Date.now() - T0);

  c = await guard(pinned, ["empty", "draft"], "setting the text");
  const need = FILL_MS + CONFIRM_RESERVE_MS;
  if (timeLeft() < need) {
    throw new Stop(9, "budget_exhausted", `${Math.floor(timeLeft() / 1000)} s of the run's budget are left, setting the text and confirming need ${Math.ceil(need / 1000)} s; nothing typed`);
  }

  // Setting the value replaces text already in the target composer (choi: "이미
  // 글이 있다면 지우고 보내겠습니다."), line breaks included, with no key pressed.
  draftSeen = c.state === "draft";
  setPhase("typing");
  await act(c.index, composerLine(c.title), i => app.setValue(i, req.text));
  const settleBy = Date.now() + DRAFT_SETTLE_MS;
  let holds = false, button = false;
  do {
    await sleep(200);
    try {
      c = await composer();
      holds = holdsText(c);
      button = (await buttonsBeside(c.bounds, SEND_BUTTON)).length === 1;
    } catch (e) { if (!(e instanceof Stop)) throw e; }
  } while (!(holds && button) && Date.now() < settleBy);

  // Counted as late as the guard allows, so history that rendered meanwhile is in it.
  const before = await count(fragment, c.bounds);
  // The last checks before the press: the page, the composer, the send button.
  c = await guard(pinned, ["draft"], "sending");
  const buttons = await buttonsBeside(c.bounds, SEND_BUTTON);
  if (!holdsText(c) || buttons.length !== 1) {
    throw new Stop(6, "draft_not_seen", `${holdsText(c) ? `expected one "${SEND_BUTTON}" button beside the composer, saw ${buttons.length}` : "the composer does not hold the text as given"}; the send button was not pressed`,
      { composer_state: c.state, composer_title: c.title });
  }
  requireCaller("before sending");
  if (timeLeft() < CONFIRM_RESERVE_MS) {
    throw new Stop(6, "budget_exhausted", `${Math.floor(timeLeft() / 1000)} s of the run's budget are left, the confirmation needs ${Math.ceil(CONFIRM_RESERVE_MS / 1000)} s; the send button was not pressed and the composer holds the text`);
  }
  setPhase("returned");
  // An AX action: it needs no focus and sends no mouse event.
  await act(buttons[0].index, buttonLine(SEND_BUTTON), i => app.click(i, { clickMethod: "accessibility" }));
  // Arrival: in the pinned chat the composer no longer holds the draft, a sign of
  // the new message was seen (중지, or a risen count of the first line), and a read
  // MARK_CLEAR_MS after the composer was first seen so finds no mark under it. The
  // sign alone shows only that the press worked; it is kept once seen, since an
  // answer can end or push the line out of view meanwhile. A mark that may be this
  // message's ends the wait: Muse has not confirmed it.
  const until = Date.now() + CONFIRM_MS;
  let clearedAt = null, signed = false, risen = null, last = null, mark = null;
  while (Date.now() < until) {
    await sleep(500);
    let c2, u2;
    try { c2 = await composer(); u2 = await url(); } catch { continue; }
    if (c2.state !== "empty" && c2.state !== "running") continue;
    if (!samePlace(c2.title, u2, pinned)) continue;
    clearedAt ??= Date.now();
    last = await count(fragment, c2.bounds);
    if (!risen && before.n !== null && last.n > before.n) risen = last;
    signed ||= !!risen || c2.state === "running";
    const line = lineOf(last.hits, c2.bounds);
    const readAt = Date.now();
    mark = await markUnder(line);
    if (MARKS.includes(mark)) break;
    if (mark !== null || !signed || readAt - clearedAt < MARK_CLEAR_MS) continue;
    return {
      exit: 0, status: "sent", selected: sel.selected, url: u2, composer_after: c2.state,
      fragment, matches_before: before.n, matches_after: (risen ?? last).n,
      landed: risen?.hits.at(-1)?.value ?? null,
    };
  }
  const seen = { fragment, matches_before: before.n };
  if (MARKS.includes(mark)) {
    throw new Stop(7, "send_unconfirmed", `the send button was pressed, but Muse shows "${mark}" for this message, or possibly for an older one in view: Muse itself does not confirm its delivery, and it may or may not have arrived; do not send again before looking`,
      { ...seen, muse_shows: mark });
  }
  throw new Stop(7, "send_unconfirmed", `the send button was pressed, but within about ${CONFIRM_MS / 1000} s the target chat did not show its composer empty, a sign of the message, and, ${MARK_CLEAR_MS / 1000} s after the composer emptied, no undelivered mark; do not send again before looking`, seen);
}

async function check() {
  const sel = await select();
  const c = await settleComposer(sel.composer, Date.now(), sel.url);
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
    result = { ...base, exit: 7, status: "send_unconfirmed", cause: base.status,
      reason: `the send button was pressed or its press failed, then: ${base.reason}; do not send again before looking` };
  } else if (phase === "typing" && base.exit !== 6) {
    result = { ...base, exit: 6, status: "typing_failed", cause: base.status,
      reason: `setting the text had begun, then: ${base.reason}; the send button was not pressed and the composer may hold the text` };
  } else result = base;
}
if (phase !== null) result.draft_seen = draftSeen;
nodeRepl.write("MUSE_RESULT " + JSON.stringify({ command: req.command, chat: req.chat, ...result }));
