// ייבוא קבצי לאומי (עו"ש) ומקס (אשראי): זיהוי מבנה, ניקוי לפי כללי הפרויקט, סיווג ובדיקות אמינות.
import { readTable } from './xlsx.js';
import { MAX_CAT_MAP } from './seed.js';
import { hash, maskDigits, sum, nis } from './util.js';

const H = {
  date: ['תאריך עסקה', 'תאריך התנועה', 'תאריך'],
  valueDate: ['תאריך ערך'],
  chargeDate: ['תאריך חיוב'],
  desc: ['שם בית העסק', 'בית עסק', 'תיאור התנועה', 'תיאור', 'הפעולה', 'פרטים'],
  debit: ['בחובה', 'חובה'],
  credit: ['בזכות', 'זכות'],
  amount: ['סכום חיוב', 'סכום החיוב', 'סכום בש"ח', 'סכום'],
  balance: ['היתרה בש"ח', 'יתרה בש"ח', 'יתרה'],
  ref: ['אסמכתא'],
  category: ['קטגוריה', 'ענף'],
  card: ['4 ספרות אחרונות של כרטיס האשראי', 'ספרות אחרונות', 'כרטיס'],
  type: ['סוג עסקה', 'סוג'],
};

function mapHeader(row) {
  const map = {};
  row.forEach((cell, i) => {
    const c = String(cell || '').replace(/\s+/g, ' ').trim();
    if (!c) return;
    for (const [key, names] of Object.entries(H)) {
      if (map[key] !== undefined) continue;
      if (names.some((n) => c === n || c.startsWith(n))) {
        // "תאריך" כללי לא דורס "תאריך ערך"/"תאריך חיוב"
        if (key === 'date' && (c.startsWith('תאריך ערך') || c.startsWith('תאריך חיוב'))) continue;
        if (key === 'amount' && c.includes('מקורי')) continue;
        map[key] = i; break;
      }
    }
  });
  return map;
}

