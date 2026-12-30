/* morning-brief timeline. drawTimeline(host, data, page) draws the brief's one timeline into host;
   references/visual.md §Timeline states what data holds and what page gives. */

/* Where everything stands, for a width in px: measure(text) is a label's width, now a wall-clock time or null.
   Times are the wall clock their own strings write, whatever zone the device is in. */
function timelineLayout(data, width, measure, now) {
  'use strict';
  const HOUR = 36e5, DAY = 24 * HOUR;
  const wall = s => {
    const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?/.exec(s || '');
    return m ? Date.UTC(m[1], m[2] - 1, m[3], m[4] || 0, m[5] || 0) : NaN;
  };
  const timed = s => /T\d\d:\d\d/.test(s || '');
  const asOf = wall(data.asOf), today = Math.floor(asOf / DAY) * DAY, end = today + DAY;
  const first = wall(data.from), from = Math.floor(Math.min(isNaN(first) ? asOf - DAY : first, asOf - HOUR) / HOUR) * HOUR;
  const LEVELS = ['high', 'normal', 'low'], GLYPH = { stop: '■', report: '▷', event: '●' };

  /* The room a date takes, in the form the labels give it. */
  const DATE = Math.ceil(measure((data.labels?.date || '{m}/{d}').replace('{m}', 12).replace('{d}', 30))) + 6;
  const marks = (data.marks || []).map((m, i) => {
    /* An occasion stands by its hour only where the record gives one: the hour chosen for a part of the day, which
       when names, orders it in the list and places it nowhere. What happened is past at any hour. */
    const t = wall(m.at), held = m.kind === 'occasion' || m.kind === 'leave', zone = t >= end ? 'ahead' : held ? 'today' : 'past', hour = timed(m.at) && !(held && (m.when || m.allDay));
    return { m, i, t, zone, timed: hour, until: wall(m.end),
      level: LEVELS.includes(m.level) ? m.level : 'normal', done: zone === 'past', behind: zone === 'past' || (hour && t < asOf) };
  }).filter(k => !isNaN(k.t)).sort((a, b) => a.t - b.t || a.timed - b.timed || a.i - b.i);
  const drawn = marks.filter(k => k.zone !== 'today' || k.timed);
  const days = [...new Set(marks.filter(k => k.zone === 'ahead').map(k => Math.floor(k.t / DAY) * DAY))];

  const GUTTER = Math.ceil(Math.max(...LEVELS.map(l => measure(data.labels?.[l] || l)))) + 8;
  const w = width - GUTTER, one = width >= 900 || !days.length;
  const out = { width, plot: w, marks, asOf, height: 0, bands: [], lines: [], words: [], shades: [], placed: [], uneven: false };

  /* The day's two sides share one scale, unless the past is so long that it would press today flat or a side
     would be left without room for a named mark. */
  const near = size => {
    const even = size * (asOf - from) / (end - from), floor = Math.min(size * .4, 150);
    const share = Math.max(floor, Math.min(asOf - from > 36 * HOUR ? size * .55 : even, size - floor));
    out.uneven = Math.abs(share - even) > .5;
    const x = t => t <= asOf ? (Math.max(t, from) - from) / (asOf - from) * share : share + (Math.min(t, end) - asOf) / (end - asOf) * (size - share);
    return { x, size, share, back: share / ((asOf - from) / HOUR), forth: (size - share) / ((end - asOf) / HOUR) };
  };
  /* The days ahead are equal columns, one for each day that holds something, tomorrow's wider and with hours; what
     finds no column joins the last. */
  const far = (left, right) => {
    const size = right - left, lead = days[0] === end ? (size > 420 ? 3 : 2.2) : 1;
    const room = Math.max(1, Math.floor(size / Math.max(34, DATE) - lead + 1)), shown = days.slice(0, room), more = days.length > room;
    const unit = size / (lead + shown.length - 1), columns = shown.map((d, i) => ({ day: d, left: left + (i ? lead + i - 1 : 0) * unit, right: left + (lead + i) * unit, rest: more && i === shown.length - 1 }));
    const column = k => columns.filter(c => c.day <= k.t).pop(), hourly = lead > 1 && !columns[0].rest, byHour = k => k.timed && hourly && column(k) === columns[0];
    const wide = columns[0].right - columns[0].left - 12, hour = t => columns[0].left + 6 + (t - columns[0].day) / DAY * wide;
    const at = k => {
      const c = column(k);
      return byHour(k) ? hour(k.t) : (c.left + c.right) / 2;
    };
    return { left, right, columns, unit, at, byHour, hour, each: hourly ? wide / 24 : 0 };
  };

  const strip = (top, n, f) => {
    let y = top;
    const mine = drawn.filter(k => k.zone === 'ahead' ? f : n);
    for (const level of LEVELS) {
      const here = mine.filter(k => k.level === level).map(k => {
        const ahead = k.zone === 'ahead', roomy = ahead ? f.unit >= 44 : (k.behind ? n.back : n.forth) >= 14;
        const byDay = ahead ? !f.byHour(k) : !k.timed, until = byDay ? k.t + DAY : k.t;
        const x = ahead ? f.at(k) : n.x(byDay ? (Math.max(from, k.t) + Math.min(asOf, until)) / 2 : k.t), [lo, hi] = ahead ? [f.left, f.right] : k.behind ? [0, n.share - 2] : [n.share + 2, n.size];
        const text = (GLYPH[k.m.kind] ? GLYPH[k.m.kind] + ' ' : '') + k.m.mark, long = Math.ceil(measure(text)) + 20;
        const named = (level === 'high' || (level === 'normal' && roomy)) && long <= hi - lo;
        const size = named ? long : 21;
        /* A named mark ends at its time where the time has passed and begins there where it is to come; one placed by
           its day is centred on it. Where its side has no room for that, tick is how far into the mark that place
           is, unless it lies before the picture begins. */
        const want = named && !byDay ? (k.behind ? x - size : x) : x - size / 2, left = Math.max(lo, Math.min(want, hi - size));
        return { k, named, text, size, left, tick: named && until >= from && Math.abs(left - want) > 2 ? Math.max(0, Math.min(x - left, size)) : null };
      }).sort((a, b) => a.left - b.left || a.k.t - b.k.t);
      const rows = [], step = here.some(p => p.named) ? 26 : 24;
      for (const p of here) {
        p.row = rows.findIndex(edge => p.left >= edge + 3);
        if (p.row < 0) p.row = rows.length;
        rows[p.row] = p.left + p.size;
      }
      const high = Math.max(1, rows.length) * step + 12;
      for (const p of here) {
        const h = p.named ? 26 : 20;
        out.placed.push({ i: p.k.i, level, named: p.named, text: p.named ? p.text : GLYPH[p.k.m.kind] || '', open: !p.k.done, left: p.left, top: y + 6 + p.row * step + (step - h) / 2, width: p.size, height: h, t: p.k.t, tick: p.tick });
      }
      out.bands.push({ level, top: y, bottom: y + high });
      y += high;
    }
    const line = (x, kind) => out.lines.push({ x, top, bottom: y, kind });
    const word = (x, at, kind, value, align, room) => out.words.push({ x, top: at, kind, value, align, room });
    const hours = (a, b, px, at, clear) => {
      const every = [1, 3, 6, 12].find(h => h * px >= 38);
      for (let t = Math.ceil((a + 1) / HOUR) * HOUR; every && t < b; t += HOUR) {
        const hour = t % DAY / HOUR, x = at(t);
        if (!hour || hour % every) continue;
        line(x, 'hour');
        if (clear(x)) word(x, y + 4, 'hour', hour, 'middle');
      }
    };
    if (f && f.each) hours(end, end + DAY, f.each, f.hour, () => true);
    if (n) {
      out.shades.push({ left: 0, width: n.share, top, bottom: y, kind: 'past' });
      for (const k of marks) if (k.m.kind === 'leave' && k.zone === 'today' && k.timed && timed(k.m.end) && k.until > k.t) out.shades.push({ left: n.x(k.t), width: n.x(k.until) - n.x(k.t), top, bottom: y, kind: 'leave' });
      const live = now > asOf + HOUR / 6 && now < end ? n.x(now) : null, tight = live !== null && live - n.share < 62;
      /* A day too narrow for its weekday gives its date alone, as many of them as keep apart. */
      const DAYED = DATE + 26, narrow = n.x(today) - n.x(today - DAY) <= DAYED;
      let free = 0;
      for (let d = Math.floor(from / DAY) * DAY; d < end; d += DAY) {
        const x = d < from ? 0 : n.x(d), next = n.x(Math.min(d + DAY, end)), at = x + (d > from ? 4 : 0);
        if (d > from) line(x, 'day');
        if (d === today) word(at, top - 19, 'today', d, 'start', n.size - at);
        else if (next - x > DAYED) word(at, top - 19, 'day', d, 'start');
        else if (at >= free && at + DATE <= (narrow ? n.x(today) : next)) { word(at, top - 19, 'date', d, 'start'); free = at + DATE; }
      }
      const clear = x => Math.abs(x - n.share) > 42 && (live === null || Math.abs(x - live) > 38);
      hours(from, asOf, n.back, n.x, clear);
      hours(asOf, end, n.forth, n.x, clear);
      line(n.share, 'asof');
      word(n.share + (tight ? 2 : 0), y + 4, 'asof', asOf, tight ? 'end' : 'middle');
      if (live !== null) { line(live, 'now'); word(live - (tight ? 4 : 0), y + 4, 'now', now, tight ? 'start' : 'middle'); }
    }
    if (f) f.columns.forEach((c, i) => {
      line(c.left, i ? 'hour' : 'day');
      const lead = !i && c.day === end;
      word(lead ? c.left + 4 : (c.left + c.right) / 2, top - 34, c.rest ? 'rest' : lead ? 'tomorrow' : 'column', c.day, lead ? 'start' : 'middle');
    });
    return y;
  };

  const HEAD = 38, FOOT = 26;
  if (one) {
    const reach = days.length ? Math.min(w * .4, (days.length + 2) * Math.max(64, DATE) + 26) : 0, edge = w - reach;
    out.height = strip(HEAD, near(edge), days.length ? far(edge + 26, w) : null) + FOOT;
  } else {
    const y = strip(HEAD, near(w), null) + FOOT;
    out.height = strip(y + HEAD, null, far(0, w)) + FOOT;
  }
  return out;
}

