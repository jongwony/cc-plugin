// Runs inside one `ocu js` session (globals: cua, nodeRepl; top-level await).
// Reads the request from the JSON file named by MUSE_REQ, records its phase in
// "<MUSE_REQ>.phase" ("typing", then "returned"), and writes one line
// "MUSE_RESULT <json>" as its last output. cli.mjs is the only caller.
const fs = await import("node:fs");
const { spawnSync } = await import("node:child_process");
const req = JSON.parse(fs.readFileSync(process.env.MUSE_REQ, "utf8"));
const PHASE_FILE = `${process.env.MUSE_REQ}.phase`;

const APP = "com.meta.endo";
const MAIN_CHAT = "기본 채팅";
const MAIN_URL = "https://muse.ai/";
const COMPOSER_LABEL = "파일 첨부";
const SIDE_PREFIX = "Message in ";
const DRAFT_MARK = "보내기";
const RUNNING_MARK = "중지";
const MAX_NODES = 10000;
const NEEDLE_MAX = 120;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const collapse = s => (s ?? "").replace(/\s+/g, " ").trim();
const app = await cua.getApp(APP, { initialState: false });

let phase = null;
function setPhase(p) { phase = p; fs.writeFileSync(PHASE_FILE, p); }

class Stop extends Error {
  constructor(exit, status, reason, extra = {}) { super(reason); Object.assign(this, { exit, status, reason, extra }); }
}

function museInFront() {
  const asn = spawnSync("lsappinfo", ["front"], { encoding: "utf8" }).stdout?.trim();
  if (!asn) return false;
  const info = spawnSync("lsappinfo", ["info", asn], { encoding: "utf8" }).stdout ?? "";
  return (info.match(/bundleID="([^"]*)"/) || [])[1] === APP;
}

async function url() {
  const state = await app.getAXState({ includeScreenshot: false, maxTreeNodes: 40, textLimit: 200, emit: false });
  return (state.match(/URL: (\S+)/) || [])[1] ?? null;
}

async function composer() {
  const r = await app.query({ text: COMPOSER_LABEL, role: "AXButton", maxNodes: MAX_NODES });
  if (r.truncated) throw new Stop(9, "query_truncated", "the AX query for the composer stopped early; its state could not be read");
  if (r.matches.length !== 1) {
    throw new Stop(9, "composer_not_found", `expected one composer button holding "${COMPOSER_LABEL}", saw ${r.matches.length}`,
      { candidates: r.matches.map(m => m.title) });
  }
  const title = r.matches[0].title ?? "";
  const [head, ...rest] = title.split("\n");
  const tail = rest.map(s => s.trim()).filter(Boolean);
  const state = tail.length === 0 ? "empty"
    : tail.includes(RUNNING_MARK) ? "running"
    : tail.includes(DRAFT_MARK) ? "draft" : "unknown";
  return { index: r.matches[0].index, head, title, state };
}

function isTarget(head, pageUrl) {
  if (req.chat === MAIN_CHAT) return pageUrl === MAIN_URL && !head.startsWith(SIDE_PREFIX);
  return head.startsWith(`${SIDE_PREFIX}${req.chat} ${COMPOSER_LABEL}`) && /\/thread\//.test(pageUrl ?? "");
}

async function select(deadline) {
  let c = await composer();
  let u = await url();
  const r = await app.query({ text: req.chat, role: "AXButton", exact: true, maxNodes: MAX_NODES });
  if (r.truncated) throw new Stop(9, "query_truncated", "the AX query for the sidebar stopped early; the chat could not be shown unique");
  const rows = r.matches.filter(m => m.title === req.chat);
  if (rows.length !== 1) {
    throw new Stop(10, rows.length ? "chat_not_unique" : "chat_not_found",
      `expected one sidebar button titled "${req.chat}", saw ${rows.length}`);
  }
  if (isTarget(c.head, u)) return { selected: "already", composer: c, url: u };
  while (c.state === "running" && Date.now() < deadline) { await sleep(1000); c = await composer(); }
  if (c.state !== "empty") {
    throw new Stop(5, "composer_busy", c.state === "running"
      ? "Muse is answering in the chat open now; nothing clicked"
      : "the chat open now holds text in its composer (a draft someone is writing); nothing clicked",
      { composer_state: c.state, composer_title: c.title, url: u });
  }
  await app.click(rows[0].index, { clickMethod: "sky_click" });
  for (let i = 0; i < 15; i++) {
    await sleep(400);
    c = await composer();
    u = await url();
    if (isTarget(c.head, u)) return { selected: "switched", composer: c, url: u };
  }
  throw new Stop(4, "selection_failed", `clicked "${req.chat}" but the composer and page still name another chat`,
    { composer_title: c.title, url: u });
}

