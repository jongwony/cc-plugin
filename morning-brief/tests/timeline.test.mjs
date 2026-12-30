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

const mark = (at, kind = "result", more = {}) => ({ at, kind, level: "high", mark: "plants", text: "watered", ...more });
const day = (marks, more = {}) => ({ from: "2030-03-03T06:02+09:00", asOf: "2030-03-04T06:17+09:00", marks, ...more });
const line = (at, kind) => at.lines.find(l => l.kind === kind).x;
const find = (at, m) => at.placed.find(p => at.marks.find(k => k.i === p.i).m === m);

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
  for (const asOf of ["2030-03-04T06:17+09:00", "2030-03-04T20:00+09:00", "2030-03-04T23:10+09:00"]) for (const width of [320, 390, 720, 899, 900, 1400]) {
    const at = layout(day([...marks, mark("2030-03-04T21:00+09:00", "occasion", { mark: "eightchr" })], { asOf }), width);
    assert.equal(at.placed.length, marks.length + 1);
    for (const p of at.placed) {
      assert.ok(p.left >= -0.01 && p.left + p.width <= at.plot + 0.01, `${width}: ${p.left} + ${p.width} in ${at.plot}`);
      assert.ok(p.top >= 0 && p.top + p.height <= at.height);
      for (const q of at.placed) if (p !== q) assert.ok(p.left + p.width <= q.left || q.left + q.width <= p.left || p.top + p.height <= q.top || q.top + q.height <= p.top, `${width}: ${p.i} over ${q.i}`);
    }
  }
});

test("something that happened with only its date known stands left of the as-of line", () => {
  const known = mark("2030-03-03"), at = layout(day([known]));
  assert.ok(find(at, known).left + find(at, known).width <= line(at, "asof"));
  assert.equal(find(at, known).tick, null);
});

test("a brief made in the evening keeps the rest of today apart from the days ahead", () => {
  const tonight = mark("2030-03-04T21:00+09:00", "occasion", { mark: "eightchr" }), more = { from: "2030-03-03T09:00+09:00", asOf: "2030-03-04T20:00+09:00" };
  for (const width of [390, 1000]) {
    const at = layout(day([tonight, mark("2030-03-05", "occasion")], more), width), p = find(at, tonight);
    const edge = width < 900 ? at.plot : at.lines.filter(l => l.kind === "day").at(-1).x;
    assert.ok(p.left > line(at, "asof") && p.left + p.width <= edge, `${width}: ${p.left} + ${p.width} before ${edge}`);
  }
});

test("a named mark that has no room to stand at its time shows the time by a tick", () => {
  const late = mark("2030-03-04T22:30+09:00", "occasion", { mark: "eightchr" }), early = mark("2030-03-03T06:30+09:00"), free = mark("2030-03-04T09:00+09:00", "occasion");
  const last = mark("2030-03-09", "occasion", { mark: "eightchr" }), at = layout(day([late, early, free, ...[5, 6, 7, 8].map(d => mark(`2030-03-0${d}`, "occasion")), last]), 1000);
  const hour = t => at.lines.filter(l => l.kind === "hour").map(l => l.x).find(x => Math.abs(x - t) < 40);
  const time = p => p.left + p.tick;
  assert.equal(find(at, free).tick, null);
  assert.ok(time(find(at, late)) > hour(time(find(at, late))) && find(at, late).left < time(find(at, late)) - 40);
  assert.ok(time(find(at, early)) < 10);
  assert.ok(Math.abs(time(find(at, last)) - at.words.filter(w => ["column", "rest"].includes(w.kind)).at(-1).x) < 1);
});

