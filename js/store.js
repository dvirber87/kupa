// מצב האפליקציה: נשמר בטלפון (localStorage) ומסתנכרן עם Google Sheets דרך Apps Script.
import { makeSeedState } from './seed.js';

const KEY = 'kupa.state.v1';
const CFG = 'kupa.config.v1';
const COLLECTIONS = ['categories', 'rules', 'goals', 'tasks', 'events', 'transactions', 'imports', 'shopping', 'noSpend'];
const OBJECTS = ['settings', 'scenario', 'profile'];

let state = null;
const listeners = new Set();

export const config = Object.assign(
  { url: '', code: '', me: '', theme: 'dark', remoteVersion: 0, lastSync: null },
  JSON.parse(localStorage.getItem(CFG) || '{}')
);
export const saveConfig = () => localStorage.setItem(CFG, JSON.stringify(config));

export function getState() {
  if (!state) {
    const raw = localStorage.getItem(KEY);
    state = raw ? JSON.parse(raw) : makeSeedState();
    state.events ||= []; // נוסף עם הלוז – מצבים ישנים לא כוללים אותו
    state.shopping ||= []; // רשימת קניות משותפת
    state.noSpend ||= []; // ימים בלי בילויים (id = תאריך)
    if (!raw) persist();
  }
  return state;
}

export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
function persist() { localStorage.setItem(KEY, JSON.stringify(state)); }

let syncTimer = null;
/** כל שינוי עובר כאן: מעדכן חותמת זמן, שומר מקומית, ומתזמן סנכרון. */
export function update(mutator, { silent = false } = {}) {
  mutator(state);
  persist();
  if (!silent) listeners.forEach((fn) => fn(state));
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => sync().catch(() => {}), 1500);
}
export const now = () => new Date().toISOString();
export const touch = (obj) => { obj.updatedAt = now(); obj.by = config.me; return obj; };

export function replaceState(next) { state = next; persist(); listeners.forEach((fn) => fn(state)); }
export function resetToSeed() { replaceState(makeSeedState()); }

/* ---------------- sync ---------------- */
export const syncInfo = { status: 'local', error: '' };
const setSync = (status, error = '') => { syncInfo.status = status; syncInfo.error = error; listeners.forEach((fn) => fn(state, 'sync')); };

/** מחובר לשרת: יש כתובת ומפתח מכשיר (או קוד ישן שעוד לא הוחלף במפתח). */
export const connected = () => !!(config.url && (config.device || config.code));
export const deviceModel = () => (/iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'מחשב');

let upgrading = null;
async function call(action, extra = {}, retried = false) {
  if (!config.url || (action !== 'register' && !config.device && !config.code)) throw new Error('not_configured');
  if (action !== 'register' && upgrading) await upgrading; // כל הקריאות מחכות למעבר למפתח אישי
  // אחרי ההרשמה הטלפון שולח רק את המפתח שלו. הקוד המשפחתי לא נשמר בטלפון.
  const auth = action === 'register' ? {} : config.device ? { device: config.device } : { code: config.code };
  // text/plain כדי לא לעורר preflight של CORS מול Apps Script
  const res = await fetch(config.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, ...auth, ...extra }),
  });
  const data = await res.json();
  if (!data.ok && data.error === 'revoked') wipeDevice();
  if (!data.ok && data.error === 'need_device' && !retried && config.code) { await upgradeToDevice(); return call(action, extra, true); }
  if (!data.ok) throw Object.assign(new Error(data.error || 'error'), { data });
  return data;
}
export const api = call;

/** רישום הטלפון בשרת: עם הזמנה חד-פעמית או עם הקוד המשפחתי. מחזיר את המפתח של הטלפון. */
export async function registerDevice({ invite, code, name }) {
  const r = await call('register', { invite, code, name: name || config.me, model: deviceModel() });
  config.device = r.device;
  config.hasAi = !!r.hasAi;
  delete config.code; // הקוד המשפחתי לא נשאר בטלפון
  saveConfig();
  return r;
}

