// The item buttons (skills/morning-brief/assets/item-buttons.js) against a small stand-in for the page's DOM
// and for the host's mcp and db. Nothing here reaches a connector.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../skills/morning-brief/assets/item-buttons.js", import.meta.url), "utf8");
const A = "4c174d7d-715f-4d04-bb8b-45fbc73c5590", B = "7d0b6d0e-1a5a-45fc-93e6-a135974cc72e";
/* Enough turns of the event loop for everything the stand-ins have queued; no clock decides it. */
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate); };

class Node {
  constructor(tag) { Object.assign(this, { tag, children: [], dataset: {}, attributes: {}, own: "" }); }
  get firstChild() { return this.children[0]; }
  get textContent() { return this.own + this.children.map(c => c.textContent).join("|"); }
  set textContent(t) { this.own = t; this.children = []; }
  append(...kids) { this.children.push(...kids); }
  replaceChildren(...kids) { this.children = kids; }
  setAttribute(k, v) { this.attributes[k] = v; }
  addEventListener(_, f) { this.click = f; }
  focus() { Node.active = this; }
}

// One load of the page: `store` outlives it, as the artifact's database does.
const load = async ({ items = { "water-plants": { start: true, end: true } }, store = { presses: {}, sessions: {} }, call, write, phone = false, view = true, without, cached = false, links = {}, rex = { rex: true } } = {}) => {
  const slots = Object.keys(items).map(id => Object.assign(new Node("div"), { dataset: { buttons: id } }));
  const note = new Node("p"), sent = [], listeners = {}, errors = {}, writes = [];
  let subscriptions = 0;
  const tell = (name, docs = store[name], fromCache = cached) => listeners[name]?.({ metadata: { fromCache }, docs: Object.entries(docs).map(([id, d]) => ({ id, data: () => d })) });
  const db = {
    collection: name => ({ onSnapshot: (next, error) => { subscriptions++; listeners[name] = next; errors[name] = error; setImmediate(() => tell(name)); } }),
    doc: path => ({ set: async d => { const [c, id] = path.split("/"); writes.push(d.n); await write?.(d); store[c][id] = d; tell(c); } }),
  };
  const mcp = { callTool: async (...args) => { sent.push(args); return call?.(...args); } };
  const page = vm.createContext({
    console, setTimeout: (f, ms) => { const t = setTimeout(f, ms === 10000 ? ms : 0); t.unref(); return t; }, clearTimeout,
    navigator: { userAgent: "" }, matchMedia: () => ({ matches: phone }),
    document: { get activeElement() { return Node.active; }, head: new Node("head"), createElement: t => new Node(t), querySelectorAll: q => q.includes("note") ? [note] : slots },
    claude: { use: async name => view && name !== without ? { mcp, db }[name] : null },
  });
  vm.runInContext(source, page);
  const record = { sessionLink: "http://127.0.0.1:1/open/", phoneSessionLink: "https://phone.example/session/", ...links, buttons: { date: "2026-12-24", connector: "My agent", tool: "send", ...rex, items } };
  page.itemButtons(record);
  await settle();
  const row = (i = 0) => slots[i].children[0].children, find = label => row().find(n => n.textContent === label);
  return {
    store, sent, writes, note, page, record, row, tell, errors, subscriptions: () => subscriptions, line: () => slots[0].children[1].textContent,
    labels: () => row().map(n => n.textContent), off: () => row().map(n => n.attributes["aria-disabled"] === "true"),
    press: async label => { find(label).click(); await settle(); },
    answer: async d => { store.sessions["2026-12-24_water-plants"] = d; tell("sessions"); await settle(); },
  };
};
const messages = p => p.sent.map(([, , a]) => [a.id, JSON.parse(a.text)]);

test("without the setting the page is left alone", () => {
  const page = vm.createContext({});
  vm.runInContext(source, page);
  page.itemButtons({ sessionLink: "x" });
});

