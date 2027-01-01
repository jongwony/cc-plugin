/* morning-brief item buttons. itemButtons(record) fills each [data-buttons="<item id>"] slot of the page and
   the [data-buttons-note] line; references/buttons.md states the record it reads, the message it sends and
   the two collections it keeps to. */

/* What an item's press, its answer and a press whose receipt never came (`unsent`) say together: which press
   still waits, the session that has the item, and the n each button takes next. */
function itemButtonState(item, press, answer, unsent) {
  'use strict';
  const full = id => typeof id === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? id : '';
  const whole = d => d && Number.isInteger(d.n) && d.n >= 0 ? d : null;
  const p = whole(press), a = whole(answer), r = whole(item);
  const answers = q => !!a && (a.n > q.n || a.n === q.n && a.button === q.button);
  const settled = !!a && (!p || answers(p));
  const u = unsent && !answers(unsent) ? unsent : null;
  const next = button => u && u.button === button ? u.n : Math.max(p ? p.n : 0, a ? a.n : 0, u ? u.n : 0, r ? r.n : 0) + 1;
  /* The item's button and n are those of the answer the record has taken in. That answer and any with a lower n
     give way to the record, their reason standing only while it still has their session; any other speaks over it. */
  const later = !!a && !(r && (r.n > a.n || r.n === a.n && r.button === a.button));
  const ended = !!a && a.ended === true, over = later && ended;
  const session = over ? '' : full(later ? a.sessionId : item.session);
  /* A later answer without an address leaves the record's, for the session the record names. */
  const rex = d => d && typeof d.rex === 'string' && /^rex:\/\/session\/\S+$/.test(d.rex) ? d.rex : '';
  const failed = settled && !ended && (!!a.reason || !full(a.sessionId)) && (later || session === full(a.sessionId));
  return {
    waiting: p && !settled ? p.button : '',
    pressedAt: p && !settled ? p.pressedAt : '',
    ended: settled && over,
    session,
    rex: session && (later && rex(a) || session === item.session && rex(item)) || '',
    failed,
    reason: failed && a.reason ? String(a.reason) : '',
    unsent: u ? u.button : '',
    n: { start: next('start'), end: next('end') }
  };
}

