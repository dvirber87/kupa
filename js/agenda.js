// לוז משותף: אירועים מהקופה + יומני Google + משימות (כולל משימות הכסף) + צעדים של מטרות, ביום / שבוע / חודש.
import { todayISO, esc, uid } from './util.js';

const DAY = 86400000;
const pad = (n) => String(n).padStart(2, '0');
export const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const dateOf = (iso) => new Date(iso + 'T12:00:00');
export const addDays = (iso, n) => isoOf(new Date(dateOf(iso).getTime() + n * DAY));
export const weekStart = (iso) => addDays(iso, -dateOf(iso).getDay()); // ראשון
const toMin = (hhmm) => { const [h, m] = (hhmm || '0:0').split(':').map(Number); return h * 60 + m; };
const fromMin = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const DOW = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
export const BOTH = 'שנינו';
/** נושאים לאירועים בלוז (אפשר לשנות בהגדרות). */
export const DEFAULT_CATS = ['עבודה', 'לימודים', 'מילואים', 'בריאות', 'בית ומשימות', 'זוגיות ומשפחה', 'לידה', 'פנאי'];
export const evCats = (s) => (s.settings.evCats && s.settings.evCats.length ? s.settings.evCats : DEFAULT_CATS);

export const dayTitle = (iso) => dateOf(iso).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });

/** צבע לפי אדם: הראשון ברשימת השמות, השני, או שנינו. */
export function ownerCls(owner, names) {
  const i = names.indexOf(owner);
  return i === 0 ? 'o1' : i === 1 ? 'o2' : 'o0';
}

/* ---------------- יומני Google (נטען מהשרת, נשמר בטלפון לעבודה בלי רשת) ---------------- */
const GKEY = 'kupa.gcal.v1';
/** שמות ישנים → השם הנוכחי (נעם נכתב היום נועם). חל על נתונים, על הטלפון ועל יומני Google. */
export const ALIAS = { 'נעם': 'נועם' };
export const canon = (n) => ALIAS[n] || n;
const fixG = (list) => (list || []).map((e) => ({ ...e, owner: canon(e.owner), who: canon(e.who || '') }));
const gcal = { month: '', events: [], at: 0, err: '', missing: [], loading: false };
try { Object.assign(gcal, JSON.parse(localStorage.getItem(GKEY) || '{}'), { loading: false }); gcal.events = fixG(gcal.events); gcal.missing = (gcal.missing || []).map(canon); } catch { /* מתחילים ריק */ }
export const gcalInfo = gcal;

/** טוען את החודש של iso (+שבוע מכל צד). מחזיר true אם צריך לרנדר מחדש כשמגיע. */
export async function loadGoogle(api, iso, defaultOwner, force = false) {
  const month = iso.slice(0, 7);
  const fresh = gcal.month === month && Date.now() - gcal.at < 5 * 60000;
  if (gcal.loading || (fresh && !force)) return false;
  gcal.loading = true;
  const from = addDays(month + '-01', -7);
  const to = addDays(isoOf(new Date(+month.slice(0, 4), +month.slice(5, 7), 0)), 7);
  try {
    const r = await api('agenda', { from, to, defaultOwner });
    Object.assign(gcal, { month, events: fixG(r.events), missing: (r.missing || []).map(canon), at: Date.now(), err: '' });
    try { localStorage.setItem(GKEY, JSON.stringify(gcal)); } catch { /* מקום מלא – לא קריטי */ }
  } catch (e) {
    gcal.err = e.message; gcal.at = Date.now();
    if (gcal.month !== month) { gcal.month = month; gcal.events = []; }
  } finally { gcal.loading = false; }
  return true;
}

/* ---------------- 90 הימים הבאים (לפערים ול"חדש מאז") ---------------- */
const AKEY = 'kupa.gcal.ahead.v1';
const ahead = { from: '', events: [], at: 0, loading: false };
try { Object.assign(ahead, JSON.parse(localStorage.getItem(AKEY) || '{}'), { loading: false }); ahead.events = fixG(ahead.events); } catch { /* ריק */ }
export async function loadAhead(api, force = false) {
  const from = todayISO();
  if (ahead.loading || (!force && ahead.from === from && Date.now() - ahead.at < 10 * 60000)) return false;
  ahead.loading = true;
  try {
    const r = await api('agenda', { from: addDays(from, -14), to: addDays(from, 90), defaultOwner: '' });
    Object.assign(ahead, { from, events: fixG(r.events), at: Date.now() });
    try { localStorage.setItem(AKEY, JSON.stringify(ahead)); } catch { /* לא קריטי */ }
  } catch { ahead.at = Date.now(); } finally { ahead.loading = false; }
  return true;
}
/** כל אירועי Google שידועים לטלפון (החודש המוצג + 90 הימים הבאים), בלי כפילויות. */
const allG = () => { const m = new Map(); for (const g of [...ahead.events, ...gcal.events]) m.set(g.id, g); return [...m.values()]; };