test("a press sends only the brief, the item, the button and n, and then waits", async () => {
  const p = await load();
  assert.deepEqual(p.labels(), ["Start", "End"]);
  await p.press("Start");
  assert.deepEqual(p.sent[0].slice(0, 2), ["My agent", "send"]);
  assert.equal(p.sent[0][2].id, "brief-2026-12-24-water-plants-start-1");
  assert.equal(p.sent[0][2].text, '{"brief":"2026-12-24","item":"water-plants","button":"start","n":1}');
  assert.deepEqual(p.labels(), ["Opening", "End"]);
  assert.deepEqual(p.off(), [true, true]);
  await p.press("Opening"); await p.press("End");
  assert.equal(p.sent.length, 1);
});

test("a press outlives the page, and its answer turns the button into the session's", async () => {
  const first = await load();
  await first.press("Start");
  const p = await load({ store: first.store });
  assert.deepEqual(p.labels(), ["Opening", "End"]);
  await p.answer({ button: "start", n: 1, sessionId: A });
  assert.deepEqual(p.labels(), ["Open session", "End"]);
  assert.equal(p.row()[0].href, "http://127.0.0.1:1/open/" + A);
  assert.deepEqual(p.off(), [false, false]);
});

test("two presses before the receipt send one message", async () => {
  let done;
  const p = await load({ call: () => new Promise(r => { done = r; }) });
  p.row()[0].click(); p.row()[0].click(); await settle();
  assert.equal(p.sent.length, 1);
  assert.deepEqual(p.store.presses, {});
  done(); await settle();
  assert.equal(p.store.presses["2026-12-24_water-plants"].n, 1);
});

test("a message that was not taken leaves no press, says why, and goes out again under the same id", async () => {
  let code = "server_not_found";
  const p = await load({ call: async () => { if (code) throw { code }; } });
  await p.press("Start");
  assert.match(p.line(), /My agent is connected/);
  assert.deepEqual(p.store.presses, {});
  code = "tool_error"; await p.press("Start");
  assert.match(p.line(), /tool_error/);
  code = ""; await p.press("Start");
  assert.equal(new Set(p.sent.map(([, , a]) => a.id)).size, 1);
  assert.deepEqual(p.labels(), ["Opening", "End"]);
});

test("every press after an answer takes the next n, whichever button it is", async () => {
  const p = await load();
  await p.press("Start");
  await p.answer({ button: "start", n: 1, reason: "no room" });
  assert.equal(p.line(), "Not done. no room");
  await p.press("Start");
  await p.answer({ button: "start", n: 2, sessionId: A });
  await p.press("End");
  assert.deepEqual(p.labels(), ["Open session", "Ending"]);
  await p.answer({ button: "end", n: 3, reason: "work left", sessionId: A });
  assert.deepEqual(p.labels(), ["Open session", "End"]);
  assert.equal(p.line(), "Not done. work left");
  await p.press("End");
  await p.answer({ button: "end", n: 4, ended: true });
  assert.deepEqual(p.labels(), ["Start"]);
  assert.equal(p.line(), "Ended");
  await p.press("Start");
  assert.deepEqual(messages(p).map(([id]) => id.replace("brief-2026-12-24-water-plants-", "")), ["start-1", "start-2", "end-3", "end-4", "start-5"]);
});

test("an answer stands without its press, a day session's own included", async () => {
  const key = "2026-12-24_water-plants";
  for (const n of [0, 1]) {
    const p = await load({ store: { presses: {}, sessions: { [key]: { button: "start", n, sessionId: A } } } });
    assert.deepEqual(p.labels(), ["Open session", "End"]);
    await p.press("End");
    assert.equal(messages(p)[0][1].n, n + 1);
  }
});

test("a session the brief names has the open button from the start, until the item is ended", async () => {
  const items = { "water-plants": { start: true, end: true, session: B } };
  const p = await load({ items });
  assert.equal(p.row()[0].href, "http://127.0.0.1:1/open/" + B);
  await p.press("End");
  await p.answer({ button: "end", n: 1, ended: true });
  assert.deepEqual(p.labels(), ["Start"]);
  await p.press("Start");
  assert.deepEqual(p.labels(), ["Opening"].concat("End"));
});

test("a phone opens the phone's link, and a device with no link shows the session as text", async () => {
  const items = { "water-plants": { start: true, end: false, session: B } };
  assert.equal((await load({ items, phone: true })).row()[0].href, "https://phone.example/session/" + B);
  const p = await load({ items, links: { sessionLink: "" } });
  assert.deepEqual(p.labels(), []);
  assert.equal(p.line(), "In session " + B);
});

