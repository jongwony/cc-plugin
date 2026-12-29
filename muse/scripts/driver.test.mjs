// Offline tests of driver.mjs: the driver's source runs against a fake Muse
// window laid out as measured on Muse 20.1, on a clock that sleeping advances,
// so no case waits in real time. All text here is invented.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const SOURCE = fs.readFileSync(new URL("./driver.mjs", import.meta.url), "utf8")
  .replace('await import("node:fs")', "__fs").replace('await import("node:child_process")', "__cp");
const Driver = Object.getPrototypeOf(async function () {}).constructor;

const MAIN = "기본 채팅", SIDE = "To Muse";
const URLS = { [MAIN]: "https://muse.ai/", [SIDE]: "https://muse.ai/thread/aaaa-1111", Other: "https://muse.ai/thread/bbbb-2222" };
const SENDING = "아직 전송 중", FAILED = "전달 확인되지 않음";
const LONG = Array.from({ length: 400 }, (_, i) => `word${i}`).join(" ");

class Muse {
  constructor(over = {}) {
    Object.assign(this, {
      open: SIDE, value: "", answering: false, now: 0, bubbles: [], extra: [], areas: null, sendButton: true, omitValue: false, stop: "complete", drawn: v => v, bubbleBox: { x: 428, w: 400 }, failed: [], sent: null, connected: true, connects: 3000, lists: 1000, touched: null, listed: false, cutOff: false,
      rows: [MAIN, "Other", SIDE], sets: [], presses: 0, clicks: [],
      store: v => v, onSet() {}, onUrl() {}, onQuery() {}, onPress() { this.bubbles.push(this.value); this.value = ""; this.answering = true; }, onRow(name) { this.open = name; },
    }, over);
    this.handles = new Map();
    this.queried = 0;
    this.refused = 0;
  }
  // An outgoing message as Muse 20.1 shows it: 중지 stands from the press on; the
  // line is drawn and the composer emptied together, `after` ms later; SENDING
  // stands from 5 s after that, until the message is taken (`taken` ms after it
  // was drawn, then answered for `answer` ms) or Muse gives up (`gaveUp` ms).
  static outgoing({ after = 0, taken = Infinity, gaveUp = Infinity, answer = Infinity }, over = {}) {
    return new Muse({ ...over, onPress() { this.sent = { at: this.now + after, i: null, taken, gaveUp, answer }; } });
  }
  outgoingState() {
    if (!this.sent) return {};
    const t = this.now - this.sent.at, { taken, gaveUp, answer } = this.sent;
    if (t < 0) return { stop: true };
    if (this.sent.i === null) { this.sent.i = this.bubbles.push(this.value) - 1; this.value = ""; }
    if (t >= taken) return { stop: t < taken + answer };
    if (t >= gaveUp) return { mark: FAILED };
    return { stop: true, mark: t >= 5000 ? SENDING : undefined };
  }
  get online() { return this.connected || (this.touched !== null && this.now - this.touched >= this.connects); }
  // The list loads `lists` ms after the connection; shown once, it stays while the connection is gone (listed).
  get loaded() { return this.listed || this.connected || (this.touched !== null && this.now - this.touched >= this.connects + this.lists); }
  elements() {
    const out = this.outgoingState();
    const marks = [...this.failed.map(i => [i, FAILED]), ...(out.mark ? [[this.sent.i, out.mark]] : [])];
    const lines = this.value ? Math.min(8, this.value.split("\n").length) : 1;
    const box = { x: 428, y: 958 - 24 * lines, w: 622, h: 24 * lines };
    // Muse takes a side chat's name from the list, so it is the main title until then.
    const title = this.open === MAIN || !this.loaded ? "메시지 보내기" : `Message in ${this.open}`;
    const button = (t, x) => ({ role: "AXButton", title: t, bounds: { x, y: 930, w: 32, h: 32 } });
    return [
      ...(this.loaded ? [] : [{ role: "AXGroup", title: "사이드 채팅 읽어들이는 중", bounds: { x: 91, y: 60, w: 215, h: 200 } }]),
      ...(this.loaded ? this.rows : []).map((t, i) => ({ role: "AXButton", title: t, row: t, bounds: { x: 91, y: 60 + 36 * i, w: 215, h: 36 } })),
      ...this.bubbles.map((v, i) => ({ role: "AXStaticText", value: this.drawn(v), bounds: { ...this.bubbleBox, y: 100 + 40 * i, h: 30 } })),
      ...marks.map(([i, value]) => ({ role: "AXStaticText", value, bounds: { x: 700, y: 131 + 40 * i, w: 120, h: 8 } })),
      ...(this.areas ?? [{ role: "AXTextArea", title, ...(this.value && !this.omitValue ? { value: this.value } : {}), bounds: box, composer: true }]),
      { role: "AXStaticText", value: this.value || title, settable: !!this.value, bounds: { ...box, y: box.y + 3 } },
      button("파일 첨부", 388),
      ...(this.answering || out.stop ? [button("중지", 1098)] : this.value && this.sendButton ? [{ ...button("보내기", 1098), send: true }] : []),
      button("메시지 받아쓰기", this.value ? 1062 : 1098),
      ...this.extra,
    ];
  }
  // An act on a queried element of a page cut off from its window, as ocu 1.1.5 refuses it.
  target(index) {
    if (this.cutOff && index > 1000000) { this.refused++; throw new Error("Query target no longer belongs to its window; run query again"); }
    return this.handles.get(index);
  }
  state() {
    const lines = this.elements().map((e, i) => {
      this.handles.set(i + 1, e);
      const role = e.role === "AXTextArea" ? "텍스트 엔트리 영역 (settable, string)" : e.role === "AXButton" ? "버튼" : e.settable ? "텍스트 (settable, string)" : "텍스트";
      return `\t${i + 1} ${role} ${[e.title, e.value && `${e.title ? "Value: " : ""}${e.value.replace(/\n/g, "\\n")}`].filter(Boolean).join(" ")}`;
    });
    return [`HTML 콘텐츠, URL: ${URLS[this.open]}`, ...lines].join("\n");
  }
  app() {
    return {
      query: async ({ text = "", role, limit }) => {
        this.now += 100;
        this.onQuery(text);
        const cut = s => (s === undefined ? s : [...s].slice(0, 1000).join(""));
        const all = this.elements();
        const matches = all.filter(e => (!role || e.role === role) && [e.title, e.value].some(s => s?.includes(text) || text === ""))
          .slice(0, limit).map(e => {
            const index = 1000001 + this.queried++;
            this.handles.set(index, e);
            return { index, role: e.role, title: e.title, value: cut(e.value), bounds: e.bounds };
          });
        const long = all.some(e => [e.title, e.value].some(s => s && [...s].length > 1000));
        return { matches, stop_reason: this.stop !== "complete" ? this.stop : long ? "text_limit" : "complete" };
      },
      getAXState: async () => { this.now += 100; this.onUrl(); return this.state(); },
      setValue: async (index, text) => {
        assert.ok(this.target(index).composer, "setValue went to another element");
        this.now += 400;
        this.sets.push(text);
        this.value = this.store(text);
        this.onSet();
      },
      click: async (index, { clickMethod }) => {
        const e = this.target(index);
        this.now += 300;
        if (e.composer) { assert.equal(clickMethod, "sky_click"); this.touched ??= this.now; return; }
        this.clicks.push(e.title);
        if (e.send) { assert.equal(clickMethod, "accessibility"); this.presses++; this.onPress(); }
        else if (e.row) { assert.equal(clickMethod, "sky_click"); this.onRow(e.row); }
        else assert.fail(`clicked ${e.title}`);
      },
    };
  }
}