/* ---------------- איחוד הכול לרשימת פריטים ---------------- */
/** מחזיר פריטים בטווח [from, to] (כולל): {key, kind, title, date, start, end, owner, place, ref, done} */
export function itemsInRange(s, from, to) {
  const out = [];
  const appIds = new Set();
  for (const e of s.events || []) {
    if (e.deleted || e.where || e.review) continue; // "איפה אני" וסימון סקירה – לא אירועים ביומן
    appIds.add(e.id);
    const dates = [];
    if (e.repeat === 'weekly') {
      let d = e.date;
      if (d < from) d = addDays(d, Math.ceil(Math.round((dateOf(from) - dateOf(d)) / DAY) / 7) * 7);
      for (; d <= to && (!e.until || d <= e.until); d = addDays(d, 7)) if (!(e.skip || []).includes(d)) dates.push(d);
    } else if (e.dateEnd && e.dateEnd > e.date) {
      // אירוע של כמה ימים (כל היום): מופיע בכל יום בטווח
      for (let d = e.date < from ? from : e.date; d <= e.dateEnd && d <= to; d = addDays(d, 1)) dates.push(d);
    } else if (e.date >= from && e.date <= to) dates.push(e.date);
    const multi = !e.repeat && e.dateEnd && e.dateEnd > e.date;
    for (const d of dates) out.push({ key: e.id + '@' + d, kind: 'event', title: e.title, date: d, start: multi ? '' : e.start || '', end: multi ? '' : e.end || '', owner: e.owner, place: e.place, ref: e.id, repeat: e.repeat, cat: e.cat || '', ...(multi ? { d1: e.date, d2: e.dateEnd } : {}) });
  }
  for (const g of allG()) {
    if (g.kupa && appIds.has(g.kupa)) continue; // נוצר בקופה – כבר מופיע
    const d1 = g.start.slice(0, 10); const d2 = g.end.slice(0, 10);
    for (let d = d1 < from ? from : d1; d <= d2 && d <= to; d = addDays(d, 1)) {
      const timed = !g.allDay && d1 === d2;
      out.push({ key: g.id + '@' + d, kind: 'gcal', title: g.title, date: d, start: timed ? g.start.slice(11) : '', end: timed ? g.end.slice(11) : '', owner: g.who || g.owner, place: g.place, ref: g.id, cat: g.cat || '', rec: g.rec, ...(d2 > d1 ? { d1, d2 } : {}) });
    }
  }
  for (const t of s.tasks || []) {
    if (t.deleted || !t.due || t.due < from || t.due > to) continue;
    out.push({ key: 't' + t.id, kind: 'task', title: t.title, date: t.due, start: '', end: '', owner: t.owner, ref: t.id, done: t.done, area: t.area, remind: t.remind && t.remind.ids && t.remind.ids.length ? t.remind.time : '' });
  }
  // צעדים של מטרות עם תאריך
  for (const g of s.goals || []) {
    if (g.deleted) continue;
    for (const st of g.steps || []) {
      if (!st.date || st.date < from || st.date > to) continue;
      out.push({ key: 's' + g.id + ':' + st.id, kind: 'step', title: st.text, date: st.date, start: '', end: '', owner: st.owner || g.owner || BOTH, ref: st.id, done: st.done, area: '🎯 ' + g.name });
    }
  }
  return out.sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
}

const byOwner = (filter) => (it) => !filter || it.owner === filter || it.owner === BOTH || !it.owner;
const byCat = (cat) => (it) => !cat || it.cat === cat;
const pick = (who, cat) => (it) => byOwner(who)(it) && byCat(cat)(it);

/** חלונות זמן שבהם לאף אחד מאיתנו אין אירוע עם שעה (08:00–22:00, לפחות שעה). */
export function freeTogether(items, iso) {
  let startMin = 8 * 60;
  if (iso === todayISO()) { const n = new Date(); startMin = Math.max(startMin, Math.ceil((n.getHours() * 60 + n.getMinutes()) / 30) * 30); }
  const endMin = 22 * 60;
  const busy = items.filter((i) => i.kind !== 'task' && i.start).map((i) => [toMin(i.start), i.end ? toMin(i.end) : toMin(i.start) + 60]).sort((a, b) => a[0] - b[0]);
  const gaps = []; let cur = startMin;
  for (const [a, b] of busy) { if (a - cur >= 60 && cur < endMin) gaps.push([cur, Math.min(a, endMin)]); cur = Math.max(cur, b); }
  if (endMin - cur >= 60) gaps.push([cur, endMin]);
  return gaps.filter(([a, b]) => b - a >= 60).map(([a, b]) => `${fromMin(a)}–${fromMin(b)}`);
}

/* ---------------- תצוגות ---------------- */
// בפס השבוע: היום שנלחץ מקבל טבעת כתומה (לא מלאה). רק בדף, בלי לשמור. הסגנון ב-app.css (.ag-sd.sel).
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('.ag-sd');
    if (!b) return;
    b.parentElement.querySelectorAll('.ag-sd.sel').forEach((x) => x.classList.remove('sel'));
    b.classList.add('sel');
  });
}
const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** פריט אחד: בלוק צבוע בצבע של מי שהאירוע שלו. */
function row(it, names) {
  const check = it.kind === 'task' || it.kind === 'step';
  const time = it.late ? `<b>${ddmm(it.date)}</b>` : it.start ? `<b>${it.start}</b>${it.end ? `<span>${it.end}</span>` : ''}` : it.kind === 'task' ? '<b>משימה</b>' : it.kind === 'step' ? '<b>צעד</b>' : '<b>כל היום</b>';
  const who = it.owner || '';
  const src = (it.d1 ? ` · ${ddmm(it.d1)}–${ddmm(it.d2)}` : '')
    + (it.kind === 'gcal' ? ' · Google' : check ? (it.area ? ' · ' + esc(it.area) : '') : it.repeat === 'weekly' ? ' · כל שבוע 🔁' : '')
    + (it.remind && !it.done ? ` · ⏰ ${it.remind}` : '');
  const row1 = `<button class="ag-row ${ownerCls(who, names)} ${it.done ? 'done' : ''} ${fresh.has(it.ref) ? 'nw' : ''}" data-it="${esc(it.key)}">
    <span class="ag-time">${time}</span>
    <span class="ag-main"><span class="t">${check && !it.late ? (it.done ? '✓ ' : '☐ ') : ''}${esc(it.title)}</span>
    <span class="s">${it.cat ? `<span class="ag-cat">${esc(it.cat)}</span>` : ''}${esc(who)}${it.place ? ' · 📍' + esc(it.place) : ''}${src}</span></span></button>`;
  // משימה/צעד של "שנינו" בלי אחראי – כפתור "עליי"
  return takeable(it) && !it.late ? `<div class="ag-trow">${row1}<button class="ag-take" data-take="${esc(it.key)}">עליי</button></div>` : row1;
}

/** משימות וצעדים שהתאריך שלהם עבר ולא סומנו. */
export function lateItems(s, filter = '') {
  const today = todayISO();
  const out = [];
  for (const t of s.tasks || []) {
    if (t.deleted || t.done || !t.due || t.due >= today) continue;
    out.push({ key: 't' + t.id, kind: 'task', title: t.title, date: t.due, owner: t.owner, area: t.area, late: true });
  }
  for (const g of s.goals || []) {
    if (g.deleted) continue;
    for (const st of g.steps || []) {
      if (st.done || !st.date || st.date >= today) continue;
      out.push({ key: 's' + g.id + ':' + st.id, kind: 'step', title: st.text, date: st.date, owner: st.owner || g.owner || BOTH, area: '🎯 ' + g.name, late: true });
    }
  }
  return out.filter(byOwner(filter)).sort((a, b) => a.date.localeCompare(b.date));
}

