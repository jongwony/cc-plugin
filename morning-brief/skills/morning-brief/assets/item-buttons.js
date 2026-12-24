/* morning-brief item buttons. itemButtons(record) fills each [data-buttons="<item id>"] slot of the page and
   the [data-buttons-note] line; references/buttons.md states the record it reads, the message it sends and
   the two collections it keeps to. */

/* What an item's press and answer say together: which press still waits, the session that has the item, and
   the n its next press takes. */
function itemButtonState(item, press, answer) {
  'use strict';
  const full = id => typeof id === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? id : '';
  const whole = d => d && Number.isInteger(d.n) && d.n >= 0 ? d : null;
  const p = whole(press), a = whole(answer);
  const settled = !!a && (!p || a.n >= p.n);
  const over = !!a && a.ended === true;
  const session = over ? '' : full(a && a.sessionId) || full(item.session);
  const failed = settled && !over && (!!a.reason || !full(a.sessionId));
  return {
    waiting: p && !settled ? p.button : '',
    pressedAt: p && !settled ? p.pressedAt : '',
    ended: settled && over,
    session,
    failed,
    reason: failed && a.reason ? String(a.reason) : '',
    n: p && !settled ? p.n : Math.max(p ? p.n : 0, a ? a.n : 0) + 1
  };
}

function itemButtons(record) {
  'use strict';
  const set = record.buttons;
  if (!set) return;
  if (itemButtons.redraw) { itemButtons.redraw(); return; }
  const L = Object.assign({
    start: 'Start', end: 'End', open: 'Open session', opening: 'Opening', ending: 'Ending', ended: 'Ended',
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
  ids.forEach(id => { state[id] = { stored: null, sent: null, answer: null, sending: '', error: '', drawn: '' }; });
  const read = { presses: false, sessions: false };
  let mcp = null, db = null;

  const make = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const ready = () => !!mcp && !!db && read.presses && read.sessions;
  /* This page's own press stands until the store holds it or a later one. */
  const lastPress = s => s.sent && !(s.stored && s.stored.n >= s.sent.n) ? s.sent : s.stored;
  const view = id => itemButtonState(set.items[id], lastPress(state[id]), state[id].answer);
  const clock = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }); };

  document.head.append(make('style', { textContent: `
[data-buttons]{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin:8px 0 0;font-size:14px;line-height:1.4}
.ibt-row{display:flex;flex-wrap:wrap;gap:8px}
.ibt{display:inline-flex;align-items:center;justify-content:center;min-height:36px;min-width:72px;padding:0 16px;border:0;border-radius:6px;background:color-mix(in srgb,currentColor 12%,transparent);color:inherit;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}
.ibt-main{background:CanvasText;color:Canvas}
.ibt[aria-disabled=true]{background:color-mix(in srgb,currentColor 8%,transparent);color:inherit;opacity:.7;cursor:default}
.ibt:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.ibt-main:focus-visible{outline-color:CanvasText}
.ibt-say:empty,[data-buttons-note]:empty{display:none}
@media(pointer:coarse){.ibt{min-height:44px}}` }));

  function draw(id) {
    const s = state[id], item = set.items[id], v = view(id);
    const busy = s.sending || v.waiting, off = !!busy || !ready();
    const key = JSON.stringify([v, s.sending, s.error, off]);
    for (const slot of document.querySelectorAll('[data-buttons]')) {
      if (slot.dataset.buttons !== id || (slot.firstChild && s.drawn === key)) continue;
      if (!slot.firstChild) slot.append(make('span', { className: 'ibt-row' }), make('span', { className: 'ibt-say', role: 'status' }));
      const [row, line] = slot.children, focused = row.contains(document.activeElement);
      const act = (button, main) => {
        const b = make('button', { type: 'button', className: main ? 'ibt ibt-main' : 'ibt', textContent: busy === button ? L[button === 'start' ? 'opening' : 'ending'] : L[button] });
        b.setAttribute('aria-disabled', String(off));
        b.addEventListener('click', () => press(id, button));
        return b;
      };
      const kids = [];
      if (v.session && base) kids.push(make('a', { className: 'ibt ibt-main', href: base + v.session, target: '_blank', rel: 'noopener noreferrer', textContent: L.open }));
      if (!v.session && item.start) kids.push(act('start', true));
      if (!v.ended && item.end) kids.push(act('end', false));
      row.replaceChildren(...kids);
      line.textContent = [
        v.session && !base ? say('held', { id: v.session }) : '',
        v.ended ? L.ended : '',
        s.error || (v.failed ? say('failed', { reason: v.reason }).trim() : ''),
        v.waiting && clock(v.pressedAt) ? say('pressed', { time: clock(v.pressedAt) }) : ''
      ].filter(Boolean).join(' · ');
      if (focused && row.firstChild) row.firstChild.focus();
    }
    s.drawn = key;
  }
  const drawAll = () => ids.forEach(draw);
  itemButtons.redraw = drawAll;
  const note = text => document.querySelectorAll('[data-buttons-note]').forEach(n => { n.textContent = text; });

  async function press(id, button) {
    const s = state[id], v = view(id);
    if (!ready() || s.sending || v.waiting) return;
    s.sending = button; s.error = ''; draw(id);
    try {
      await mcp.callTool(set.connector, set.tool, {
        text: JSON.stringify({ brief: set.date, item: id, button, n: v.n }),
        id: `brief-${set.date}-${id}-${button}-${v.n}`
      });
      s.sent = { button, n: v.n, pressedAt: new Date().toISOString() };
    } catch (e) {
      const code = e && e.code || 'unknown';
      s.error = say(REMEDY[code] || 'unsent', { connector: set.connector, code });
    }
    s.sending = ''; draw(id);
    /* The connector has the message: a press kept only by this page is lost with it, so a failed write is
       tried once more. */
    const write = () => db.doc(`presses/${set.date}_${id}`).set(s.sent);
    if (!s.error) await write().catch(() => new Promise(r => setTimeout(r, 1500)).then(write)).catch(e => console.error('item-buttons: press not kept', e));
  }

  drawAll();
  const use = name => typeof claude === 'undefined' ? Promise.resolve(null) : Promise.resolve(claude.use(name)).catch(() => null);
  Promise.all([use('mcp'), use('db')]).then(([m, d]) => {
    mcp = m; db = d;
    if (!mcp || !db) { note(L.unavailable); return; }
    const slow = setTimeout(() => note(L.slow), 10000);
    const follow = (name, field) => db.collection(name).onSnapshot(snap => {
      if (!snap.metadata.fromCache) read[name] = true;
      if (ready()) { clearTimeout(slow); note(''); }
      const docs = new Map(snap.docs.map(x => [x.id, x.data()]));
      ids.forEach(id => { state[id][field] = docs.get(`${set.date}_${id}`) || null; });
      drawAll();
    }, () => { clearTimeout(slow); read[name] = false; note(L.unavailable); drawAll(); });
    follow('presses', 'stored');
    follow('sessions', 'answer');
  });
}
