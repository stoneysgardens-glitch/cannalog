// Forms, actions and startup.
const sheet = document.getElementById('sheet');
let toastTimer;
function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.textContent = '', 3500);
}

// A field is [key, label, type, options]. Options are strings or [value, label].
function fieldHtml([key, label, type = 'text', options], value) {
  if (type === 'select') {
    const opts = options.map(o => Array.isArray(o) ? o : [o, o]);
    if (value && !opts.some(o => o[0] === value)) opts.push([value, value]);
    return `<label class="field">${label}<select name="${key}">${opts.map(([v, t]) => `<option value="${esc(v)}" ${v === (value ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  }
  if (type === 'area') return `<label class="field">${label}<textarea name="${key}" rows="3">${esc(value)}</textarea></label>`;
  return `<label class="field">${label}<input name="${key}" type="${type}" ${type === 'number' ? 'step="any" inputmode="decimal"' : ''} value="${esc(type === 'color' ? color(value) : value)}"></label>`;
}
function openSheet(title, body, onSave, onDelete) {
  sheet.innerHTML = `<form novalidate><div class="row between"><h2>${esc(title)}</h2><button type="button" data-close>Close</button></div>${body}
    <div class="row between">${onDelete ? '<button type="button" class="danger" data-delete>Delete</button>' : '<span></span>'}<button class="primary">Save</button></div></form>`;
  const form = sheet.querySelector('form');
  form.onsubmit = e => { e.preventDefault(); if (onSave(new FormData(form), form) !== false) { save(); sheet.close(); render(); toast('Saved'); } };
  sheet.querySelector('[data-close]').onclick = () => sheet.close();
  const del = sheet.querySelector('[data-delete]');
  if (del) del.onclick = () => {
    if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'Tap again to delete'; return; }
    onDelete(); save(); sheet.close(); render(); toast('Deleted');
  };
  sheet.showModal();
}

const pick = list => [['', 'None'], ...db[list].map(x => [x.id, x.name])];
const SCHEMAS = {
  Tent: ['tents', () => [['name','Name'],['color','Colour','color'],['reservoirId','Reservoir','select',pick('reservoirs')],['tempMin','Min temp °F','number'],['tempMax','Max temp °F','number'],['vpdMin','Min VPD','number'],['vpdMax','Max VPD','number']]],
  Plant: ['plants', () => [['name','Name'],['strain','Strain'],['stage','Stage','select',STAGES],['tentId','Tent','select',pick('tents')],['reservoirId','Reservoir','select',[['','Use tent reservoir'],...db.reservoirs.map(r => [r.id, r.name])]],['medium','Medium'],['sourceType','Source','select',['Seed','Clone']],['startDate','Started','date'],['vegStartDate','Veg from','date'],['flowerStartDate','Flower from','date'],['harvestDate','Harvested','date'],['wetWeight','Wet weight','number'],['dryWeight','Dry weight','number'],['weightUnit','Weight unit','select',['g','oz']],['notes','Notes','area'],['cureNotes','Cure notes','area']]],
  Reservoir: ['reservoirs', () => [['name','Name'],['capacity','Capacity'],['color','Colour','color'],['notes','Notes','area']]],
  Routine: ['routines', () => [['title','Title'],['ruleType','Repeats','select',[['INTERVAL_DAYS','Every few days'],['FLOWER_DAY','On a flower day'],['DAILY_CURE','Daily while curing']]],['intervalDays','Days between','number'],['flowerDay','Flower day','number']]],
  Recipe: ['recipes', () => [['name','Name'],['ph','pH'],['ec','EC'],['notes','Mix','area']]],
  Strain: ['strains', () => [['name','Name'],['terpenes','Terpenes'],['training','Training'],['stretchWeeks','Flower weeks'],['feedRange','Feed range'],['notes','Notes','area']]],
  Inventory: ['inventory', () => [['name','Name'],['brand','Brand'],['category','Category'],['containerSize','Size'],['quantity','Quantity'],['status','Status','select',['In Stock','Low','Out']],['notes','Notes','area']]]
};

// Keeps every field the form does not show, and leaves untouched fields exactly as they were.
function applyFields(record, fields, data) {
  for (const [key, , type] of fields) {
    const raw = data.get(key), before = record[key];
    const shown = type === 'color' ? color(before) : String(before ?? '');
    if (raw === null || raw === shown) continue;
    record[key] = type === 'number' && raw !== '' ? Number(raw) : raw;
  }
  return record;
}
function editRecord(kind, id) {
  const [list, fieldsFor] = SCHEMAS[kind], fields = fieldsFor();
  const old = id && byId(list, id);
  const record = old ? { ...old } : { id:uid(kind.toLowerCase()), ...(kind === 'Plant' ? { stage:'Seedling', startDate:today(), weightUnit:'g', sourceType:'Seed' } : {}), ...(kind === 'Routine' ? { ruleType:'INTERVAL_DAYS', intervalDays:3, stages:['Seedling','Vegetative','Flowering'] } : {}) };
  const stages = kind === 'Routine' ? `<div class="field mute">Stages<div class="row">${STAGES.slice(0, 4).map(s => `<label class="check"><input type="checkbox" name="stages" value="${s}" ${record.stages?.includes(s) ? 'checked' : ''}>${s}</label>`).join('')}</div></div>` : '';
  openSheet(`${old ? 'Edit' : 'New'} ${kind.toLowerCase()}`, `<div class="two">${fields.filter(f => f[2] !== 'area').map(f => fieldHtml(f, record[f[0]])).join('')}</div>${fields.filter(f => f[2] === 'area').map(f => fieldHtml(f, record[f[0]])).join('')}${stages}`,
    data => {
      applyFields(record, fields, data);
      if (kind === 'Routine') record.stages = data.getAll('stages');
      if (!String(record.name || record.title || '').trim()) { toast('Add a name first'); return false; }
      upsert(list, record);
      if (kind === 'Plant') ui.plant = ui.view === 'plants' ? record.id : ui.plant;
    },
    old && (() => {
      remove(list, id);
      if (kind === 'Tent') db.plants.filter(p => p.tentId === id).forEach(p => upsert('plants', { ...p, tentId:'' }));
      if (kind === 'Plant') { db.logs.filter(l => l.plantId === id).forEach(l => remove('logs', l.id)); ui.plant = null; }
    }));
}

const LOG_FIELDS = [['date','Date','date'],['activity','Activity','select',ACTIVITIES],['height','Height (in)','number'],['temp','Temp (°F)','number'],['rh','Humidity (%)','number'],['ph','pH','number'],['ec','EC','number'],['reservoirId','Reservoir fill','select',[]],['reservoirVolume','Fill volume'],['tags','Training tags (comma separated)'],['notes','Notes','area']];
function editLog({ id, plantIds = [], date = today(), reservoirId = '', activity:preset } = {}) {
  const old = id && byId('logs', id);
  const start = old ? { ...old, activity:activity(old), temp:logTemp(old) ?? '' } : { date, activity:preset || (reservoirId ? 'Feeding / Watering' : 'Observation'), reservoirId };
  start.tags = (start.trainingTags || []).join(', ');
  const fields = LOG_FIELDS.map(f => f[0] === 'reservoirId' ? [f[0], f[1], f[2], pick('reservoirs')] : f);
  const plants = activePlants();
  const who = old ? `<div class="mute">${esc(byId('plants', old.plantId)?.name)}</div>` :
    `<div class="row">${plants.map(p => `<label class="check"><input type="checkbox" name="plant" value="${esc(p.id)}" ${plantIds.includes(p.id) ? 'checked' : ''}>${esc(p.name)}</label>`).join('')}</div>`;
  const recipes = `<label class="field">Add a feed recipe<select name="recipe"><option value="">None</option>${db.recipes.map(r => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('')}</select></label>`;
  openSheet(old ? 'Edit log' : 'New log', `${who}${recipes}<div class="two">${fields.slice(0, -1).map(f => fieldHtml(f, start[f[0]])).join('')}</div>${fieldHtml(fields.at(-1), start.notes)}`,
    data => {
      const ids = old ? [old.plantId] : data.getAll('plant');
      if (!ids.length) { toast('Choose at least one plant'); return false; }
      const fillGroupId = !old && data.get('reservoirId') ? uid('fill') : null;
      for (const plantId of ids) {
        const log = old ? { ...old } : { id:uid('log'), plantId, createdAt:new Date().toISOString(), batchCount:ids.length };
        if (old) {
          applyFields(log, fields.filter(f => !['tags','activity','temp'].includes(f[0])), data);
          if (data.get('activity') !== start.activity) log.activity = log.type = data.get('activity');
          if (data.get('temp') !== String(start.temp)) { log.temp = data.get('temp'); log.tempF = null; }
        } else for (const [key] of fields) if (key !== 'tags') log[key] = data.get(key);
        if (!old || data.get('tags') !== start.tags) log.trainingTags = data.get('tags').split(',').map(s => s.trim()).filter(Boolean);
        if (!old || data.get('temp') !== String(start.temp) || data.get('rh') !== String(start.rh ?? '')) log.vpd = leafVpd(data.get('temp'), data.get('rh'));
        if (fillGroupId) log.fillGroupId = fillGroupId;
        upsert('logs', log);
      }
    },
    old && (() => remove('logs', id)));
  sheet.querySelector('[name=recipe]').onchange = e => {
    const r = byId('recipes', e.target.value);
    if (!r) return;
    const f = sheet.querySelector('form').elements;
    f.notes.value = [f.notes.value, `Recipe (${r.name}): ${r.notes || ''}`].filter(Boolean).join('\n');
    if (num(r.ph) !== null) f.ph.value = num(r.ph);
    if (num(r.ec) !== null) f.ec.value = num(r.ec);
    f.activity.value = 'Feeding / Watering';
  };
}

async function download(filename, data) {
  const downloads = window.claude?.use ? await window.claude.use('downloads') : null;
  try {
    if (downloads) await downloads.save({ filename, data });
    else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data]));
      a.download = filename;
      a.click();
    }
  } catch (e) { toast('The download did not finish.'); }
}
function csv() {
  const cell = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const rows = [['Date','Plant','Activity','Height (in)','Temp (F)','RH (%)','Leaf VPD (kPa)','pH','EC','Notes'],
    ...[...db.logs].sort(newestFirst).map(l => [l.date, byId('plants', l.plantId)?.name, activity(l), l.height, logTemp(l), l.rh, l.vpd, l.ph, l.ec, l.notes])];
  return rows.map(r => r.map(cell).join(',')).join('\n');
}