/** שורות "באיחור" עם סגירה בלחיצה: ✓ בוצע, או דחייה (+3 ימים / לשבוע הבא). לחיצה על השורה – פתיחה לעריכה או מחיקה. */
export function lateRowsHTML(list, names) {
  return `<div class="ag-list">${list.map((it) => `<div class="ag-lrow"><button class="ag-chk" data-tick="${esc(it.key)}" aria-label="סימון כבוצע"></button>${row(it, names)}${takeable(it) ? `<button class="ag-take" data-take="${esc(it.key)}">עליי</button>` : ''}
    <div class="ag-snz"><span>באיחור ${-dayDiff(it.date)} ${-dayDiff(it.date) === 1 ? 'יום' : 'ימים'} ·</span><button data-snooze="${esc(it.key)}|3">+3 ימים</button><button data-snooze="${esc(it.key)}|next">לשבוע הבא</button></div></div>`).join('')}</div>`;
}
const dayDiff = (iso) => Math.round((new Date(iso + 'T12:00:00') - new Date(todayISO() + 'T12:00:00')) / 86400000);

/** תיבה מקופלת של מה שבאיחור. נפתחת בלחיצה; ✓ מסמן כבוצע, ודחייה בלחיצה – כדי ששום דבר לא יישאר תקוע. */
export function lateHTML(s, filter, open) {
  const names = s.settings.names;
  const list = lateItems(s, filter);
  if (!list.length) return '';
  return `<details class="ag-late" id="agLate" ${open ? 'open' : ''}>
    <summary><span class="ag-late-t">⏰ משימות באיחור</span><b class="ag-late-n">${list.length}</b><span class="ag-late-h">${open ? 'סגירה' : 'פתיחה'}</span></summary>
    ${lateRowsHTML(list, names)}
  </details>`;
}

/** דחיית משימה/צעד שבאיחור. days = מספר ימים מהיום, או 'next' = יום ראשון הבא. מחזיר את מה שצריך לסמן כמעודכן. */
export function snoozeItem(st, key, days, today = todayISO()) {
  const to = days === 'next' ? addDays(weekStart(today), 7) : addDays(today, +days);
  if (key[0] === 't') { const t = (st.tasks || []).find((x) => x.id === key.slice(1)); if (t) t.due = to; return t ? { obj: t, to } : null; }
  if (key[0] !== 's') return null;
  const k = key.slice(1); const at = k.lastIndexOf(':');
  const g = (st.goals || []).find((y) => y.id === k.slice(0, at));
  const x = g && (g.steps || []).find((y) => y.id === k.slice(at + 1));
  if (x) x.date = to;
  return x ? { obj: g, to } : null;
}

/** כמה משימות פתוחות על כל אחד (כולל צעדים במטרות עם תאריך) – לאיזון בסקירה. */
export function workload(s) {
  const out = {};
  for (const t of s.tasks || []) if (!t.deleted && !t.done) { const o = canon(t.owner || BOTH); out[o] = (out[o] || 0) + 1; }
  return out;
}

/** כפתור "פנוי – להוסיף" ליום ריק. */
const emptyDay = (iso) => `<button class="ag-emptyday" data-add="${iso}">פנוי · לחיצה להוספת אירוע</button>`;

export function dayHTML(s, iso, filter, cat = '') {
  const names = s.settings.names;
  const all = itemsInRange(s, iso, iso);
  const list = all.filter(pick(filter, cat));
  const today = todayISO();
  const allDay = list.filter((i) => !i.start);
  const timed = list.filter((i) => i.start);
  const free = freeTogether(all, iso);
  return `
    ${whereHTML(s, iso)}
    ${iso >= today ? `<div class="ag-free">🤝 ${free.length ? `פנויים ביחד: <b>${free.slice(0, 3).join(' · ')}</b>` : 'אין חלון פנוי משותף של שעה ביום הזה'}</div>` : ''}
    <section class="card ag-day ${iso === today ? 'today' : ''}">
      ${list.length ? `<div class="ag-list">${[...allDay, ...timed].map((i) => row(i, names)).join('')}</div>` : emptyDay(iso)}
      ${list.length ? `<button class="ag-addline" data-add="${iso}">+ אירוע ביום הזה</button>` : ''}
    </section>`;
}

/** שעות בשבוע לפי נושא ולפי אדם (רק אירועים עם שעה; "שנינו" נספר לשניהם). */
export function weekHours(items, names, who = '') {
  const per = {};
  for (const it of items) {
    if (it.kind === 'task' || !it.start) continue;
    const min = (it.end ? toMin(it.end) : toMin(it.start) + 60) - toMin(it.start);
    if (min <= 0) continue;
    const owners = it.owner === BOTH || !it.owner ? names : [it.owner];
    for (const o of owners) {
      if (who && o !== who) continue;
      per[o] ||= {};
      const c = it.cat || 'בלי נושא';
      per[o][c] = (per[o][c] || 0) + min;
    }
  }
  const hrs = (m) => { const h = Math.round(m / 6) / 10; return `${Number.isInteger(h) ? h : h.toFixed(1)} ש׳`; };
  const lines = names.filter((n) => per[n]).map((n) => {
    const parts = Object.entries(per[n]).sort((a, b) => b[1] - a[1]).map(([c, m]) => `${esc(c)} ${hrs(m)}`);
    return `<div class="ag-hours ${ownerCls(n, names)}"><i></i><b>${esc(n)}:</b> ${parts.join(' · ')}</div>`;
  });
  return lines.length ? `<details class="card ag-week-sum"><summary>השבוע בשעות, לפי נושא</summary>${lines.join('')}</details>` : '';
}

/** שבוע: פס של 7 ימים למעלה, ואז כל יום בכרטיס משלו עם + להוספה. */
export function weekHTML(s, iso, filter, cat = '') {
  const names = s.settings.names;
  const ws = weekStart(iso);
  const items = itemsInRange(s, ws, addDays(ws, 6)).filter(pick(filter, cat));
  const today = todayISO();
  let strip = '', days = '';
  for (let i = 0; i < 7; i++) {
    const d = addDays(ws, i);
    const its = items.filter((x) => x.date === d);
    const who = [...new Set(its.map((x) => ownerCls(x.owner, names)))].slice(0, 3);
    strip += `<button class="ag-sd ${d === today ? 'today' : ''} ${d < today ? 'past' : ''}" data-jump="${d}"><span>${DOW[i]}</span><b>${+d.slice(8)}</b><span class="dots">${who.map((c) => `<i class="${c}"></i>`).join('')}</span></button>`;
    days += `<section class="card ag-day ${d === today ? 'today' : ''} ${d < today ? 'past' : ''}" id="ag-${d}">
      <div class="ag-dayhead"><button class="ag-dname" data-day="${d}"><b>${dayTitle(d)}</b>${d === today ? '<span class="ag-now">היום</span>' : ''}</button>
        <button class="ag-add" data-add="${d}" aria-label="הוספת אירוע ב${dayTitle(d)}">+</button></div>
      ${whereHTML(s, d)}
      ${its.length ? `<div class="ag-list">${its.map((x) => row(x, names)).join('')}</div>` : emptyDay(d)}</section>`;
  }
  return `<div class="ag-strip">${strip}</div>${days}${weekHours(items, names, filter)}<button class="ag-addline ag-rvlink" data-review="${ws}">🗓 סקירת השבוע ›</button>`;
}

