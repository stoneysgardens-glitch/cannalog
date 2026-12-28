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
    const out = tentAlerts(t, r).map(a => ({ text:`${t.name}: ${a}`, tent:t.id, metric:a.startsWith('VPD') ? 'vpd' : 'temp' }));
    if (r.stale) out.push({ text:`${t.name}: no new controller reading for over 90 minutes`, tent:t.id, metric:'temp' });
    return out;
  });
}
const harvests = () => activePlants().map(p => ({ p, w:harvestWindow(p) })).filter(x => x.w)
  .map(x => ({ ...x, days:daysBetween(today(), x.w.from) })).sort((a, b) => a.days - b.days);
const countdown = days => days === null ? '—' : days > 0 ? `~${days}` : 'Now';

// What a tent's controller (or log) says on a metric, for checking against targets.
const TARGET = { temp:['tempMin', 'tempMax'], vpd:['vpdMin', 'vpdMax'] };
const hasTargets = t => [t.tempMin, t.tempMax, t.vpdMin, t.vpdMax].some(v => num(v) !== null);
const TENT_COLORS = ['#7cf5c4', '#a78bfa', '#ffc46b'], TENT_DASH = ['', '7 5', '2 4'];
const homeTent = () => byId('tents', ui.tent) || db.tents[0];