export function parseDate(v) {
  if (v === '' || v == null) return '';
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (m) {
    let y = Number(m[3]); if (y < 100) y += 2000;
    return `${y}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  }
  return '';
}

export function parseAmount(v) {
  if (v === '' || v == null) return null;
  if (typeof v === 'number') return Math.round(v * 100);
  let s = String(v).replace(/[₪,\s‎‏]/g, '').replace('ש"ח', '');
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.endsWith('-')) { neg = true; s = s.slice(0, -1); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) * (neg ? -1 : 1);
}

/** סיווג: כלל של המשתמש → מילת מפתח הכי ספציפית → קטגוריית מקס → לא מסווג */
export function classify(state, desc, { maxCat, source, amount } = {}) {
  const d = (desc || '').toLowerCase();
  for (const r of state.rules.filter((x) => !x.deleted)) if (r.match && d.includes(r.match.toLowerCase())) return r.cat;
  const pickBest = (filter) => {
    let best = null, bestLen = 0;
    for (const c of state.categories) {
      if (c.deleted || !filter(c)) continue;
      if (c.group === 'card_bill' && source !== 'leumi') continue;
      for (const k of c.kw || []) if (k && d.includes(k.toLowerCase()) && k.length > bestLen) { best = c.id; bestLen = k.length; }
    }
    return best;
  };
  // כסף שנכנס: קודם הכנסות/חיסכון/העברות, ורק אחר כך (זיכוי) קטגוריית הוצאה
  const best = amount > 0
    ? pickBest((c) => ['income', 'saving', 'transfer'].includes(c.group)) || pickBest((c) => c.group !== 'income')
    : pickBest((c) => c.group !== 'income');
  if (best) return best;
  if (maxCat && MAX_CAT_MAP[maxCat]) return MAX_CAT_MAP[maxCat];
  return 'uncat';
}

function detect(map, sheetName) {
  if (map.debit !== undefined || map.credit !== undefined || (map.balance !== undefined && map.amount !== undefined)) return 'leumi';
  if (map.chargeDate !== undefined || map.card !== undefined || map.desc !== undefined && map.amount !== undefined) return 'max';
  return null;
}

/** קורא קבצים ומחזיר תצוגה מקדימה – עוד לא שומר כלום. */
export async function prepareImport(state, files) {
  const rows = [];
  const report = { files: [], warnings: [] };
  const cardLabels = { ...(state.settings.cardLabels || {}) };
  for (const file of files) {
    let sheets;
    try { sheets = await readTable(file); }
    catch (e) {
      report.warnings.push(e.message === 'old_xls'
        ? `${file.name}: קובץ Excel ישן (xls בינארי). פתחו אותו ושמרו כ-xlsx או CSV, או הורידו שוב בפורמט אחר.`
        : e.message === 'pdf' ? `${file.name}: PDF לא נתמך בייבוא. הורידו Excel מהבנק/מקס.` : `${file.name}: לא הצלחתי לקרוא (${e.message}).`);
      continue;
    }
    let fileRows = 0, kind = null;
    for (const sh of sheets) {
      let hdrIdx = -1, map = null;
      for (let i = 0; i < Math.min(sh.rows.length, 40); i++) {
        const m = mapHeader(sh.rows[i]);
        if (Object.keys(m).length >= 3 && m.date !== undefined && (m.desc !== undefined)) { hdrIdx = i; map = m; break; }
      }
      if (!map) continue;
      const src = detect(map, sh.name);
      if (!src) continue;
      kind = src;
      const debitSheet = /דביט|מיידי/.test(sh.name);
      const seen = {};
      for (let i = hdrIdx + 1; i < sh.rows.length; i++) {
        const r = sh.rows[i];
        const date = parseDate(r[map.date]);
        if (!date) continue;
        const rawDesc = String(r[map.desc] ?? '').trim();
        if (!rawDesc || /סה"כ|סך הכל/.test(rawDesc)) continue;
        let amount;
        if (src === 'leumi') {
          if (map.debit !== undefined || map.credit !== undefined) amount = (parseAmount(r[map.credit]) || 0) - (parseAmount(r[map.debit]) || 0);
          else amount = parseAmount(r[map.amount]);
        } else {
          const a = parseAmount(r[map.amount]);
          amount = a == null ? null : -a;
        }
        if (amount == null || amount === 0) continue;
        const desc = maskDigits(rawDesc);
        const type = map.type !== undefined ? String(r[map.type] || '') : '';
        let card = '';
        if (map.card !== undefined && r[map.card] !== '') {
          const last4 = String(r[map.card]).replace(/\D/g, '').slice(-4);
          if (last4) { cardLabels[last4] ||= 'כרטיס ' + (Object.keys(cardLabels).length + 1); card = cardLabels[last4]; }
        }
        const chargeDate = map.chargeDate !== undefined ? parseDate(r[map.chargeDate]) : '';
        const balance = map.balance !== undefined ? parseAmount(r[map.balance]) : null;
        const ref = map.ref !== undefined ? String(r[map.ref] || '') : '';
        const base = [src, date, amount, rawDesc, ref, card, chargeDate].join('|');
        seen[base] = (seen[base] || 0) + 1;
        const id = 't' + hash(base + '#' + seen[base]);
        const maxCat = map.category !== undefined ? String(r[map.category] || '') : '';
        rows.push({
          id, date, chargeDate, amount, desc, source: src, card, balance,
          debit: src === 'max' && (debitSheet || /דביט|מיידי/.test(type)),
          installment: /תשלומים/.test(type) ? type : '',
          cat: classify(state, rawDesc, { maxCat, source: src, amount }),
          order: i, sheet: sh.name, file: file.name,
        });
        fileRows++;
      }
    }
    report.files.push({ name: file.name, kind, rows: fileRows });
    if (!kind) report.warnings.push(`${file.name}: לא זיהיתי מבנה של לאומי או מקס.`);
  }

  // כפילויות מול מה שכבר שמור
  const existing = new Map(state.transactions.map((t) => [t.id, t]));
  const fresh = rows.filter((r) => !existing.has(r.id));
  const dup = rows.length - fresh.length;

  // דביט: עסקה שמופיעה גם בעו"ש וגם במקס נספרת פעם אחת (מסירים מצד מקס)
  const leumiAll = [...state.transactions.filter((t) => t.source === 'leumi' && !t.deleted), ...rows.filter((r) => r.source === 'leumi')];
  const usedL = new Set();
  let debitMatched = 0, debitUnmatched = 0;
  for (const r of fresh.filter((x) => x.debit)) {
    const m = leumiAll.find((l) => !usedL.has(l.id) && l.amount === r.amount && Math.abs(new Date(l.date) - new Date(r.date)) <= 4 * 86400000);
    if (m) { usedL.add(m.id); r.excluded = true; r.excludedWhy = 'דביט – נספר בעו"ש'; debitMatched++; }
    else debitUnmatched++;
  }

  const checks = runChecks(state, rows);
  const latest = rows.filter((r) => r.source === 'leumi' && r.balance != null).sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
  // היתרה העדכנית: השורה האחרונה ביום המאוחר ביותר לפי כיוון הקובץ
  let latestBalance = null;
  if (latest.length) {
    const day = latest[0].date;
    const sameDay = latest.filter((r) => r.date === day);
    const dir = checks.balanceDir;
    const pick = dir === 'desc' ? sameDay.reduce((a, b) => (a.order < b.order ? a : b)) : sameDay.reduce((a, b) => (a.order > b.order ? a : b));
    latestBalance = { amount: pick.balance, date: day };
  }
  const uncat = fresh.filter((r) => r.cat === 'uncat' && !r.excluded);
  return { rows, fresh, dup, report, checks, debitMatched, debitUnmatched, latestBalance, cardLabels, uncat };
}

/** בדיקות אמינות: רציפות יתרות בעו"ש, וחיובי כרטיס מול פירוט מקס. */
export function runChecks(state, rows) {
  const out = { balance: null, cards: null, coverage: {} };
  const L = rows.filter((r) => r.source === 'leumi' && r.balance != null);
  if (L.length > 1) {
    const byFile = {};
    for (const r of L) (byFile[r.file + r.sheet] ||= []).push(r);
    let ascOk = 0, descOk = 0, pairs = 0;
    for (const list of Object.values(byFile)) {
      list.sort((a, b) => a.order - b.order);
      for (let i = 1; i < list.length; i++) {
        pairs++;
        if (list[i - 1].balance + list[i].amount === list[i].balance) ascOk++;
        if (list[i].balance + list[i - 1].amount === list[i - 1].balance) descOk++;
      }
    }
    const ok = Math.max(ascOk, descOk);
    out.balanceDir = descOk > ascOk ? 'desc' : 'asc';
    out.balance = { pairs, ok, breaks: pairs - ok, pass: pairs > 0 && ok === pairs };
  }
  const allMax = [...state.transactions.filter((t) => t.source === 'max' && !t.deleted), ...rows.filter((r) => r.source === 'max')];
  const uniqMax = [...new Map(allMax.map((t) => [t.id, t])).values()].filter((t) => !t.debit);
  const bills = rows.filter((r) => r.source === 'leumi' && r.cat === 'card_bill');
  if (bills.length && uniqMax.length) {
    const minMax = uniqMax.reduce((a, t) => ((t.chargeDate || t.date) < a ? (t.chargeDate || t.date) : a), '9999');
    const results = bills.filter((b) => b.date >= minMax).map((b) => {
      const near = uniqMax.filter((t) => t.chargeDate && Math.abs(new Date(t.chargeDate) - new Date(b.date)) <= 4 * 86400000);
      const detail = sum(near, (t) => t.amount);
      return { date: b.date, bill: b.amount, detail, diff: b.amount - detail };
    });
    const pass = results.filter((x) => x.diff === 0).length;
    out.cards = { total: results.length, pass, results, ok: results.length > 0 && pass === results.length };
  }
  for (const src of ['leumi', 'max']) {
    const rs = rows.filter((r) => r.source === src);
    if (rs.length) out.coverage[src] = { from: rs.reduce((a, r) => (r.date < a ? r.date : a), '9999'), to: rs.reduce((a, r) => (r.date > a ? r.date : a), ''), count: rs.length };
  }
  return out;
}

export const describeCheck = (c) => {
  const lines = [];
  if (c.balance) lines.push({ ok: c.balance.pass, t: `רציפות יתרות בעו"ש: ${c.balance.ok}/${c.balance.pairs} מעברים${c.balance.pass ? ' – פער ₪0' : ` – ${c.balance.breaks} שבירות`}` });
  if (c.cards) lines.push({ ok: c.cards.ok, t: `חיובי כרטיס מול פירוט מקס: ${c.cards.pass}/${c.cards.total} תואמים${c.cards.ok ? ' – פער ₪0' : ''}` });
  if (c.cards && !c.cards.ok) for (const r of c.cards.results.filter((x) => x.diff !== 0).slice(0, 4)) lines.push({ ok: false, t: `  ${r.date}: חיוב ${nis(-r.bill, { cents: true })}, פירוט ${nis(-r.detail, { cents: true })}` });
  return lines;
};