export function monthHTML(s, iso, filter, cat = '') {
  const names = s.settings.names;
  const ym = iso.slice(0, 7);
  const first = ym + '-01';
  const last = isoOf(new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0));
  const start = weekStart(first);
  const items = itemsInRange(s, start, addDays(last, 6)).filter(pick(filter, cat));
  const today = todayISO();
  let cells = '';
  // מילה אחת מכל אירוע (המילה הראשונה בכותרת), בצבע של מי שהוא שלו
  const word = (t) => (String(t || '').trim().split(/\s+/)[0] || '').replace(/[:,.\-–]+$/, '');
  for (let ws = start; ws <= last; ws = addDays(ws, 7)) {
    const we = addDays(ws, 6);
    // אירועים של כמה ימים: כל אחד מקבל "נתיב" קבוע בשבוע, כדי שהפס יהיה רציף מיום ליום
    const spans = [];
    for (const x of items) {
      if (!x.d1 || x.date < ws || x.date > we || spans.some((y) => y.ref === x.ref)) continue;
      spans.push({ ref: x.ref, title: x.title, owner: x.owner, s: x.d1 < ws ? ws : x.d1, e: x.d2 > we ? we : x.d2, cutS: x.d1 < ws, cutE: x.d2 > we });
    }
    spans.sort((a, b) => a.s.localeCompare(b.s) || b.e.localeCompare(a.e));
    const laneEnd = [];
    for (const sp of spans) { let l = laneEnd.findIndex((e) => e < sp.s); if (l < 0) l = laneEnd.length; laneEnd[l] = sp.e; sp.lane = l; }
    const lanes = Math.min(laneEnd.length, 3);
    for (let d = ws; d <= we; d = addDays(d, 1)) {
      const its = items.filter((x) => x.date === d);
      let bars = '';
      for (let l = 0; l < lanes; l++) {
        const sp = spans.find((y) => y.lane === l && y.s <= d && y.e >= d);
        if (!sp) { bars += '<i class="ag-span gap"></i>'; continue; }
        const first = d === sp.s; const lastD = d === sp.e;
        bars += `<i class="ag-span ${ownerCls(sp.owner, names)}${first && !sp.cutS ? ' s' : ''}${lastD && !sp.cutE ? ' e' : ''}" title="${esc(sp.title)}">${first ? esc(sp.title) : '&nbsp;'}</i>`;
      }
      const singles = its.filter((x) => !x.d1);
      const room = Math.max(1, 3 - lanes);
      const words = singles.slice(0, room).map((x) => `<i class="${ownerCls(x.owner, names)}${x.done ? ' dn' : ''}" title="${esc(x.title)}">${esc(word(x.title))}</i>`).join('');
      const hiddenSpans = spans.filter((y) => y.lane >= 3 && y.s <= d && y.e >= d).length;
      const more = singles.length - room + hiddenSpans;
      cells += `<button class="ag-cell ${d.slice(0, 7) !== ym ? 'out' : ''} ${d === today ? 'today' : ''} ${d === iso ? 'sel' : ''}" data-day="${d}">
        <span class="n">${+d.slice(8)}</span><span class="ag-mev">${bars}${words}${more > 0 ? `<em dir="ltr">+${more}</em>` : ''}</span></button>`;
    }
  }
  const sel = itemsInRange(s, iso, iso).filter(pick(filter, cat));
  return `<section class="card" style="padding:10px">
      <div class="ag-grid">${DOW.map((d) => `<span class="ag-dow">${d}</span>`).join('')}${cells}</div>
      <div class="legend" style="margin-top:8px">${names.map((n) => `<span><i class="${ownerCls(n, names)}"></i>${esc(n)}</span>`).join('')}<span><i class="o0"></i>${BOTH}</span></div>
    </section>
    <div class="section-title ag-seltitle"><span>${dayTitle(iso)}</span><button class="link" data-day="${iso}">ליום ›</button></div>
    <section class="card ag-day">${sel.length ? `<div class="ag-list">${sel.map((x) => row(x, names)).join('')}</div><button class="ag-addline" data-add="${iso}">+ אירוע ביום הזה</button>` : emptyDay(iso)}</section>`;
}

/** מה מחכה היום – לכרטיס במסך הבית. */
export function todayBrief(s) {
  const today = todayISO();
  const items = itemsInRange(s, today, today).filter((i) => !i.done);
  const nowHM = new Date().toTimeString().slice(0, 5);
  const upcoming = items.filter((i) => !i.start || (i.end || i.start) >= nowHM);
  const late = (s.tasks || []).filter((t) => !t.deleted && !t.done && t.due && t.due < today).length;
  return { items, upcoming, late };
}

/* ---------------- אירוע: שמירה ---------------- */
export function newEvent(data) { return { id: 'e' + uid(), skip: [], ...data }; }
export const occurrenceDay = (key) => key.split('@')[1];

/* =====================================================================
   תיאום בלי לדבר על זה: מה חדש מהצד השני, מי לוקח, ואיפה יש פער
   ===================================================================== */
const SEEN = 'kupa.agSeen.v1';
const MINE = 'kupa.myGEdits.v1';
const GAPS_OK = 'kupa.gapsOk.v1';
const readJ = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || '') || d; } catch { return d; } };

/** הפריטים שהשתנו אצל הצד השני – מסומנים בנקודה בלוז עד "ראיתי". */
let fresh = new Set();
export const setFresh = (refs) => { fresh = new Set(refs); };

