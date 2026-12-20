// ייבוא קבצי לאומי (עו"ש) ומקס (אשראי): זיהוי מבנה, ניקוי לפי כללי הפרויקט, סיווג ובדיקות אמינות.
import { readTable } from './xlsx.js';
import { MAX_CAT_MAP } from './seed.js';
import { hash, maskDigits, sum, nis } from './util.js';

const H = {
  date: ['תאריך עסקה', 'תאריך התנועה', 'תאריך'],
  valueDate: ['תאריך ערך'],
  chargeDate: ['תאריך חיוב'],
  desc: ['שם בית העסק', 'בית עסק', 'תיאור התנועה', 'תיאור', 'הפעולה', 'פרטים', 'סוג תנועה'],
  debit: ['בחובה', 'חובה'],
  credit: ['בזכות', 'זכות'],
  amount: ['סכום חיוב', 'סכום החיוב', 'סכום בש"ח', 'סכום'],
  balance: ['היתרה בש"ח', 'יתרה בש"ח', 'יתרה'],
  ref: ['אסמכתא', 'אסמכתה'],
  category: ['קטגוריה', 'ענף'],
  card: ['4 ספרות אחרונות של כרטיס האשראי', 'ספרות אחרונות', 'כרטיס'],
  type: ['סוג עסקה', 'סוג'],
  extra: ['מידע נוסף'],
  note: ['הערה'],
};

/** "העברה אל: שם ••12 הערה" → "שם · הערה" (בלי מספרי חשבון) */
const cleanExtra = (s) => String(s || '').replace(/העברה (אל|מאת):\s*/g, '').replace(/שם נייר ערך:\s*/g, '')
  .replace(/\d[\d\- ]{5,}\d/g, '').replace(/••\d+/g, '·').replace(/בכרטיס המסתיים ב-\d+/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);