function drawTimeline(host, data, page) {
  'use strict';
  const L = Object.assign({
    high: 'High', normal: 'Mid', low: 'Low', now: 'now', today: 'Today', tomorrow: 'Tomorrow', later: 'later', hour: '{h}h', allDay: 'all day',
    result: 'Result', stop: 'Stopped', report: 'Session report', event: 'Event', occasion: 'Occasion', leave: 'Half-day leave', date: '{m}/{d}',
    past: 'Since the last brief', ahead: 'Tomorrow and after', changed: '{n} you meet in use', inside: '{n} on the inside only',
    works: 'How each piece of work went', remains: 'Left: {text}', story: 'How it went', all: 'Show all',
    how: 'Left of the as-of line is time that has passed, right of it time to come. A filled mark is something that happened, a hollow one an occasion. Higher means more worth knowing, as the brief judges it. A named mark is as long as its name, not as what it names lasts: it ends at the time it happened or began where that has passed, and begins there where it is to come; where only its day has a place, it is centred on the day.',
    uneven: 'The two sides of the as-of line are drawn to different scales.',
    tick: 'Where a named mark has no room at its own place, a tick under it shows that place.',
    hint: 'Press a mark to read it here; the marks of the same work light up with it.', same: '{work} · {n} marks of the same work are lit'
  }, data.labels);
  const DAY = 864e5, day = t => Math.floor(t / DAY) * DAY, GLYPH = { result: '◆', stop: '■', report: '▷', event: '●' };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const fill = (text, values) => text.replace(/\{(\w+)\}/g, (all, key) => key in values ? values[key] : all);
  const lang = host.closest?.('[lang]')?.lang || undefined;
  const names = new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' });
  const two = n => String(n).padStart(2, '0');
  const md = t => { const d = new Date(t); return fill(L.date, { m: d.getUTCMonth() + 1, d: d.getUTCDate() }); };
  const week = t => names.format(new Date(t));
  const clock = t => { const d = new Date(t); return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; };
  const pen = document.createElement('canvas').getContext('2d');
  const measure = text => { pen.font = '700 13px ' + (getComputedStyle(host).fontFamily || 'sans-serif'); return pen.measureText(text).width; };
  const zone = /([+-])(\d\d):?(\d\d)$/.exec(data.asOf) || [0, '+', 0, 0];
  const now = () => Date.now() + (zone[1] === '-' ? -1 : 1) * (zone[2] * 36e5 + zone[3] * 6e4);

  const { marks, asOf } = timelineLayout(data, 1000, measure, null), today = day(asOf);
  const byIndex = new Map(marks.map(k => [String(k.i), k])), works = data.works || [];
  const work = new Map(works.map(x => [x.id, x]));
  const kind = k => L[k.m.kind] || (k.done ? L.result : L.occasion), exact = k => /T/.test(k.m.end);
  const glyph = k => k.done ? GLYPH[k.m.kind] || GLYPH.result : '○';
  /* The words of a mark's time: its date where the list it stands in does not give it, its clock or what the
     record says in place of one, and its end, dated where that is another day. */
  const last = k => exact(k) ? day(k.until - 1) : k.until, range = k => !k.m.when && !k.timed && last(k) > day(k.t);
  const when = k => {
    const date = k.zone === 'past' || range(k) || (k.zone === 'today' && day(k.t) !== today) ? md(k.t) : '';
    const till = !(k.until > (k.timed ? k.t : day(k.t))) ? '' : '–' + [last(k) > day(k.t) ? md(k.until) : '', exact(k) ? clock(k.until) : ''].filter(Boolean).join(' ');
    return [[date, k.m.when || (k.timed ? clock(k.t) : '')].filter(Boolean).join(' ') + till, k.m.allDay ? L.allDay : ''].filter(Boolean).join(' ');
  };
  const whole = k => k.zone === 'ahead' && !range(k) ? `${md(k.t)}(${week(k.t)}) ${when(k)}`.trim() : when(k) || L.today;
  /* The text alone of what page returns, for a place that holds no link. */
  const plain = html => {
    const box = document.createElement('template');
    box.innerHTML = html;
    box.content.querySelectorAll('a[data-rc],[hidden]').forEach(e => e.remove());
    return box.content.textContent.trim();
  };
  const row = k => `<li class="btl-${k.level}"><span class="btl-g" title="${esc(kind(k))}">${glyph(k)}</span><span class="btl-t">${esc(when(k))}</span><span>${[L.result, L.occasion].includes(kind(k)) ? '' : `<span class="btl-dim">${esc(kind(k))} · </span>`}<span class="btl-text">${page.inline(k.m.text)}</span>${work.has(k.m.work) ? ` <span class="btl-dim btl-tag">${esc(work.get(k.m.work).name)}</span>` : ''}${page.after(k.m)}</span></li>`;
  const rows = list => `<ul class="btl-rows">${list.map(row).join('')}</ul>`;
  const note = key => data.notes?.[key] ? `<p class="btl-dim">${page.inline(data.notes[key])}</p>` : '';

  const past = marks.filter(k => k.zone === 'past'), level = l => past.filter(k => k.level === l);
  const fold = (l, label) => level(l).length ? `<details><summary>${esc(fill(label, { n: level(l).length }))}</summary>${rows(level(l))}</details>` : '';
  const kinds = Object.keys(GLYPH).filter(x => past.some(k => glyph(k) === GLYPH[x]));
  const key = kinds.length ? `<p class="btl-dim btl-key">${kinds.map(x => `${GLYPH[x]} ${esc(L[x])}`).join(' · ')}</p>` : '';
  const ahead = marks.filter(k => k.zone === 'ahead'), days = [...new Set(ahead.map(k => day(k.t)))];
  const todays = marks.filter(k => k.zone === 'today');
  const told = works.some(x => page.story(x)), since = past.length || data.notes?.past || told, coming = ahead.length || data.notes?.ahead;
  host.classList.add('btl');
  host.innerHTML = `<style>
.btl{--btl-hot:#a8420a;--btl-paper:var(--bg,Canvas);--btl-dim:color-mix(in srgb,currentColor 82%,transparent);--btl-hair:color-mix(in srgb,currentColor 20%,transparent);--btl-mid:color-mix(in srgb,CanvasText 55%,var(--btl-paper));--btl-soft:color-mix(in srgb,currentColor 7%,var(--btl-paper))}
@supports (color:light-dark(#000,#fff)){.btl{--btl-hot:light-dark(#a8420a,#ffa468)}}
.btl *,.btl ::before,.btl ::after{box-sizing:border-box}.btl *{min-width:0}.btl p{margin:0}
.btl-dim{color:var(--btl-dim);font-size:14px}.btl p.btl-how,.btl p.btl-key{margin-bottom:8px}
.btl-pic{position:relative;font-size:12.5px;line-height:1.3;font-variant-numeric:tabular-nums}
.btl-pic i,.btl-pic .btl-w{position:absolute}
.btl-past{background:var(--btl-soft)}.btl-leave{background:repeating-linear-gradient(135deg,var(--btl-hair) 0 1px,transparent 1px 7px)}
.btl-l{width:1px;background:var(--btl-hair)}.btl-l-day{background:var(--btl-mid)}.btl-l-asof{width:2px;margin-left:-1px;background:CanvasText}.btl-l-now{width:0;margin-left:-1px;border-left:2px dashed var(--btl-hot);background:none}
.btl-b{left:0;height:1px;background:var(--btl-hair)}
.btl-w{white-space:nowrap;color:var(--btl-dim)}.btl-middle{transform:translateX(-50%);text-align:center}.btl-end{transform:translateX(-100%)}
.btl-w b{color:CanvasText;font-size:13.5px}.btl-w-asof{color:CanvasText;font-weight:700}.btl-w-now{color:var(--btl-hot);font-weight:700}
.btl-m{position:absolute;display:flex;align-items:center;justify-content:center;margin:0;padding:0;border:0;background:none;color:var(--btl-paper);font:inherit;font-size:13px;font-weight:700;line-height:1;white-space:nowrap;cursor:pointer;--c:CanvasText}
.btl-m::before{content:"";position:absolute;inset:2px 0;border:2px solid var(--c);border-radius:11px;background:var(--c);box-shadow:0 0 0 1.5px var(--btl-paper)}.btl-m::after{content:"";position:absolute;inset:-3px -2px}.btl-m span{position:relative}
.btl .btl-n{position:relative;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer}.btl .btl-n::after{content:"";position:absolute;inset:-6px -3px}.btl .btl-n.btl-high{color:var(--btl-hot);font-weight:700}.btl-n[aria-pressed=true]{text-decoration:underline 2px;text-underline-offset:3px}
.btl-m{isolation:isolate}.btl-m i{z-index:-1;top:50%;bottom:-4px;width:4px;margin-left:-2px;background:var(--c)}
.btl-m.btl-high{--c:var(--btl-hot)}.btl-m.btl-low{--c:var(--btl-mid)}.btl-m.btl-open{color:var(--c)}.btl-m.btl-open::before{background:var(--btl-paper)}
.btl-m.btl-dot::before{inset:auto;width:14px;height:14px;border-radius:50%}.btl-m.btl-dot.btl-low::before{width:10px;height:10px}.btl-m.btl-dot.btl-kind::before{width:18px;height:18px}.btl-m.btl-dot span{font-size:12px}
.btl-m.btl-off,.btl-n.btl-off{opacity:.18}.btl-m[aria-pressed=true]::before{outline:2px solid CanvasText;outline-offset:2px}.btl-m:focus-visible,.btl-n:focus-visible{outline:2px solid var(--btl-hot);outline-offset:3px;border-radius:13px}
.btl-pick{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 16px;align-items:center;min-height:64px;margin:10px 0 18px;padding:8px 14px;background:var(--btl-soft);font-size:15px}
.btl button.btl-all{min-height:44px;padding:0 18px;border:1px solid CanvasText;border-radius:22px;background:none;color:CanvasText;font:inherit;font-weight:600;cursor:pointer}.btl button.btl-all[aria-pressed=true]{background:CanvasText;color:Canvas}
.btl button.btl-go{padding:4px 0;border:0;background:none;color:CanvasText;font:inherit;font-size:14px;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.btl-all:focus-visible,.btl-go:focus-visible{outline:2px solid var(--btl-hot);outline-offset:2px}
.btl-cols{display:grid;gap:28px}@media(min-width:1000px){.btl-cols{grid-template-columns:repeat(var(--n),minmax(0,1fr));gap:36px}}
.btl h3{display:block;margin:0 0 8px;padding-bottom:6px;border-bottom:1px solid CanvasText;color:CanvasText;font-size:17px;line-height:1.45;font-weight:700}.btl h3 .btl-dim{font-weight:400}
.btl-rows{list-style:none;margin:0;padding:0;display:grid;gap:7px}.btl-rows li{display:grid;grid-template-columns:18px fit-content(44%) minmax(0,1fr);gap:0 6px;margin:0}
.btl-rows .btl-day{display:block;margin-top:6px;color:CanvasText;font-size:15px;font-weight:700}.btl-rows .btl-day:first-child{margin-top:0}
.btl-rows .btl-t{min-width:98px;padding-top:1px;color:CanvasText;font-size:14px;font-variant-numeric:tabular-nums;word-break:keep-all}.btl-g{color:CanvasText}.btl-rows .btl-high .btl-g{color:var(--btl-hot)}.btl-rows .btl-high .btl-text{color:CanvasText;font-weight:700}.btl-rows .btl-low .btl-text{color:var(--btl-dim)}.btl-tag{font-size:13px}
.btl summary{width:fit-content;max-width:100%;padding:9px 0;color:CanvasText;cursor:pointer}.btl-cols details{margin-top:8px}
.btl-works{margin-top:28px}.btl-works details{border-bottom:1px solid var(--btl-hair);scroll-margin-top:12px}.btl-works details[open]{padding-bottom:16px}.btl-in{display:grid;gap:8px;padding-left:18px}
@media(max-width:600px){.btl-pick{grid-template-columns:minmax(0,1fr)}.btl-all{justify-self:start}}
</style><p class="btl-dim btl-how"></p><div class="btl-pic"></div><div class="btl-pick" aria-live="polite"><div></div><button type="button" class="btl-all">${esc(L.all)}</button></div>
<div class="btl-cols" style="--n:${1 + (since ? 1 : 0) + (coming ? 1 : 0)}">${since ? `<div><h3>${esc(L.past)} <span class="btl-dim">${esc(data.range)}</span></h3>${key}${note('past')}${level('high').length ? rows(level('high')) : ''}${fold('normal', L.changed)}${fold('low', L.inside)}</div>` : ''}
<div><h3>${esc(L.today)} ${md(today)}(${esc(week(today))})</h3>${page.today?.() || ''}${note('today')}${rows(todays)}</div>
${coming ? `<div><h3>${esc(L.ahead)}</h3>${note('ahead')}<ul class="btl-rows">${days.map(d => `<li class="btl-day">${md(d)}(${esc(week(d))})${d - today === DAY ? ` ${esc(L.tomorrow)}` : ''}</li>` + ahead.filter(k => day(k.t) === d).map(row).join('')).join('')}</ul></div>` : ''}</div>
${told ? `<div class="btl-works"><h3>${esc(L.works)}</h3>${works.map((x, i) => { const story = page.story(x); return story ? `<details data-work="${i}"><summary><b>${esc(x.name)}</b>${x.remain ? ` <span class="btl-dim">${fill(esc(L.remains), { text: page.inline(x.remain) })}</span>` : ''}${page.after(x)}</summary><div class="btl-in">${story}</div></details>` : ''; }).join('')}</div>` : ''}`;

  const pic = host.querySelector('.btl-pic'), said = host.querySelector('.btl-pick > div'), all = host.querySelector('.btl-all');
  let pick = null, width = 0;
  const together = k => String(k.m.work ?? '') ? marks.filter(o => o.m.work === k.m.work) : [k];

  /* The marks the picture holds, in the order of their times. */
  const stops = () => marks.map(k => pic.querySelector(`[data-m="${k.i}"]`)).filter(Boolean);
  const draw = () => {
    width = pic.clientWidth;
    if (!width) return;
    const held = pic.contains(document.activeElement) ? document.activeElement.dataset.m : null;
    const at = timelineLayout(data, width, measure, now()), px = v => v.toFixed(1) + 'px';
    const lit = new Set((pick ? together(pick) : marks).map(k => String(k.i)));
    const attrs = k => {
      const id = String(k.i), label = [whole(k), kind(k), L[k.level], work.get(k.m.work)?.name, plain(page.inline(k.m.text))].filter(Boolean).join(', ');
      return `data-m="${id}" tabindex="-1" aria-pressed="${pick === k}" aria-label="${esc(label)}" title="${esc(`${whole(k)} ${plain(page.inline(k.m.text))}`)}"`;
    };
    /* The names of today's occasions without an hour, pressed as the marks are, the high ones first, beside
       the heading or under it, as many as there is room for, and the count of the rest. */
    const list = todays.filter(k => !k.timed).sort((a, b) => (b.level === 'high') - (a.level === 'high'));
    const names = (n, name) => list.slice(0, n).map(name).join(' · ') + (n < list.length ? ` +${list.length - n}` : '');
    const fit = room => { let n = list.length; while (n && measure(names(n, k => k.m.mark)) > room) n--; return n; };
    const word = at.words.find(v => v.kind === 'today'), title = 1.05 * measure(`${L.today} ${md(today)}(${week(today)}) · `);
    const under = fit(word.room - title) < list.length;
    if (under) word.top -= 16;
    const allDay = (under ? '<br>' : list.length ? ' · ' : '') + names(fit(word.room - (under ? 0 : title)), k => `<button type="button" class="btl-n btl-${k.level}${lit.has(String(k.i)) ? '' : ' btl-off'}" ${attrs(k)}>${esc(k.m.mark)}</button>`);
    const say = v => v.kind === 'hour' ? esc(fill(L.hour, { h: v.value })) : v.kind === 'asof' ? clock(v.value) : v.kind === 'now' ? esc(L.now)
      : v.kind === 'today' ? `<b>${esc(L.today)} ${md(v.value)}(${esc(week(v.value))})</b>${allDay}`
      : v.kind === 'tomorrow' ? `<b>${esc(L.tomorrow)}</b><br>${md(v.value)}(${esc(week(v.value))})` : v.kind === 'rest' ? `${md(v.value)}~<br>${esc(L.later)}`
      : v.kind === 'column' ? `${md(v.value)}<br>${esc(week(v.value))}` : v.kind === 'date' ? md(v.value) : `${md(v.value)}(${esc(week(v.value))})`;
    pic.style.height = px(at.height);
    pic.innerHTML = at.shades.map(s => `<i class="btl-${s.kind}" style="left:${px(s.left)};top:${px(s.top)};width:${px(s.width)};height:${px(s.bottom - s.top)}"></i>`).join('')
      + at.lines.map(l => `<i class="btl-l btl-l-${l.kind}" style="left:${px(l.x)};top:${px(l.top)};height:${px(l.bottom - l.top)}"></i>`).join('')
      + at.bands.map(b => `<i class="btl-b" style="top:${px(b.bottom)};width:${px(at.plot)}"></i><span class="btl-w" style="left:${px(at.plot + 6)};top:${px((b.top + b.bottom) / 2 - 8)}">${esc(L[b.level])}</span>`).join('')
      + at.words.map(v => `<span class="btl-w btl-${v.align} btl-w-${v.kind}" style="left:${px(v.x)};top:${px(v.top)}">${say(v)}</span>`).join('')
      + at.placed.sort((a, b) => a.t - b.t).map(p => {
        const id = String(p.i), k = byIndex.get(id);
        return `<button type="button" class="btl-m btl-${p.level}${p.named ? '' : ' btl-dot'}${!p.named && p.text ? ' btl-kind' : ''}${p.open ? ' btl-open' : ''}${lit.has(id) ? '' : ' btl-off'}" ${attrs(k)} style="left:${px(p.left)};top:${px(p.top)};width:${px(p.width)};height:${px(p.height)}">${p.tick === null ? '' : `<i style="left:${px(p.tick)}"></i>`}<span>${esc(p.text)}</span></button>`;
      }).join('');
    host.querySelector('.btl-how').textContent = [L.how, at.uneven && L.uneven, at.placed.some(p => p.tick !== null) && L.tick].filter(Boolean).join(' ');
    const buttons = stops(), stop = buttons.find(b => pick && b.dataset.m === String(pick.i)) || buttons[0];
    if (stop) stop.tabIndex = 0;
    if (held) buttons.find(b => b.dataset.m === held)?.focus({ preventScroll: true });
  };
  const tell = () => {
    const x = pick && work.get(pick.m.work), i = x ? works.indexOf(x) : -1, lit = pic.querySelectorAll('[data-m]:not(.btl-off)').length;
    said.innerHTML = pick ? `<b>${esc(whole(pick))}</b> ${glyph(pick)} ${esc(kind(pick))} · ${page.inline(pick.m.text)}${page.after(pick.m)}${x ? `<br><span class="btl-dim">${esc(lit > 1 ? fill(L.same, { work: x.name, n: lit }) : x.name)}</span>${host.querySelector(`[data-work="${i}"]`) ? ` <button type="button" class="btl-go" data-open="${i}">${esc(L.story)}</button>` : ''}` : ''}` : `<span class="btl-dim">${esc(L.hint)}</span>`;
    all.setAttribute('aria-pressed', String(!pick));
  };
  const show = () => { draw(); tell(); }, choose = k => { pick = k; show(); };
  pic.onclick = e => { const b = e.target.closest('[data-m]'), k = b && byIndex.get(b.dataset.m); if (k) choose(k === pick ? null : k); };
  /* One stop for the Tab key; the arrows step through the marks in the order of their times. */
  pic.onkeydown = e => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key], b = e.target.closest('[data-m]');
    if (!step || !b) return;
    e.preventDefault();
    const list = stops(), next = list[list.indexOf(b) + step];
    if (next) { next.focus({ preventScroll: true }); choose(byIndex.get(next.dataset.m)); }
  };
  all.onclick = () => choose(null);
  said.onclick = e => {
    const b = e.target.closest('[data-open]'), box = b && host.querySelector(`[data-work="${b.dataset.open}"]`);
    if (box) { box.open = true; box.scrollIntoView({ block: 'start' }); }
  };
  show();
  const sized = new ResizeObserver(() => { if (!host.isConnected) sized.disconnect(); else if (pic.clientWidth !== width) show(); });
  sized.observe(pic);
  document.fonts?.ready.then(() => { if (host.isConnected) show(); });
  /* The line for now moves on while the page stays open. */
  const tick = setInterval(() => { if (!host.isConnected) clearInterval(tick); else if (!document.hidden && (day(now()) === today || pic.querySelector('.btl-l-now'))) draw(); }, 6e4);
}