test("today's heading ends where today's own hours end", () => {
  const at = layout(day([5, 6, 7, 8, 9].map(d => mark(`2030-03-0${d}`, "occasion"))), 1000), today = at.words.find(w => w.kind === "today");
  assert.ok(today.x + today.room <= at.words.find(w => w.kind === "tomorrow").x);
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

test("a long range keeps room for today", () => {
  const at = layout(day([mark("2030-02-25T10:00+09:00")], { from: "2030-02-22T06:00+09:00" }));
  assert.ok(line(at, "asof") < at.plot * .6);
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

test("a past of several days keeps its dates on a narrow picture, clear of today's heading", () => {
  for (const from of ["2030-03-01T06:02+09:00", "2030-02-22T06:02+09:00"]) for (const width of [358, 500, 750]) {
    const at = layout(day([], { from }), width), today = at.words.find(w => w.kind === "today").x;
    const dates = at.words.filter(w => ["day", "date"].includes(w.kind));
    assert.ok(dates.length > 0, `${from} at ${width}`);
    dates.forEach((w, i) => assert.ok(w.x + 34 <= (dates[i + 1]?.x ?? today)));
  }
});

test("a mark with a day and no hour is centred on its day", () => {
  const known = mark("2030-03-03"), at = layout(day([known], { from: "2030-03-01T06:02+09:00" }), 1000), p = find(at, known);
  const [from, to] = at.lines.filter(l => l.kind === "day").map(l => l.x).slice(-2);
  assert.ok(Math.abs(p.left + p.width / 2 - (from + to) / 2) < 1);
  const met = mark("2030-03-06T10:00+09:00", "occasion"), next = layout(day([5, 7, 8].map(d => mark(`2030-03-0${d}`, "occasion")).concat(met))), q = find(next, met);
  assert.ok(Math.abs(q.left + q.width / 2 - next.words.find(w => w.kind === "column").x) < 1);
});

test("two marks that share an id stay two marks", () => {
  const report = mark("2030-03-03T12:00+09:00", "report", { id: "pr" }), result = mark("2030-03-03T18:00+09:00", "result", { id: "pr" }), at = layout(day([report, result]));
  assert.notEqual(at.placed[0].i, at.placed[1].i);
  assert.ok(find(at, report).left < find(at, result).left);
});

test("tomorrow's occasions stand apart at any hour of the day", () => {
  const [flight, pickup, late] = ["04:00", "06:00", "23:30"].map(h => mark(`2030-03-05T${h}+09:00`, "occasion", { mark: "a" }));
  const at = layout(day([flight, pickup, late])), left = m => find(at, m).left;
  assert.ok(left(flight) < left(pickup) - 5 && left(pickup) < left(late));
});

test("dates keep apart in the form the labels give them", () => {
  const labels = { date: "{m}월 {d}일" }, marks = Array.from({ length: 8 }, (_, i) => mark(`2030-12-${10 + i}`, "occasion"));
  for (const width of [390, 900, 1400]) {
    const at = layout(day(marks, { labels, from: "2030-02-28T06:00+09:00" }), width), wide = measure("12월 30일");
    const heads = at.words.filter(w => ["column", "rest"].includes(w.kind)).map(w => w.x), dates = at.words.filter(w => w.kind === "date").map(w => w.x);
    for (const xs of [heads, dates]) for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= wide, `${width}: ${xs[i - 1]}, ${xs[i]}`);
  }
});

test("an occasion of today known only by a part of the day takes no hour in the picture", () => {
  const rough = (kind, more) => mark("2030-03-04T12:00+09:00", kind, { when: "afternoon", ...more });
  const visit = rough("occasion"), leave = rough("leave", { end: "2030-03-04T18:00+09:00" }), sure = { ...leave, when: undefined };
  const later = mark("2030-03-05T12:00+09:00", "occasion", { when: "afternoon" }), evening = mark("2030-03-05T20:00+09:00", "occasion", { when: "evening" }), done = mark("2030-03-03T20:00+09:00", "result", { when: "evening" });
  const at = layout(day([visit, leave, later, evening, done], { asOf: "2030-03-04T12:10+09:00" }));
  assert.equal(find(at, visit), undefined);
  assert.equal(at.shades.some(s => s.kind === "leave"), false);
  assert.equal(layout(day([sure])).shades.some(s => s.kind === "leave"), true);
  assert.ok(find(at, later).left < find(at, evening).left);
  assert.ok(find(at, done).left < line(at, "asof"));
});

test("a record without marks is still laid out", () => {
  assert.equal(layout({ from: "2030-03-03T06:02+09:00", asOf: "2030-03-04T06:17+09:00" }).placed.length, 0);
});

test("two days ahead keep a column each in a language's longer dates", () => {
  const next = mark("2030-03-05T09:00+09:00", "occasion"), after = mark("2030-03-06T09:00+09:00", "occasion");
  for (const width of [390, 900, 1400]) {
    const at = layout(day([next, after], { labels: { date: "{m}월 {d}일" } }), width);
    assert.equal(at.words.some(w => w.kind === "rest"), false);
    assert.ok(find(at, next).left < find(at, after).left);
  }
});

test("a mark whose time cannot be read is kept, with what was written", () => {
  const at = layout(day([mark("9:00", "occasion"), mark(undefined, "result"), mark("2030-03-04 9:00+09:00", "occasion")]));
  assert.deepEqual(Array.from(at.marks, k => k.odd).sort(), ["", "9:00", "?"]);
  assert.equal(at.marks.find(k => k.m.at?.startsWith("2030")).timed, true);
});

/* drawTimeline over the little of a page it needs: what it writes, and the names under today's heading. */
function drawn(data, lang) {
  const node = () => ({ style: {}, clientWidth: 1200, innerHTML: "", offsetHeight: 16, contains: () => false, setAttribute() {}, querySelector: () => node(), querySelectorAll: () => [] });
  const parts = { ".btl-pic": node(), ".btl-pick > div": node(), ".btl-all": node() };
  const host = { closest: () => lang ? { lang } : null, classList: { add() {} }, querySelector: q => parts[q] ?? null, innerHTML: "" };
  const strip = html => html.replace(/<[^>]*>/g, "");
  const web = vm.createContext({
    document: { createElement: t => t === "canvas" ? { getContext: () => ({ measureText: s => ({ width: measure(s) }) }) } : { content: { querySelectorAll: () => [], get textContent() { return strip(this.html); } }, set innerHTML(v) { this.content.html = v; } } },
    getComputedStyle: () => ({}), ResizeObserver: class { observe() {} }, setInterval() {}
  });
  vm.runInContext(source, web);
  web.drawTimeline(host, data, { inline: t => t, after: e => e.note ? "!" : "", today: () => "<p>card</p>", story: w => w.id === "row" ? "story" : "" });
  const rows = [...host.innerHTML.matchAll(/<li class="btl-(?:high|normal|low)">.*?<span class="btl-t">(.*?)<\/span><span>(.*?)<\/li>/g)].map(m => [m[1], strip(m[2])]);
  return { html: host.innerHTML, rows: new Map(rows.map(([time, text]) => [text, time])), picture: parts[".btl-pic"].innerHTML };
}

test("a row says the time its record gives, and no more", () => {
  const { rows } = drawn(day([
    mark("2030-03-03T20:00+09:00", "result", { text: "part", when: "evening" }), mark("2030-03-03", "stop", { text: "date" }),
    mark("2030-03-04T09:00+09:00", "occasion", { text: "range", end: "2030-03-04T10:00+09:00" }), mark("2030-03-04", "occasion", { text: "due" }),
    mark("2030-03-04", "occasion", { text: "whole", allDay: true }), mark("2030-03-02T09:00+09:00", "occasion", { text: "trip", end: "2030-03-05" }),
    mark("2030-03-05", "occasion", { text: "days", end: "2030-03-07", allDay: true }), mark("9:00", "occasion", { text: "odd" })
  ]));
  assert.deepEqual(Object.fromEntries(rows), { part: "3/3 evening", "Stopped · date": "3/3", range: "09:00–10:00", due: "", whole: "all day", trip: "3/2 09:00–3/5", days: "3/5–3/7 all day", odd: "9:00" });
});

test("every occasion of today without an hour can be pressed, in the order of the list", () => {
  const marks = Array.from({ length: 9 }, (_, i) => mark("2030-03-04", "occasion", { mark: `name${i}`, level: i === 5 ? "high" : "low" }));
  const names = [...drawn(day(marks)).picture.matchAll(/class="btl-n[^>]*>(\w+)</g)].map(m => m[1]);
  assert.equal(names.length, 9);
  assert.deepEqual(names, marks.map(m => m.mark));
});

test("the list keeps its three parts, today's opened by the weather card, and the past's folds closed", () => {
  const { html } = drawn(day([mark("2030-03-03T10:00+09:00", "result", { level: "low" }), mark("2030-03-05", "occasion")], { notes: { today: "note" }, works: [{ id: "row", name: "row" }] }));
  const at = s => html.indexOf(s);
  assert.ok(at("Since the last brief") < at("card") && at("card") < at("note!") && at("note!") < at("Tomorrow and after") && at("Tomorrow and after") < at("How each piece"));
  assert.equal(/<details[^>]* open/.test(html), false);
});

test("an occasion under way since before the picture begins is named under today, with its start", () => {
  const { picture, rows } = drawn(day([mark("2030-03-01T10:00+09:00", "occasion", { text: "trip", mark: "trip", end: "2030-03-04T17:00+09:00" })]));
  assert.match(picture, /class="btl-n[^>]*>trip</);
  assert.doesNotMatch(picture, /class="btl-m/);
  assert.equal(rows.get("trip"), "3/1 10:00–3/4 17:00");
});

test("half-day leave under way is named from its start, where its hours are shaded", () => {
  const leave = mark("2030-03-04T09:00+09:00", "leave", { end: "2030-03-04T13:00+09:00" }), at = layout(day([leave], { asOf: "2030-03-04T15:00+09:00" }));
  const shade = at.shades.find(s => s.kind === "leave");
  assert.ok(Math.abs(find(at, leave).left - shade.left) < 0.01);
});

test("24:00 is the end of its own day, after everything else of that day", () => {
  const due = d => mark(`2030-03-0${d}T24:00+09:00`, "occasion", { text: `filing ${d}` }), at = (d, time) => mark(`2030-03-0${d}T${time}+09:00`, "occasion", { text: `${time} ${d}` });
  const { rows } = drawn(day([due(4), due(5), at(4, "23:59"), at(5, "09:00"), at(6, "00:00"), mark("2030-03-04T14:00+09:00", "leave", { text: "off", end: "2030-03-04T24:00+09:00" })]));
  assert.deepEqual([...rows], [["Half-day leave · off", "14:00–24:00"], ["23:59 4", "23:59"], ["filing 4", "24:00"], ["09:00 5", "09:00"], ["filing 5", "24:00"], ["00:00 6", "00:00"]]);
});

test("a name of tomorrow evening keeps to tomorrow's column", () => {
  const dinner = mark("2030-03-05T20:00+09:00", "occasion", { mark: "eightchr", level: "high" }), later = ["2030-03-06", "2030-03-07", "2030-03-08"].map(d => mark(d, "occasion"));
  for (const width of [390, 1000, 1400]) {
    const at = layout(day([dinner, ...later]), width), name = find(at, dinner), next = at.lines.filter(l => l.top <= name.top && l.bottom >= name.top).map(l => l.x);
    assert.ok(name.tick !== null, `${width}: the place of its hour is marked`);
    assert.ok(next.every(x => x <= name.left + 0.01 || x >= name.left + name.width - 0.01), `${width}: ${name.left}+${name.width} over ${next}`);
  }
});

test("an occasion under way since yesterday is named under today", () => {
  const { picture, rows } = drawn(day([mark("2030-03-03T10:00+09:00", "occasion", { text: "trip", mark: "trip", end: "2030-03-05T18:00+09:00" })]));
  assert.match(picture, /class="btl-n[^>]*>trip</);
  assert.equal(rows.get("trip"), "3/3 10:00–3/5 18:00");
});

test("a name ahead that is wider than its day marks the place it belongs to", () => {
  const days = [5, 6, 7, 8, 9].map(d => mark(d === 5 ? "2030-03-05T20:00+09:00" : `2030-03-0${d}`, "occasion", { mark: "eightchr", level: "high" }));
  for (const width of [390, 1000, 1400]) {
    const at = layout(day(days), width), heads = at.words.filter(v => ["tomorrow", "column", "rest"].includes(v.kind));
    for (const m of days) {
      const p = find(at, m), starts = at.lines.filter(l => l.top <= p.top && l.bottom >= p.top).map(l => l.x).sort((a, b) => a - b);
      const over = starts.some(x => x > p.left + 0.01 && x < p.left + p.width - 0.01), column = x => starts.filter(s => s <= x).pop();
      assert.ok(!over || p.tick !== null, `${width}: ${m.at} over its neighbours without its place`);
      const own = heads.filter(v => v.value <= Date.parse(m.at.slice(0, 10))).pop();
      if (p.tick !== null) assert.equal(column(p.left + p.tick), column(own.x), `${width}: ${m.at} marked in another day`);
    }
  }
});

test("a past name with its date alone, moved off its day by the as-of line, marks that day", () => {
  const known = mark("2030-03-04", "result", { mark: "eightchr", level: "high" }), at = layout(day([known]), 390), p = find(at, known);
  const midnight = at.lines.find(l => l.kind === "day").x;
  assert.ok(p.left < midnight);
  assert.ok(p.left + p.tick > midnight && p.left + p.tick < line(at, "asof"));
});

test("a recorded end is shown whatever hour was chosen for the start, and an all-day one by its day alone", () => {
  const { rows } = drawn(day([
    mark("2030-03-05T09:00+09:00", "occasion", { text: "nine", when: "morning", end: "2030-03-05T10:00+09:00" }), mark("2030-03-05T10:00+09:00", "occasion", { text: "ten", when: "morning", end: "2030-03-05T10:00+09:00" }),
    mark("2030-03-04T00:00+09:00", "occasion", { text: "one day", allDay: true, end: "2030-03-05T00:00+09:00" }), mark("2030-03-05T00:00+09:00", "occasion", { text: "two days", allDay: true, end: "2030-03-07T00:00+09:00" })
  ]));
  assert.deepEqual(Object.fromEntries(rows), { nine: "morning–10:00", ten: "morning–10:00", "one day": "all day", "two days": "3/5–3/6 all day" });
});

test("a dot moved off its day by the as-of line marks that day", () => {
  const early = mark("2030-03-04T05:50+09:00", "result", { level: "low" }), at = layout(day([early], { from: "2030-02-22T06:00+09:00", asOf: "2030-03-04T06:00+09:00" }), 358), p = find(at, early);
  const midnight = Math.max(...at.lines.filter(l => l.kind === "day" && l.x < line(at, "asof")).map(l => l.x));
  assert.ok(p.left + p.width / 2 < midnight);
  assert.ok(p.left + p.tick > midnight);
});

test("a time is drawn by the clock it is written with, a one-digit month or day read too", () => {
  const { rows } = drawn(day([mark("2030-03-03T09:00-05:00", "stop", { text: "clock" }), mark("2030-3-6T10:00+09:00", "occasion", { text: "short" })]));
  assert.deepEqual([...rows], [["Stopped · clock", "3/3 09:00"], ["short", "10:00"]]);
});

test("what has happened stays in the past part, and a recorded end is shown, whichever clock each is written with", () => {
  const { html, rows } = drawn(day([
    mark("2030-03-05T00:30+14:00", "report", { text: "done" }), mark("2030-03-04T16:00+09:00", "occasion", { text: "flight", end: "2030-03-04T09:00-08:00" }),
    mark("2030-03-05T10:00+09:00", "occasion", { text: "over the date line", end: "2030-03-04T23:00-10:00" }), mark("2030-03-04T18:00+09:00", "occasion", { text: "no end" })
  ], { asOf: "2030-03-04T06:00-10:00" }));
  assert.deepEqual(Object.fromEntries(rows), { "Session report · done": "3/5 00:30", flight: "16:00–09:00", "over the date line": "10:00–3/4 23:00", "no end": "18:00" });
  assert.ok(html.indexOf("done") < html.indexOf("flight"));
});

test("the past part stands where it has something to hold, and the range goes with the stories where it has not", () => {
  const range = "3/3 06:02 – 3/4 06:17", works = [{ id: "row", name: "row", remain: "left" }], { html } = drawn(day([mark("2030-03-04T10:00+09:00", "occasion")], { range, works }));
  assert.doesNotMatch(html, /Since the last brief/);
  assert.ok(html.indexOf(range) > html.indexOf("How each piece"));
  const both = drawn(day([mark("2030-03-03T10:00+09:00")], { range, works })).html;
  assert.equal(both.split(range).length, 2);
});

test("a busy past gives up its middle names, and what is to come keeps them", () => {
  const past = Array.from({ length: 40 }, (_, i) => mark(`2030-03-03T${String(9 + i % 13).padStart(2, "0")}:${i % 2 ? "30" : "00"}+09:00`, "result", { mark: "eightchr", level: "normal" }));
  const loud = mark("2030-03-03T12:00+09:00", "stop", { level: "high" }), next = mark("2030-03-04T10:00+09:00", "occasion", { level: "normal" }), at = layout(day([...past, loud, next]), 850);
  assert.ok(past.every(m => !find(at, m).named));
  assert.ok(find(at, loud).named && find(at, next).named);
  assert.ok(layout(day([...past.slice(0, 12), next]), 1200).placed.every(p => p.named));
});

test("a clock or an end the module cannot read is shown as it was written, never as midnight", () => {
  const { rows } = drawn(day([mark("2030-03-04 (Mon) 15:00", "occasion", { text: "spelled" }), mark("2030-03-06  14:00+09:00", "occasion", { text: "spaced" }), mark("2030-03-04T09:00+09:00", "occasion", { text: "short end", end: "10:00" }), mark("2030-03-04T22:00+09:00", "occasion", { text: "spelled end", end: "2030-03-05 (Tue) 15:00" }), mark("2030-03-04T03:00 PM", "occasion", { text: "tail" }), mark("2030-03-03T09:00:12.5+09:00", "stop", { text: "seconds" })]));
  assert.deepEqual(Object.fromEntries(rows), { spelled: "2030-03-04 (Mon) 15:00", spaced: "2030-03-06  14:00+09:00", "short end": "09:00–10:00", "spelled end": "22:00–2030-03-05 (Tue) 15:00", tail: "2030-03-04T03:00 PM", "Stopped · seconds": "3/3 09:00" });
  const at = layout(day([mark("2030-03-04 (Mon) 15:00", "occasion")]));
  assert.equal(at.placed.length, 0);
});

test("a full tomorrow takes no name from the past", () => {
  const past = ["09:00", "14:00", "19:00"].map(t => mark(`2030-03-03T${t}+09:00`, "result", { level: "normal" })), next = Array.from({ length: 12 }, () => mark("2030-03-05", "occasion", { level: "normal" }));
  const at = layout(day([...past, ...next]), 1200);
  assert.ok(past.every(m => find(at, m).named));
});

test("an end at midnight is 24:00 of the day it closes", () => {
  const { rows } = drawn(day([mark("2030-03-04T22:00+09:00", "occasion", { text: "late", end: "2030-03-05T00:00+09:00" }), mark("2030-03-04", "occasion", { text: "until", end: "2030-03-05T00:00+09:00" }), mark("2030-03-05T22:00+09:00", "occasion", { text: "two nights", end: "2030-03-07T00:00+09:00" })]));
  assert.deepEqual(Object.fromEntries(rows), { until: "–24:00", late: "22:00–24:00", "two nights": "22:00–3/6 24:00" });
});

test("a page language the browser does not know leaves the timeline standing", () => {
  assert.equal(drawn(day([mark("2030-03-04T10:00+09:00", "occasion", { text: "meeting" })]), "ko_KR").rows.get("meeting"), "10:00");
});

/* 951pt wide, less the page's two 16px gutters; a digit is about 6px wide there, a syllable of Hangul 11. */
const unfolded = marks => page.timelineLayout(day(marks), 919, text => [...text].reduce((sum, c) => sum + (c > "\u1100" ? 11.3 : 6.3), 0), null);
const results = (count, name) => Array.from({ length: count }, (_, i) => mark(new Date(Date.UTC(2030, 2, 3, 6, 30 + i * 1400 / count)).toISOString().slice(0, 16) + "+09:00", "result", { mark: name, level: "normal" }));
const coming = [mark("2030-03-04T10:45+09:00", "occasion", { mark: "회의", level: "normal" }), ...Array.from({ length: 9 }, (_, i) => mark(`2030-03-${String(5 + i).padStart(2, "0")}`, "occasion", { mark: "마감일정", level: "normal" }))];

test("on an unfolded iPhone Duo an ordinary day keeps the names of the middle level, of eight characters too", () => {
  for (const name of ["화분", "화분에 물", "화분에 물 주기"]) {
    const at = unfolded([...results(22, name), ...coming]);
    assert.equal(at.placed.filter(p => p.named).length, 32, name);
    assert.ok(at.height <= 669, name);
  }
});

test("on an unfolded iPhone Duo a day that would outgrow the screen gives up the past names alone", () => {
  const at = unfolded([...results(60, "화분에 물 주기"), ...coming]);
  assert.equal(at.placed.length, 70);
  assert.ok(at.placed.every(p => p.named === p.open));
  assert.ok(at.height <= 669);
});