/** טלפון שעדיין מחובר בקוד הישן → מקבל מפתח משלו (פעם אחת, אוטומטית). */
export function upgradeToDevice() {
  if (!config.url || config.device || !config.code) return Promise.resolve();
  upgrading ||= registerDevice({ code: config.code, name: config.me })
    .catch((e) => { if (e.message === 'unauthorized') { delete config.code; saveConfig(); } }) // שרת ישן (unknown_action) – ממשיכים בקוד עד שיתעדכן
    .finally(() => { upgrading = null; });
  return upgrading;
}

/** הטלפון נותק מרחוק (אבד/נגנב) → מוחקים ממנו את כל הנתונים. הנתונים עצמם נשארים בגיליון. */
export function wipeDevice() {
  localStorage.removeItem(KEY);
  localStorage.removeItem(CFG);
  localStorage.removeItem('kupa.lock.v1');
  location.replace(location.pathname);
}

/** מיזוג: לכל פריט לפי id – הגרסה החדשה יותר מנצחת. מחיקות נשמרות כ-deleted. */
export function merge(local, remote) {
  if (!remote) return local;
  if (!local) return remote;
  const out = { ...remote, ...local };
  for (const k of COLLECTIONS) {
    const m = new Map();
    for (const it of remote[k] || []) m.set(it.id, it);
    for (const it of local[k] || []) {
      const r = m.get(it.id);
      if (!r || (it.updatedAt || '') >= (r.updatedAt || '')) m.set(it.id, it);
    }
    out[k] = [...m.values()];
  }
  for (const k of OBJECTS) {
    const a = local[k] || {}; const b = remote[k] || {};
    out[k] = (a.updatedAt || '') >= (b.updatedAt || '') ? a : b;
  }
  // חשבונות: כל חשבון בנפרד
  out.accounts = { ...(remote.accounts || {}) };
  for (const [id, acc] of Object.entries(local.accounts || {})) {
    const r = out.accounts[id];
    if (!r || (acc.updatedAt || '') >= (r.updatedAt || '')) out.accounts[id] = acc;
  }
  out.chat = local.chat || []; // שיחה עם היועץ – פרטית לכל מכשיר
  return out;
}

let syncing = false;
export async function sync() {
  if (!connected()) { setSync('local'); return; }
  if (syncing) return;
  syncing = true;
  setSync('syncing');
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const remote = await call('load');
      const merged = merge(getState(), remote.state);
      const { chat, ...toSave } = merged;
      // אין שום חדש מהטלפון הזה → רק מושכים, בלי לכתוב לגיליון (מאפשר רענון תכוף ללוז)
      if (remote.state && JSON.stringify(toSave) === JSON.stringify(remote.state)) {
        config.remoteVersion = remote.version; config.lastSync = now(); saveConfig();
        const before = JSON.stringify(state);
        state = merge(state, merged); persist();
        if (JSON.stringify(state) !== before) listeners.forEach((fn) => fn(state)); // לא מרנדרים סתם (שלא יימחק טקסט שמקלידים)
        setSync('ok');
        return;
      }
      try {
        const saved = await call('save', { state: toSave, baseVersion: remote.version });
        config.remoteVersion = saved.version;
        config.lastSync = now();
        saveConfig();
        state = merge(state, merged); persist(); // שומר גם שינויים שנעשו בזמן הסנכרון
        listeners.forEach((fn) => fn(state));
        setSync('ok');
        return;
      } catch (e) {
        if (e.message !== 'conflict') throw e; // מישהו שמר באמצע – מנסים שוב
      }
    }
    throw new Error('conflict');
  } catch (e) {
    setSync('error', e.message === 'unauthorized' ? 'הטלפון לא מחובר – צריך הזמנה חדשה' : (navigator.onLine ? e.message : 'אין אינטרנט – נשמר בטלפון'));
  } finally {
    syncing = false;
  }
}