test("a session with a Rex address opens there on a desktop, with the session link beside it", async () => {
  const items = { "water-plants": { start: true, end: true, session: B, rex: "rex://session/session:1" } };
  const p = await load({ items });
  assert.deepEqual(p.labels(), ["Open session", "End", "Not open in Rex? Open it here"]);
  assert.deepEqual([p.row()[0].href, p.row()[2].href], ["rex://session/session:1", "http://127.0.0.1:1/open/" + B]);
  const phone = await load({ items, phone: true });
  assert.deepEqual(phone.labels(), ["Open session", "End"]);
  assert.equal(phone.row()[0].href, "https://phone.example/session/" + B);
  const alone = await load({ items, links: { sessionLink: "" } });
  assert.deepEqual(alone.labels(), ["Open session", "End"]);
  assert.equal(alone.line(), "In session " + B);
});

test("a Rex address is the session's it came with, and the later of the record's and an answer's", async () => {
  const at = x => "rex://session/" + x, link = id => "http://127.0.0.1:1/open/" + id;
  const refused = { button: "end", reason: "work left", sessionId: B };
  for (const [what, item, answer, href] of [
    ["no answer", { session: B, rex: at("record") }, null, at("record")],
    ["an answer after the record renews its address", { session: B, rex: at("record") }, { ...refused, n: 1, rex: at("answer") }, at("answer")],
    ["an answer after the record gives it its first", { session: B }, { ...refused, n: 1, rex: at("answer") }, at("answer")],
    ["an answer after the record without an address", { session: B, rex: at("record") }, { ...refused, n: 1 }, at("record")],
    ["a refresh took the answer in and found none", { session: B, button: "start", n: 1 }, { button: "start", n: 1, sessionId: B, rex: at("answer") }, link(B)],
    ["a refresh took the answer in and renewed it", { session: B, rex: at("record"), button: "start", n: 1 }, { button: "start", n: 1, sessionId: B, rex: at("answer") }, at("record")],
    ["an answer after that refresh", { session: B, rex: at("record"), button: "start", n: 1 }, { ...refused, n: 2, rex: at("answer") }, at("answer")],
    ["a refresh took the day session's answer in", { session: B, rex: at("record"), button: "start", n: 0 }, { button: "start", n: 0, sessionId: B, rex: at("answer") }, at("record")],
    ["the day session's answer", {}, { button: "start", n: 0, sessionId: A, rex: at("answer") }, at("answer")],
    ["a refresh took the answer in and found another session", { session: B, rex: at("record"), button: "start", n: 1 }, { button: "start", n: 1, sessionId: A, rex: at("answer") }, at("record")],
    ["the record is ahead of the answer", { session: B, rex: at("record"), button: "start", n: 2 }, { button: "start", n: 1, sessionId: A, rex: at("answer") }, at("record")],
    ["another session's answer after the record", { session: B, rex: at("record"), button: "start", n: 1 }, { button: "start", n: 2, sessionId: A, rex: at("answer") }, at("answer")],
    ["another session's answer after the record has none", { session: B, rex: at("record"), button: "start", n: 1 }, { button: "start", n: 2, sessionId: A }, link(A)],
  ]) {
    const p = await load({ items: { "water-plants": { start: true, end: true, ...item } } });
    if (answer) await p.answer(answer);
    assert.equal(p.row()[0].href, href, what);
  }
});