function kpis(alerts, due, next) {
  const tile = (id, value, label, cls) => `<button type="button" class="kpi ${cls}" data-act="kpi" data-id="${id}" aria-pressed="${ui.kpi === id}"><span class="big">${value}</span><span>${label}</span></button>`;
  const growing = activePlants();
  const stages = STAGES.map(s => [s, growing.filter(p => (stageInfo(p)?.stage || p.stage) === s).length]).filter(x => x[1]);
  const details = {
    grow:(db.tents.map(t => `${growing.filter(p => p.tentId === t.id).length} in ${t.name}`).join(', ') || 'No tents yet.') +
      (stages.length ? `: ${stages.map(([s, n]) => `${n} ${s.toLowerCase()}`).join(', ')}.` : ''),
    alert:alerts.map(a => a.text).join('. ') || 'Nothing is out of range.',
    due:due.length ? `Still to do: ${due.map(d => d.routine.title).join(', ')}.` : 'Everything due today is done.',
    harv:next ? `${next.p.name} could be ready from ${nice(next.w.from)}. This is an estimate from its flower time.` : 'No plants in flower with a flower date.'
  };
  const jump = ui.kpi === 'alert' && alerts.length ? btn('showAlert', 'Show it on the chart', alerts[0].tent + '|' + alerts[0].metric, 'warnbtn') : '';
  return `<div class="stack tight"><div class="kpis">${tile('grow', growing.length, 'Growing', 'ok')}${tile('alert', alerts.length, alerts.length === 1 ? 'Alert' : 'Alerts', alerts.length ? 'warn' : '')}${tile('due', due.length, 'Due today', '')}${tile('harv', countdown(next ? next.days : null), 'Days to cut', 'violet')}</div>
    ${ui.kpi ? `<div class="detail stack tight"><div>${esc(details[ui.kpi])}</div>${jump}</div>` : ''}</div>`;
}
function weekStrip() {
  const days = Array.from({ length:7 }, (_, i) => addDays(today(), i - 6));
  const pick = days.includes(ui.weekDay) ? ui.weekDay : today();
  const logs = db.logs.filter(l => l.date === pick);
  const kinds = [...new Set(logs.map(activity))];
  const growing = STAGES.slice(0, 4).map(s => [s, db.plants.filter(p => phaseOn(p, pick) === s).length]).filter(x => x[1]);
  const note = `${nice(pick)}: ${logs.length ? `${logs.length} ${logs.length === 1 ? 'log' : 'logs'} (${kinds.join(', ')}).` : pick === today() ? 'Nothing logged yet today.' : 'Nothing logged.'}` +
    (growing.length ? ` Growing: ${growing.map(([s, n]) => `${n} ${s.toLowerCase()}`).join(', ')}.` : '');
  return `<div class="stack tight"><div class="week">${days.map(date => {
    const found = STAGES.filter(s => db.plants.some(p => phaseOn(p, date) === s));
    const logged = db.logs.some(l => l.date === date);
    const fill = found.length ? `linear-gradient(90deg,${found.map((s, i) => `${PHASE[s]} ${i / found.length * 100}% ${(i + 1) / found.length * 100}%`).join(',')})` : 'transparent';
    return `<button type="button" data-act="weekDay" data-id="${date}" class="${date === today() ? 'now' : ''}" aria-pressed="${date === pick}" aria-label="${nice(date)}${logged ? ', has logs' : ''}"><small>${parseDay(date).toLocaleDateString(undefined, { weekday:'narrow' })}</small>${parseDay(date).getDate()}<i style="background:${fill}"></i><small class="ok">${logged ? '●' : '&nbsp;'}</small></button>`;
  }).join('')}</div>
    <div class="row between daynote"><span class="mute">${esc(note)}</span>${btn('openDay', 'Open day', pick, 'small')}</div></div>`;
}
// The tent's own readings: controller feed if there is one, else the newest log.
function tentStatus(t) {
  const r = current(t), alerts = r ? tentAlerts(t, r) : [];
  if (!r) return { r, text:'No readings yet', cls:'mute', alerts };
  if (r.stale) return { r, text:'No new reading for 90+ min', cls:'warn', alerts };
  if (alerts.length) return { r, text:alerts[0].split(' is ')[0] + ' out of range', cls:'warn', alerts };
  return { r, text:hasTargets(t) ? 'In range' : 'No targets set', cls:hasTargets(t) ? 'ok' : 'mute', alerts };
}
function rightNow() {
  if (!db.tents.length) return '';
  const focus = homeTent();
  return `<section class="card"><div class="row between"><h2>Right now</h2><span class="mute">Tap a tent to focus it</span></div>
    <div class="ttiles">${db.tents.map(t => {
      const { r, text, cls } = tentStatus(t), warn = cls === 'warn';
      const c = warn ? 'var(--amber)' : color(t.color);
      return `<button type="button" class="ttile ${warn ? 'alert' : ''}" data-act="tentTab" data-id="${esc(t.id)}" aria-pressed="${t.id === focus.id}" style="--tc:${color(t.color)}">
        <b class="row"><span class="dot" style="background:${color(t.color)}"></span>${esc(t.name)}</b>
        <span class="row nowrap"><span class="ring small" style="--p:${Math.min(100, (r?.vpd || 0) / 2 * 100)};--c:${c}"><span><b>${r?.vpd ?? '—'}</b><small>VPD</small></span></span>
        <span class="stack none"><span class="mid">${fmtVal('temp', r?.temp)}°F</span><span class="mute">${r?.rh == null ? '—' : Math.round(r.rh)}% RH</span></span></span>
        <span class="${cls} strong">${esc(text)}</span><small class="mute">${r ? esc(r.source) : 'Log a reading or connect a controller'}</small></button>`;
    }).join('')}</div></section>`;
}
// Every routine due today, with whether it has been ticked off.
function todayList() {
  const date = today();
  const open = new Set(dueOn(date).map(d => d.routine.id));
  const ticked = db.completedRoutines.filter(c => c.date === date && !c.undone).map(c => byId('routines', c.routineId)).filter(Boolean);
  return [...dueOn(date).map(d => ({ r:d.routine, plants:d.plants, done:false })), ...ticked.filter(r => !open.has(r.id)).map(r => ({ r, plants:[], done:true }))];
}
function todayCard(items) {
  const done = items.filter(x => x.done).length;
  return `<section class="card"><div class="row between"><h2>To do today</h2><span class="mute">${items.length ? `${done} of ${items.length} done` : ''}</span></div>
    ${items.length ? `<span class="bar thin"><i style="width:${done / items.length * 100}%;background:linear-gradient(90deg,var(--mint),var(--violet))"></i></span>` : ''}
    ${items.map(x => `<button type="button" class="task" data-act="${x.done ? 'undone' : 'done'}" data-id="${esc(x.r.id)}" aria-pressed="${x.done}"><span class="box">${x.done ? '✓' : ''}</span><span class="stack none${x.done ? ' faded' : ''}"><span>${esc(x.r.title)}</span><span class="mute">${x.done ? 'Done' : esc(x.plants.map(p => p.name).join(', '))}</span></span></button>`).join('') || '<div class="mute">Nothing due today.</div>'}</section>`;
}
// The 24 hours, oldest first: each hour's average of the given value, or null.
function hourly(t, value) {
  const feed = feedFor(t.id), now = Date.now() / 1000;
  return Array.from({ length:24 }, (_, i) => {
    const vals = feed.filter(p => Math.min(23, Math.floor((now - p[0]) / 3600)) === 23 - i).map(value).filter(v => v !== null);
    return vals.length ? Number((vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(2)) : null;
  });
}
const fmtVal = (m, v) => v === null || v === undefined ? '—' : m === 'vpd' ? Number(v).toFixed(2) : String(Math.round(v * 10) / 10);
function climateCard() {
  if (!db.tents.length) return '';
  const focus = homeTent(), m = ui.metric, [mname, unit, value] = METRICS[m];
  const sets = db.tents.map((t, i) => ({ t, c:TENT_COLORS[i % 3], dash:TENT_DASH[i % 3], on:t.id === focus.id,
    pts:feedFor(t.id).map(p => [p[0], value(p)]).filter(p => p[1] !== null), hours:hourly(t, value) }));
  const all = sets.flatMap(s => s.pts);
  const keys = TARGET[m], band = keys && [num(focus[keys[0]]), num(focus[keys[1]])];
  let body = '<div class="mute">The chart starts once your controllers have sent two readings.</div>', hourBits = '';
  if (all.length > 1) {
    const now = Date.now() / 1000, x0 = now - 86400;
    const ys = [...all.map(p => p[1]), ...(band || []).filter(v => v !== null)];
    let lo = Math.min(...ys), hi = Math.max(...ys);
    const pad = (hi - lo) * 0.12 || 1; lo -= pad; hi += pad;
    const X = s => (4 + 312 * (s - x0) / 86400).toFixed(1), Y = v => (132 - 122 * (v - lo) / (hi - lo)).toFixed(1);
    const bandSvg = band && (band[0] !== null || band[1] !== null) ? (() => {
      const top = Y(band[1] ?? hi), bottom = Y(band[0] ?? lo);
      return `<rect x="0" width="320" y="${top}" height="${Math.max(0, bottom - top).toFixed(1)}" fill="rgba(124,245,196,.11)"/>`;
    })() : '';
    const hour = ui.hour ?? 23, hx = (4 + 312 * hour / 23).toFixed(1);
    body = `<svg class="chart tall" viewBox="0 0 320 140" preserveAspectRatio="none" role="img" aria-label="${mname} over the last 24 hours for each tent">${bandSvg}${[...sets].sort((a, b) => a.on - b.on).map(s => s.pts.length > 1
      ? `<path d="M${s.pts.map(p => `${X(p[0])} ${Y(p[1])}`).join('L')}" fill="none" stroke="${s.c}" stroke-width="${s.on ? 3 : 2}" opacity="${s.on ? 1 : 0.4}" stroke-dasharray="${s.dash}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`
      : s.pts.length ? `<path d="M${X(s.pts[0][0])} ${Y(s.pts[0][1])}h.1" stroke="${s.c}" stroke-width="8" stroke-linecap="round" vector-effect="non-scaling-stroke"/>` : '').join('')}
      <line id="scrubline" x1="${hx}" x2="${hx}" y1="0" y2="140" stroke="#fff" stroke-opacity=".7" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>
      <label for="scrub" class="mute">Slide to read any hour</label>
      <input id="scrub" type="range" min="0" max="23" step="1" value="${hour}">
      <div class="row between mute"><span>24 h ago</span><span>Now</span></div>
      ${band && (band[0] !== null || band[1] !== null) ? `<div class="mute">Shaded: your ${esc(focus.name)} target, ${band[0] ?? '…'} to ${band[1] ?? '…'}${unit}</div>` : `<div class="mute">No ${mname.toLowerCase()} target set for ${esc(focus.name)}.</div>`}`;
    // Hour by hour for the focused tent.
    const fs = sets.find(s => s.on), vals = fs.hours.filter(v => v !== null), scored = hasTargets(focus);
    const ht = hourly(focus, p => p[1]), hh = hourly(focus, p => p[2]);
    const okHour = i => ht[i] === null ? null : tentAlerts(focus, { temp:ht[i], vpd:leafVpd(ht[i], hh[i]) }).length === 0;
    const marks = Array.from({ length:24 }, (_, i) => fs.hours[i] === null ? '' : !scored ? 'data' : okHour(i) ? 'in' : 'out');
    const known = marks.filter(Boolean).length, inr = marks.filter(x => x === 'in').length;
    const score = scored ? `In range ${inr} of ${known} h` : 'Set targets to score';
    hourBits = vals.length ? `<div class="row between"><h3 style="color:${fs.c}">${esc(focus.name)}, hour by hour</h3><span class="mute">${score}</span></div>
      <div class="hours" role="img" aria-label="${esc(focus.name)}, last 24 hours, ${score}">${marks.map((c, i) => `<i class="${c}${i === hour ? ' sel' : ''}"></i>`).join('')}</div>
      <div class="three"><div><div class="mid">${fmtVal(m, Math.max(...vals))}${unit}</div><div class="mute">High</div></div><div><div class="mid">${fmtVal(m, Math.min(...vals))}${unit}</div><div class="mute">Low</div></div><div><div class="mid">${fmtVal(m, Math.max(...vals) - Math.min(...vals))}${m === 'temp' ? '°' : m === 'hum' ? '%' : ''}</div><div class="mute">Swing</div></div></div>` : '';
    window.scrubData = { unit, m, sets:sets.map(s => ({ id:s.t.id, hours:s.hours })) };
  }
  const hour = ui.hour ?? 23;
  return `<section class="card"><div class="row between"><h2>Climate, last 24 h</h2><span class="mute">From your controllers</span></div>
    <div class="seg">${Object.entries(METRICS).map(([k, mm]) => `<button type="button" data-act="metric" data-id="${k}" aria-pressed="${m === k}">${mm[0]}</button>`).join('')}</div>
    <div class="row legend-now"><b id="scrubwhen">${all.length < 2 || hour === 23 ? 'Now' : `${23 - hour} h ago`}</b>${sets.map(s => `<span style="color:${s.c}">${s.dash ? '┅' : '━'} ${esc(s.t.name)} <span id="scrub_${esc(s.t.id)}">${s.pts.length ? fmtVal(m, s.hours[hour] ?? s.pts.at(-1)[1]) + unit : 'no data'}</span></span>`).join('')}</div>
    ${body}${hourBits}</section>`;
}
// Move the chart's marker without redrawing the page, so the slider keeps working while dragged.
function scrubTo(hour) {
  ui.hour = hour;
  const d = window.scrubData, x = (4 + 312 * hour / 23).toFixed(1), line = document.getElementById('scrubline');
  if (line) { line.setAttribute('x1', x); line.setAttribute('x2', x); }
  const when = document.getElementById('scrubwhen');
  if (when) when.textContent = hour === 23 ? 'Now' : `${23 - hour} h ago`;
  d?.sets.forEach(s => { const el = document.getElementById('scrub_' + s.id); if (el) el.textContent = s.hours[hour] === null ? '—' : fmtVal(d.m, s.hours[hour]) + d.unit; });
  document.querySelectorAll('.hours i').forEach((el, i) => el.classList.toggle('sel', i === hour));
}
function plantTile(p, sel) {
  const s = stageInfo(p), w = harvestWindow(p);
  const pct = w && s ? Math.min(100, Math.round(s.day / daysBetween(p.flowerStartDate, w.from) * 100)) : null;
  const c = PHASE[s?.stage] || PHASE.Seedling;
  return `<button type="button" class="ptile" data-act="homePlant" data-id="${esc(p.id)}" aria-pressed="${sel}" style="border-top-color:${c}"><b>${esc(p.name)}</b><span class="mute">${s ? `${esc(s.stage)} · day ${s.day}` : esc(p.stage)}</span>${pct === null ? '' : `<span class="bar" title="Flower progress, estimated"><i style="width:${pct}%;background:${c}"></i></span>`}</button>`;
}
function plantNote(p) {
  const s = stageInfo(p), w = harvestWindow(p), last = logsFor(p.id)[0];
  return [s && `${s.stage} day ${s.day}.`, last ? `Last log ${nice(last.date)}: ${activity(last)}${last.notes ? ', ' + last.notes : ''}.` : 'No logs yet.',
    w && `Could be ready ${nice(w.from)} to ${nice(w.to)} (estimate).`].filter(Boolean).join(' ');
}
function focusCard() {
  const t = homeTent();
  if (!t) return '';
  const plants = activePlants().filter(p => p.tentId === t.id);
  const sel = plants.find(p => p.id === ui.homePlant) || plants[0];
  return `<section class="card"><div class="row between"><h2>${esc(t.name)} plants</h2><span class="mute">${plants.length} ${plants.length === 1 ? 'plant' : 'plants'}</span></div>
    <div class="ptiles">${plants.map(p => plantTile(p, p === sel)).join('') || '<div class="mute">No plants in this tent.</div>'}</div>
    ${sel ? `<div class="detail stack tight"><div class="row between"><b>${esc(sel.name)}</b>${btn('plant', 'Open plant', sel.id, 'small')}</div><div class="mute">${esc(plantNote(sel))}</div></div>
    <div class="three">${['Water', 'Height', 'Note'].map(k => btn('quick', k, k)).join('')}</div>` : ''}
    <div class="row">${btn('logTent', 'Log whole tent', t.id, 'small')}${btn('editTent', 'Edit tent', t.id, 'small')}</div></section>`;
}
function waterCard() {
  const fills = db.reservoirs.map(r => ({ r, f:fillStats(r.id) }));
  if (!fills.length) return '';
  return `<section class="card"><h2>Water since last fill</h2>${fills.map(({ r, f }) => {
    const pct = f?.every > 0 ? Math.min(100, Math.round(f.since / f.every * 100)) : 0, late = f?.every > 0 && f.since >= f.every;
    const tents = db.tents.filter(t => t.reservoirId === r.id).map(t => t.name).join(', ');
    return `<div class="row nowrap"><div class="grow"><div class="row between"><span>${esc(r.name)}</span><span class="${late ? 'warn' : 'mute'}">${f ? `${f.since} days${f.every > 0 ? ` of ~${f.every}` : ''}` : 'No fills logged'}</span></div>
      <span class="bar"><i style="width:${pct}%;background:${late ? 'var(--amber)' : '#2dd4bf'}"></i></span>${tents ? `<small class="mute">${esc(tents)}</small>` : ''}</div>${btn('fill', 'Log fill', r.id, 'small')}</div>`;
  }).join('')}</section>`;
}
function harvestCard(list) {
  if (!list.length) return '';
  return `<section class="card"><div class="row between"><h2>Harvest countdown</h2><span class="mute">Estimates</span></div>${list.slice(0, 4).map(x => {
    const s = stageInfo(x.p), pct = s ? Math.min(100, Math.round(s.day / daysBetween(x.p.flowerStartDate, x.w.from) * 100)) : 0;
    return `<button type="button" class="hrow" data-act="homePlant" data-id="${esc(x.p.id)}"><span class="row between"><span>${esc(x.p.name)}</span><span class="mid violet">${countdown(x.days)}${x.days > 0 ? '<span class="mute"> days</span>' : ''}</span></span>
      <span class="bar thin"><i style="width:${pct}%;background:#c084fc"></i></span><small class="mute">Window ${nice(x.w.from)} – ${nice(x.w.to)}</small></button>`;
  }).join('')}</section>`;
}
function liveBadge() {
  if (!db.tents.length) return '';
  const live = db.tents.filter(t => { const last = feedFor(t.id).at(-1); return last && Date.now() / 1000 - last[0] < 5400; }).length;
  const text = !live ? 'No live controller data' : live === db.tents.length ? (live === 1 ? 'Controller live' : `${live === 2 ? 'Both' : 'All'} controllers live`) : `${live} of ${db.tents.length} controllers live`;
  return `<span class="live ${live ? 'on' : ''}"><i></i>${text}</span>`;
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
    const alerts = attention(), items = todayList(), upcoming = harvests();
    const due = items.filter(x => !x.done).map(x => ({ routine:x.r }));
    return `<div class="row between home-head"><div><div class="mute">${new Date().toLocaleDateString(undefined, { weekday:'short', month:'short', day:'numeric' })}</div><h1>Overview</h1></div>${liveBadge()}</div>
      <div class="home-top">${kpis(alerts, due, upcoming[0])}${weekStrip()}</div>
      <div class="home-grid">
        <div class="stack">${rightNow()}${todayCard(items)}</div>
        <div class="stack">${climateCard()}${focusCard()}</div>
        <div class="stack">${waterCard()}${harvestCard(upcoming)}
          <section class="card"><h2>Latest logs</h2><div class="list">${[...db.logs].sort(newestFirst).slice(0, 4).map(l => logItem(l, true)).join('') || '<div class="mute">No logs yet.</div>'}</div></section></div>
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