/** משימה או צעד של "שנינו" (או בלי אף אחד) שעוד לא בוצעו – אפשר ללחוץ "עליי". */
export const takeable = (it) => (it.kind === 'task' || it.kind === 'step') && !it.done && (!it.owner || it.owner === BOTH);

/** מתי סימנתי "ראיתי" בפעם האחרונה. בפעם הראשונה – עכשיו (לא מציפים בהיסטוריה). */
export function seenAt() {
  let v = localStorage.getItem(SEEN);
  if (!v) { v = new Date().toISOString(); localStorage.setItem(SEEN, v); }
  return v;
}
export const markSeen = () => localStorage.setItem(SEEN, new Date().toISOString());
/** אירוע Google ששיניתי מהטלפון הזה – לא להציג לי אותו כ"שינוי של השני". */
export function noteMyGEdit(id) { const m = readJ(MINE, {}); m[id] = Date.now(); try { localStorage.setItem(MINE, JSON.stringify(m)); } catch { /* לא קריטי */ } }

/** מה השתנה אצל הצד השני מאז "ראיתי": אירועים, משימות, מטרות, ואירועי Google ביומן שלו/ה. */
export function changesSince(s, me) {
  const since = seenAt(); const sinceMs = Date.parse(since);
  const out = [];
  const other = (by) => by && by !== me;
  for (const e of s.events || []) if (other(e.by) && (e.updatedAt || '') > since) out.push(
    e.where ? { ref: e.id, key: '', who: canon(e.by), title: '📍 ' + e.title, date: e.date, what: 'איפה אני' }
    : e.review ? { ref: e.id, key: '', who: canon(e.by), title: 'סקירת השבוע ✓', date: e.date, what: 'עבר/ה על השבוע' }
    : { ref: e.id, key: e.deleted ? '' : e.id + '@' + e.date, who: canon(e.by), title: e.title, date: e.date, what: e.deleted ? 'אירוע נמחק' : 'אירוע' });
  for (const t of s.tasks || []) if (other(t.by) && (t.updatedAt || '') > since) out.push({ ref: t.id, key: t.deleted ? '' : 't' + t.id, who: t.by, title: t.title, date: t.due || '', what: t.deleted ? 'משימה נמחקה' : t.done ? 'משימה בוצעה ✓' : 'משימה' });
  for (const g of s.goals || []) if (other(g.by) && (g.updatedAt || '') > since) out.push({ ref: g.id, key: '', who: g.by, title: '🎯 ' + g.name, date: '', what: g.deleted ? 'מטרה נמחקה' : 'מטרה' });
  const mine = readJ(MINE, {});
  for (const g of allG()) {
    if (!g.upd || g.upd <= sinceMs || !other(g.owner)) continue;
    if (mine[g.id] && Math.abs(g.upd - mine[g.id]) < 5 * 60000) continue; // אני שיניתי את זה
    out.push({ ref: g.id, key: g.id + '@' + g.start.slice(0, 10), who: g.owner, title: g.title, date: g.start.slice(0, 10), what: 'ביומן Google' });
  }
  return out.sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
}

/** פערים בשבועיים-שלושה חודשים הקרובים. כל פער עם מזהה קבוע, כדי שאפשר לסמן "ידוע ✓". */
export function gaps(s, me) {
  const names = s.settings.names;
  const today = todayISO();
  const to14 = addDays(today, 14), to90 = addDays(today, 90);
  const ok = new Set(readJ(GAPS_OK, []));
  const out = [];
  const days = (a, b) => Math.round((dateOf(b) - dateOf(a)) / DAY) + 1;

  // 1. משימות וצעדים בלי אחראי, עד שבועיים קדימה (כולל באיחור)
  const un = [];
  for (const t of s.tasks || []) if (!t.deleted && !t.done && t.due && t.due <= to14 && (!t.owner || t.owner === BOTH)) un.push({ key: 't' + t.id, title: t.title, date: t.due });
  for (const g of s.goals || []) if (!g.deleted) for (const st of g.steps || []) if (!st.done && st.date && st.date <= to14 && (st.owner || g.owner || BOTH) === BOTH) un.push({ key: 's' + g.id + ':' + st.id, title: st.text, date: st.date });
  un.sort((a, b) => a.date.localeCompare(b.date));
  if (un.length) out.push({ id: 'un:' + un.map((x) => x.key).join(','), icon: '🙋', go: un.length === 1 ? un[0].key : 'tasks',
    text: un.length === 1 ? `בלי אחראי: ${un[0].title} (${ddmm(un[0].date)})` : `${un.length} משימות של "שנינו" בלי אחראי בשבועיים הקרובים` });

  const items = itemsInRange(s, today, to90);

  // 2. התנגשות אצל אותו אדם: שני אירועים עם שעה שחופפים
  for (let d = today; d <= to14; d = addDays(d, 1)) {
    for (const p of names) {
      const t = items.filter((x) => x.date === d && x.start && x.kind !== 'task' && (x.owner === p || x.owner === BOTH)).sort((a, b) => a.start.localeCompare(b.start));
      for (let i = 1; i < t.length; i++) {
        const prevEnd = t[i - 1].end || fromMin(toMin(t[i - 1].start) + 60);
        if (t[i].start < prevEnd) out.push({ id: 'cf:' + t[i - 1].key + '|' + t[i].key, icon: '⚡', go: t[i].key, text: `התנגשות אצל ${p}, ${dayTitle(d).split(',')[0]} ${ddmm(d)}: ${t[i - 1].title} ו${t[i].title}` });
      }
    }
  }

  // 3. תקופה של כמה ימים (3+) של אחד מאיתנו – ומה נופל בתוכה
  const seenRef = new Set(); const periods = [];
  for (const x of items) {
    if (!x.d1 || seenRef.has(x.ref) || !names.includes(x.owner) || x.d2 < today) continue;
    seenRef.add(x.ref);
    const n = days(x.d1, x.d2);
    if (n < 3) continue;
    periods.push(x);
    if (x.d1 > addDays(today, 30) && !(s.settings.dueDate && s.settings.dueDate >= x.d1 && s.settings.dueDate <= x.d2)) continue; // רחוק מדי – עוד לא מטרידים
    const inside = items.filter((y) => (y.kind === 'task' || y.kind === 'step') && !y.done && y.owner === x.owner && y.date >= x.d1 && y.date <= x.d2).length;
    const birth = s.settings.dueDate && s.settings.dueDate >= x.d1 && s.settings.dueDate <= x.d2;
    out.push({ id: 'pd:' + x.ref + ':' + x.d1 + ':' + x.d2 + ':' + inside, icon: birth ? '👶' : '🗓', go: x.key,
      text: `${x.title} (${x.owner})`, when: `${rng(x.d1, x.d2)} · ${n} ימים`
        + (birth ? ' – כולל את תאריך הלידה!' : '')
        + (inside === 1 ? ` · משימה אחת של ${x.owner} נופלת בתקופה הזו` : inside ? ` · ${inside} משימות של ${x.owner} נופלות בתקופה הזו` : '') });
  }
  // 4. שנינו לא זמינים באותם ימים
  for (let i = 0; i < periods.length; i++) for (let j = i + 1; j < periods.length; j++) {
    const a = periods[i], b = periods[j];
    if (a.owner === b.owner) continue;
    const s1 = a.d1 > b.d1 ? a.d1 : b.d1, e1 = a.d2 < b.d2 ? a.d2 : b.d2;
    if (s1 <= e1) out.push({ id: 'bo:' + a.ref + '|' + b.ref, icon: '⚠️', go: a.key, text: `שניכם תפוסים: ${a.title} / ${b.title}`, when: rng(s1, e1) });
  }
  return out.filter((g) => !ok.has(g.id));
}
/** טווח תאריכים שלא מתהפך בתוך משפט בעברית */
const rng = (a, b) => '\u2066' + ddmm(a) + '–' + ddmm(b) + '\u2069';
export function gapOk(id) { const a = readJ(GAPS_OK, []); a.push(id); try { localStorage.setItem(GAPS_OK, JSON.stringify(a.slice(-200))); } catch { /* לא קריטי */ } }

