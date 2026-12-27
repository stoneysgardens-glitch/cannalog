// Screens. Every value from your data goes through esc() before it reaches the page.
const ui = { view:'home', plant:null, month:today().slice(0, 7), day:today(), calView:'month', calFilter:'', metric:'temp', tent:'', kpi:'', showHarvested:false };
const PHASE = { Seedling:'#86efac', Vegetative:'#38bdf8', Flowering:'#c084fc', 'Drying/Curing':'#fbbf24', Harvested:'#fb7185' };
const TABS = [['home','Home'],['calendar','Calendar'],['plants','Plants'],['water','Water'],['harvests','Harvests'],['more','More']];

const btn = (act, label, id = '', cls = '') => `<button type="button" class="${cls}" data-act="${act}" data-id="${esc(id)}">${label}</button>`;
const head = (title, actions = '') => `<div class="row between"><h1>${title}</h1><div class="row">${actions}</div></div>`;
const empty = text => `<div class="card mute">${text}</div>`;

function chart(points, unit, label) {
  if (points.length < 2) return `<div class="mute">The ${label.toLowerCase()} trend needs two days of entries.</div>`;
  const ys = points.map(p => p.y), lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const at = x => typeof x === 'number' ? x * 1000 : parseDay(x);
  const tick = x => typeof x === 'number' ? new Date(x * 1000).toLocaleTimeString(undefined, { hour:'numeric', minute:'2-digit' }) : nice(x);
  const x0 = at(points[0].x), width = at(points[points.length - 1].x) - x0 || 1;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${(4 + 312 * (at(p.x) - x0) / width).toFixed(1)} ${(92 - 80 * (p.y - lo) / span).toFixed(1)}`).join('');
  return `<svg class="chart" viewBox="0 0 320 100" preserveAspectRatio="none" role="img" aria-label="${label} from ${lo} to ${hi} ${unit}"><path d="${d}" fill="none" stroke="#7cf5c4" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>
  <div class="row between mute"><span>${tick(points[0].x)}</span><span>${lo}–${hi} ${unit}</span><span>${tick(points[points.length - 1].x)}</span></div>`;
}
// One point per day (the newest entry of that day).
function series(logs, value) {
  const days = new Map();
  for (const l of [...logs].sort(newestFirst)) { const y = value(l); if (y !== null && l.date && !days.has(l.date)) days.set(l.date, y); }
  return [...days].map(([x, y]) => ({ x, y })).sort((a, b) => a.x.localeCompare(b.x));
}

// ---- Home ----
const METRICS = { temp:['Temp', '°F', p => p[1]], hum:['Humidity', '%', p => p[2]], vpd:['VPD', ' kPa', p => leafVpd(p[1], p[2])] };
const feedFor = id => (window.readings?.[id] || []).filter(p => p[0] > Date.now() / 1000 - 86400);
const ageText = mins => mins < 60 ? `${mins} min ago` : mins < 1440 ? `${Math.floor(mins / 60)} h ago` : `${Math.floor(mins / 1440)} days ago`;
// Newest controller reading if there is one, otherwise the newest logged one.
function current(t) {
  const last = feedFor(t.id).at(-1);
  if (!last) { const r = tentReading(t.id); return r && { ...r, source:`Logged ${nice(r.date)}`, stale:false }; }
  const mins = Math.max(0, Math.round((Date.now() / 1000 - last[0]) / 60));
  return { temp:last[1], rh:last[2], vpd:leafVpd(last[1], last[2]), source:`From your controller, ${ageText(mins)}`, stale:mins > 90 };
}
function attention() {
  return db.tents.flatMap(t => {
    const r = current(t);
    if (!r) return [];
    const out = tentAlerts(t, r).map(a => `${t.name}: ${a}`);
    if (r.stale) out.push(`${t.name}: no new controller reading for over 90 minutes`);
    return out;
  });
}
const harvests = () => activePlants().map(p => ({ p, w:harvestWindow(p) })).filter(x => x.w)
  .map(x => ({ ...x, days:daysBetween(today(), x.w.from) })).sort((a, b) => a.days - b.days);
const countdown = days => days === null ? '—' : days > 0 ? `~${days}` : 'Now';

function kpis(alerts, due, next) {
  const tile = (id, value, label, cls) => `<button type="button" class="kpi ${cls}" data-act="kpi" data-id="${id}" aria-pressed="${ui.kpi === id}"><span class="big">${value}</span><span>${label}</span></button>`;
  const growing = activePlants();
  const details = {
    grow:db.tents.map(t => `${growing.filter(p => p.tentId === t.id).length} in ${t.name}`).join(', ') || 'No tents yet.',
    alert:alerts.join('. ') || 'Nothing is out of range.',
    due:due.map(d => d.routine.title).join(', ') || 'No routines due.',
    harv:next ? `${next.p.name} could be ready from ${nice(next.w.from)}. This is an estimate.` : 'No plants in flower with a flower date.'
  };
  return `<div class="kpis">${tile('grow', growing.length, 'Growing', 'ok')}${tile('alert', alerts.length, alerts.length === 1 ? 'Alert' : 'Alerts', alerts.length ? 'warn' : '')}${tile('due', due.length, 'Due today', '')}${tile('harv', countdown(next ? next.days : null), 'Days to cut', 'violet')}</div>
    ${ui.kpi ? `<div class="detail">${esc(details[ui.kpi])}</div>` : ''}`;
}
function weekStrip() {
  const days = Array.from({ length:7 }, (_, i) => addDays(today(), i - 6));
  return `<div class="week">${days.map(date => {
    const found = STAGES.filter(s => db.plants.some(p => phaseOn(p, date) === s));
    const logged = db.logs.some(l => l.date === date);
    const fill = found.length ? `linear-gradient(90deg,${found.map((s, i) => `${PHASE[s]} ${i / found.length * 100}% ${(i + 1) / found.length * 100}%`).join(',')})` : 'transparent';
    return `<button type="button" data-act="openDay" data-id="${date}" class="${date === today() ? 'now' : ''}" aria-label="${nice(date)}${logged ? ', has logs' : ''}, open in calendar"><small>${parseDay(date).toLocaleDateString(undefined, { weekday:'narrow' })}</small>${parseDay(date).getDate()}<i style="background:${fill}"></i><small class="ok">${logged ? '●' : '&nbsp;'}</small></button>`;
  }).join('')}</div>`;
}
function compare() {
  const [, unit, value] = METRICS[ui.metric];
  const sets = db.tents.map((t, i) => ({ t, c:['#7cf5c4', '#a78bfa', '#ffc46b'][i % 3], dash:['', '7 5', '2 4'][i % 3], pts:feedFor(t.id).map(p => [p[0], value(p)]).filter(p => p[1] !== null) }));
  const all = sets.flatMap(s => s.pts);
  let body = '<div class="mute">The chart starts once your controllers have sent two readings.</div>';
  if (all.length > 1) {
    const xs = all.map(p => p[0]), ys = all.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 || 1, h = Math.max(...ys) - y0 || 1;
    const at = p => `${(4 + 312 * (p[0] - x0) / w).toFixed(1)} ${(92 - 80 * (p[1] - y0) / h).toFixed(1)}`;
    const time = x => new Date(x * 1000).toLocaleTimeString(undefined, { hour:'numeric', minute:'2-digit' });
    body = `<svg class="chart tall" viewBox="0 0 320 100" preserveAspectRatio="none" role="img" aria-label="${METRICS[ui.metric][0]} over the last 24 hours, from ${y0} to ${Math.max(...ys)}${unit}">${sets.map(s => s.pts.length > 1
      ? `<path d="M${s.pts.map(at).join('L')}" fill="none" stroke="${s.c}" stroke-width="2.5" stroke-dasharray="${s.dash}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`
      : s.pts.length ? `<path d="M${at(s.pts[0])}h.1" stroke="${s.c}" stroke-width="8" stroke-linecap="round" vector-effect="non-scaling-stroke"/>` : '').join('')}</svg>
      <div class="row between mute"><span>${time(x0)}</span><span>${y0}–${Math.max(...ys)}${unit}</span><span>${time(Math.max(...xs))}</span></div>`;
  }
  return `<section class="card"><h2>All tents, last 24 h</h2><div class="seg">${Object.entries(METRICS).map(([k, m]) => `<button type="button" data-act="metric" data-id="${k}" aria-pressed="${ui.metric === k}">${m[0]}</button>`).join('')}</div>
    <div class="row">${sets.map(s => `<span style="color:${s.c}">${s.dash ? '┅' : '━'} ${esc(s.t.name)} ${s.pts.length ? s.pts.at(-1)[1] + unit : 'no data'}</span>`).join('')}</div>${body}</section>`;
}
// One block per hour: in target, outside it, or no reading.
function hourStrip(t) {
  const feed = feedFor(t.id), now = Date.now() / 1000;
  if (!feed.length) return '';
  const hasTargets = [t.tempMin, t.tempMax, t.vpdMin, t.vpdMax].some(v => num(v) !== null);
  const hours = Array.from({ length:24 }, (_, i) => {
    const pts = feed.filter(p => Math.min(23, Math.floor((now - p[0]) / 3600)) === 23 - i);
    if (!pts.length) return null;
    const avg = n => Number((pts.reduce((s, p) => s + p[n], 0) / pts.length).toFixed(1));
    return tentAlerts(t, { temp:avg(1), vpd:leafVpd(avg(1), avg(2)) }).length === 0;
  });
  const known = hours.filter(h => h !== null), temps = feed.map(p => p[1]), hi = Math.max(...temps), lo = Math.min(...temps);
  const score = hasTargets ? `In range ${Math.round(known.filter(Boolean).length / known.length * 100)}% of ${known.length} h` : 'Set targets to score';
  return `<div class="row between"><h3>Hour by hour</h3><span class="mute">${score}</span></div>
    <div class="hours" role="img" aria-label="Last 24 hours, ${score}">${hours.map(h => `<i class="${h === null ? '' : !hasTargets ? 'data' : h ? 'in' : 'out'}"></i>`).join('')}</div>
    <div class="row between"><div><div class="big">${hi}°</div><div class="mute">High</div></div><div><div class="big">${lo}°</div><div class="mute">Low</div></div><div><div class="big">${(hi - lo).toFixed(1)}°</div><div class="mute">Swing</div></div></div>`;
}
function plantTile(p) {
  const s = stageInfo(p), w = harvestWindow(p);
  const pct = w && s ? Math.min(100, Math.round(s.day / daysBetween(p.flowerStartDate, w.from) * 100)) : null;
  const c = PHASE[s?.stage] || PHASE.Seedling;
  return `<button type="button" class="ptile" data-act="plant" data-id="${esc(p.id)}" style="border-top-color:${c}"><b>${esc(p.name)}</b><span class="mute">${s ? `${esc(s.stage)} · day ${s.day}` : esc(p.stage)}</span>${pct === null ? '' : `<span class="bar" title="Flower progress, estimated"><i style="width:${pct}%;background:${c}"></i></span>`}</button>`;
}
function tentPanel() {
  const t = byId('tents', ui.tent) || db.tents[0];
  if (!t) return '';
  const r = current(t), plants = activePlants().filter(p => p.tentId === t.id);
  const alerts = r ? tentAlerts(t, r) : [], hasTargets = [t.tempMin, t.tempMax, t.vpdMin, t.vpdMax].some(v => num(v) !== null);
  return `<section class="card">
    <div class="seg">${db.tents.map(x => `<button type="button" data-act="tentTab" data-id="${esc(x.id)}" aria-pressed="${x.id === t.id}"><span class="dot" style="background:${color(x.color)}"></span> ${esc(x.name)}</button>`).join('')}</div>
    ${r ? `<div class="ringwrap"><div class="ring" style="--p:${Math.min(100, (r.vpd || 0) / 2 * 100)};--c:${alerts.length ? 'var(--amber)' : 'var(--mint)'}"><div><span class="big">${r.vpd ?? '—'}</span><span class="mute">VPD kPa</span></div></div>
      <div><div class="big">${r.temp ?? '—'}°F</div><div class="mute">Temperature</div></div><div><div class="big">${r.rh ?? '—'}%</div><div class="mute">Humidity</div></div></div>
      ${alerts.map(a => `<div class="warn">! ${esc(a)}</div>`).join('') || (hasTargets ? '<div class="ok">✓ Within your targets</div>' : '<div class="mute">No targets set for this tent.</div>')}
      <div class="${r.stale ? 'warn' : 'mute'}">${r.source}</div>` : '<div class="mute">No temperature or humidity yet.</div>'}
    ${hourStrip(t)}
    <div class="ptiles">${plants.map(plantTile).join('') || '<div class="mute">No plants in this tent.</div>'}</div>
    <div class="row quick">${plants.length ? ['Water', 'Height', 'Note'].map(k => btn('quick', k, k)).join('') : ''}${btn('editTent', 'Edit tent', t.id)}</div>
  </section>`;
}
function waterCard() {
  const fills = db.reservoirs.map(r => ({ r, f:fillStats(r.id) }));
  if (!fills.length) return '';
  return `<section class="card"><h2>Water since last fill</h2>${fills.map(({ r, f }) => {
    const pct = f?.every > 0 ? Math.min(100, Math.round(f.since / f.every * 100)) : 0, late = f?.every > 0 && f.since >= f.every;
    return `<div><div class="row between"><span>${esc(r.name)}</span><span class="${late ? 'warn' : 'mute'}">${f ? `${f.since} days${f.every > 0 ? ` of ~${f.every}` : ''}` : 'No fills logged'}</span></div>
      <span class="bar"><i style="width:${pct}%;background:${late ? 'var(--amber)' : '#2dd4bf'}"></i></span></div>`;
  }).join('')}${btn('tab', 'Open reservoirs', 'water')}</section>`;
}
function harvestCard(list) {
  if (!list.length) return '';
  return `<section class="card"><h2>Harvest countdown</h2><div class="list">${list.slice(0, 4).map(x => `<div class="item"><div>${esc(x.p.name)}<div class="mute">Estimated ${nice(x.w.from)} – ${nice(x.w.to)}</div></div><span class="big violet">${countdown(x.days)}${x.days > 0 ? '<span class="mute"> days</span>' : ''}</span></div>`).join('')}</div></section>`;
}

function dueList(date) {
  const due = dueOn(date);
  return due.map(d => `<div class="item"><div>${esc(d.routine.title)}<div class="mute">${d.plants.map(p => esc(p.name)).join(', ')}</div></div>${btn('done', 'Done', d.routine.id)}</div>`).join('') || '<div class="mute">Nothing due.</div>';
}
function logItem(l, showPlant) {
  const bits = [l.height !== '' && l.height != null && `${l.height} in`, logTemp(l) !== null && `${logTemp(l)}°F`, num(l.rh) !== null && `${l.rh}% RH`,
    num(l.ph) !== null && `pH ${l.ph}`, num(l.ec) !== null && `EC ${l.ec}`].filter(Boolean).join(' · ');
  const notes = [l.nutrients, l.notes, (l.trainingTags || []).join(', ')].filter(Boolean).join(' · ');
  return `<div class="item"><div>${esc(activity(l))}<div class="mute">${nice(l.date)}${showPlant ? ' · ' + esc(byId('plants', l.plantId)?.name || 'Removed plant') : ''}</div>
    ${bits ? `<div class="mute">${esc(bits)}</div>` : ''}${notes ? `<div class="mute" style="white-space:pre-line">${esc(notes)}</div>` : ''}</div>${btn('editLog', 'Edit', l.id)}</div>`;
}

// Calendar. The filter is a plant id, "t:" plus a tent id, or empty for everything.
function calPlants() {
  const f = ui.calFilter;
  if (!f) return db.plants;
  return db.plants.filter(p => f.startsWith('t:') ? p.tentId === f.slice(2) : p.id === f);
}
// What is coming up between two dates (today or later). Water and harvest dates are estimates.
function planned(plants, from, to) {
  const out = [], ids = new Set(plants.map(p => p.id));
  if (from < today()) from = today();
  for (let date = from; date <= to; date = addDays(date, 1)) {
    for (const d of dueOn(date)) {
      const names = d.plants.filter(p => ids.has(p.id)).map(p => p.name);
      if (names.length) out.push({ date, key:`r${d.routine.id}`, title:d.routine.title, sub:names.join(', ') });
    }
  }
  for (const r of db.reservoirs) {
    const f = fillStats(r.id);
    if (!(f?.every > 0) || !activePlants().some(p => ids.has(p.id) && plantReservoir(p)?.id === r.id)) continue;
    let date = addDays(f.last, Math.round(f.every));
    if (date < today()) date = today();
    if (date >= from && date <= to) out.push({ date, key:`w${r.id}`, title:`Refill ${r.name}`, sub:'Estimated from past fills' });
  }
  for (const p of plants) {
    const w = harvestWindow(p);
    if (!w) continue;
    for (const [date, title, k] of [[w.from, 'Harvest window opens', 'a'], [w.to, 'Harvest window closes', 'b']])
      if (date >= from && date <= to) out.push({ date, key:`h${k}${p.id}`, title, sub:`${p.name} (estimate)` });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
const inWindow = (plants, date) => plants.some(p => { const w = harvestWindow(p); return w && date >= w.from && date <= w.to; });
function monthGrid(first, dates, plants) {
  const ids = new Set(plants.map(p => p.id));
  const logged = new Set(db.logs.filter(l => !ui.calFilter || ids.has(l.plantId)).map(l => l.date));
  const plans = new Set(planned(plants, dates[0], dates[dates.length - 1]).map(e => e.date));
  const cells = Array(first.getDay()).fill('<span></span>');
  for (const date of dates) {
    const found = STAGES.filter(s => plants.some(p => phaseOn(p, date) === s));
    const fill = found.length ? `background:linear-gradient(90deg,${found.map((s, i) => `${PHASE[s]}4d ${i / found.length * 100}% ${(i + 1) / found.length * 100}%`).join(',')})` : '';
    const window_ = inWindow(plants, date);
    const label = [nice(date), found.join(' and '), window_ && 'estimated harvest window', logged.has(date) && 'has logs', plans.has(date) && 'has planned items'].filter(Boolean).join(', ');
    cells.push(`<button type="button" class="${date === today() ? 'today ' : ''}${window_ ? 'window' : ''}" data-act="day" data-id="${date}" aria-pressed="${date === ui.day}" aria-label="${esc(label)}" style="${fill}">${Number(date.slice(8))}<small>${logged.has(date) ? '<b class="ok">●</b>' : ''}${plans.has(date) ? '<b class="warn">○</b>' : ''}</small></button>`);
  }
  return `<div class="cal mute">${'SMTWTFS'.split('').map(x => `<span>${x}</span>`).join('')}</div><div class="cal swipe">${cells.join('')}</div>`;
}
function timeline(dates, plants) {
  const n = dates.length, pos = i => `${i / n * 100}%`;
  const runs = test => dates.reduce((all, date, i) => {
    const v = test(date), last = all[all.length - 1];
    if (v && last && last.v === v && last.end === i) last.end = i + 1;
    else if (v) all.push({ v, start:i, end:i + 1 });
    return all;
  }, []);
  const at = dates.indexOf(today()), sel = dates.indexOf(ui.day);
  const marks = (sel >= 0 ? `<i class="sel" style="left:${pos(sel)};width:${pos(1)}"></i>` : '') + (at >= 0 ? `<i class="now" style="left:${pos(at + .5)}"></i>` : '');
  const rows = plants.map(p => {
    const w = harvestWindow(p);
    const past = runs(d => phaseOn(p, d));
    const expected = runs(d => w && d > today() && d < w.from ? 'x' : w && d >= w.from && d <= w.to ? 'w' : null);
    if (!past.length && !expected.length) return '';
    const bar = (r, cls, c) => `<i class="${cls}" style="left:${pos(r.start)};width:${pos(r.end - r.start)};${c ? `background:${c}66;border-color:${c}` : ''}"></i>`;
    return `<div class="tl-row">${btn('plant', esc(p.name), p.id, 'tl-name')}<div class="track" data-month="${ui.month}" data-days="${n}">${past.map(r => bar(r, 'run', PHASE[r.v])).join('')}${expected.map(r => bar(r, r.v === 'w' ? 'window' : 'expected')).join('')}${marks}</div></div>`;
  }).join('');
  return `<div class="timeline swipe"><div class="tl-scale mute">${[1, 8, 15, 22, 29].filter(d => d <= n).map(d => `<span style="left:${pos(d - 1)}">${d}</span>`).join('')}</div>${rows || '<div class="mute">No plants in this month.</div>'}<div class="mute">Tap a bar to see that day.</div></div>`;
}
function upcomingCard(plants) {
  const seen = new Set();
  const list = planned(plants, today(), addDays(today(), 60)).filter(e => !seen.has(e.key) && seen.add(e.key)).slice(0, 8);
  return `<section class="card"><h2>Coming up</h2><div class="list">${list.map(e => `<button type="button" class="event" data-act="goDay" data-id="${e.date}"><span class="when"><b>${parseDay(e.date).getDate()}</b>${parseDay(e.date).toLocaleDateString(undefined, { month:'short' })}</span><span>${esc(e.title)}<span class="mute">${esc(e.sub)}</span></span><span class="mute">${e.date === today() ? 'Today' : `in ${daysBetween(today(), e.date)} d`}</span></button>`).join('') || '<div class="mute">Nothing planned in the next 60 days.</div>'}</div></section>`;
}
function dayClimate(date) {
  const got = window.dayReadings?.[date];
  if (!got) return '';
  const rows = db.tents.filter(t => !ui.calFilter || calPlants().some(p => p.tentId === t.id)).map(t => {
    const pts = got[t.id] || [];
    if (!pts.length) return '';
    const range = i => { const v = pts.map(p => p[i]); return `${Math.round(Math.min(...v))}–${Math.round(Math.max(...v))}`; };
    return `<div class="item"><div>${esc(t.name)}</div><span class="mute">${range(1)}°F · ${range(2)}% RH</span></div>`;
  }).join('');
  return rows ? `<h3>Temperature and humidity</h3><div class="list">${rows}</div>` : '';
}
function dayPanel(plants) {
  const date = ui.day, ids = new Set(plants.map(p => p.id));
  const logs = db.logs.filter(l => l.date === date && (!ui.calFilter || ids.has(l.plantId))).sort(newestFirst);
  const phases = plants.map(p => ({ p, s:phaseOn(p, date) })).filter(x => x.s);
  const plans = date > today() ? planned(plants, date, date) : planned(plants, date, date).filter(e => !e.key.startsWith('r'));
  const day = x => { const i = stageInfo(x.p, date); return i?.stage === x.s ? ` · day ${i.day}` : ''; };
  return `<section class="card" id="dayinfo">
    <div class="monthnav">${btn('stepDay', '‹', '-1', 'arrow')}<h2>${parseDay(date).toLocaleDateString(undefined, { weekday:'short', month:'short', day:'numeric' })}</h2>${btn('stepDay', '›', '1', 'arrow')}</div>
    ${date <= today() ? btn('newLog', '+ Log for this day', date, 'primary') : ''}
    ${date === today() ? `<h3>To do</h3><div class="list">${dueList(date)}</div>` : ''}
    ${plans.length ? `<h3>Planned</h3><div class="list">${plans.map(e => `<div class="item"><div>${esc(e.title)}<div class="mute">${esc(e.sub)}</div></div></div>`).join('')}</div>` : ''}
    ${phases.length ? `<h3>Plants</h3><div class="list">${phases.map(x => `<div class="item"><div>${esc(x.p.name)}</div><span class="tag" style="background:${PHASE[x.s]}33;border-color:${PHASE[x.s]}">${x.s}${day(x)}</span></div>`).join('')}</div>` : ''}
    ${dayClimate(date)}
    ${date <= today() ? `<h3>Logs</h3><div class="list">${logs.map(l => logItem(l, true)).join('') || '<div class="mute">No logs on this day.</div>'}</div>` : (plans.length ? '' : '<div class="mute">Nothing planned for this day.</div>')}
  </section>`;
}

const VIEWS = {
  home() {
    if (!db.plants.length && !db.tents.length) return `${head('Welcome')}<div class="card"><h2>Bring in your records</h2><div>Choose the JSON backup you exported from CultiBook.</div>${btn('import', 'Import backup', '', 'primary')}<div class="mute">Or add a tent under More to start fresh.</div></div>`;
    const alerts = attention(), due = dueOn(today()), upcoming = harvests();
    return `${head('Overview', `<span class="mute">${new Date().toLocaleDateString(undefined, { weekday:'short', month:'short', day:'numeric' })}</span>`)}
      ${kpis(alerts, due, upcoming[0])}${weekStrip()}
      <div class="columns">
        <div class="stack">${alerts.length ? `<section class="card alert"><h2 class="warn">Needs attention</h2>${alerts.map(a => `<div>${esc(a)}</div>`).join('')}</section>` : ''}
          <section class="card"><h2>To do today</h2><div class="list">${dueList(today())}</div></section>
          ${tentPanel()}</div>
        <div class="stack">${compare()}${waterCard()}${harvestCard(upcoming)}
          <section class="card"><h2>Recent logs</h2><div class="list">${[...db.logs].sort(newestFirst).slice(0, 4).map(l => logItem(l, true)).join('') || '<div class="mute">No logs yet.</div>'}</div></section></div>
      </div>`;
  },
  calendar() {
    const [y, m] = ui.month.split('-').map(Number);
    const first = new Date(y, m - 1, 1, 12), count = new Date(y, m, 0).getDate();
    const dates = Array.from({ length:count }, (_, i) => `${ui.month}-${String(i + 1).padStart(2, '0')}`);
    const plants = calPlants();
    const title = first.toLocaleDateString(undefined, { month:'long', year:'numeric' });
    const tents = db.tents.map(t => [`t:${t.id}`, t.name]);
    const option = ([value, name]) => `<option value="${esc(value)}" ${value === ui.calFilter ? 'selected' : ''}>${esc(name)}</option>`;
    window.loadDay?.(ui.day);
    return `${head('Calendar', btn('month', 'Today', '0'))}
      <div class="columns cal-cols">
        <div class="stack">
          <section class="card calcard">
            <div class="monthnav">${btn('month', '‹', '-1', 'arrow')}<h2 aria-live="polite">${title}</h2>${btn('month', '›', '1', 'arrow')}</div>
            <div class="seg">${[['month', 'Month'], ['timeline', 'Timeline']].map(([id, label]) => `<button type="button" data-act="calView" data-id="${id}" aria-pressed="${ui.calView === id}">${label}</button>`).join('')}</div>
            <label class="field">Show<select id="calfilter"><option value="">All plants</option><optgroup label="Tents">${tents.map(option).join('')}</optgroup><optgroup label="Plants">${db.plants.map(p => [p.id, p.name]).map(option).join('')}</optgroup></select></label>
            ${ui.calView === 'month' ? monthGrid(first, dates, plants) : timeline(dates, plants)}
            <div class="row legend mute">${STAGES.map(st => `<span><i style="background:${PHASE[st]}55;border-color:${PHASE[st]}"></i>${st}</span>`).join('')}<span><i class="window"></i>Harvest window (estimate)</span><span><b class="ok">●</b> Logged</span><span><b class="warn">○</b> Planned</span></div>
          </section>
        </div>
        <div class="stack">${dayPanel(plants)}${upcomingCard(plants)}</div>
      </div>`;
  },
  plants() {
    const p = ui.plant && byId('plants', ui.plant);
    if (p) {
      const s = stageInfo(p), logs = logsFor(p.id), w = harvestWindow(p), res = plantReservoir(p);
      const facts = [['Strain', p.strain], ['Tent', byId('tents', p.tentId)?.name], ['Medium', p.medium], ['Source', p.sourceType], ['Reservoir', res?.name],
        ['Started', nice(p.startDate)], ['Veg from', nice(p.vegStartDate)], ['Flower from', nice(p.flowerStartDate)],
        ['Harvest estimate', w && `${nice(w.from)} – ${nice(w.to)}`], ['Notes', p.notes]].filter(f => f[1]);
      return `${head(esc(p.name), btn('back', 'All plants') + btn('editPlant', 'Edit', p.id) + btn('logPlant', '+ Log', p.id, 'primary'))}
        <div class="grid"><section class="card"><h2>${s ? `${esc(s.stage)}, day ${s.day}` : esc(p.stage)}</h2><div class="list">${facts.map(f => `<div class="item"><span class="mute">${f[0]}</span><div>${esc(f[1])}</div></div>`).join('')}</div></section>
        <section class="card"><h2>Height</h2>${chart(series(logs, l => num(l.height)), 'in', 'Height')}<h2>Leaf VPD</h2>${chart(series(logs, l => leafVpd(logTemp(l), l.rh)), 'kPa', 'VPD')}</section></div>
        <section class="card"><h2>History (${logs.length})</h2><div class="list">${logs.map(l => logItem(l)).join('') || '<div class="mute">No logs yet.</div>'}</div></section>`;
    }
    const list = db.plants.filter(x => (x.stage === 'Harvested') === ui.showHarvested);
    return `${head('Plants', btn('toggleHarvested', ui.showHarvested ? 'Show active' : 'Show harvested') + btn('editPlant', '+ Plant', '', 'primary'))}
      <div class="grid">${list.map(x => { const s = stageInfo(x); return `<section class="card"><div class="row between"><h2>${esc(x.name)}</h2><span class="tag">${s ? `${esc(s.stage)} · ${s.day}` : esc(x.stage)}</span></div><div class="mute">${esc([x.strain, byId('tents', x.tentId)?.name].filter(Boolean).join(' · '))}</div>${btn('plant', 'Open', x.id)}</section>`; }).join('') || empty('No plants here yet.')}</div>`;
  },
  water() {
    return `${head('Reservoirs', btn('editReservoir', '+ Reservoir', '', 'primary'))}<div class="grid">${db.reservoirs.map(r => {
      const f = fillStats(r.id), plants = activePlants().filter(p => plantReservoir(p)?.id === r.id);
      return `<section class="card"><div class="row between"><h2><span class="dot" style="background:${color(r.color)}"></span> ${esc(r.name)}</h2>${btn('editReservoir', 'Edit', r.id)}</div><div class="mute">${esc(r.capacity)}</div>
        ${f ? `<div><span class="big">${f.since}</span> days since fill</div><div class="mute">Last ${nice(f.last)} ${esc(f.volume)}${f.every !== null ? ` · usually every ${f.every} days` : ''}</div>` : '<div class="mute">No fills logged.</div>'}
        <div class="mute">${plants.map(p => esc(p.name)).join(', ') || 'No plants connected.'}</div>${plants.length ? btn('fill', '+ Log fill', r.id) : ''}</section>`;
    }).join('') || empty('No reservoirs yet.')}</div>`;
  },
  harvests() {
    const list = db.plants.filter(p => p.stage === 'Harvested' || p.stage === 'Drying/Curing');
    return `${head('Harvests')}<div class="grid">${list.map(p => {
      const wet = num(p.wetWeight), dry = num(p.dryWeight), unit = esc(p.weightUnit || 'g');
      return `<section class="card"><div class="row between"><h2>${esc(p.name)}</h2>${btn('editPlant', 'Edit', p.id)}</div><div class="mute">${esc(p.strain)} · ${nice(p.harvestDate) || esc(p.stage)}</div>
        <div class="row between"><div><div class="big">${wet ?? '—'}</div><div class="mute">Wet ${unit}</div></div><div><div class="big">${dry ?? '—'}</div><div class="mute">Dry ${unit}</div></div><div><div class="big ok">${wet && dry ? Math.round(dry / wet * 100) + '%' : '—'}</div><div class="mute">Retained</div></div></div>
        <div class="mute">${esc([p.cureNotes, p.dryCureNotes].filter(Boolean).join(' · '))}</div></section>`;
    }).join('') || empty('When a plant is marked Harvested or Drying/Curing it appears here.')}</div>`;
  },
  more() {
    const group = (title, list, act, sub) => `<section class="card"><div class="row between"><h2>${title}</h2>${btn(act, '+ Add')}</div><div class="list">${db[list].map(x => `<div class="item"><div>${esc(x.name || x.title)}<div class="mute">${esc(sub(x))}</div></div>${btn(act, 'Edit', x.id)}</div>`).join('') || '<div class="mute">None yet.</div>'}</div></section>`;
    return `${head('More')}<section class="card"><h2>Your data</h2>${window.accountRow ? accountRow() : '<div class="mute">This test version saves only in this browser. Keep logging real entries in your old app for now.</div>'}
      <div class="row">${btn('export', 'Export backup', '', 'primary')}${btn('import', 'Import backup')}${btn('csv', 'Export logs CSV')}</div>
      <div class="mute">${db.tents.length} tents · ${db.plants.length} plants · ${db.logs.length} logs · ${db.reservoirs.length} reservoirs</div></section>
      <div class="grid">${group('Tents', 'tents', 'editTent', t => byId('reservoirs', t.reservoirId)?.name || '')}
      ${group('Routines', 'routines', 'editRoutine', r => r.ruleType === 'FLOWER_DAY' ? `Flower day ${r.flowerDay}` : r.ruleType === 'DAILY_CURE' ? 'Daily while curing' : `Every ${r.intervalDays} days`)}
      ${group('Feed recipes', 'recipes', 'editRecipe', r => r.notes || '')}
      ${group('Strains', 'strains', 'editStrain', s => s.notes || '')}
      ${group('Inventory', 'inventory', 'editInventory', i => [i.brand, i.containerSize, i.status].filter(Boolean).join(' · '))}</div>`;
  }
};

function render() {
  document.getElementById('nav').innerHTML = '<span class="brand">CultiBook</span>' +
    TABS.map(([id, label]) => `<button type="button" data-act="tab" data-id="${id}" ${ui.view === id ? 'aria-current="page"' : ''}>${label}</button>`).join('') +
    btn('newLog', '+ Log', today(), 'primary');
  const view = document.getElementById('view');
  view.className = 'stack';
  const gate = window.gate?.();
  document.getElementById('nav').hidden = !!gate;
  view.innerHTML = gate || VIEWS[ui.view]();
}