function itemButtons(record) {
  'use strict';
  const set = record.buttons;
  if (!set) return;
  if (itemButtons.redraw) { itemButtons.redraw(); return; }
  const L = Object.assign({
    start: 'Start', end: 'End', open: 'Open session', list: 'Not open in Rex? Open it here', opening: 'Opening', ending: 'Ending', ended: 'Ended',
    held: 'In session {id}', pressed: 'pressed at {time}', failed: 'Not done. {reason}',
    unsent: 'No receipt came ({code}). You can press again; it counts once.',
    connect: 'Not sent ({code}). Check that {connector} is connected in the Claude settings, then press again.',
    denied: 'Not sent ({code}). This page is not allowed to use {connector}.',
    unavailable: 'The buttons do not work in this view.',
    slow: 'What was pressed has not loaded yet. The buttons work once it has.'
  }, set.labels);
  const say = (key, values) => L[key].replace(/\{(\w+)\}/g, (m, k) => values && k in values ? values[k] : m);
  /* The host's error codes by what the user can do about them; any other code leaves it unknown whether the
     connector took the message, and the same message id makes another press safe. */
  const REMEDY = {
    server_not_connected: 'connect', server_not_found: 'connect', needs_reauth: 'connect', selection_required: 'connect',
    not_in_manifest: 'denied', approval_required: 'denied', consent_required: 'denied', blocked_by_policy: 'denied',
    not_granted: 'unavailable', capability_disabled: 'unavailable', capability_removed: 'unavailable', held_export: 'unavailable'
  };
  const mobile = matchMedia('(pointer: coarse)').matches || /iPhone|iPad|Android/.test(navigator.userAgent);
  const base = (mobile ? record.phoneSessionLink : record.sessionLink) || '';
  const ids = Object.keys(set.items);
  const state = {};
  ids.forEach(id => { state[id] = { stored: null, sent: null, answer: null, sending: '', unsent: null, kept: Promise.resolve(), drawn: '' }; });
  const read = { presses: false, sessions: false };
  let mcp = null, db = null;

  const make = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const ready = () => !!mcp && !!db && read.presses && read.sessions;
  /* This page's own press stands until the store holds it or a later one. */
  const lastPress = s => s.sent && !(s.stored && s.stored.n >= s.sent.n) ? s.sent : s.stored;
  const view = id => itemButtonState(set.items[id], lastPress(state[id]), state[id].answer, state[id].unsent);
  const clock = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }); };

  document.head.append(make('style', { textContent: `
[data-buttons]{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin:8px 0 0;font-size:14px;line-height:1.4}
.ibt-row{display:flex;flex-wrap:wrap;gap:8px}
.ibt{display:inline-flex;align-items:center;justify-content:center;min-height:36px;min-width:72px;padding:0 16px;border:0;border-radius:6px;background:color-mix(in srgb,currentColor 12%,transparent);color:inherit;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}
.ibt-main{background:CanvasText;color:Canvas}
.ibt[aria-disabled=true]{background:color-mix(in srgb,currentColor 8%,transparent);color:inherit;opacity:.7;cursor:default}
.ibt-list{align-self:center;color:inherit;font-size:13px;opacity:.75}
.ibt:focus-visible,.ibt-list:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.ibt-main:focus-visible{outline-color:CanvasText}
.ibt-say:empty,[data-buttons-note]:empty{display:none}
@media(pointer:coarse){.ibt{min-height:44px}}` }));

  function draw(id) {
    const s = state[id], item = set.items[id], v = view(id);
    const busy = s.sending || v.waiting, off = !!busy || !ready();
    /* What was said of a press whose receipt never came holds until its answer, beside its own button. */
    const unsent = v.unsent && !busy && !(v.unsent === 'start' && v.session) ? s.unsent.text : '';
    const key = JSON.stringify([v, s.sending, unsent, off]);
    for (const slot of document.querySelectorAll('[data-buttons]')) {
      if (slot.dataset.buttons !== id || (slot.firstChild && s.drawn === key)) continue;
      if (!slot.firstChild) slot.append(make('span', { className: 'ibt-row' }), make('span', { className: 'ibt-say', role: 'status' }));
      const [row, line] = slot.children, focused = [...row.children].find(n => n === document.activeElement);
      const act = (button, main) => {
        const b = make('button', { type: 'button', className: main ? 'ibt ibt-main' : 'ibt', textContent: busy === button ? L[button === 'start' ? 'opening' : 'ending'] : L[button] });
        b.dataset.act = button;
        b.setAttribute('aria-disabled', String(off));
        b.addEventListener('click', () => press(id, button));
        return b;
      };
      const kids = [];
      const rex = set.rex === true && !mobile ? v.rex : '', link = base && v.session ? base + v.session : '';
      const open = (href, className, textContent) => kids.push(make('a', { className, href, target: '_blank', rel: 'noopener noreferrer', textContent }));
      if (v.session && (rex || link)) open(rex || link, 'ibt ibt-main', L.open);
      if (!v.session && item.start) kids.push(act('start', true));
      if (!v.ended && item.end) kids.push(act('end', false));
      if (rex && link) open(link, 'ibt-list', L.list);
      row.replaceChildren(...kids);
      line.textContent = [
        v.session && !base ? say('held', { id: v.session }) : '',
        v.ended ? L.ended : '',
        unsent || (v.failed ? say('failed', { reason: v.reason }).trim() : ''),
        v.waiting && clock(v.pressedAt) ? say('pressed', { time: clock(v.pressedAt) }) : ''
      ].filter(Boolean).join(' · ');
      const focus = focused && (kids.find(n => n.dataset.act === focused.dataset.act && n.className === focused.className) || kids[0]);
      if (focus) focus.focus();
    }
    s.drawn = key;
  }
  const drawAll = () => ids.forEach(draw);
  let noted = '';
  const note = text => { noted = text; document.querySelectorAll('[data-buttons-note]').forEach(n => { n.textContent = text; }); };
  itemButtons.redraw = () => { drawAll(); note(noted); };

  async function press(id, button) {
    const s = state[id], v = view(id), n = v.n[button];
    if (!ready() || s.sending || v.waiting) return;
    s.sending = button; draw(id);
    let sent = null;
    try {
      await mcp.callTool(set.connector, set.tool, {
        text: JSON.stringify({ brief: set.date, item: id, button, n }),
        id: `brief-${set.date}-${id}-${button}-${n}`
      });
      sent = s.sent = { button, n, pressedAt: new Date().toISOString() };
      s.unsent = null;
    } catch (e) {
      const code = e && e.code || 'unknown';
      const told = code === 'tool_error' && e.message ? ` ${e.message}` : '';
      s.unsent = { button, n, text: say(REMEDY[code] || 'unsent', { connector: set.connector, code }) + told };
    }
    s.sending = ''; draw(id);
    if (!sent) return;
    /* The connector has the message: a press kept only by this page is lost with it, so a failed write is
       tried once more. An item's presses are written one after another, in their order, and
       none over a later one another view has stored. */
    const write = () => s.stored && s.stored.n > sent.n ? null : db.doc(`presses/${set.date}_${id}`).set(sent);
    s.kept = s.kept.then(write).catch(() => new Promise(r => setTimeout(r, 1500)).then(write)).catch(e => console.error('item-buttons: press not kept', e));
  }

  drawAll();
  const use = name => typeof claude === 'undefined' ? Promise.resolve(null) : Promise.resolve(claude.use(name)).catch(() => null);
  let slow = 0, lost = false;
  const wait = () => {
    if (lost) return;
    if (ready()) { clearTimeout(slow); slow = 0; note(''); }
    else if (!slow) slow = setTimeout(() => note(L.slow), 10000);
  };
  const lose = () => { lost = true; clearTimeout(slow); note(L.unavailable); };
  wait();
  use('mcp').then(m => { mcp = m; if (mcp) wait(); else lose(); drawAll(); });
  /* The store alone opens the sessions there are, so it is followed whatever the connectors do. */
  use('db').then(d => {
    db = d;
    if (!db) { lose(); return; }
    /* A snapshot from the cache can be older than what is drawn, so it changes nothing here; the store's own
       follows it. */
    const follow = (name, field) => db.collection(name).onSnapshot(snap => {
      read[name] = !snap.metadata.fromCache;
      if (read[name]) {
        const docs = new Map(snap.docs.map(x => [x.id, x.data()]));
        ids.forEach(id => { state[id][field] = docs.get(`${set.date}_${id}`) || null; });
      }
      wait(); drawAll();
    }, e => {
      read[name] = false;
      /* Any code but these leaves the store reachable by a new subscription, the dead one's only recovery. */
      if (['revoked', 'resource_exhausted', 'invalid_argument'].includes(e && e.code)) lose();
      else { wait(); setTimeout(() => follow(name, field), 15000); }
      drawAll();
    });
    follow('presses', 'stored');
    follow('sessions', 'answer');
  });
}