/** כרטיס "תיאום" בראש הלוז: שורה של מה חדש + עד 2 פערים. ריק אם אין כלום. */
export function pulseHTML(s, me, changes, gapList, showAll) {
  const rvWs = reviewDue(s, me);
  if (!changes.length && !gapList.length && !rvWs) return '';
  const whoNew = [...new Set(changes.map((c) => c.who))].join(' ו');
  const shown = showAll ? gapList : gapList.slice(0, 2);
  return `<section class="ag-pulse">
    ${rvWs ? `<button class="ag-new ag-rv" data-review="${rvWs}"><i></i><b>🗓 סקירת השבוע</b><span>5 דקות לתכנן ביחד ›</span></button>` : ''}
    ${changes.length ? `<button class="ag-new" id="agNew"><i></i><b>${changes.length} ${changes.length === 1 ? 'שינוי' : 'שינויים'} של ${esc(whoNew)}</b><span>מאז הפעם הקודמת ›</span></button>` : ''}
    ${shown.map((g) => `<div class="ag-gap"><button class="ag-gt" data-gap="${esc(g.go || '')}">${g.icon} ${esc(g.text)}${g.when ? `<small>${esc(g.when)}</small>` : ''}</button><button class="ag-gx" data-gapok="${esc(g.id)}" aria-label="ידוע, להסתיר">✓</button></div>`).join('')}
    ${gapList.length > 2 && !showAll ? `<button class="ag-more" id="agGapsAll">עוד ${gapList.length - 2} ›</button>` : ''}
  </section>`;
}

/* =====================================================================
   "איפה אני היום": שורה דקה בכל יום – מה כל אחד מאיתנו עושה באותו יום
   ===================================================================== */
export const WHERE_PICKS = ['בבית', 'בעבודה', 'בלימודים', 'במילואים', 'בחוץ', 'אצל המשפחה'];
const short = (t) => { const x = String(t || '').trim(); return x.length > 22 ? x.slice(0, 21) + '…' : x; };

/** לכל אחד: מה שבחר ביד לאותו יום, ואם לא בחר – אירוע של כל היום שלו (או של שנינו). */
export function whereOf(s, d) {
  const names = s.settings.names || [];
  const out = {};
  for (const e of s.events || []) if (!e.deleted && e.where && e.date === d && names.includes(e.owner)) out[e.owner] = { text: e.title, manual: true, id: e.id };
  const allDay = itemsInRange(s, d, d).filter((x) => (x.kind === 'event' || x.kind === 'gcal') && !x.start);
  for (const n of names) {
    if (out[n]) continue;
    const it = allDay.find((x) => x.owner === n) || allDay.find((x) => x.owner === BOTH);
    if (it) out[n] = { text: it.title, manual: false };
  }
  return out;
}

/** השורה עצמה. היום והלאה – אפשר ללחוץ ולעדכן "איפה אני". אם asText – בלי כפתור (לכרטיס במסך הבית). */
export function whereHTML(s, d, asText = false) {
  const names = s.settings.names || [];
  const w = whereOf(s, d);
  const parts = names.filter((n) => w[n]).map((n) => `<span class="${ownerCls(n, names)}"><i></i>${esc(n)}: ${esc(short(w[n].text))}</span>`).join('');
  if (asText) return parts ? `<div class="ag-where">${parts}</div>` : '';
  if (d < todayISO()) return parts ? `<div class="ag-where">${parts}</div>` : '';
  return `<button class="ag-where" data-where="${d}">${parts || '<span class="ag-where-e">📍 איפה כל אחד? לעדכון</span>'}</button>`;
}

/* =====================================================================
   סקירת שבוע: ממוצאי שבת עד יום שני – כרטיס אחד לתכנן ביחד, "עברתי על זה"
   ===================================================================== */
/** איזה שבוע סוקרים עכשיו (ראשון שלו), או '' אם זה לא הזמן. */
export function reviewWeek(now = new Date()) {
  const dow = now.getDay(); const t = isoOf(now);
  if (dow === 6 && now.getHours() >= 17) return addDays(t, 1);
  if (dow === 0 || dow === 1) return weekStart(t);
  return '';
}
/** מי כבר עבר על השבוע הזה (סימון נשמר כ"אירוע" נסתר, כדי שיסתנכרן לשני הטלפונים בלי לדרוס הגדרות). */
export function reviewedBy(s, ws) {
  const out = {};
  for (const e of s.events || []) if (!e.deleted && e.review && e.date === ws) out[canon(e.owner)] = e.updatedAt || true;
  return out;
}
export function reviewDue(s, me) { const ws = reviewWeek(); return ws && !reviewedBy(s, ws)[me] ? ws : ''; }

