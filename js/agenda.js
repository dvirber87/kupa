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
const gcal = { month: '', events: [], at: 0, err: '', missing: [], loading: false };
try { Object.assign(gcal, JSON.parse(localStorage.getItem(GKEY) || '{}'), { loading: false }); } catch { /* מתחילים ריק */ }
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
    Object.assign(gcal, { month, events: r.events || [], missing: r.missing || [], at: Date.now(), err: '' });
    try { localStorage.setItem(GKEY, JSON.stringify(gcal)); } catch { /* מקום מלא – לא קריטי */ }
  } catch (e) {
    gcal.err = e.message; gcal.at = Date.now();
    if (gcal.month !== month) { gcal.month = month; gcal.events = []; }
  } finally { gcal.loading = false; }
  return true;
}

/* ---------------- איחוד הכול לרשימת פריטים ---------------- */
/** מחזיר פריטים בטווח [from, to] (כולל): {key, kind, title, date, start, end, owner, place, ref, done} */
export function itemsInRange(s, from, to) {
  const out = [];
  const appIds = new Set();
  for (const e of s.events || []) {
    if (e.deleted) continue;
    appIds.add(e.id);
    const dates = [];
    if (e.repeat === 'weekly') {
      let d = e.date;
      if (d < from) d = addDays(d, Math.ceil(Math.round((dateOf(from) - dateOf(d)) / DAY) / 7) * 7);
      for (; d <= to && (!e.until || d <= e.until); d = addDays(d, 7)) if (!(e.skip || []).includes(d)) dates.push(d);
    } else if (e.date >= from && e.date <= to) dates.push(e.date);
    for (const d of dates) out.push({ key: e.id + '@' + d, kind: 'event', title: e.title, date: d, start: e.start || '', end: e.end || '', owner: e.owner, place: e.place, ref: e.id, repeat: e.repeat, cat: e.cat || '' });
  }
  for (const g of gcal.events) {
    if (g.kupa && appIds.has(g.kupa)) continue; // נוצר בקופה – כבר מופיע
    const d1 = g.start.slice(0, 10); const d2 = g.end.slice(0, 10);
    for (let d = d1 < from ? from : d1; d <= d2 && d <= to; d = addDays(d, 1)) {
      const timed = !g.allDay && d1 === d2;
      out.push({ key: g.id + '@' + d, kind: 'gcal', title: g.title, date: d, start: timed ? g.start.slice(11) : '', end: timed ? g.end.slice(11) : '', owner: g.owner, place: g.place, ref: g.id, cat: g.cat || '', rec: g.rec });
    }
  }
  for (const t of s.tasks || []) {
    if (t.deleted || !t.due || t.due < from || t.due > to) continue;
    out.push({ key: 't' + t.id, kind: 'task', title: t.title, date: t.due, start: '', end: '', owner: t.owner, ref: t.id, done: t.done, area: t.area });
  }
  // צעדים של מטרות עם תאריך
  for (const g of s.goals || []) {
    if (g.deleted) continue;
    for (const st of g.steps || []) {
      if (!st.date || st.date < from || st.date > to) continue;
      out.push({ key: 's' + g.id + ':' + st.id, kind: 'step', title: st.text, date: st.date, start: '', end: '', owner: g.owner || BOTH, ref: st.id, done: st.done, area: '🎯 ' + g.name });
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
function row(it, names) {
  const check = it.kind === 'task' || it.kind === 'step';
  const time = it.start ? `<b>${it.start}</b>${it.end ? `<span>${it.end}</span>` : ''}` : it.kind === 'task' ? '<b>משימה</b>' : it.kind === 'step' ? '<b>צעד</b>' : '<b>כל היום</b>';
  const who = it.owner || '';
  const src = it.kind === 'gcal' ? ' · יומן Google' : check ? (it.area ? ' · ' + esc(it.area) : '') : it.repeat === 'weekly' ? ' · כל שבוע 🔁' : '';
  return `<button class="ag-row ${ownerCls(who, names)} ${it.done ? 'done' : ''}" data-it="${esc(it.key)}">
    <span class="ag-time">${time}</span><span class="ag-bar"></span>
    <span class="ag-main"><span class="t">${check ? (it.done ? '✓ ' : '☐ ') : ''}${esc(it.title)}</span>
    <span class="s">${it.cat ? `<span class="ag-cat">${esc(it.cat)}</span>` : ''}${esc(who)}${it.place ? ' · 📍' + esc(it.place) : ''}${src}</span></span></button>`;
}

export function dayHTML(s, iso, filter, cat = '') {
  const names = s.settings.names;
  const all = itemsInRange(s, iso, iso);
  const list = all.filter(pick(filter, cat));
  const today = todayISO();
  const late = iso === today ? (s.tasks || []).filter((t) => !t.deleted && !t.done && t.due && t.due < today && byOwner(filter)(t)) : [];
  const allDay = list.filter((i) => !i.start);
  const timed = list.filter((i) => i.start);
  const free = freeTogether(all, iso);
  const count = (n) => all.filter((i) => i.owner === n || i.owner === BOTH).length;
  return `
    <div class="ag-sum">${names.map((n) => `<span class="ag-pill ${ownerCls(n, names)}"><i></i>${esc(n)}: ${count(n)}</span>`).join('')}</div>
    ${iso >= today ? `<div class="ag-free">🤝 ${free.length ? `פנויים ביחד: <b>${free.slice(0, 3).join(' · ')}</b>` : 'אין חלון פנוי משותף של שעה היום'}</div>` : ''}
    ${late.length ? `<div class="section-title">באיחור <span class="muted small">${late.length}</span></div><section class="card ag-list">${late.map((t) => row({ key: 't' + t.id, kind: 'task', title: t.title, owner: t.owner, area: t.area, ref: t.id }, names)).join('')}</section>` : ''}
    ${allDay.length ? `<div class="section-title">היום</div><section class="card ag-list">${allDay.map((i) => row(i, names)).join('')}</section>` : ''}
    ${timed.length ? `<div class="section-title">לפי שעות</div><section class="card ag-list">${timed.map((i) => row(i, names)).join('')}</section>` : ''}
    ${!list.length && !late.length ? '<div class="empty">אין כלום בלוז ביום הזה.<br>לחצו + כדי להוסיף.</div>' : ''}`;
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
  return lines.length ? `<section class="card ag-week-sum"><div class="muted small" style="margin-bottom:6px">השבוע בשעות</div>${lines.join('')}</section>` : '';
}

export function weekHTML(s, iso, filter, cat = '') {
  const names = s.settings.names;
  const ws = weekStart(iso);
  const items = itemsInRange(s, ws, addDays(ws, 6)).filter(pick(filter, cat));
  const today = todayISO();
  let html = weekHours(items, names, filter);
  for (let i = 0; i < 7; i++) {
    const d = addDays(ws, i);
    const its = items.filter((x) => x.date === d);
    html += `<section class="card ag-day ${d === today ? 'today' : ''}">
      <button class="ag-dayhead" data-day="${d}"><b>${dayTitle(d)}</b><span class="muted small">${its.length ? its.length + ' ›' : '›'}</span></button>
      ${its.length ? `<div class="ag-list">${its.map((x) => row(x, names)).join('')}</div>` : ''}</section>`;
  }
  return html;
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
  for (let d = start; d <= last || dateOf(d).getDay() !== 0; d = addDays(d, 1)) {
    const its = items.filter((x) => x.date === d);
    const dots = its.slice(0, 4).map((x) => `<i class="${ownerCls(x.owner, names)}${x.kind === 'task' || x.kind === 'step' ? ' sq' : ''}"></i>`).join('');
    cells += `<button class="ag-cell ${d.slice(0, 7) !== ym ? 'out' : ''} ${d === today ? 'today' : ''} ${d === iso ? 'sel' : ''}" data-day="${d}">
      <span class="n">${+d.slice(8)}</span><span class="dots">${dots}${its.length > 4 ? '<em>+</em>' : ''}</span></button>`;
  }
  const sel = itemsInRange(s, iso, iso).filter(pick(filter, cat));
  return `<section class="card" style="padding:10px">
      <div class="ag-grid">${DOW.map((d) => `<span class="ag-dow">${d}</span>`).join('')}${cells}</div>
      <div class="legend" style="margin-top:8px">${names.map((n) => `<span><i class="${ownerCls(n, names)}"></i>${esc(n)}</span>`).join('')}<span><i class="o0"></i>${BOTH}</span><span><i class="o0 sq"></i>משימה</span></div>
    </section>
    <div class="section-title">${dayTitle(iso)} <button class="link" data-day="${iso}">ליום ›</button></div>
    <section class="card ag-list">${sel.map((x) => row(x, names)).join('') || '<div class="empty" style="padding:14px">אין כלום ביום הזה</div>'}</section>`;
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
