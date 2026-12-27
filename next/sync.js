// Sign-in and cloud sync. Records live in cultibook_users/{your account id}.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js';
import * as A from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';
import * as F from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';

// A named app keeps this sign-in separate from the old app's.
const app = initializeApp({
  apiKey: 'AIzaSyBUjvIz11h4hdbxWVa7GSBb0kSzqQCO4aE', authDomain: 'cannalog-ec090.firebaseapp.com',
  projectId: 'cannalog-ec090', appId: '1:873347770334:web:68a796cdde4990a56f1f4f'
}, 'cultibook-next');
const auth = A.getAuth(app), store = F.getFirestore(app);
if (new URLSearchParams(location.search).has('emulator') && ['localhost', '127.0.0.1'].includes(location.hostname)) {
  A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  F.connectFirestoreEmulator(store, '127.0.0.1', 8080);
}

const OWNER = 'cultibook_next_owner';
let user, ref, stop, timer, pending = false, status = 'Connecting…';

// Same text for the same records, whatever order the database returns the fields in.
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;
const same = (x, y) => JSON.stringify(canon({ ...x, updatedAt: 0 })) === JSON.stringify(canon({ ...y, updatedAt: 0 }));
const show = text => { status = text; const el = document.getElementById('syncstatus'); if (el) el.textContent = text; };
const keepLocal = () => { try { localStorage.setItem(KEY, JSON.stringify({ meta, data: db })); } catch (e) { /* cache only */ } };
function clearLocal() {
  db = blank(); meta = { app: 'CultiBook', grower: '', syncId: '' };
  try { localStorage.removeItem(KEY); localStorage.removeItem(OWNER); } catch (e) { /* nothing cached */ }
}

async function push() {
  if (!ref) return false;
  const target = ref;
  pending = false;
  show('Saving…');
  try {
    await F.runTransaction(store, async tx => {
      const snap = await tx.get(target);
      const data = JSON.parse(JSON.stringify(snap.exists() ? merge(db, snap.data().data) : db));
      tx.set(target, { meta, data, updatedAt: new Date().toISOString() });
    });
    show(pending ? 'Saving…' : 'Synced');
    return true;
  } catch (e) {
    pending = true;
    show(e.code === 'permission-denied' ? 'Not syncing: the database rules are blocking this account' : 'Saved on this device, waiting to sync');
    return false;
  }
}
const soon = () => { pending = true; clearTimeout(timer); timer = setTimeout(push, 600); };

function receive(snap) {
  if (!snap.exists()) { if (!snap.metadata.fromCache && (db.plants.length || db.tents.length)) soon(); return; }
  const { data: remote, meta: remoteMeta } = snap.data();
  const merged = merge(db, remote);
  if (!meta.grower && remoteMeta) meta = remoteMeta;
  const changed = !same(merged, db);
  db = merged;
  keepLocal();
  if (!same(merged, remote)) soon(); else if (!pending) show('Synced');
  watchReadings();
  if (changed) render();
}

// Readings for one day picked on the calendar, in this device's time zone.
const asked = new Map();
window.dayReadings = {};
window.loadDay = async date => {
  if (!user || date > fmt(new Date()) || Date.now() - (asked.get(date) || 0) < (date === fmt(new Date()) ? 6e5 : 864e5)) return;
  asked.set(date, Date.now());
  const [y, m, d] = date.split('-').map(Number), owner = user.uid;
  const days = [-1, 0, 1].map(n => new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10));
  const got = {};
  try {
    for (const tent of db.tents.map(t => t.id)) {
      const snaps = await Promise.all(days.map(day => F.getDoc(F.doc(store, 'cultibook_users', owner, 'readings', `${tent}_${day}`))));
      got[tent] = snaps.flatMap(s => s.exists() ? JSON.parse(s.data().points) : []).filter(p => fmt(new Date(p[0] * 1000)) === date);
    }
  } catch (e) { asked.delete(date); return; }
  if (user?.uid !== owner) return;
  window.dayReadings[date] = got;
  if (ui.view === 'calendar') render();
};