/** תוכן הסקירה: כל יום בשורה, מה לא משובץ, ערבים פנויים ביחד, ומה דורש תשומת לב. */
export function reviewHTML(s, me, ws) {
  const names = s.settings.names || [];
  const we = addDays(ws, 6);
  const items = itemsInRange(s, ws, we);
  const done = reviewedBy(s, ws);
  let daysH = '';
  const freeEves = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(ws, i);
    const its = items.filter((x) => x.date === d && x.kind !== 'task' && x.kind !== 'step');
    const tasks = items.filter((x) => x.date === d && (x.kind === 'task' || x.kind === 'step') && !x.done).length;
    const w = whereOf(s, d);
    const wh = names.filter((n) => w[n]).map((n) => `<span class="${ownerCls(n, names)}"><i></i>${esc(short(w[n].text))}</span>`).join('');
    // ערב פנוי לשניים: אין אירוע עם שעה בין 19:00 ל-21:00, ואף אחד לא "בחוץ" כל היום (מילואים, תקופה של כמה ימים)
    const away = its.some((x) => !x.start && (x.d1 || x.cat === 'מילואים' || /מילואים/.test(x.title)))
      || names.some((n) => w[n] && w[n].manual && /מילואים|בחוץ/.test(w[n].text));
    const eve = !away && freeTogether(itemsInRange(s, d, d), d).some((r) => r.slice(0, 5) <= '19:00' && r.slice(-5) >= '21:00');
    if (eve && d >= todayISO()) freeEves.push(DOW[i]);
    const cnt = (n, one, many) => (n === 1 ? one : `${n} ${many}`);
    daysH += `<button class="rv-day" data-day="${d}"><b>${DOW[i]} ${ddmm(d)}</b><span class="rv-w">${wh}</span><span class="rv-n">${its.length ? cnt(its.length, 'אירוע אחד', 'אירועים') : 'פנוי'}${tasks ? ` · ${cnt(tasks, 'משימה', 'משימות')}` : ''}</span></button>`;
  }
  const open = items.filter((x) => takeable(x));
  const warn = gaps(s, me).filter((g) => !g.id.startsWith('un:')).slice(0, 4); // "בלי אחראי" כבר מופיע למעלה
  const lateList = lateItems(s);
  const wl = workload(s);
  const wlTxt = [...names, BOTH].filter((n) => wl[n]).map((n) => `<span class="${ownerCls(n, names)}"><i></i>${esc(n)} <b>${wl[n]}</b></span>`).join('');
  return `<h3>🗓 סקירת השבוע <span class="muted small">${rng(ws, we)}</span></h3>
    <div class="rv-who">${names.map((n) => `<span class="${ownerCls(n, names)}"><i></i>${esc(n)} ${done[n] ? 'עבר/ה ✓' : 'עוד לא'}</span>`).join('')}</div>
    <div class="rv-days">${daysH}</div>
    ${freeEves.length ? `<p class="rv-line">🤝 ערב פנוי לשניכם: <b>${freeEves.join(', ')}</b></p>` : ''}
    ${open.length ? `<div class="section-title">בלי אחראי השבוע</div><div class="ag-list">${open.map((x) => `<div class="ag-trow"><span class="rv-t">${esc(x.title)} <span class="muted small">${ddmm(x.date)}</span></span><button class="ag-take" data-take="${esc(x.key)}">עליי</button></div>`).join('')}</div>` : ''}
    ${warn.length ? `<div class="section-title">שימו לב</div>${warn.map((g) => `<p class="rv-line">${g.icon} ${esc(g.text)}${g.when ? ` <span class="muted small">${esc(g.when)}</span>` : ''}</p>`).join('')}` : ''}
    ${lateList.length ? `<div class="section-title">באיחור – לסגור או לדחות</div>${lateRowsHTML(lateList, names)}` : ''}
    ${wlTxt ? `<div class="rv-load"><span class="muted small">משימות פתוחות:</span>${wlTxt}</div>` : ''}
    <button class="btn block" id="rvOk" style="margin-top:14px">${done[me] ? 'עברתי ✓' : 'עברתי על זה ✓'}</button>`;
}

/** אירוע Google לפי מזהה – גם מהחודש המוצג וגם מ-90 הימים הבאים. */
export const findG = (id) => allG().find((g) => g.id === id);

/* =====================================================================
   הוספה מהירה במשפט אחד: "מחר 18:00 רופאה נועם" → אירוע/משימה עם יום, שעה ומי.
   בלי AI – זיהוי מילים בלבד. מה שלא זוהה נשאר בכותרת, וכל פרט ניתן לתיקון לפני השמירה.
   ===================================================================== */
const QDAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const QVERBS = /^(לקנות|לשלם|להזמין|להתקשר|לבדוק|לסדר|לשלוח|לתקן|לחדש|להגיש|לקבוע|לנקות|להחזיר|לאסוף|להעביר|לבטל|לחתום|למלא|לברר|לכבס|לבשל|לארגן|להכין|לזכור|לטפל|להוריד|לעדכן|לרשום|להירשם|לפנות)(\s|$)/;
const QCATS = [[/מילואים|צו 8|שמ"פ/, 'מילואים'], [/רופא|רופאה|בדיקת|בדיקה|תור ל|טיפול|קופ"ח|מכבי/, 'בריאות'], [/הרצאה|מבחן|בחינה|שיעור|תרגול|סמינר|הגשה/, 'לימודים'],
  [/משמרת|עבודה|ישיבה|פגישת עבודה/, 'עבודה'], [/אולטרסאונד|מעקב הריון|לידה|מיילדת/, 'לידה'], [/הורים|משפחה|אמא|אבא|סבתא|סבא|דייט|ארוחה אצל/, 'זוגיות ומשפחה']];
const pad2 = (n) => String(n).padStart(2, '0');