test("once a refresh has taken an answer in, the record says which session has the item", async () => {
  const started = { button: "start", n: 1, sessionId: A }, refused = { button: "start", n: 1, reason: "no room" };
  const kept = { button: "end", n: 1, reason: "work left", sessionId: A }, ended = { button: "end", n: 1, ended: true };
  for (const [what, item, answer, labels, line, opens] of [
    ["its session has finished", { button: "start", n: 1 }, started, ["Start", "End"], ""],
    ["a refused start, and a session found since", { session: B, button: "start", n: 1 }, refused, ["Open session", "End"], "", B],
    ["a refused start, and still no session", { button: "start", n: 1 }, refused, ["Start", "End"], "Not done. no room"],
    ["a refused end, its session still there", { session: A, button: "end", n: 1 }, kept, ["Open session", "End"], "Not done. work left", A],
    ["a refused end, its session finished since", { button: "end", n: 1 }, kept, ["Start", "End"], ""],
    ["an end, and the item offered again", { button: "end", n: 1 }, ended, ["Start", "End"], ""],
    ["a day session's session has finished", { button: "start", n: 0 }, { ...started, n: 0 }, ["Start", "End"], ""],
    ["a later answer names a session", { button: "start", n: 1 }, { ...started, n: 2 }, ["Open session", "End"], "", A],
    ["a later answer is a refusal", { session: B, button: "start", n: 1 }, { ...refused, n: 2 }, ["Start", "End"], "Not done. no room"],
    ["a later answer is an end", { session: B, button: "start", n: 1 }, { ...ended, n: 2 }, ["Start"], "Ended"],
    ["a refused end, then the start that shares its n", { button: "end", n: 1 }, started, ["Open session", "End"], "", A],
    ["a start, then the end that shares its n", { session: A, button: "start", n: 1 }, ended, ["Start"], "Ended"],
    ["a record that does not say which button", { session: B, n: 1 }, started, ["Open session", "End"], "", A],
    ["a record ahead of the answer", { session: B, button: "start", n: 2 }, started, ["Open session", "End"], "", B],
  ]) {
    const p = await load({ items: { "water-plants": { start: true, end: true, ...item } } });
    await p.answer(answer);
    assert.deepEqual(p.labels(), labels, what);
    assert.equal(p.line(), line, what);
    if (opens) assert.equal(p.row()[0].href, "http://127.0.0.1:1/open/" + opens, what);
    await p.press(labels.includes("End") ? "End" : "Start");
    assert.equal(messages(p)[0][1].n, Math.max(answer.n, item.n ?? 0) + 1, what);
  }
});

test("a press counts on from the record where the store is empty, and its answer speaks", async () => {
  const p = await load({ items: { "water-plants": { start: true, end: true, session: A, button: "start", n: 1 } } });
  await p.press("End");
  assert.equal(messages(p)[0][1].n, 2);
  await p.answer({ button: "end", n: 2, ended: true });
  assert.equal(p.line(), "Ended");
  const q = await load({ items: { "water-plants": { start: true, end: true, button: "start", n: "start-1" } } });
  await q.press("Start");
  assert.equal(messages(q)[0][1].n, 1, "an n that is no count is none");
});

test("without the record's `rex` no address is used, the item's or an answer's", async () => {
  for (const rex of [{ rex: false }, {}]) {
    const p = await load({ rex, items: { "water-plants": { start: true, end: true, session: B, rex: "rex://session/record" } } });
    assert.deepEqual(p.labels(), ["Open session", "End"]);
    assert.equal(p.row()[0].href, "http://127.0.0.1:1/open/" + B);
    await p.answer({ button: "start", n: 1, sessionId: A, rex: "rex://session/answer" });
    assert.deepEqual(p.labels(), ["Open session", "End"]);
    assert.equal(p.row()[0].href, "http://127.0.0.1:1/open/" + A);
  }
});

test("only a rex://session/ address stands in for the session link", async () => {
  for (const rex of ["javascript:alert(1)", "https://x.example/", "rex://session/", "rex://session/a b", "rex://session/a\nb", "rex://quit", 7]) {
    const p = await load();
    await p.answer({ button: "start", n: 1, sessionId: A, rex });
    assert.equal(p.row()[0].href, "http://127.0.0.1:1/open/" + A);
  }
  for (const rex of ["rex://session/session:1?window_id=window:2", "rex://session/session%3A1"]) {
    const p = await load();
    await p.answer({ button: "start", n: 1, sessionId: A, rex });
    assert.equal(p.row()[0].href, rex);
  }
});

test("what the database holds never becomes a link unless it is a full session id", async () => {
  const p = await load({ store: { presses: {}, sessions: { "2026-12-24_water-plants": { button: "start", n: 1, sessionId: "javascript:alert(1)" } } } });
  assert.deepEqual(p.labels(), ["Start", "End"]);
  assert.match(p.line(), /Not done/);
});

