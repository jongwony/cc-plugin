/* morning-brief weather card. weatherCard(reading, labels) returns the card as an HTML string;
   references/visual.md §Sections states both arguments. */
function weatherCard(reading, labels) {
  'use strict';
  if (!reading) return '';
  const L = Object.assign({
    high: 'High', low: 'Low', precipitation: 'Rain or snow', forecast: '{time} forecast',
    hourly: 'Hour by hour', missing: 'no data'
  }, labels);
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const num = v => (v === null || v === undefined || String(v).trim() === '' || !isFinite(v)) ? null : Number(v);
  const series = a => Array.from({ length: 24 }, (_, h) => num((a || [])[h]));
  const deg = v => v === null ? '–' : v.toFixed(1) + '°';
  const pct = v => v === null ? '–' : Math.round(v) + '%';
  const two = h => String(h).padStart(2, '0');
  const span = h => `${two(h)}–${two(h + 1)}`;
  const at = t => (t / 24 * 100).toFixed(3);
  const wide = s => Array.from(String(s)).reduce((w, c) => w + (c.codePointAt(0) >= 0x1100 ? 12 : c === ' ' ? 3.5 : /[A-Z0-9%°]/.test(c) ? 7.5 : c.codePointAt(0) < 0x80 ? 6.8 : 9), 0);

  /* The axis runs from 00:00 to 24:00. temps[h] is the temperature at h:00; precip[h] is the probability
     for the hour from h:00 to h+1:00 (gathering.md §Weather), drawn across that hour. */
  const pop = series(reading.precip), temps = series(reading.temps);
  const temp = num(reading.temp), hi = num(reading.hi), lo = num(reading.lo), code = num(reading.code);
  const clock = /^(\d{1,2}):(\d{2})$/.exec(reading.time || '');
  const now = clock ? Math.min(24, Number(clock[1]) + Number(clock[2]) / 60) : null;
  const dot = now !== null && temp !== null;

  const cloud = 'M8.5 22.5h14a5 5 0 0 0 .6-9.96A7.5 7.5 0 0 0 8.9 13.1 4.75 4.75 0 0 0 8.5 22.5z';
  const rays = (x, y, r) => [0, 45, 90, 135, 180, 225, 270, 315].map(a => {
    const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180);
    return `M${(x + c * (r + 2.5)).toFixed(1)} ${(y + s * (r + 2.5)).toFixed(1)}L${(x + c * (r + 5)).toFixed(1)} ${(y + s * (r + 5)).toFixed(1)}`;
  }).join('');
  const sun = (x, y, r) => `<circle class="wxc-warm" cx="${x}" cy="${y}" r="${r}"/><path class="wxc-warmline" d="${rays(x, y, r)}"/>`;
  const drops = 'M11 25.5l-1.2 3.5M16 25.5l-1.2 3.5M21 25.5l-1.2 3.5';
  const flakes = [10.5, 16, 21.5].map(x => `<circle class="wxc-dot" cx="${x}" cy="27.5" r="1.4"/>`).join('');
  const overcast = `<path class="wxc-cloud" d="${cloud}"/>`;
  const icon = c => {
    if (c === null) return '';
    let g = overcast;
    if (c <= 1) g = sun(16, 16, 6);
    else if (c === 2) g = sun(21, 10.5, 4) + overcast;
    else if (c === 45 || c === 48) g = '<path class="wxc-stroke" d="M6 11h20M9 16h17M6 21h16"/>';
    else if ((c >= 71 && c <= 77) || c === 85 || c === 86) g = overcast + flakes;
    else if (c >= 95) g = overcast + '<path class="wxc-warm" d="M17 19l-4.5 6h3l-1 5 5-6.5h-3z"/>';
    else if (c >= 51) g = overcast + `<path class="wxc-stroke" d="${drops}"/>`;
    return `<svg class="wxc-icon" viewBox="0 0 32 32" aria-hidden="true">${g}</svg>`;
  };

  /* Temperature: the plot spans at least 10 degrees. */
  let warm = '', gutter = 0;
  const known = temps.filter(v => v !== null);
  if (known.length > 1) {
    const ends = known.concat([hi, lo, temp].filter(v => v !== null));
    const top = Math.max(...ends), bottom = Math.min(...ends), range = Math.max(10, top - bottom);
    const y = v => (100 - ((v - (top + bottom) / 2) / range + 0.5) * 100);
    let d = '', pen = false;
    temps.forEach((v, h) => {
      if (v === null) { pen = false; return; }
      const alone = !pen && (h === 23 || temps[h + 1] === null);
      d += `${pen ? 'L' : 'M'}${at(h)} ${y(v).toFixed(2)}${alone ? 'h0.01' : ''}`;
      pen = true;
    });
    const level = (v, cls, label) => {
      if (v === null) return '';
      gutter = Math.max(gutter, (wide(label) + 4 + wide(deg(v)) * 1.1) * 1.15);
      return `<i class="wxc-level" style="top:${y(v).toFixed(2)}%"></i><span class="wxc-axis ${cls}" style="top:${y(v).toFixed(2)}%">${esc(label)} <b>${deg(v)}</b></span>`;
    };
    warm = `<div class="wxc-plot wxc-temp">${level(hi, 'wxc-hi', L.high)}${level(lo, 'wxc-lo', L.low)}` +
      `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>` +
      (dot ? `<i class="wxc-now" style="left:${at(now)}%;top:${y(temp).toFixed(2)}%"></i>` : '') + '</div>';
  }

  /* Precipitation: the scale is always 0 to 100%. */
  const hours = pop.map((v, h) => h);
  const read = hours.filter(h => pop[h] !== null);
  const peak = read.length ? Math.max(...read.map(h => pop[h])) : null;
  const runs = [];
  read.forEach(h => {
    if (pop[h] !== peak) return;
    const last = runs[runs.length - 1];
    if (last && last[1] === h - 1) last[1] = h; else runs.push([h, h]);
  });
  const columns = hours.map(h => pop[h] === null
    ? `<i class="wxc-none" style="left:${at(h + 0.5)}%"></i>`
    : pop[h] > 0 ? `<i class="wxc-col" style="left:${at(h + 0.5)}%;height:${Math.min(100, pop[h])}%"></i>` : '').join('');
  const first = peak ? runs[0][0] : -1;
  const caps = first < 0 ? '' : `<b class="wxc-cap${first > 21 ? ' wxc-capend' : first < 1 ? ' wxc-capstart' : ''}" style="left:${at(first + 0.5)}%;bottom:${Math.min(100, peak)}%">${pct(peak)}</b>`;
  const dry = read.length === 24 && peak === 0;
  const spoken = peak === null ? '' : `<span class="wxc-sr">${esc(L.precipitation)} ${pct(peak)}${!dry ? ' ' + runs.map(([a, b]) => `${two(a)}–${two(b + 1)}`).join(', ') : ''}${read.length < 24 ? ' · – ' + esc(L.missing) : ''}</span>`;
  if (read.length) gutter = Math.max(gutter, wide(L.precipitation) * 1.15);
  const rain = !read.length ? '' : dry
    ? `<div class="wxc-plot wxc-rain wxc-dry" aria-hidden="true"><i class="wxc-level" style="top:100%"></i><span class="wxc-axis wxc-name" style="top:50%">${esc(L.precipitation)}</span><b class="wxc-cap wxc-capstart" style="left:${at(0.5)}%;bottom:0">0%</b></div>`
    : `<div class="wxc-plot wxc-rain" aria-hidden="true"><i class="wxc-level" style="top:0"></i><i class="wxc-level" style="top:100%"></i>` +
    `<span class="wxc-axis wxc-top" style="top:0">100%</span><span class="wxc-axis wxc-name" style="top:50%">${esc(L.precipitation)}</span><span class="wxc-axis wxc-bottom" style="top:100%">0%</span>${columns}${caps}</div>`;

  const any = warm || rain;
  const tips = hours.map(h => `<div style="left:${at(h)}%"${h > 11 ? ' class="wxc-flip"' : ''}><span style="max-width:calc(${(h > 11 ? h : 24 - h) * 100}% - 6px)"><b>${two(h)}</b> <i>${deg(temps[h])}</i> · <i>${span(h)}</i> <i>${pct(pop[h])}</i></span></div>`).join('');
  const ticks = Array.from({ length: 8 }, (_, i) => `<span style="left:${at(i * 3)}%">${two(i * 3)}</span>`).join('');
  const cells = pop.map((v, h) => `<li><b>${two(h)}</b><span>${deg(temps[h])}</span><span>${span(h)} ${pct(v)}</span></li>`).join('');
  const listed = known.length > 0 || read.length > 0;
  const gap = read.length < 24 || known.length < 24;
  const gut = Math.ceil(Math.max(74, gutter)) + 8;

  const style = `<style>
.wxc{container-type:inline-size;width:100%;margin:0 0 14px;font-size:14px;line-height:1.4;--wxc-warm:#b36205;--wxc-dim:color-mix(in srgb,currentColor 85%,transparent);--wxc-hair:color-mix(in srgb,currentColor 18%,transparent);--wxc-mark:color-mix(in srgb,currentColor 62%,transparent)}
@supports (color:light-dark(#000,#fff)){.wxc{--wxc-warm:light-dark(#b36205,#d28e05)}}
.wxc *{box-sizing:border-box;min-width:0}
.wxc-card{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.wxc-head{display:flex;gap:10px;align-items:center}
.wxc-icon{flex:none;width:46px;height:46px}
.wxc-icon .wxc-warm{fill:var(--wxc-warm)}.wxc-icon .wxc-warmline{stroke:var(--wxc-warm);stroke-width:2;stroke-linecap:round;fill:none}
.wxc-icon .wxc-cloud{fill:color-mix(in srgb,currentColor 48%,Canvas)}.wxc-icon .wxc-dot{fill:currentColor}
.wxc-icon .wxc-stroke{stroke:currentColor;stroke-width:2;stroke-linecap:round;fill:none}
.wxc-big{font-size:17px;font-weight:500;line-height:1.15}.wxc-big strong{font-size:30px;font-weight:600;margin-right:4px;white-space:nowrap}
.wxc-meta{font-size:13px;color:var(--wxc-dim);overflow-wrap:break-word;word-break:keep-all}.wxc-meta a{color:inherit}
.wxc-key{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--wxc-warm);margin-right:5px}
.wxc-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.wxc-fig{position:relative;padding-left:var(--wxc-gut);font-variant-numeric:tabular-nums}
.wxc-plot{position:relative}.wxc-temp{height:54px;margin:10px 0 4px}.wxc-rain{height:36px;margin-top:17px}.wxc-dry{height:16px}
.wxc-temp svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.wxc-temp path{fill:none;stroke:var(--wxc-warm);stroke-width:2;stroke-linecap:round;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.wxc-now{position:absolute;width:10px;height:10px;margin:-5px;border-radius:50%;background:var(--wxc-warm)}
.wxc-level{position:absolute;left:0;right:0;border-top:1px solid var(--wxc-hair)}
.wxc-axis{position:absolute;right:100%;margin-right:8px;font-size:12px;line-height:14px;white-space:nowrap;color:var(--wxc-dim)}.wxc-axis b{font-weight:600}
.wxc-hi{transform:translateY(calc(2px - 100%))}.wxc-lo{transform:translateY(-2px)}.wxc-top,.wxc-name,.wxc-bottom{transform:translateY(-50%)}
.wxc-col{position:absolute;bottom:0;width:min(24px,calc(100%/24 - 2px));transform:translateX(-50%);border-radius:min(4px,30%) min(4px,30%) 0 0;background:var(--wxc-mark)}
.wxc-none{position:absolute;top:0;bottom:0;width:calc(100%/24);transform:translateX(-50%);background:repeating-linear-gradient(135deg,var(--wxc-mark) 0 1px,transparent 1px 5px)}
.wxc-cap{position:absolute;transform:translateX(-50%);font-size:12px;line-height:14px;font-weight:600;padding-bottom:1px}.wxc-capend{transform:translateX(-80%)}.wxc-capstart{transform:translateX(-25%)}
.wxc-ticks{position:relative;height:16px;margin-top:3px;font-size:12px;line-height:16px;color:var(--wxc-dim)}.wxc-ticks span{position:absolute;transform:translateX(-50%)}
.wxc-tips{position:absolute;inset:0 0 0 var(--wxc-gut)}.wxc-tips div{position:absolute;top:0;bottom:19px;width:calc(100%/24)}
.wxc-tips span{display:none;position:absolute;top:0;left:6px;padding:3px 8px;border-radius:4px;background:Canvas;color:CanvasText;box-shadow:0 0 0 1px var(--wxc-hair);font-size:12px;width:max-content;pointer-events:none;z-index:1}.wxc-tips i{font-style:normal;white-space:nowrap}.wxc-tips .wxc-flip span{left:auto;right:calc(100% + 6px)}
@media(hover:hover){.wxc-tips div:hover{background:linear-gradient(var(--wxc-mark),var(--wxc-mark)) left/1px 100% no-repeat}.wxc-tips div:hover span{display:block}}
.wxc-foot{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 16px;font-size:12px;color:var(--wxc-dim);margin-top:2px}.wxc-foot a{color:inherit;padding:2px 0}.wxc details{flex:1 1 auto}.wxc details[open]{flex-basis:100%}.wxc summary{cursor:pointer;width:fit-content;padding:2px 0}
.wxc ul{list-style:none;margin:6px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:2px 12px;font-variant-numeric:tabular-nums}.wxc li{display:flex;gap:8px;margin:0}.wxc li b{font-weight:600}
@container(max-width:260px){.wxc-ticks span:nth-child(even){display:none}}
@container(min-width:560px){.wxc-card.wxc-full{grid-template-columns:minmax(150px,200px) minmax(0,1fr);gap:20px}}
</style>`;

  const high = [[L.high, hi], [L.low, lo]].filter(([, v]) => !warm || v === null).map(([k, v]) => `${esc(k)} ${deg(v)}`).join(' · ');
  const source = '<a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a>';
  const bits = [
    reading.time ? `<span>${warm && dot ? '<i class="wxc-key"></i>' : ''}${esc(L.forecast).replace('{time}', () => esc(reading.time))}</span>` : '',
    high, !listed ? `${esc(L.hourly)} ${esc(L.missing)}` : rain ? '' : `${esc(L.precipitation)} ${esc(L.missing)}`,
    listed ? '' : source
  ].filter(Boolean).join(' · ');
  const place = reading.place ? `${esc(reading.place)}<br>` : '';
  const foot = listed ? `<div class="wxc-foot"><details><summary>${esc(L.hourly)}${gap ? ` · – ${esc(L.missing)}` : ''}</summary><ul>${cells}</ul></details>${source}</div>` : '';
  return `<div class="wxc">${style}<div class="wxc-card${any ? ' wxc-full' : ''}"><div class="wxc-head">${icon(code)}` +
    `<div><div class="wxc-big"><strong>${deg(temp)}</strong> ${esc(reading.cond || '')}</div><div class="wxc-meta">${place}${bits}</div></div></div>` +
    (any ? `<div><div class="wxc-fig" style="--wxc-gut:min(${gut}px,50%)">${warm}${rain}${spoken}<div class="wxc-ticks" aria-hidden="true">${ticks}</div><div class="wxc-tips" aria-hidden="true">${tips}</div></div>${foot}</div>` : foot) + '</div></div>';
}