/** מפרק משפט לפרטי אירוע או משימה. names = השמות במשק הבית, me = מי שמוסיף, today = YYYY-MM-DD. */
export function parseQuick(text, names, me, today = todayISO(), cats = DEFAULT_CATS) {
  let t = ` ${String(text || '').replace(/\s+/g, ' ').trim()} `;
  const r = { kind: 'event', title: '', date: '', dateEnd: '', start: '', end: '', owner: '', cat: '', hit: {} };
  const take = (re) => { const m = t.match(re); if (m) t = t.replace(m[0], ' '); return m; };
  const base = new Date(today + 'T12:00:00');
  const plus = (n) => isoOf(new Date(base.getTime() + n * 86400000));
  const dmy = (d, m, y) => {
    let yy = y ? (+y < 100 ? 2000 + +y : +y) : base.getFullYear();
    let iso = `${yy}-${pad2(m)}-${pad2(d)}`;
    if (!y && iso < plus(-31)) iso = `${yy + 1}-${pad2(m)}-${pad2(d)}`; // 03/01 בדצמבר = ינואר הבא
    return iso;
  };
  let m;
  // משימה מפורשת
  if (take(/\s(משימה|תזכורת)[:：]?\s/)) r.kind = 'task';
  // שעות: 18:00-19:30 / 18:00 / ב-18 / בשעה 18
  if ((m = take(/\s(?:מ-?|ב-?)?(\d{1,2})[:.](\d{2})\s?(?:-|–|עד)\s?(\d{1,2})[:.](\d{2})\s/))) { r.start = `${pad2(m[1])}:${m[2]}`; r.end = `${pad2(m[3])}:${m[4]}`; }
  else if ((m = take(/\s(?:ב-?|בשעה\s)?([01]?\d|2[0-3]):([0-5]\d)\s/))) r.start = `${pad2(m[1])}:${m[2]}`;
  else if ((m = take(/\s(?:ב-?|בשעה\s)?([01]?\d|2[0-3])\.(00|15|30|45)\s/))) r.start = `${pad2(m[1])}:${m[2]}`; // 14.30 = שעה; 25.12 = תאריך
  else if ((m = take(/\s(?:ב-|בשעה\s)(\d{1,2})\s/)) && +m[1] < 24) r.start = `${pad2(m[1])}:00`;
  take(/\sכל היום\s/); // בלי שעה = כל היום ממילא
  // "עד" לפני תאריך = משימה עם תאריך יעד
  const until = /\sעד\s(?=(היום|מחר|מחרתיים|יום|ב?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)|\d{1,2}[/.]\d{1,2}|סוף השבוע|בעוד))/.test(t);
  if (until) { t = t.replace(/\sעד\s/, ' '); r.kind = 'task'; }
  // תאריכים: טווח 25/12-28/12, תאריך 25/12(/2026), מילים
  if ((m = take(/\s(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\s?(?:-|–|עד)\s?(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\s/))) { r.date = dmy(m[1], m[2], m[3]); r.dateEnd = dmy(m[4], m[5], m[6]); }
  else if ((m = take(/\s(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\s/))) r.date = dmy(m[1], m[2], m[3]);
  else if (take(/\sמחרתיים\s/)) r.date = plus(2);
  else if (take(/\sמחר\s/)) r.date = plus(1);
  else if (take(/\sהיום\s/)) r.date = plus(0);
  else if ((m = take(/\sבעוד\s(שבוע|שבועיים|(\d+)\s?ימים|יומיים)\s/))) r.date = plus(m[1] === 'שבוע' ? 7 : m[1] === 'שבועיים' ? 14 : m[1] === 'יומיים' ? 2 : +m[2]);
  else if (take(/\s(ב?סוף השבוע|בסופ"ש)\s/)) r.date = plus((5 - base.getDay() + 7) % 7 || 7);
  else {
    for (let i = 0; i < 7; i++) {
      if ((m = take(new RegExp(`\\s(?:ב?יום\\s)?ב?${QDAYS[i]}(\\sהבא)?\\s`)))) { r.date = plus((i - base.getDay() + 7) % 7 || 7); break; } // "שישי" / "שישי הבא" = הקרוב
    }
  }
  if (r.dateEnd && r.dateEnd < r.date) r.dateEnd = '';
  if (r.dateEnd) { r.start = ''; r.end = ''; }
  // של מי
  const people = [...names, ...Object.keys(ALIAS)];
  if (take(/\s(שנינו|ביחד|יחד)\s/)) r.owner = BOTH;
  else for (const n of people) { if (n && take(new RegExp(`\\s(?:ל|של\\s)?${n}\\s`))) { r.owner = canon(n); break; } }
  // מה
  r.title = t.trim().replace(/^[-–,:]\s*|\s*[-–,:]$/g, '').replace(/\s+/g, ' ');
  if (QVERBS.test(r.title)) r.kind = 'task';
  r.cat = cats.find((c) => r.title.includes(c)) || '';
  if (!r.cat) for (const [re, c] of QCATS) if (re.test(r.title) && cats.includes(c)) { r.cat = c; break; }
  r.hit = { date: !!r.date, time: !!r.start, owner: !!r.owner };
  if (!r.owner) r.owner = me || '';
  if (r.kind === 'event' && !r.date) r.date = today;
  return r;
}

/** תצוגת התגיות מתחת לשדה ההוספה המהירה. תגית שזוהתה – מודגשת; לחיצה עליה פותחת את הטופס המלא לתיקון. */
export function quickPreviewHTML(r, names) {
  if (!r.title) return '<div class="qa-empty">כתבו מה, מתי ומי – למשל "מחר 18:00 רופאה נועם"</div>';
  const chip = (k, ok, label) => `<button type="button" class="qa-chip ${ok ? 'on' : ''}" data-fix="${k}">${label}</button>`;
  const task = r.kind === 'task';
  const when = r.date ? (r.dateEnd ? `${dayTitle(r.date)} – ${dayTitle(r.dateEnd)}` : dayTitle(r.date)) : 'בלי תאריך';
  const time = r.dateEnd ? 'כמה ימים' : r.start ? (r.end ? `${r.start}–${r.end}` : r.start) : 'כל היום';
  const dest = task ? 'ייכנס למשימות בלוז' : r.owner === BOTH ? 'ייכנס ללוז של שניכם' : `ייכנס ללוז${r.owner ? ' של ' + esc(r.owner) : ''}`;
  return `<div class="qa-chips">
      ${chip('kind', true, task ? '☑️ משימה' : '📅 אירוע')}
      ${chip('date', r.hit.date, `${task ? 'עד ' : ''}${esc(when)}`)}
      ${task ? '' : chip('time', r.hit.time, `🕒 ${esc(time)}`)}
      ${chip('owner', r.hit.owner, `👤 ${esc(r.owner || 'בלי')}`)}
      ${r.cat ? chip('cat', true, `🏷 ${esc(r.cat)}`) : ''}
    </div>
    <div class="qa-card ${ownerCls(r.owner, names)}"><i></i><span>${r.start && !task ? `<b>${r.start}</b> ` : ''}${esc(r.title)}</span><small>${dest}</small></div>`;
}