test("nothing is sent before the store has answered, or in a view without it", async () => {
  const early = await load({ cached: true });
  await early.press("Start");
  const none = await load({ view: false });
  await none.press("Start");
  assert.equal(early.sent.length + none.sent.length, 0);
  assert.match(none.note.textContent, /do not work/);
});

test("another call draws again and subscribes to nothing twice", async () => {
  const p = await load();
  p.page.document.querySelectorAll("[data-buttons]")[0].replaceChildren();
  p.page.itemButtons(p.record);
  assert.deepEqual(p.labels(), ["Start", "End"]);
  assert.equal(p.subscriptions(), 2);
  await p.press("Start");
  assert.equal(p.sent.length, 1);
});

test("the word that no receipt came goes once the message has its answer", async () => {
  const p = await load({ call: async () => { throw { code: "server_unavailable" }; } });
  await p.press("Start");
  assert.match(p.line(), /server_unavailable/);
  await p.answer({ button: "start", n: 1, reason: "no room" });
  assert.equal(p.line(), "Not done. no room");
});

test("a start refused after an end does not bring the ended session back", async () => {
  const p = await load({ items: { "water-plants": { start: true, end: true, session: B } } });
  await p.press("End");
  await p.answer({ button: "end", n: 1, ended: true });
  await p.press("Start");
  await p.answer({ button: "start", n: 2, reason: "no room" });
  assert.deepEqual(p.labels(), ["Start", "End"]);
});

test("a copy the store has not confirmed changes nothing and holds the buttons until it has", async () => {
  const p = await load();
  await p.answer({ button: "start", n: 1, sessionId: A });
  p.tell("sessions", {}, true);
  assert.deepEqual(p.labels(), ["Open session", "End"]);
  assert.deepEqual(p.off(), [false, true]);
  p.tell("sessions");
  assert.deepEqual(p.off(), [false, false]);
});

test("the store takes one press of an item at a time, in their order", async () => {
  let done;
  const p = await load({ write: d => d.n === 1 ? new Promise(r => { done = r; }) : null });
  await p.press("Start");
  await p.answer({ button: "start", n: 1, sessionId: A });
  await p.press("End");
  assert.deepEqual(p.writes, [1]);
  done(); await settle();
  assert.deepEqual(p.writes, [1, 2]);
  assert.equal(p.store.presses["2026-12-24_water-plants"].button, "end");
});

test("a redraw leaves the focus on the button that had it", async () => {
  const p = await load({ call: async () => { throw { code: "tool_error" }; } });
  p.row()[1].focus();
  await p.press("End");
  assert.equal(Node.active, p.row()[1]);
  Node.active = null;
});

test("a redraw leaves the focus on the link that had it, and a start's goes to the session's button", async () => {
  const p = await load({ items: { "water-plants": { start: true, end: true, session: B, rex: "rex://session/record" } } });
  for (const i of [2, 0]) {
    p.row()[i].focus();
    await p.answer({ button: "end", n: i + 1, reason: "work left " + i, sessionId: B, rex: "rex://session/record" });
    assert.equal(Node.active, p.row()[i]);
  }
  const started = await load();
  started.row()[0].focus();
  await started.answer({ button: "start", n: 1, sessionId: A });
  assert.equal(Node.active, started.row()[0]);
  Node.active = null;
});

test("a store lost while the page runs holds the buttons and says so for good", async () => {
  const p = await load();
  p.errors.presses({ code: "revoked" });
  p.tell("sessions");
  assert.deepEqual(p.off(), [true, true]);
  assert.match(p.note.textContent, /do not work/);
});

test("one n names one press of one button, a press whose receipt never came included", async () => {
  let lost = true;
  const p = await load({ call: async () => { if (lost) throw { code: "server_unavailable" }; } });
  await p.press("Start");
  await p.press("Start");
  lost = false;
  await p.press("End");
  assert.deepEqual(messages(p).map(([, m]) => [m.button, m.n]), [["start", 1], ["start", 1], ["end", 2]]);
  await p.answer({ button: "start", n: 1, sessionId: A });
  assert.deepEqual(p.labels(), ["Open session", "Ending"]);
  assert.deepEqual(p.off(), [false, true]);
  await p.answer({ button: "end", n: 2, ended: true });
  assert.deepEqual(p.labels(), ["Start"]);
});