async function run(muse, req, { callerGone = () => false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-test-"));
  const file = path.join(dir, "req.json");
  fs.writeFileSync(file, JSON.stringify({ chat: SIDE, waitSeconds: 0, budgetMs: 60000, ...req }));
  let written = "";
  try {
    await new Driver("cua", "nodeRepl", "setTimeout", "Date", "process", "__fs", "__cp", SOURCE)(
      { getApp: async () => muse.app() },
      { write: s => { written += s; } },
      (fn, ms) => { muse.now += ms; setImmediate(fn); },
      { now: () => muse.now },
      { env: { MUSE_REQ: file, MUSE_CLI_PID: "1" }, kill: () => { if (callerGone()) throw Object.assign(new Error("gone"), { code: "ESRCH" }); } },
      fs,
      { spawnSync: () => ({ stdout: muse.online ? "1234\n" : "" }) });
    assert.equal(fs.existsSync(file), false, "the request file stays on disk");
    const phase = fs.existsSync(`${file}.phase`) ? fs.readFileSync(`${file}.phase`, "utf8") : null;
    return { ...JSON.parse(written.replace(/^MUSE_RESULT /, "")), phase };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const check = (muse, chat = SIDE) => run(muse, { command: "check", chat });
const send = (muse, text = "first line", req = {}, opts) => run(muse, { command: "send", text, ...req }, opts);
const untouched = m => { assert.deepEqual(m.sets, []); assert.equal(m.presses, 0); };

for (const chat of [SIDE, MAIN]) {
  test(`check: ${chat} already open`, async () => {
    const m = new Muse({ open: chat }), r = await check(m, chat);
    assert.deepEqual([r.exit, r.status, r.selected, r.composer_state, r.url], [0, "selected", "already", "empty", URLS[chat]]);
    assert.deepEqual(m.clicks, []);
    assert.notEqual(m.touched, null);
    untouched(m);
  });
  test(`check: switches to ${chat}`, async () => {
    for (const open of [chat === SIDE ? MAIN : SIDE, "Other"]) {
      const m = new Muse({ open }), r = await check(m, chat);
      assert.deepEqual([r.exit, r.selected, r.url], [0, "switched", URLS[chat]]);
      assert.deepEqual(m.clicks, [chat]);
    }
  });
}

test("check: a row with the unread badge is the chat's row", async () => {
  const m = new Muse({ open: MAIN, rows: [MAIN, `${SIDE} 읽지 않은 업데이트`, `${SIDE} 2`], onRow() { this.open = SIDE; } });
  assert.equal((await check(m)).selected, "switched");
});
for (const [name, open, chat] of [["an open side chat", SIDE, SIDE], ["the open main thread", MAIN, MAIN], ["a chat to switch to", MAIN, SIDE]]) {
  test(`${name}: a Muse that connects only after a click on its composer gets the message once connected`, async () => {
    for (const listed of [false, true]) {
      let onlineAtPress = null;
      const m = new Muse({ open, connected: false, listed, connects: 8000, onPress() { onlineAtPress = this.online; this.bubbles.push(this.value); this.value = ""; this.answering = true; } });
      const r = await send(m, "first line", { chat });
      assert.deepEqual([r.exit, m.open, m.bubbles, onlineAtPress], [0, chat, ["first line"], true]);
    }
  });
  test(`${name}: a Muse that does not connect is named`, async () => {
    for (const command of ["send", "check"]) for (const listed of [false, true]) {
      const m = new Muse({ open, connected: false, listed, connects: Infinity }), r = await run(m, { command, chat, text: "first line" });
      assert.deepEqual([r.exit, r.status, m.clicks], [9, "muse_not_connected", []]);
      assert.match(r.reason, /no connection to its server.*once the Mac reads locked/);
      untouched(m);
    }
  });
  test(`${name}: a connected Muse whose side chats do not load is named, to be run again`, async () => {
    const m = new Muse({ open, connected: false, lists: Infinity }), r = await send(m, "first line", { chat });
    assert.deepEqual([r.exit, r.status, m.clicks], [9, "muse_not_connected", []]);
    assert.match(r.reason, /still loads its side chats; nothing typed: run again$/);
    untouched(m);
  });
}
test("a message that quotes the loading label is not the list loading", async () => {
  const m = new Muse({ bubbles: ["the list says 사이드 채팅 읽어들이는 중"] });
  assert.equal((await check(m)).exit, 0);
});
test("a page cut off from its window is worked through the full state", async () => {
  for (const value of ["", "left\nover"]) {
    const m = new Muse({ open: MAIN, connected: false, cutOff: true, value }), r = await send(m);
    assert.deepEqual([r.exit, r.selected, m.bubbles, m.presses], [0, "switched", ["first line"], 1]);
  }
});
test("send: a caller gone while the full state is read stops before the act", async () => {
  for (const [refused, clicked, sets] of [[1, false, []], [2, true, []], [3, true, ["first line"]]]) {
    const m = new Muse({ cutOff: true }), r = await send(m, "first line", {}, { callerGone: () => m.refused >= refused });
    assert.deepEqual([m.refused, m.touched !== null, m.sets, m.presses], [refused, clicked, sets, 0]);
    assert.match(r.reason, /caller ended while the page's full state was read/);
  }
});
test("send: a second 보내기 button in the full state of a cut-off page stops before the press", async () => {
  const m = new Muse({ cutOff: true, extra: [{ role: "AXButton", title: "보내기", bounds: { x: 700, y: 900, w: 60, h: 32 } }] });
  const r = await send(m);
  assert.deepEqual([m.sets, m.presses], [["first line"], 0]);
  assert.match(r.reason, /shows 2 elements/);
});
test("check: an answering chat and a draft are reported", async () => {
  assert.equal((await check(new Muse({ answering: true }))).composer_state, "running");
  assert.equal((await check(new Muse({ value: "left over" }))).composer_state, "draft");
});
test("check: a click that opens nothing ends 4", async () => {
  const r = await check(new Muse({ open: MAIN, onRow() {} }));
  assert.deepEqual([r.exit, r.status], [4, "selection_failed"]);
});

for (const [name, text] of [["one line", "first line"], ["several lines", "first line\n\n  third 한글 😀 https://example.com/a\n- item"], ["over 1000 characters", `${LONG}\nend`]]) {
  for (const chat of [SIDE, MAIN]) {
    test(`send: ${name} to ${chat}`, async () => {
      const m = new Muse({ open: MAIN }), r = await send(m, text, { chat });
      assert.deepEqual([r.exit, r.status, r.draft_seen, r.phase], [0, "sent", false, "returned"]);
      assert.deepEqual(m.sets, [text]);
      assert.equal(m.presses, 1);
      assert.equal(m.open, chat);
    });
  }
}
test("send: without Muse answering, a risen count confirms, the composer's own copy left out", async () => {
  const m = new Muse({ bubbles: ["first line"], value: "first line", onPress() { this.bubbles.push(this.value); this.value = ""; } });
  const r = await send(m);
  assert.deepEqual([r.exit, r.composer_after, r.matches_before, r.matches_after, r.landed], [0, "empty", 1, 2, "first line"]);
});
test("send: a leftover draft is replaced", async () => {
  const m = new Muse({ value: "left over https://example.com/x" }), r = await send(m);
  assert.deepEqual([r.exit, r.draft_seen], [0, true]);
  assert.deepEqual(m.bubbles, ["first line"]);
});
test("send: an answering chat refuses with nothing set", async () => {
  for (const value of ["", "left over"]) {
    const m = new Muse({ answering: true, value }), r = await send(m);
    assert.deepEqual([r.exit, r.status, r.phase], [5, "composer_busy", null]);
    untouched(m);
  }
});
test("send: --wait waits the answer out", async () => {
  const m = new Muse();
  Object.defineProperty(m, "answering", { get() { return this.now < 20000 || this.presses > 0; }, set() {} });
  const r = await send(m, "first line", { waitSeconds: 60, budgetMs: 120000 });
  assert.deepEqual([r.exit, m.presses], [0, 1]);
});
test("send: a read that fails during --wait is made again", async () => {
  const m = new Muse();
  Object.defineProperty(m, "answering", { get() { return this.now < 20000 || this.presses > 0; }, set() {} });
  Object.defineProperty(m, "stop", { get() { return this.now > 8000 && this.now < 9500 ? "ax_error" : "complete"; } });
  const r = await send(m, "first line", { waitSeconds: 60, budgetMs: 120000 });
  assert.deepEqual([r.exit, m.presses], [0, 1]);
});
test("send: reads that fail until the --wait deadline end 5", async () => {
  const m = new Muse({ answering: true });
  Object.defineProperty(m, "stop", { get() { return this.now > 3000 && this.now < 11000 ? "ax_error" : "complete"; } });
  const r = await send(m, "first line", { waitSeconds: 10, budgetMs: 70000 });
  assert.deepEqual([r.exit, r.status, r.phase], [5, "composer_busy", null]);
  untouched(m);
});
test("send: a 중지 button elsewhere is not Muse answering", async () => {
  const at = (x, y) => ({ role: "AXButton", title: "중지", bounds: { x, y, w: 32, h: 32 } });
  for (const extra of [[at(700, 300), at(120, 930)], [at(700, 900)], [at(1098, 900)]]) {
    const m = new Muse({ extra });
    assert.equal((await check(m)).composer_state, "empty");
    assert.equal((await send(m)).exit, 0);
  }
});
test("send: a 보내기 button in the chat just above the composer is not its own", async () => {
  const m = new Muse({ extra: [{ role: "AXButton", title: "보내기", bounds: { x: 700, y: 900, w: 60, h: 32 } }] });
  const r = await send(m);
  assert.deepEqual([r.exit, m.presses], [0, 1]);
});

const stopsBeforePress = async (m, status, opts) => {
  const r = await send(m, "first line", {}, opts);
  assert.deepEqual([r.exit, r.status, r.phase, m.presses], [6, status, "typing", 0]);
};
test("send: no send button stops before the press", () => stopsBeforePress(new Muse({ sendButton: false }), "draft_not_seen"));
test("send: a value that differs stops before the press", () => stopsBeforePress(new Muse({ store: v => `${v}!` }), "draft_not_seen"));
test("send: a long value cut short stops before the press", async () => {
  const m = new Muse({ store: v => v.slice(0, 900) }), r = await send(m, LONG);
  assert.deepEqual([r.exit, m.presses], [6, 0]);
});
test("send: a text cut to the length ocu reads stops before the press", async () => {
  const m = new Muse({ store: v => v.slice(0, 1000) }), r = await send(m, LONG);
  assert.deepEqual([r.exit, r.status, m.presses], [6, "draft_not_seen", 0]);
});
test("send: a cut is told in characters, not in JavaScript's length", async () => {
  const history = ["x".repeat(1100)], emoji = "😀".repeat(500);
  const short = new Muse({ bubbles: [...history], store: () => emoji }), r = await send(short, `${emoji} ABC`);
  assert.deepEqual([r.exit, r.status, short.presses], [6, "draft_not_seen", 0]);
  const whole = new Muse({ bubbles: [...history] }), text = `${LONG} ${emoji}${emoji}${emoji}`;
  assert.equal((await send(whole, text)).exit, 0);
  assert.deepEqual(whole.bubbles, [...history, text]);
});
test("send: a chat changed after the text was set stops before the press", () =>
  stopsBeforePress(new Muse({ onSet() { this.open = "Other"; } }), "draft_not_seen"));
test("send: Muse answering after the text was set stops before the press", () =>
  stopsBeforePress(new Muse({ onSet() { this.answering = true; } }), "draft_not_seen"));
test("send: a failing setValue stops before the press", () =>
  stopsBeforePress(new Muse({ onSet() { throw new Error("could not verify the requested value"); } }), "typing_failed"));
test("send: a caller gone after the text was set stops before the press", () => {
  const m = new Muse();
  return stopsBeforePress(m, "typing_failed", { callerGone: () => m.sets.length > 0 });
});

test("send: a press with no sign of arrival ends 7", async () => {
  for (const onPress of [() => {}, function () { this.value = ""; }, function () { this.open = "Other"; this.value = ""; this.answering = true; }, () => { throw new Error("press failed"); }]) {
    const m = new Muse({ onPress }), r = await send(m);
    assert.deepEqual([r.exit, r.status, r.phase, m.presses], [7, "send_unconfirmed", "returned", 1]);
  }
});
test("send: text already in the chat is no sign of arrival", async () => {
  const lost = function () { this.value = ""; };
  const history = [...Array.from({ length: 20 }, (_, i) => `older ${i}`), "first line"];
  for (const over of [
    { bubbles: history, value: "left\nover\nin\nfour" },
    { onSet() { this.bubbles.push("first line"); } },
  ]) {
    const m = new Muse({ ...over, onPress: lost }), r = await send(m);
    assert.deepEqual([r.exit, r.matches_before, m.presses], [7, 1, 1]);
  }
});
test("send: the text still or again in the composer, or a 중지 above it, is no sign of arrival", async () => {
  for (const over of [
    { onPress() { this.omitValue = true; } },
    { onPress() { this.value = ""; this.extra.push({ role: "AXButton", title: "중지", bounds: { x: 1098, y: 900, w: 32, h: 32 } }); } },
    { onPress() { this.value = ""; }, onUrl() { if (this.presses) this.value = "first line"; } },
  ]) {
    const m = new Muse(over), r = await send(m);
    assert.deepEqual([r.exit, r.status, m.presses, m.bubbles], [7, "send_unconfirmed", 1, []]);
  }
});
// What each run must end with: exit, status, the mark reported, one press. Returns
// the time from the message being drawn to the end.
const undelivered = async (m, mark, text) => {
  const r = await send(m, text);
  assert.deepEqual([r.exit, r.status, r.muse_shows, r.phase, m.presses], [7, "send_unconfirmed", mark, "returned", 1]);
  return m.now - m.sent.at;
};
test("send: a message Muse is still sending, or gives up on, ends 7 as soon as its mark shows", async () => {
  assert.ok(await undelivered(Muse.outgoing({}), SENDING) < 7000);
  assert.ok(await undelivered(Muse.outgoing({ gaveUp: 1000 }), FAILED) < 4000);
});
test("send: a first line that is part of a mark's own text does not hide the mark", async () => {
  for (const text of ["전송", "아직", "전달\n테스트"]) {
    await undelivered(Muse.outgoing({}), SENDING, text);
    await undelivered(Muse.outgoing({ gaveUp: 500 }), FAILED, text);
  }
});
test("send: the wait for a mark starts when the message is drawn, not at the press", async () => {
  await undelivered(Muse.outgoing({ after: 6000 }), SENDING);
  assert.equal((await send(Muse.outgoing({ after: 6000, taken: 300 }))).exit, 0);
});
test("send: a message taken before the sending mark ends 0, one taken after it ends 7", async () => {
  const m = Muse.outgoing({ taken: 4500 }), r = await send(m);
  assert.deepEqual([r.exit, r.status, r.muse_shows, m.presses], [0, "sent", undefined, 1]);
  await undelivered(Muse.outgoing({ taken: 7000 }), SENDING);
});
test("send: an answer that ends, or pushes the line out of view, before the wait is over still ends 0", async () => {
  const short = Muse.outgoing({ taken: 300, answer: 2000 }), r = await send(short);
  assert.deepEqual([r.exit, r.composer_after, r.matches_after], [0, "empty", 1]);
  const pushed = Muse.outgoing({ taken: 300, answer: 5000 }, { onQuery() { if (this.sent && this.now - this.sent.at > 4000) this.bubbles = []; } }), p = await send(pushed);
  assert.deepEqual([p.exit, p.matches_after, p.landed], [0, 1, "first line"]);
});
test("send: a long text, whose count is no evidence, ends 0 once an answer began and no mark stands", async () => {
  assert.equal((await send(Muse.outgoing({ taken: 300, answer: 2000 }), LONG)).exit, 0);
  await undelivered(Muse.outgoing({}), SENDING, LONG);
});
test("send: an older undelivered message above this one leaves it sent", async () => {
  for (const text of ["first line", LONG]) {
    const m = Muse.outgoing({ taken: 300 }, { bubbles: ["older"], failed: [0] });
    assert.equal((await send(m, text)).exit, 0);
  }
  await undelivered(Muse.outgoing({ gaveUp: 3000 }, { bubbles: ["older"], failed: [0] }), FAILED);
});
test("send: a text below the message that only holds its first line does not hide the mark", async () => {
  const extra = [{ role: "AXStaticText", value: "연결 확인 필요", bounds: { x: 428, y: 890, w: 300, h: 20 } }];
  for (const text of ["연결", "확인"]) {
    await undelivered(Muse.outgoing({}, { extra }), SENDING, text);
    await undelivered(Muse.outgoing({ gaveUp: 3000 }, { extra }), FAILED, text);
  }
});
test("send: a first line with several spaces in a row is found", async () => {
  const m = Muse.outgoing({ taken: 300 }, { bubbles: ["older"], failed: [0] }), r = await send(m, "two  spaces\nend");
  assert.deepEqual([r.exit, r.matches_after], [0, 1]);
});
test("send: a short message right of the composer's box is placed", async () => {
  const m = Muse.outgoing({ taken: 300 }, { bubbles: ["ok"], failed: [0], bubbleBox: { x: 1080, w: 40 } });
  assert.equal((await send(m, "ok")).exit, 0);
});
test("send: a sidebar text with the first line does not place the message", () =>
  undelivered(Muse.outgoing({ gaveUp: 3000 }, { extra: [{ role: "AXStaticText", value: "first line", bounds: { x: 100, y: 900, w: 200, h: 20 } }] }), FAILED));
test("send: a mark in view ends 7 where the message's line cannot be found, and may be called an older one's", async () => {
  const r = await send(Muse.outgoing({ taken: 300 }, { bubbles: ["older"], failed: [0], drawn: () => "drawn otherwise" }));
  assert.deepEqual([r.exit, r.status, r.muse_shows], [7, "send_unconfirmed", FAILED]);
  assert.match(r.reason, /possibly for an older one/);
  assert.ok(await undelivered(Muse.outgoing({ gaveUp: 1000 }, { drawn: () => "drawn otherwise" }), FAILED) < 4000);
});
test("send: the wait for a mark is measured at the read of the marks, however slow the reads before it", async () => {
  const m = Muse.outgoing({ taken: 300 }, { onQuery() { if (this.sent) this.now += 1700; }, onUrl() { if (this.sent) this.now += 400; } });
  assert.equal((await send(m)).exit, 0);
});
test("send: marks that cannot be read end 7", async () => {
  for (const onQuery of [
    function (text) { if (text === SENDING || text === FAILED) throw new Error("AX read failed"); },
    function (text) { this.stop = text === FAILED ? "node_limit" : "complete"; },
  ]) await undelivered(Muse.outgoing({ taken: 300 }, { onQuery }), undefined);
});
test("send: too little budget left sets nothing", async () => {
  const m = new Muse(), r = await send(m, "first line", { budgetMs: 25000 });
  assert.deepEqual([r.exit, r.status], [9, "budget_exhausted"]);
  untouched(m);
});

const area = (title, y = 500) => ({ role: "AXTextArea", title, value: "private words", bounds: { x: 428, y, w: 600, h: 24 } });
test("no composer, or no single one, ends 9 without showing values", async () => {
  for (const areas of [[], [area("Edit"), area("Note")], [area(`Message in ${SIDE}`), area("메시지 보내기")]]) {
    const m = new Muse({ areas }), r = await send(m);
    assert.deepEqual([r.exit, r.status], [9, "composer_not_found"]);
    assert.ok(!JSON.stringify(r).includes("private words"));
    untouched(m);
  }
});
test("another text area beside the composer does not hide it", async () => {
  const m = new Muse();
  m.extra.push(area("Edit"));
  assert.equal((await send(m)).exit, 0);
});
test("a lone text area without the main thread's title is not its composer", async () => {
  for (const title of ["Edit", undefined]) {
    const m = new Muse({ open: MAIN, areas: [{ ...area(title, 934), composer: true }] }), r = await send(m, "first line", { chat: MAIN });
    assert.deepEqual([r.exit, r.status], [4, "selection_failed"]);
    untouched(m);
  }
});
test("a stop button or a composer without a position ends 9", async () => {
  for (const over of [
    { extra: [{ role: "AXButton", title: "중지" }] },
    { areas: [{ role: "AXTextArea", title: `Message in ${SIDE}`, composer: true }] },
  ]) {
    const m = new Muse(over), r = await send(m);
    assert.deepEqual([r.exit, r.status], [9, "composer_not_found"]);
    untouched(m);
  }
});
test("a query that stops early ends 9", async () => {
  const r = await check(new Muse({ stop: "node_limit" }));
  assert.deepEqual([r.exit, r.status], [9, "query_truncated"]);
});
test("a missing or repeated row ends 10", async () => {
  for (const [rows, status] of [[[MAIN, `${SIDE} 2`], "chat_not_found"], [[MAIN, SIDE, SIDE], "chat_not_unique"]]) {
    const m = new Muse({ open: MAIN, rows }), r = await send(m);
    assert.deepEqual([r.exit, r.status], [10, status]);
    assert.deepEqual(m.clicks, []);
    untouched(m);
  }
});
test("a second row without a position still ends 10", async () => {
  const m = new Muse({ open: MAIN, extra: [{ role: "AXButton", title: SIDE }] }), r = await send(m);
  assert.deepEqual([r.exit, r.status], [10, "chat_not_unique"]);
  assert.deepEqual(m.clicks, []);
  untouched(m);
});
test("the composer's own button is no chat row", async () => {
  for (const chat of ["보내기", "파일 첨부"]) for (const command of ["check", "send"]) {
    const m = new Muse({ value: "left over" }), r = await run(m, { command, text: "first line", chat });
    assert.deepEqual([r.exit, r.status], [10, "chat_not_found"]);
    assert.deepEqual(m.clicks, []);
    untouched(m);
  }
});
