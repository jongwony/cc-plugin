// Where the timeline (skills/morning-brief/assets/timeline.js) puts its marks, for days of different shapes.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../skills/morning-brief/assets/timeline.js", import.meta.url), "utf8");
const page = vm.createContext({});
vm.runInContext(source, page);
const measure = text => [...text].length * 12;
const layout = (data, width = 1400, now = null) => page.timelineLayout(data, width, measure, now);

let n = 0;
const mark = (at, kind = "result", more = {}) => ({ id: `m${n++}`, at, kind, level: "high", mark: "plants", text: "watered", ...more });
const day = (marks, more = {}) => ({ from: "2030-03-03T06:02+09:00", asOf: "2030-03-04T06:17+09:00", marks, ...more });
const line = (at, kind) => at.lines.find(l => l.kind === kind).x;
const find = (at, m) => at.placed.find(p => p.id === m.id);

test("a named mark ends at its time where that has passed and begins there where it is to come", () => {
  const past = mark("2030-03-03T18:00+09:00"), next = mark("2030-03-04T09:00+09:00", "occasion");
  const at = layout(day([past, next])), now = line(at, "asof");
  const six = at.lines.filter(l => l.kind === "hour").map(l => Math.round(l.x));
  assert.ok(six.includes(Math.round(find(at, past).left + find(at, past).width)));
  assert.ok(six.includes(Math.round(find(at, next).left)));
  assert.ok(find(at, past).left < now && find(at, next).left > now);
  assert.equal(find(at, past).open, false);
  assert.equal(find(at, next).open, true);
});

test("no two marks lie over each other, and none leaves the plot, at any width", () => {
  const levels = ["high", "normal", "low"], marks = [];
  for (let i = 0; i < 60; i++) marks.push(mark(new Date(Date.UTC(2030, 2, 3, 6, 10 + i * 23)).toISOString().slice(0, 16) + "+09:00", ["result", "stop", "report"][i % 3], { level: levels[i % 3] }));
  for (let i = 0; i < 20; i++) marks.push(mark(`2030-03-${String(5 + i).padStart(2, "0")}${i % 2 ? "T10:00+09:00" : ""}`, "occasion", { level: levels[i % 3] }));
  for (const width of [320, 390, 720, 899, 900, 1400]) {
    const at = layout(day(marks), width);
    assert.equal(at.placed.length, marks.length);
    for (const p of at.placed) {
      assert.ok(p.left >= -0.01 && p.left + p.width <= at.plot + 0.01, `${width}: ${p.left} + ${p.width} in ${at.plot}`);
      assert.ok(p.top >= 0 && p.top + p.height <= at.height);
      for (const q of at.placed) if (p !== q) assert.ok(p.left + p.width <= q.left || q.left + q.width <= p.left || p.top + p.height <= q.top || q.top + q.height <= p.top, `${width}: ${p.id} over ${q.id}`);
    }
  }
});

test("an occasion of today that has passed by a later run stays hollow, left of the as-of line", () => {
  const met = mark("2030-03-04T09:30+09:00", "occasion"), at = layout(day([met], { asOf: "2030-03-04T12:10+09:00" }));
  assert.equal(find(at, met).open, true);
  assert.ok(find(at, met).left + find(at, met).width <= line(at, "asof"));
});

test("an occasion with a date alone is drawn ahead and not on today's hours", () => {
  const today = mark("2030-03-04", "occasion"), later = mark("2030-03-09", "occasion"), at = layout(day([today, later]));
  assert.equal(find(at, today), undefined);
  assert.ok(find(at, later).left > line(at, "asof"));
});

test("a long range keeps room for today, and says that the scales differ", () => {
  const at = layout(day([mark("2030-02-25T10:00+09:00")], { from: "2030-02-22T06:00+09:00" }));
  assert.equal(at.uneven, true);
  assert.ok(line(at, "asof") < at.plot * .6);
  assert.equal(layout(day([])).uneven, false);
});

test("without a day ahead there is no column for one, and the picture keeps one row on a narrow page", () => {
  const at = layout(day([mark("2030-03-04T09:00+09:00", "occasion")]), 390);
  assert.equal(at.bands.length, 3);
  assert.equal(at.words.some(w => ["tomorrow", "column", "rest"].includes(w.kind)), false);
  assert.equal(layout(day([mark("2030-03-05", "occasion")]), 390).bands.length, 6);
});

test("days past the room for columns share the last one", () => {
  const marks = Array.from({ length: 25 }, (_, i) => mark(`2030-04-${String(i + 1).padStart(2, "0")}`, "occasion"));
  const at = layout(day(marks), 900), columns = at.words.filter(w => ["column", "rest"].includes(w.kind));
  assert.ok(columns.length < marks.length);
  assert.equal(columns.at(-1).kind, "rest");
  assert.equal(at.placed.length, marks.length);
});

test("the line for now shows only on the brief's day, after the as-of time", () => {
  const wall = (d, h) => Date.UTC(2030, 2, d, h), has = now => layout(day([]), 1400, now).lines.some(l => l.kind === "now");
  assert.equal(has(wall(4, 10)), true);
  assert.equal(has(wall(4, 6)), false);
  assert.equal(has(wall(5, 1)), false);
});

test("a stop, a session report and an event keep their sign on a mark without a name", () => {
  const marks = ["result", "stop", "report", "event"].map((kind, i) => mark(`2030-03-03T1${i * 2}:00+09:00`, kind, { level: "low" }));
  const at = layout(day(marks));
  assert.deepEqual(marks.map(m => find(at, m).text), ["", "■", "▷", "●"]);
});