test("a late answer to a press whose receipt never came is that press's", async () => {
  const p = await load({ call: async () => { throw { code: "upstream_error" }; } });
  await p.press("Start");
  await p.answer({ button: "start", n: 1, sessionId: A });
  assert.deepEqual(p.labels(), ["Open session", "End"]);
  assert.equal(p.line(), "");
  await p.press("End");
  assert.equal(messages(p)[1][1].n, 2);
});

test("an answer with the press's n and the other button leaves the press waiting", async () => {
  const key = "2026-12-24_water-plants";
  const p = await load({ store: { presses: { [key]: { button: "end", n: 1 } }, sessions: { [key]: { button: "start", n: 1, sessionId: A } } } });
  assert.deepEqual(p.labels(), ["Open session", "Ending"]);
  await p.answer({ button: "start", n: 2, sessionId: B });
  assert.deepEqual(p.off(), [false, false]);
});

test("a day session's session stands over a refusal, and the next press counts on from it", async () => {
  const p = await load();
  await p.press("Start");
  await p.answer({ button: "start", n: 1, reason: "no room" });
  await p.answer({ button: "start", n: 2, sessionId: A });
  assert.deepEqual(p.labels(), ["Open session", "End"]);
  assert.equal(p.line(), "");
  await p.press("End");
  assert.deepEqual(messages(p)[1], ["brief-2026-12-24-water-plants-end-3", { brief: "2026-12-24", item: "water-plants", button: "end", n: 3 }]);
});

test("a press written again does not replace a later one", async () => {
  const key = "2026-12-24_water-plants";
  let fail = true;
  const p = await load({ write: () => { if (fail) { fail = false; throw new Error("busy"); } } });
  await p.press("Start");
  p.store.presses[key] = { button: "end", n: 2 };
  p.tell("presses");
  await new Promise(r => setTimeout(r, 50));
  assert.equal(p.store.presses[key].n, 2);
});

test("what the connector says of a refusal is shown", async () => {
  const p = await load({ call: async () => { throw { code: "tool_error", message: "The connection has ended." }; } });
  await p.press("Start");
  assert.match(p.line(), /The connection has ended\./);
});

test("a refusal that names the session keeps the way to it, whichever button was pressed", async () => {
  for (const button of ["Start", "End"]) {
    const p = await load();
    await p.press(button);
    await p.answer({ button: button.toLowerCase(), n: 1, reason: "work left", sessionId: A });
    assert.deepEqual(p.labels(), ["Open session", "End"]);
    assert.equal(p.line(), "Not done. work left");
  }
});

test("a session the day session gives the item after one that finished takes the button over", async () => {
  const p = await load();
  await p.press("Start");
  await p.answer({ button: "start", n: 1, sessionId: A });
  await p.answer({ button: "start", n: 2, sessionId: B });
  assert.equal(p.row()[0].href, "http://127.0.0.1:1/open/" + B);
  await p.press("End");
  assert.equal(messages(p)[1][1].n, 3);
});

test("a subscription the host could not set up again is taken up anew", async () => {
  const p = await load();
  p.errors.sessions({ code: "unavailable" });
  assert.deepEqual(p.off(), [true, true]);
  await new Promise(r => setTimeout(r, 50));
  await settle();
  assert.equal(p.subscriptions(), 3);
  assert.deepEqual(p.off(), [false, false]);
});

test("a view without connectors still opens the sessions the store holds", async () => {
  const p = await load({ without: "mcp", store: { presses: {}, sessions: { "2026-12-24_water-plants": { button: "start", n: 1, sessionId: A } } } });
  assert.deepEqual(p.labels(), ["Open session", "End"]);
  assert.deepEqual(p.off(), [false, true]);
  assert.match(p.note.textContent, /do not work/);
});

test("what the page says of its buttons stands when it is drawn again", async () => {
  const p = await load({ view: false });
  p.note.textContent = "";
  p.page.itemButtons(p.record);
  assert.match(p.note.textContent, /do not work/);
});
