// Screens. Every value from your data goes through esc() before it reaches the page.
const ui = { view:'home', plant:null, month:today().slice(0, 7), day:today(), span:1, calPlant:'', showHarvested:false };
const PHASE = { Seedling:'#86efac', Vegetative:'#38bdf8', Flowering:'#c084fc', 'Drying/Curing':'#fbbf24', Harvested:'#fb7185' };
const TABS = [['home','Home'],['calendar','Calendar'],['plants','Plants'],['water','Water'],['harvests','Harvests'],['more','More']];

const btn = (act, label, id = '', cls = '') => `<button type="button" class="${cls}" data-act="${act}" data-id="${esc(id)}">${label}</button>`;
const head = (title, actions = '') => `<div class="row between"><h1>${title}</h1><div class="row">${actions}</div></div>`;
const empty = text => `<div class="card mute">${text}</div>`;

function chart(points, unit, label) {
  if (points.length < 2) return `<div class="mute">Log ${label.toLowerCase()} on two days to see a trend.</div>`;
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

function liveBlock(feed, last) {
  const mins = Math.max(0, Math.round((Date.now() / 1000 - last[0]) / 60));
  const age = mins < 60 ? `${mins} min ago` : `${Math.floor(mins / 60)} h ago`;
  return `<div class="${mins > 90 ? 'warn' : 'mute'}">From your controller, ${age}</div>
    <h3>Temperature, last 24 h</h3>${chart(feed.map(p => ({ x:p[0], y:p[1] })), '°F', 'Temperature')}
    <h3>Humidity, last 24 h</h3>${chart(feed.map(p => ({ x:p[0], y:p[2] })), '%', 'Humidity')}`;
}
function tentCard(t) {
  const feed = (window.readings?.[t.id] || []).filter(p => p[0] > Date.now() / 1000 - 86400), last = feed.at(-1);
  const r = last ? { date:fmt(new Date(last[0] * 1000)), temp:last[1], rh:last[2], vpd:leafVpd(last[1], last[2]) } : tentReading(t.id), plants = db.plants.filter(p => p.tentId === t.id && p.stage !== 'Harvested');
  const alerts = r ? tentAlerts(t, r) : [], hasTargets = [t.tempMin, t.tempMax, t.vpdMin, t.vpdMax].some(v => num(v) !== null);
  const c = alerts.length ? 'var(--amber)' : 'var(--mint)';
  return `<section class="card">
    <div class="row between"><h2><span class="dot" style="background:${color(t.color)}"></span> ${esc(t.name)}</h2>${btn('editTent', 'Edit', t.id)}</div>
    ${r ? `<div class="ringwrap"><div class="ring" style="--p:${Math.min(100, (r.vpd || 0) / 2 * 100)};--c:${c}"><div><span class="big">${r.vpd ?? '—'}</span><span class="mute">VPD kPa</span></div></div>
      <div><div class="big">${r.temp ?? '—'}°F</div><div class="mute">Temperature</div></div><div><div class="big">${r.rh ?? '—'}%</div><div class="mute">Humidity</div></div></div>
      ${alerts.map(a => `<div class="warn">! ${esc(a)}</div>`).join('') || (hasTargets ? '<div class="ok">✓ Within your targets</div>' : '<div class="mute">No targets set for this tent.</div>')}
      ${last ? liveBlock(feed, last) : `<div class="mute">Last reading logged ${nice(r.date)}</div>`}` : '<div class="mute">No temperature or humidity logged yet.</div>'}
    <div class="list">${plants.map(p => { const s = stageInfo(p); return `<div class="item"><div>${esc(p.name)}<div class="mute">${s ? `${esc(s.stage)}, day ${s.day}` : esc(p.stage)}</div></div>${btn('plant', 'Open', p.id)}</div>`; }).join('') || '<div class="mute">No plants in this tent.</div>'}</div>
    ${plants.length ? btn('logTent', '+ Log this tent', t.id) : ''}
  </section>`;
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

const VIEWS = {
  home() {
    if (!db.plants.length && !db.tents.length) return `${head('Welcome')}<div class="card"><h2>Bring in your records</h2><div>Choose the JSON backup you exported from CultiBook.</div>${btn('import', 'Import backup', '', 'primary')}<div class="mute">Or add a tent under More to start fresh.</div></div>`;
    return `${head('Your tents')}<div class="grid">${db.tents.map(tentCard).join('')}</div>
      <div class="grid"><section class="card"><h2>Due today</h2><div class="list">${dueList(today())}</div></section>
      <section class="card"><h2>Recent logs</h2><div class="list">${[...db.logs].sort(newestFirst).slice(0, 5).map(l => logItem(l, true)).join('') || '<div class="mute">No logs yet.</div>'}</div></section></div>`;
  },
  calendar() {
    const [y, m] = ui.month.split('-').map(Number);
    const chosen = byId('plants', ui.calPlant);
    const plants = chosen ? [chosen] : db.plants;
    const logged = new Set(db.logs.filter(l => !chosen || l.plantId === chosen.id).map(l => l.date));
    // Longer views end on the chosen month, so they look back over the grow.
    const months = Array.from({ length:ui.span }, (_, i) => new Date(y, m - ui.span + i, 1, 12));
    const month = first => {
      const key = fmt(first).slice(0, 7), count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
      const cells = Array(first.getDay()).fill('<span></span>');
      for (let d = 1; d <= count; d++) {
        const date = `${key}-${String(d).padStart(2, '0')}`;
        const found = STAGES.filter(s => plants.some(p => phaseOn(p, date) === s));
        const fill = found.length ? `background:linear-gradient(90deg,${found.map((s, i) => `${PHASE[s]} ${i / found.length * 100}% ${(i + 1) / found.length * 100}%`).join(',')})` : '';
        cells.push(`<button type="button" class="${found.length ? 'phase' : ''}${date === today() ? ' today' : ''}" data-act="day" data-id="${date}" aria-pressed="${date === ui.day}" aria-label="${nice(date)}${found.length ? ', ' + found.join(' and ') : ''}${logged.has(date) ? ', has logs' : ''}" style="${fill}">${d}<small>${logged.has(date) ? '●' : ''}</small></button>`);
      }
      return `<section class="card"><h3>${first.toLocaleDateString(undefined, { month:'long', year:'numeric' })}</h3><div class="cal mute">${'SMTWTFS'.split('').map(x => `<span>${x}</span>`).join('')}</div><div class="cal">${cells.join('')}</div></section>`;
    };
    const logs = db.logs.filter(l => l.date === ui.day && (!chosen || l.plantId === chosen.id)).sort(newestFirst);
    const phases = plants.map(p => ({ p, s:phaseOn(p, ui.day) })).filter(x => x.s);
    return `${head('Calendar', btn('month', '‹', String(-ui.span)) + btn('month', 'Today', '0') + btn('month', '›', String(ui.span)))}
      <div class="row">${[1, 3, 6, 12].map(n => `<button type="button" data-act="span" data-id="${n}" aria-pressed="${ui.span === n}">${n} mo</button>`).join('')}</div>
      <label class="field">Show<select id="calplant"><option value="">All plants</option>${db.plants.map(p => `<option value="${esc(p.id)}" ${p.id === ui.calPlant ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <div class="row mute">${STAGES.map(s => `<span><span class="dot" style="background:${PHASE[s]}"></span> ${s}</span>`).join('')}<span>● Logged</span></div>
      <div class="months${ui.span > 1 ? ' many' : ''}">${months.map(month).join('')}</div>
      <section class="card" id="dayinfo"><div class="row between"><h2>${nice(ui.day)}</h2>${btn('newLog', '+ Log', ui.day)}</div>
      <div class="list">${phases.map(x => `<div class="item"><div>${esc(x.p.name)}</div><span class="tag"><span class="dot" style="background:${PHASE[x.s]}"></span> ${x.s}</span></div>`).join('') || '<div class="mute">No plants were growing on this day.</div>'}</div>
      ${ui.day === today() ? `<h3>Due</h3><div class="list">${dueList(ui.day)}</div>` : ''}
      <h3>Logs</h3><div class="list">${logs.map(l => logItem(l, true)).join('') || '<div class="mute">No logs on this day.</div>'}</div></section>`;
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