// Controller readings, kept in one document per tent per day (UTC).
let feeds = [], feedKey = '';
function watchReadings() {
  const days = [1, 0].map(n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10));
  const tents = user ? db.tents.map(t => t.id) : [];
  const key = user ? `${user.uid} ${tents} ${days}` : '';
  if (key === feedKey) return;
  feedKey = key;
  feeds.forEach(off => off());
  const got = {};
  window.readings = {};
  feeds = tents.flatMap(tent => days.map(day => F.onSnapshot(F.doc(store, 'cultibook_users', user.uid, 'readings', `${tent}_${day}`), snap => {
    try { got[`${tent}_${day}`] = snap.exists() ? JSON.parse(snap.data().points) : []; } catch (e) { return; }
    window.readings[tent] = days.flatMap(d => got[`${tent}_${d}`] || []);
    if (ui.view === 'home') render();
  }, () => { /* no access yet: the tent card keeps showing logged readings */ })));
}
setInterval(() => { watchReadings(); if (user && ui.view === 'home') render(); }, 60000);

A.onAuthStateChanged(auth, next => {
  stop?.();
  user = next; ref = null; clearTimeout(timer); pending = false;
  if (user) {
    let owner = null;
    try { owner = localStorage.getItem(OWNER); } catch (e) { /* no storage */ }
    if (owner && owner !== user.uid) clearLocal();
    try { localStorage.setItem(OWNER, user.uid); } catch (e) { /* no storage */ }
    ref = F.doc(store, 'cultibook_users', user.uid);
    stop = F.onSnapshot(ref, receive, e => show(e.code === 'permission-denied' ? 'Not syncing: the database rules are blocking this account' : 'Waiting to sync'));
  }
  watchReadings();
  render();
});

window.onSaved = () => { if (ref) soon(); };
addEventListener('online', () => { if (pending) push(); });
setInterval(() => { if (pending && navigator.onLine) push(); }, 30000);

window.gate = () => {
  if (user) return '';
  if (user === undefined) return '<div class="card mute">Checking sign-in…</div>';
  return `<div class="card" style="max-width:420px;width:100%;margin:8vh auto"><h1>CultiBook</h1><form id="signin" class="stack">
    <label class="field">Email<input name="email" type="email" autocomplete="username" required></label>
    <label class="field">Password<input name="password" type="password" autocomplete="current-password" required></label>
    <div id="signerr" class="warn" role="alert"></div>
    <button class="primary" value="in">Sign in</button><button value="new">Create account</button><button value="reset" formnovalidate>Forgot password</button></form></div>`;
};
window.accountRow = () => `<div class="mute">Signed in as ${esc(user?.email)}</div><div class="row between"><span class="ok" id="syncstatus">${esc(status)}</span><button type="button" id="signout">Sign out</button></div>`;

const MESSAGES = {
  'auth/invalid-credential': 'That email and password do not match.',
  'auth/email-already-in-use': 'That email already has an account. Tap Sign in.',
  'auth/weak-password': 'Use a password of at least 6 characters.',
  'auth/invalid-email': 'Check the email address.',
  'auth/network-request-failed': 'No connection. Try again.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes.'
};
document.addEventListener('submit', async e => {
  if (e.target.id !== 'signin') return;
  e.preventDefault();
  const what = e.submitter?.value || 'in';
  const { email, password } = Object.fromEntries(new FormData(e.target));
  const say = text => { const el = document.getElementById('signerr'); if (el) el.textContent = text; };
  try {
    if (what === 'reset') { await A.sendPasswordResetEmail(auth, email); say('If that account exists, a reset email is on its way.'); }
    else if (what === 'new') await A.createUserWithEmailAndPassword(auth, email, password);
    else await A.signInWithEmailAndPassword(auth, email, password);
  } catch (err) { say(MESSAGES[err.code] || 'That did not work. Check your email and password.'); }
});
document.addEventListener('click', async e => {
  if (e.target.id !== 'signout') return;
  clearTimeout(timer);
  if (pending && !(await push())) { toast('Some changes have not synced yet, so you are still signed in.'); return; }
  stop?.(); ref = null;
  asked.clear(); window.dayReadings = {};
  feeds.forEach(off => off()); feeds = []; feedKey = ''; window.readings = {};
  clearLocal();
  await A.signOut(auth);
});

render();
