// Data and calculations. The data shape matches the old app's JSON backup,
// so a file exported here can still be imported there.
const KEY = 'cultibook_next_v1';
const LISTS = { tents:'deletedTents', plants:'deletedPlants', logs:'deletedLogs', routines:'deletedRoutines',
  recipes:null, strains:null, inventory:'deletedInventory', reservoirs:'deletedReservoirs', completedRoutines:null };
const STAGES = ['Seedling','Vegetative','Flowering','Drying/Curing','Harvested'];
const ACTIVITIES = ['Feeding / Watering','Defoliation / Training','Canopy & Environment','Observation','Stage Change'];

let meta = { app:'CultiBook', grower:'', syncId:'' };
let db = blank();

function blank() {
  const o = {};
  for (const [k, tomb] of Object.entries(LISTS)) { o[k] = []; if (tomb) o[tomb] = []; }
  return o;
}
function loadSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved) { meta = saved.meta; db = Object.assign(blank(), saved.data); }
  } catch (e) { /* storage unavailable: start empty */ }
}
function save() {
  db.updatedAt = new Date().toISOString();
  try { localStorage.setItem(KEY, JSON.stringify({ meta, data:db })); return true; }
  catch (e) { toast('Could not save in this browser. Export a backup now.'); return false; }
  finally { window.onSaved?.(); }
}

// Combine two copies: newest edit of each record wins, and deletions stay deleted.
function merge(a, b) {
  const out = { ...b, ...a };
  const key = r => r.id || (r.routineId ? `${r.routineId}_${r.date}` : JSON.stringify(r));
  const union = (x, y, stamp) => {
    const m = new Map();
    for (const r of [...(x || []), ...(y || [])]) {
      const old = m.get(key(r));
      if (!old || (r[stamp] || '') > (old[stamp] || '')) m.set(key(r), r);
    }
    return [...m.values()];
  };
  for (const [list, tomb] of Object.entries(LISTS)) {
    out[list] = union(a[list], b[list], 'updatedAt');
    if (!tomb) continue;
    out[tomb] = union(a[tomb], b[tomb], 'deletedAt');
    const gone = new Map(out[tomb].map(t => [t.id, t.deletedAt || '']));
    out[list] = out[list].filter(r => !(gone.has(r.id) && gone.get(r.id) >= (r.updatedAt || '')));
  }
  out.updatedAt = [a.updatedAt, b.updatedAt].filter(Boolean).sort().pop();
  return out;
}
function importBackup(text) {
  const file = JSON.parse(text);
  const data = file.data || file;
  if (!Array.isArray(data.plants) || !Array.isArray(data.logs)) throw new Error('Not a CultiBook backup');
  meta = { app:'CultiBook', grower:file.grower || '', syncId:file.syncId || '' };
  db = Object.assign(blank(), data);
  save();
}
const backup = () => ({ ...meta, exportedAt:new Date().toISOString(), data:db });

const uid = p => p + '_' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const byId = (list, id) => db[list].find(x => x.id === id);
function upsert(list, record) {
  record.updatedAt = new Date().toISOString();
  const i = db[list].findIndex(x => x.id === record.id);
  if (i < 0) db[list].push(record); else db[list][i] = record;
}
function remove(list, id) {
  db[list] = db[list].filter(x => x.id !== id);
  const tomb = LISTS[list];
  if (tomb) db[tomb].push({ id, deletedAt:new Date().toISOString() });
}

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const color = c => /^#[0-9a-f]{6}$/i.test(c) ? c : '#7cf5c4';
const num = v => v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v);

const fmt = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const today = () => fmt(new Date());
const parseDay = s => { if (!s) return null; const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d, 12); };
const daysBetween = (a, b) => parseDay(a) && parseDay(b) ? Math.floor((parseDay(b) - parseDay(a)) / 864e5) : null;
const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return fmt(d); };
const nice = s => parseDay(s) ? parseDay(s).toLocaleDateString(undefined, { month:'short', day:'numeric' }) : '';

// Same leaf VPD formula as the old app (leaf 2°F below air).
function leafVpd(tempF, rh) {
  const t = num(tempF), h = num(rh);
  if (t === null || h === null || h <= 0 || h > 100) return null;
  const svp = f => { const c = (f - 32) * 5/9; return 0.61078 * Math.exp(17.27 * c / (c + 237.3)); };
  return Number(Math.max(0, svp(t - 2) - svp(t) * h / 100).toFixed(2));
}

