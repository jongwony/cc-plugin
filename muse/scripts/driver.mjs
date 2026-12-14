// Runs inside one `ocu js` session (globals: cua, nodeRepl; top-level await).
// Reads the request from the JSON file named by MUSE_REQ and writes one line
// "MUSE_RESULT <json>" as its last output. cli.mjs is the only caller.
const fs = await import("node:fs");
const req = JSON.parse(fs.readFileSync(process.env.MUSE_REQ, "utf8"));

const APP = "com.meta.endo";
const MAIN_CHAT = "기본 채팅";
const MAIN_URL = "https://muse.ai/";
const COMPOSER_LABEL = "파일 첨부";
const SIDE_PREFIX = "Message in ";
const DRAFT_MARK = "보내기";
const RUNNING_MARK = "중지";
const MAX_NODES = 10000;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const app = await cua.getApp(APP, { initialState: false });

class Stop extends Error {
  constructor(exit, status, reason, extra = {}) { super(reason); Object.assign(this, { exit, status, reason, extra }); }
}

async function url() {
  const state = await app.getAXState({ includeScreenshot: false, maxTreeNodes: 40, textLimit: 200, emit: false });
  return (state.match(/URL: (\S+)/) || [])[1] ?? null;
}

async function composer() {
  const { matches } = await app.query({ text: COMPOSER_LABEL, role: "AXButton", maxNodes: MAX_NODES });
  if (matches.length !== 1) {
    throw new Stop(9, "composer_not_found", `expected one composer button holding "${COMPOSER_LABEL}", saw ${matches.length}`,
      { candidates: matches.map(m => m.title) });
  }
  const title = matches[0].title ?? "";
  const [head, ...rest] = title.split("\n");
  const tail = rest.map(s => s.trim()).filter(Boolean);
  const state = tail.length === 0 ? "empty"
    : tail.includes(RUNNING_MARK) ? "running"
    : tail.includes(DRAFT_MARK) ? "draft" : "unknown";
  return { index: matches[0].index, head, title, state };
}

function isTarget(head, pageUrl) {
  if (req.chat === MAIN_CHAT) return pageUrl === MAIN_URL && !head.startsWith(SIDE_PREFIX);
  return head.startsWith(`${SIDE_PREFIX}${req.chat} ${COMPOSER_LABEL}`) && /\/thread\//.test(pageUrl ?? "");
}

async function select() {
  let c = await composer();
  let u = await url();
  if (isTarget(c.head, u)) return { selected: "already", composer: c, url: u };
  const { matches } = await app.query({ text: req.chat, role: "AXButton", exact: true, maxNodes: MAX_NODES });
  const rows = matches.filter(m => m.title === req.chat);
  if (rows.length !== 1) {
    throw new Stop(10, rows.length ? "chat_not_unique" : "chat_not_found",
      `expected one sidebar button titled "${req.chat}", saw ${rows.length}`);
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

async function count(needle) {
  const r = await app.query({ text: needle, role: "AXStaticText", limit: 200, maxNodes: MAX_NODES });
  return { n: r.matches.filter(m => (m.value ?? "").includes(needle)).length, truncated: r.truncated, matches: r.matches };
}

async function send() {
  const sel = await select();
  let c = sel.composer;
  const deadline = Date.now() + (req.waitSeconds ?? 0) * 1000;
  while (c.state === "running" && Date.now() < deadline) { await sleep(1000); c = await composer(); }
  if (c.state !== "empty") {
    throw new Stop(5, "composer_busy", c.state === "running"
      ? "Muse is answering in this chat; nothing typed"
      : "the composer already holds text (a draft someone is writing); nothing typed",
      { composer_state: c.state, composer_title: c.title });
  }

  const lines = req.text.split(/\r?\n/);
  const needle = lines.map(s => s.trim()).find(Boolean).slice(0, 200);
  const before = await count(needle);
  if (before.truncated) throw new Stop(9, "query_truncated", "the AX query stopped early; arrival could not be counted");

  await app.click(c.index, { clickMethod: "sky_click" });
  await sleep(300);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]) await app.typeText(lines[i], { keyMethod: "sky_key" });
    if (i < lines.length - 1) await app.pressKey("shift+Return", { keyMethod: "sky_key" });
  }
  await sleep(400);

  c = await composer();
  const u = await url();
  if (c.state !== "draft" || !isTarget(c.head, u)) {
    throw new Stop(6, "draft_not_seen", "after typing, the composer of the target chat shows no draft; Return was not pressed",
      { composer_state: c.state, composer_title: c.title, url: u });
  }

  await app.pressKey("Return", { keyMethod: "sky_key" });
  for (let i = 0; i < 30; i++) {
    await sleep(500);
    const after = await count(needle);
    if (after.n > before.n) {
      const c2 = await composer();
      const u2 = await url();
      return {
        exit: 0, status: "sent", selected: sel.selected, url: u2, in_target: isTarget(c2.head, u2),
        composer_after: c2.state, matches_before: before.n, matches_after: after.n,
        landed: after.matches.filter(m => (m.value ?? "").includes(needle)).at(-1)?.value ?? null,
      };
    }
  }
  throw new Stop(7, "send_unconfirmed", "Return was pressed but the text did not appear in the chat within 15 s; do not send again before looking",
    { matches_before: before.n });
}

async function check() {
  const sel = await select();
  return { exit: 0, status: "selected", selected: sel.selected, url: sel.url, composer_state: sel.composer.state };
}

let result;
try {
  result = req.command === "send" ? await send() : await check();
} catch (e) {
  result = e instanceof Stop
    ? { exit: e.exit, status: e.status, reason: e.reason, ...e.extra }
    : { exit: 9, status: "ocu_error", reason: String(e?.message ?? e) };
}
nodeRepl.write("MUSE_RESULT " + JSON.stringify({ command: req.command, chat: req.chat, ...result }));