// On a phone the day details sit under the calendar, so bring them into view.
const showDay = () => { if (innerWidth < 900) setTimeout(() => document.getElementById('dayinfo')?.scrollIntoView({ behavior:'smooth', block:'nearest' })); };

const ACTIONS = {
  tab:id => { ui.view = id; ui.plant = null; window.scrollTo(0, 0); },
  plant:id => { ui.view = 'plants'; ui.plant = id; window.scrollTo(0, 0); },
  back:() => { ui.plant = null; },
  toggleHarvested:() => { ui.showHarvested = !ui.showHarvested; },
  day:id => { ui.day = id; showDay(); },
  goDay:id => { ui.day = id; ui.month = id.slice(0, 7); showDay(); },
  stepDay:n => { ui.day = addDays(ui.day, Number(n)); ui.month = ui.day.slice(0, 7); },
  month:n => {
    if (n === '0') { ui.month = today().slice(0, 7); ui.day = today(); return; }
    const [y, m] = ui.month.split('-').map(Number);
    ui.month = fmt(new Date(y, m - 1 + Number(n), 1, 12)).slice(0, 7);
    ui.day = ui.month === today().slice(0, 7) ? today() : ui.month + '-01';
  },
  calView:id => { ui.calView = id; },
  kpi:id => { ui.kpi = ui.kpi === id ? '' : id; },
  metric:id => { ui.metric = id; },
  tentTab:id => { ui.tent = id; ui.homePlant = null; },
  openDay:date => { ui.view = 'calendar'; ui.day = date; ui.month = date.slice(0, 7); ui.calView = 'month'; ui.calFilter = ''; window.scrollTo(0, 0); },
  quick:kind => {
    const tent = homeTent(), plants = activePlants().filter(p => p.tentId === tent?.id);
    const sel = plants.find(p => p.id === ui.homePlant) || plants[0];
    editLog({ plantIds:sel ? [sel.id] : [], activity:kind === 'Water' ? 'Feeding / Watering' : 'Observation' });
    sheet.querySelector(`[name=${{ Water:'ph', Height:'height', Note:'notes' }[kind]}]`)?.focus();
  },
  weekDay:date => { ui.weekDay = date; },
  homePlant:id => { const p = byId('plants', id); ui.homePlant = id; if (p?.tentId) ui.tent = p.tentId; },
  showAlert:v => { const [tent, metric] = v.split('|'); ui.tent = tent; ui.metric = metric; ui.kpi = ''; ui.hour = 23; },
  undone:id => { upsert('completedRoutines', { id:`done_${id}_${today()}`, routineId:id, date:today(), undone:true }); save(); },
  done:id => { upsert('completedRoutines', { id:`done_${id}_${today()}`, routineId:id, date:today(), completedAt:new Date().toISOString(), undone:false }); save(); },
  newLog:date => editLog({ date }),
  logPlant:id => editLog({ plantIds:[id] }),
  logTent:id => editLog({ plantIds:activePlants().filter(p => p.tentId === id).map(p => p.id) }),
  fill:id => editLog({ reservoirId:id, plantIds:activePlants().filter(p => plantReservoir(p)?.id === id).map(p => p.id) }),
  editLog:id => editLog({ id }),
  editTent:id => editRecord('Tent', id), editPlant:id => editRecord('Plant', id), editReservoir:id => editRecord('Reservoir', id),
  editRoutine:id => editRecord('Routine', id), editRecipe:id => editRecord('Recipe', id), editStrain:id => editRecord('Strain', id),
  editInventory:id => editRecord('Inventory', id),
  import:() => document.getElementById('file').click(),
  export:() => download(`cultibook-${meta.grower || 'backup'}-${today()}.json`, JSON.stringify(backup(), null, 2)),
  csv:() => download(`cultibook-logs-${today()}.csv`, csv())
};

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  ACTIONS[b.dataset.act](b.dataset.id);
  render();
});
document.addEventListener('input', e => { if (e.target.id === 'scrub') scrubTo(Number(e.target.value)); });
document.addEventListener('change', e => { if (e.target.id === 'calfilter') { ui.calFilter = e.target.value; render(); } });
document.addEventListener('click', e => {
  const track = e.target.closest('.track');
  if (!track) return;
  const box = track.getBoundingClientRect(), days = Number(track.dataset.days);
  const d = Math.min(days, Math.max(1, Math.floor((e.clientX - box.left) / box.width * days) + 1));
  ACTIONS.day(`${track.dataset.month}-${String(d).padStart(2, '0')}`);
  render();
});
// Swipe the month left or right.
let touch = null;
document.addEventListener('touchstart', e => { touch = e.target.closest('.swipe') ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive:true });
document.addEventListener('touchend', e => {
  if (!touch) return;
  const dx = e.changedTouches[0].clientX - touch[0], dy = e.changedTouches[0].clientY - touch[1];
  touch = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { ACTIONS.month(dx < 0 ? '1' : '-1'); render(); }
});
document.getElementById('file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try { importBackup(await file.text()); ui.view = 'home'; render(); toast(`Imported ${db.plants.length} plants and ${db.logs.length} logs`); }
  catch (err) { toast('That file could not be read as a CultiBook backup.'); }
};

loadSaved();
render();