function stageInfo(p, date = today()) {
  const since = (from, stage) => { const d = daysBetween(from, date); return d !== null && d >= 0 ? { stage, day:d + 1 } : null; };
  if (p.stage === 'Harvested' || (p.harvestDate && date >= p.harvestDate))
    return since(p.harvestDate || p.flowerStartDate || p.startDate, 'Harvested');
  if (p.stage === 'Drying/Curing') return since(p.harvestDate || p.flowerStartDate || p.startDate, 'Drying/Curing');
  if (p.flowerStartDate && date >= p.flowerStartDate) return since(p.flowerStartDate, 'Flowering');
  if (p.vegStartDate && date >= p.vegStartDate) return since(p.vegStartDate, 'Vegetative');
  return since(p.startDate, 'Seedling');
}
// The phase a plant was in on a given day, for calendar history. Null outside its grow.
function phaseOn(p, date) {
  if (!p.startDate || date < p.startDate || date > today()) return null;
  if (p.harvestDate && date >= p.harvestDate) {
    if (date === p.harvestDate) return 'Harvested';
    return p.stage === 'Drying/Curing' ? 'Drying/Curing' : null;
  }
  if (p.flowerStartDate && date >= p.flowerStartDate) return 'Flowering';
  if (p.vegStartDate && date >= p.vegStartDate) return 'Vegetative';
  return 'Seedling';
}
function harvestWindow(p) {
  if (!p.flowerStartDate || p.stage !== 'Flowering') return null;
  const min = Number(p.flowerDaysMin) > 0 ? Number(p.flowerDaysMin) : 56;
  const max = Number(p.flowerDaysMax) >= min ? Number(p.flowerDaysMax) : Math.max(min + 14, 70);
  return { from:addDays(p.flowerStartDate, min), to:addDays(p.flowerStartDate, max) };
}

const activity = l => {
  const a = l.activity && l.activity !== 'Observation' ? l.activity : (l.type || l.activity || 'Observation');
  return a === 'feeding' ? 'Feeding / Watering' : a;
};
const logTemp = l => num(l.temp) ?? num(l.tempF);
const newestFirst = (a, b) => (b.date || '').localeCompare(a.date || '') ||
  (b.createdAt || b.updatedAt || '').localeCompare(a.createdAt || a.updatedAt || '');
const logsFor = id => db.logs.filter(l => l.plantId === id).sort(newestFirst);
const activePlants = () => db.plants.filter(p => p.stage !== 'Harvested');

function tentReading(tentId) {
  const ids = new Set(db.plants.filter(p => p.tentId === tentId).map(p => p.id));
  const l = db.logs.filter(x => ids.has(x.plantId) && (logTemp(x) !== null || num(x.rh) !== null)).sort(newestFirst)[0];
  if (!l) return null;
  const temp = logTemp(l), rh = num(l.rh);
  return { date:l.date, temp, rh, vpd:leafVpd(temp, rh) ?? num(l.vpd) };
}
function tentAlerts(t, r) {
  const out = [];
  const check = (v, lo, hi, name, unit) => {
    if (v === null) return;
    if (num(lo) !== null && v < num(lo)) out.push(`${name} ${v}${unit} is below your ${lo}${unit} minimum`);
    if (num(hi) !== null && v > num(hi)) out.push(`${name} ${v}${unit} is above your ${hi}${unit} maximum`);
  };
  check(r.temp, t.tempMin, t.tempMax, 'Temperature', '°F');
  check(r.vpd, t.vpdMin, t.vpdMax, 'VPD', ' kPa');
  return out;
}

function dueOn(date) {
  return db.routines.filter(r => !r.paused && !db.completedRoutines.some(c => c.routineId === r.id && c.date === date && !c.undone))
    .map(r => ({ routine:r, plants:activePlants().filter(p => {
      const stage = stageInfo(p, date)?.stage || p.stage;
      if (r.stages?.length && !r.stages.includes(stage)) return false;
      if (r.ruleType === 'INTERVAL_DAYS') { const d = daysBetween(p.startDate || date, date); return d >= 0 && d % Math.max(1, Number(r.intervalDays || 1)) === 0; }
      if (r.ruleType === 'FLOWER_DAY') return !!p.flowerStartDate && daysBetween(p.flowerStartDate, date) + 1 === Number(r.flowerDay || 1);
      return r.ruleType === 'DAILY_CURE' && stage === 'Drying/Curing';
    }) })).filter(x => x.plants.length);
}

const plantReservoir = p => byId('reservoirs', p.reservoirId) || byId('reservoirs', byId('tents', p.tentId)?.reservoirId);
function fillStats(id) {
  const events = new Map();
  for (const l of db.logs.filter(x => x.reservoirId === id)) events.set(l.fillGroupId || `${l.date}_${l.reservoirVolume || ''}`, l);
  const fills = [...events.values()].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  if (!fills.length) return null;
  const last = fills[fills.length - 1];
  const every = fills.length > 1 ? Number((daysBetween(fills[0].date, last.date) / (fills.length - 1)).toFixed(1)) : null;
  return { last:last.date, volume:last.reservoirVolume || '', since:Math.max(0, daysBetween(last.date, today())), every, count:fills.length };
}