// A fragment of the first line that survives Muse's rich-text rendering: URLs
// and markdown markers split it, whitespace collapses.
function needleOf(text) {
  const first = text.split("\n").map(collapse).find(Boolean);
  const runs = first.replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "\n").replace(/[*_~`[\]()<>#|]/g, "\n").split("\n").map(collapse);
  const longest = runs.reduce((a, b) => (Array.from(b).length > Array.from(a).length ? b : a), "");
  const pick = Array.from(longest).length >= 4 ? longest : first;
  return Array.from(pick).slice(0, NEEDLE_MAX).join("").trim();
}

async function count(needle) {
  const r = await app.query({ text: needle, role: "AXStaticText", limit: 200, maxNodes: MAX_NODES });
  const hits = r.matches.filter(m => collapse(m.value).includes(needle));
  return { n: hits.length, truncated: r.truncated, hits };
}

async function stableCount(needle) {
  let prev = await count(needle);
  for (let i = 0; i < 8; i++) {
    await sleep(400);
    const cur = await count(needle);
    if (cur.truncated) return cur;
    if (cur.n === prev.n) return cur;
    prev = cur;
  }
  return prev;
}

async function send() {
  const deadline = Date.now() + (req.waitSeconds ?? 0) * 1000;
  const sel = await select(deadline);
  const pinned = sel.url;
  let c = sel.composer;
  while (c.state === "running" && Date.now() < deadline) { await sleep(1000); c = await composer(); }
  if (c.state !== "empty") {
    throw new Stop(5, "composer_busy", c.state === "running"
      ? "Muse is answering in this chat; nothing typed"
      : "the composer already holds text (a draft someone is writing); nothing typed",
      { composer_state: c.state, composer_title: c.title });
  }
  let u = await url();
  if (!isTarget(c.head, u) || u !== pinned) {
    throw new Stop(4, "selection_failed", "the open chat changed after it was selected; nothing typed",
      { composer_title: c.title, url: u, pinned_url: pinned });
  }
  if (museInFront()) throw new Stop(5, "muse_in_front", "Muse is the frontmost app, so a person may be typing in it; nothing typed");

  const lines = req.text.split("\n");
  const needle = needleOf(req.text);
  const before = await stableCount(needle);
  if (before.truncated) throw new Stop(9, "query_truncated", "the AX query stopped early; arrival could not be counted");

  setPhase("typing");
  await app.click(c.index, { clickMethod: "sky_click" });
  await sleep(300);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]) await app.typeText(lines[i], { keyMethod: "sky_key" });
    if (i < lines.length - 1) await app.pressKey("shift+Return", { keyMethod: "sky_key" });
  }
  await sleep(400);

  c = await composer();
  u = await url();
  if (c.state !== "draft" || !isTarget(c.head, u) || u !== pinned) {
    throw new Stop(6, "draft_not_seen", "after typing, the composer of the target chat shows no draft; Return was not pressed",
      { composer_state: c.state, composer_title: c.title, url: u, pinned_url: pinned });
  }
  if (museInFront()) {
    throw new Stop(6, "muse_in_front_after_typing", "Muse came to the front while typing; Return was not pressed and the composer may hold the typed text");
  }

  setPhase("returned");
  await app.pressKey("Return", { keyMethod: "sky_key" });
  for (let i = 0; i < 30; i++) {
    await sleep(500);
    const after = await count(needle);
    if (after.truncated || after.n <= before.n) continue;
    let c2, u2;
    try { c2 = await composer(); u2 = await url(); } catch { continue; }
    if (c2.state !== "empty" && c2.state !== "running") continue;
    return {
      exit: 0, status: "sent", selected: sel.selected, url: u2,
      in_target: isTarget(c2.head, u2) && u2 === pinned,
      composer_after: c2.state, needle, matches_before: before.n, matches_after: after.n,
      landed: after.hits.at(-1)?.value ?? null,
    };
  }
  throw new Stop(7, "send_unconfirmed", "Return was pressed but within 15 s the text did not appear in the chat with the composer cleared; do not send again before looking",
    { needle, matches_before: before.n });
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
    result = { ...base, exit: 7, status: "send_unconfirmed", cause: base.status,
      reason: `Return was pressed, then: ${base.reason}; do not send again before looking` };
  } else if (phase === "typing" && base.exit !== 6) {
    result = { ...base, exit: 6, status: "typing_failed", cause: base.status,
      reason: `typing had started, then: ${base.reason}; Return was not pressed and the composer may hold the typed text` };
  } else result = base;
}
nodeRepl.write("MUSE_RESULT " + JSON.stringify({ command: req.command, chat: req.chat, ...result }));