// שורת עו"ש שהיא חיוב מרוכז של חברת אשראי (לא הוצאה – הפירוט מגיע מקובץ האשראי)
const CARD_BILL = /מקס איט|max it|לאומי-? ?מקס|ישראכרט|לאומי קארד|כ\.א\.ל|כאל |אמריקן אקספרס|דיינרס/i;
// שורת דביט בלי שם בית עסק
const GENERIC_DEBIT = /^(לאומי )?דביט|זיכוי מיידי/;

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
        : e.message === 'pdf_scan' ? `${file.name}: ה-PDF הזה הוא תמונה סרוקה, בלי טקסט. הורידו מהבנק/מקס דוח PDF רגיל או Excel.`
        : /pdf|Invalid PDF|password/i.test(e.message) ? `${file.name}: לא הצלחתי לקרוא את ה-PDF (${e.message}). נסו Excel מהבנק/מקס.`
        : `${file.name}: לא הצלחתי לקרוא (${e.message}).`);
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
        // בעו"ש לאומי השם האמיתי (למי הועבר הכסף / איזה נייר ערך) נמצא בעמודת "מידע נוסף"
        const extra = map.extra !== undefined && src === 'leumi' && /העברה|הע\.|קני|מכיר|זיכוי|ביט/.test(rawDesc) && !GENERIC_DEBIT.test(rawDesc) ? cleanExtra(r[map.extra]) : '';
        const desc = maskDigits(extra ? `${rawDesc} · ${extra}` : rawDesc);
        const type = map.type !== undefined ? String(r[map.type] || '') : '';
        let card = '';
        if (map.card !== undefined && r[map.card] !== '') {
          const last4 = String(r[map.card]).replace(/\D/g, '').slice(-4);
          if (last4) { cardLabels[last4] ||= 'כרטיס ' + (Object.keys(cardLabels).length + 1); card = cardLabels[last4]; }
        }
        const chargeDate = map.chargeDate !== undefined ? parseDate(r[map.chargeDate]) : '';
        // תשלומים והוראות קבע במקס: כל תשלום נספר בחודש שבו הוא יורד, לא בחודש הקנייה
        const isInst = /תשלומים|הוראת קבע/.test(type) && chargeDate && (new Date(chargeDate) - new Date(date)) / 86400000 > 45;
        const balance = map.balance !== undefined ? parseAmount(r[map.balance]) : null;
        const ref = map.ref !== undefined ? String(r[map.ref] || '') : '';
        const base = [src, date, amount, rawDesc, ref, card, chargeDate].join('|');
        seen[base] = (seen[base] || 0) + 1;
        const id = 't' + hash(base + '#' + seen[base]);
        const maxCat = map.category !== undefined ? String(r[map.category] || '') : '';
        rows.push({
          id, date: isInst ? chargeDate : date, ...(isInst ? { buyDate: date } : {}), chargeDate, amount, desc, source: src, card, balance,
          debit: src === 'max' && (debitSheet || /דביט|מיידי/.test(type)),
          installment: /תשלומים/.test(type) ? type : '',
          pending: (src === 'leumi' && map.note !== undefined && /תנועות היום/.test(String(r[map.note] || ''))) || undefined,
          // "לאומי דביט" בלי שם עסק – לא מנחשים קטגוריה; הפירוט יגיע מקובץ מקס
          cat: src === 'leumi' && CARD_BILL.test(rawDesc) && !/סטוק/.test(rawDesc) ? 'card_bill' : src === 'leumi' && /^(לאומי )?דביט/.test(rawDesc) && amount < 0 ? 'uncat' : classify(state, desc, { maxCat, source: src, amount }),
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
  let fresh = rows.filter((r) => !existing.has(r.id));
  // "תנועות היום" בלאומי מקבלות לפעמים אסמכתה אחרת למחרת – אז משווים גם לפי תאריך+סכום+תיאור,
  // וסופרים: אם בקובץ יש N כאלה וכבר שמורות M, רק N−M הן חדשות.
  const softKey = (t) => `${t.source}|${t.date}|${t.amount}|${t.desc.split(' · ')[0].slice(0, 14)}`;
  const savedCount = {};
  for (const t of state.transactions) if (!t.deleted && t.source !== 'manual') savedCount[softKey(t)] = (savedCount[softKey(t)] || 0) + 1;
  const inFileExact = {};
  for (const r of rows) if (existing.has(r.id)) inFileExact[softKey(r)] = (inFileExact[softKey(r)] || 0) + 1;
  const left = {};
  for (const k of Object.keys(savedCount)) left[k] = savedCount[k] - (inFileExact[k] || 0);
  fresh = fresh.filter((r) => { const k = softKey(r); if (left[k] > 0) { left[k]--; return false; } return true; });
  // "תנועת היום" שנשמרה בייבוא קודם חוזרת בקובץ החדש בתאריך הסופי (עד 5 ימים אחרי) – מחליפים אותה, לא מכפילים
  const supersede = [];
  const pend = state.transactions.filter((t) => t.pending && !t.deleted && t.source === 'leumi');
  for (const r of fresh.filter((x) => x.source === 'leumi')) {
    const gap = (t) => (new Date(r.date) - new Date(t.date)) / 86400000;
    const old = pend.find((t) => !supersede.includes(t.id) && t.amount === r.amount && t.desc.split(' · ')[0] === r.desc.split(' · ')[0] && gap(t) >= 0 && gap(t) <= 5);
    if (old) { supersede.push(old.id); r.cat = old.cat; if (old.excluded) { r.excluded = true; r.excludedWhy = old.excludedWhy; } }
  }
  // "תנועת היום" שנעלמה: הקובץ החדש מכסה את התאריך שלה ועוד לפחות 3 ימים אחריו, ואין בו לא אותה שורה ולא גרסה סופית
  // (אותו סכום ותיאור, עד 5 ימים אחרי) – כנראה הרשאה שבוטלה. לא מוחקים; מוציאים מהספירה, ואפשר להחזיר.
  const cancelled = [];
  const lrows = rows.filter((r) => r.source === 'leumi');
  if (lrows.length) {
    const from = lrows.reduce((a, r) => (r.date < a ? r.date : a), lrows[0].date);
    const to = lrows.reduce((a, r) => (r.date > a ? r.date : a), lrows[0].date);
    const inFile = new Set(lrows.map((r) => r.id));
    for (const t of pend.filter((x) => !x.excluded && !supersede.includes(x.id) && !inFile.has(x.id))) {
      if (t.date < from || (new Date(to) - new Date(t.date)) / 86400000 < 3) continue;
      const gap = (r) => (new Date(r.date) - new Date(t.date)) / 86400000;
      const final = lrows.some((r) => r.amount === t.amount && r.desc.split(' · ')[0] === t.desc.split(' · ')[0] && gap(r) >= 0 && gap(r) <= 5);
      if (!final) cancelled.push(t.id);
    }
  }
  const dup = rows.length - fresh.length;

  // דביט: עסקה שמופיעה גם בעו"ש וגם במקס נספרת פעם אחת (מסירים מצד מקס)
  // שורה שכבר שמורה מופיעה פעם אחת בלבד (העותק השמור, לא זה מהקובץ) – אחרת הסימון "הוצא" נופל על עותק שלא נשמר
  const savedIds = new Set(state.transactions.map((t) => t.id));
  const leumiAll = [...state.transactions.filter((t) => t.source === 'leumi' && !t.deleted), ...rows.filter((r) => r.source === 'leumi' && !savedIds.has(r.id))];
  const usedL = new Set(state.transactions.filter((t) => t.debitPair && !t.deleted).map((t) => t.debitPair));
  // אם בעו"ש כתוב רק "לאומי דביט" (בלי שם בית העסק) – שומרים את שורת מקס ומוציאים את שורת הבנק.
  // אם בעו"ש יש שם בית עסק – להפך.
  let debitMatched = 0, debitUnmatched = 0;
  const excludeExisting = [];
  for (const r of fresh.filter((x) => x.debit)) {
    const m = leumiAll.find((l) => !usedL.has(l.id) && !l.excluded && l.cat !== 'card_bill' && l.amount === r.amount && Math.abs(new Date(l.date) - new Date(r.date)) <= 4 * 86400000);
    if (!m) { debitUnmatched++; continue; }
    usedL.add(m.id); debitMatched++;
    r.debitPair = m.id;
    if (GENERIC_DEBIT.test(m.desc)) {
      if (savedIds.has(m.id)) excludeExisting.push(m.id);
      else { m.excluded = true; m.excludedWhy = 'דביט – הפירוט נמצא במקס'; }
    } else { r.excluded = true; r.excludedWhy = 'דביט – נספר בעו"ש'; }
  }
  // הכיוון ההפוך: עו"ש מיובא אחרי מקס – "לאומי דביט" חדש מול שורת דביט של מקס שכבר שמורה ואין לה זוג חי
  const liveIds = new Set(state.transactions.filter((t) => !t.deleted && !t.excluded).map((t) => t.id));
  const maxOpen = state.transactions.filter((t) => t.source === 'max' && t.debit && !t.deleted && !t.excluded && !(t.debitPair && liveIds.has(t.debitPair) && usedL.has(t.debitPair)));
  for (const l of fresh.filter((x) => x.source === 'leumi' && GENERIC_DEBIT.test(x.desc) && x.amount < 0 && !x.excluded)) {
    const m = maxOpen.find((t) => !t._paired && t.amount === l.amount && Math.abs(new Date(l.date) - new Date(t.date)) <= 4 * 86400000);
    if (!m) continue;
    m._paired = true; debitMatched++;
    l.excluded = true; l.excludedWhy = 'דביט – הפירוט נמצא במקס';
  }
  for (const t of maxOpen) delete t._paired;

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
  return { rows, fresh, dup, report, checks, debitMatched, debitUnmatched, latestBalance, cardLabels, uncat, excludeExisting, supersede, cancelled };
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
  // חיובי כרטיס: כל חיוב בעו"ש צריך להתאים בדיוק לצירוף של קבוצות עסקאות במקס (כרטיס + תאריך חיוב) בטווח של 5 ימים.
  const allMax = [...state.transactions.filter((t) => t.source === 'max' && !t.deleted), ...rows.filter((r) => r.source === 'max')];
  const uniqMax = [...new Map(allMax.map((t) => [t.id, t])).values()].filter((t) => t.chargeDate && !t.debitPair);
  const allLeumi = [...new Map([...state.transactions.filter((t) => t.source === 'leumi' && !t.deleted), ...rows.filter((r) => r.source === 'leumi')].map((t) => [t.id, t])).values()];
  const bills = allLeumi.filter((r) => r.cat === 'card_bill' && rows.includes(r)).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (bills.length && uniqMax.length) {
    const day = (s) => Math.round(new Date(s).getTime() / 86400000);
    const groups = Object.values(uniqMax.reduce((g, t) => {
      const k = t.card + '|' + t.chargeDate + '|' + (t.debit ? 'd' : '');
      (g[k] ||= { key: k, card: t.card, date: t.chargeDate, amount: 0, used: false }).amount += t.amount;
      return g;
    }, {}));
    // חברת האשראי לפעמים מפצלת חיוב של מחזור אחד לכמה שורות בעו"ש – מאחדים חיובים שקרובים זה לזה (עד 5 ימים)
    const clusters = [];
    for (const b of bills) {
      const last = clusters[clusters.length - 1];
      if (last && day(b.date) - day(last.lastDate) <= 5) { last.amount += b.amount; last.lastDate = b.date; last.parts.push(b); }
      else clusters.push({ date: b.date, lastDate: b.date, amount: b.amount, parts: [b] });
    }
    const results = [];
    for (const b of clusters) {
      const cand = groups.filter((g) => !g.used && day(g.date) >= day(b.date) - 5 && day(g.date) <= day(b.lastDate) + 5).slice(0, 14);
      let best = null;
      for (let mask = 1; mask < 1 << cand.length; mask++) {
        let s = 0, n = 0;
        for (let i = 0; i < cand.length; i++) if (mask & (1 << i)) { s += cand[i].amount; n++; }
        if (s === b.amount && (!best || n < best.n)) best = { mask, n };
      }
      if (best) cand.forEach((g, i) => { if (best.mask & (1 << i)) g.used = true; });
      const near = sum(cand, (g) => g.amount);
      results.push({ date: b.date, bill: b.amount, detail: best ? b.amount : near, diff: best ? 0 : b.amount - near, matched: !!best });
    }
    // חיוב שלא נמצא לו צירוף מדויק: מנסים אותו לבד (אולי הוא חיוב נפרד בתוך אותו טווח)
    for (const r of results.filter((x) => !x.matched)) {
      const cl = clusters.find((c) => c.date === r.date);
      if (!cl || cl.parts.length < 2) continue;
      r.partial = [];
      for (const part of cl.parts) {
        const cand = groups.filter((g) => !g.used && Math.abs(day(g.date) - day(part.date)) <= 5).slice(0, 14);
        let hit = null;
        for (let mask = 1; mask < 1 << cand.length && !hit; mask++) { let s = 0; for (let i = 0; i < cand.length; i++) if (mask & (1 << i)) s += cand[i].amount; if (s === part.amount) hit = mask; }
        if (hit) cand.forEach((g, i) => { if (hit & (1 << i)) g.used = true; });
        else r.partial.push({ date: part.date, bill: part.amount });
      }
    }
    const from = bills[0].date, to = bills[bills.length - 1].date;
    const outside = groups.filter((g) => !g.used && g.date >= from && g.date <= to);
    const pass = results.filter((x) => x.matched).length;
    out.cards = { total: results.length, pass, results, ok: pass === results.length,
      outside: { count: outside.length, amount: sum(outside, (g) => g.amount), cards: [...new Set(outside.map((g) => g.card))] } };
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
  if (c.cards && !c.cards.ok) for (const r of c.cards.results.filter((x) => !x.matched).slice(0, 4)) lines.push({ ok: false, t: `  ${r.date}: חיוב ${nis(-r.bill, { cents: true })} בלי פירוט תואם במקס` });
  if (c.cards?.outside?.count) lines.push({ ok: true, t: `עסקאות מקס שלא חויבו בעו"ש לאומי (${c.cards.outside.cards.join(', ')} – כנראה מחויבים בחשבון אחר): ${c.cards.outside.count} חיובים, ${nis(-c.cards.outside.amount, { cents: true })}. נספרות כהוצאה.` });
  return lines;
};
