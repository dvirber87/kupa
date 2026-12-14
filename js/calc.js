// כל המספרים באפליקציה מחושבים כאן – בקוד, באגורות. היועץ רק קורא לפונקציות האלה.
import { sum, thisMonth, addMonths, monthKey, todayISO, daysInMonth, groupBy, daysUntil, nis, monthName } from './util.js';

export const EXPENSE_GROUPS = ['fixed', 'variable', 'annual', 'dimona', 'uncat'];

export const cats = (s) => Object.fromEntries(s.categories.filter((c) => !c.deleted).map((c) => [c.id, c]));
export const liveTx = (s) => s.transactions.filter((t) => !t.deleted && !t.excluded);
export const groupOf = (s, t) => (cats(s)[t.cat] || { group: 'uncat' }).group;

/** סיכום חודש: הכנסות, הוצאות לפי קבוצה וקטגוריה, חיסכון נטו. */
export function monthSummary(s, ym) {
  const cm = cats(s);
  const tx = liveTx(s).filter((t) => monthKey(t.date) === ym);
  const out = { ym, income: 0, expense: 0, saving: 0, byGroup: {}, byCat: {}, tx, count: tx.length, uncat: 0 };
  for (const t of tx) {
    const g = (cm[t.cat] || { group: 'uncat' }).group;
    if (g === 'income') out.income += t.amount;
    else if (EXPENSE_GROUPS.includes(g)) {
      out.expense += -t.amount;
      out.byGroup[g] = (out.byGroup[g] || 0) + -t.amount;
      out.byCat[t.cat] = (out.byCat[t.cat] || 0) + -t.amount;
      if (g === 'uncat') out.uncat++;
    } else if (g === 'saving') out.saving += -t.amount;
  }
  out.net = out.income - out.expense;
  return out;
}

/* ---------------- שכבות: קבועות / הכרחיות (לפי ממוצע) / משתנות ---------------- */

/** הכרחיות כברירת מחדל: סופר, דלק, פארם, בית. אפשר לשנות לכל נושא (c.essential). */
export const ESSENTIAL_DEFAULT = ['super', 'fuel', 'health', 'home'];
export const isEssential = (c) => c.group === 'variable' && (c.essential ?? ESSENTIAL_DEFAULT.includes(c.id));

/** ממוצע חודשי בפועל לכל נושא – החודשים המלאים האחרונים שיש בהם תנועות (ברירת מחדל 3). */
export function catAverages(s, months = 3) {
  const cur = thisMonth();
  const ymList = [...new Set(liveTx(s).map((t) => monthKey(t.date)))].filter((m) => m < cur).sort().slice(-months);
  const byCat = {};
  if (ymList.length) {
    const sums = ymList.map((m) => monthSummary(s, m));
    for (const c of s.categories) byCat[c.id] = Math.round(sum(sums, (x) => x.byCat[c.id] || 0) / sums.length);
  }
  return { months: ymList, byCat };
}

/** התקציב בפועל לנושא: הכרחי = ממוצע (אלא אם הוקלד סכום ידני), אחר = מה שהוקלד. */
export function budgetOf(c, avgs) {
  if (isEssential(c) && c.budgetMode !== 'manual' && avgs?.months.length) return avgs.byCat[c.id] || 0;
  return c.budget || 0;
}

/** מעטפות: כל קטגוריה משתנה עם תקציב, כמה יצא וכמה נשאר. */
export function envelopes(s, ym = thisMonth()) {
  const ms = monthSummary(s, ym);
  const avgs = catAverages(s);
  const list = s.categories.filter((c) => !c.deleted && c.group === 'variable').map((c) => {
    const spent = ms.byCat[c.id] || 0;
    const budget = budgetOf(c, avgs);
    const left = budget - spent;
    return { cat: c, budget, spent, left, essential: isEssential(c), avg: avgs.byCat[c.id] || 0, pct: budget ? spent / budget : (spent ? 1 : 0) };
  });
  const budget = sum(list, (e) => e.budget);
  // קניות שעוד לא שויכו (למשל "לאומי דביט" שממתין לקובץ מקס) נספרות בסך ההוצאה, כדי שהקצב לא ייראה טוב מדי
  const unassigned = ms.byCat.uncat || 0;
  const spent = sum(list, (e) => e.spent) + unassigned;
  return { list, budget, spent, unassigned, left: budget - spent, ym };
}

/** קבועות החודש: מה צפוי ומה כבר ירד. */
export function fixedStatus(s, ym = thisMonth()) {
  const ms = monthSummary(s, ym);
  return s.categories.filter((c) => !c.deleted && (c.group === 'fixed' || c.group === 'dimona') && c.budget && (!c.until || ym <= c.until))
    .map((c) => ({ cat: c, expected: c.budget, paid: ms.byCat[c.id] || 0 }));
}

/** הוצאה בפועל לחודש לפי קבוצה – ממוצע של החודשים המלאים האחרונים שיש להם נתונים. */
export function actualAverages(s, months = 4) {
  const cur = thisMonth();
  const ymList = [...new Set(liveTx(s).map((t) => monthKey(t.date)))].filter((m) => m < cur).sort().slice(-months);
  if (!ymList.length) return null;
  const sums = ymList.map((m) => monthSummary(s, m));
  const avg = (f) => Math.round(sum(sums, f) / sums.length);
  return {
    months: ymList,
    variable: avg((x) => x.byGroup.variable || 0),
    fixed: avg((x) => (x.byGroup.fixed || 0) + (x.byGroup.dimona || 0)),
    income: avg((x) => x.income),
  };
}

/* ---------------- תחזית ---------------- */

const fixedFor = (s, ym) => sum(
  s.categories.filter((c) => !c.deleted && (c.group === 'fixed' || c.group === 'dimona') && (!c.until || ym <= c.until) && c.id !== 'peres'),
  (c) => c.budget
);
const variableBudget = (s) => { const a = catAverages(s); return sum(s.categories.filter((c) => !c.deleted && c.group === 'variable'), (c) => budgetOf(c, a)); };

/** דמי לידה (הערכה לפי כללי ביטוח לאומי שנבדקו ב-11/2026 – לאמת מול ביטוח לאומי). */
/** חודש הלידה (אם הוגדר) וסוף התחזית: 3 חודשים אחרי הלידה, או 8 חודשים קדימה. */
export const birthMonth = (s) => (s.settings.dueDate ? monthKey(s.settings.dueDate) : null);
export const horizonEnd = (s) => (birthMonth(s) ? addMonths(birthMonth(s), 3) : addMonths(thisMonth(), 8));
export const partner = (s) => s.settings.names?.[1] || 'בן/בת הזוג';
export const me1 = (s) => s.settings.names?.[0] || 'אני';

/** דמי לידה (הערכה לפי כללי ביטוח לאומי – לאמת מול ביטוח לאומי). */
export function maternityEstimate(s, sc) {
  const birth = birthMonth(s);
  let daily = sc.maternityBase || 0, basis = 'בסיס השכר שלפני הפסקת העבודה';
  if (sc.noamMode === 'job') {
    if (!birth || sc.noamStart <= addMonths(birth, -3)) { daily = Math.round(sc.noamAmount / 100 / 0.92 / 30); basis = 'לפי המשכורת החדשה'; }
    else { daily = Math.round(daily * 0.54); basis = 'מתחילה מאוחר – חודש בלי הכנסה נכנס לבסיס החישוב'; }
  } else if (sc.noamMode === 'business') { daily = Math.round(daily * 0.3); basis = 'סיכון: חישוב לפי הכנסה מהעסק בלבד'; }
  return { daily, total: daily * 105 * 100, basis };
}

export function forecast(s, over = {}) {
  const sc = { ...s.scenario, ...over };
  const start = addMonths(thisMonth(), 1);
  const end = horizonEnd(s);
  const birth = birthMonth(s);
  const P = partner(s);
  const months = [];
  let cushion = (over.cushionStart ?? s.accounts.cushion.balance) + (over.extraNow ? -over.extraNow : 0);
  const variable = sc.variableMode === 'actual' ? sc.variableActual : variableBudget(s);
  const mat = maternityEstimate(s, sc);
  for (let ym = start; ym <= end; ym = addMonths(ym, 1)) {
    const { inc, exp } = monthLines(s, sc, ym, { mat, variable, over });
    const income = sum(inc, (x) => x[1]);
    const expense = sum(exp, (x) => x[1]);
    cushion += income - expense;
    months.push({ ym, income, expense, net: income - expense, cushion, inc, exp });
  }
  const low = months.reduce((a, m) => (m.cushion < a.cushion ? m : a), months[0]);
  const floorBreak = months.find((m) => m.cushion < s.settings.floor);
  const zeroBreak = months.find((m) => m.cushion < 0);
  return { months, low, floorBreak, zeroBreak, maternity: mat, variable, sc };
}

/** שורות ההכנסה וההוצאה הצפויות לחודש אחד (משמש גם את התחזית וגם את התקציב של החודש הנוכחי). */
export function monthLines(s, sc, ym, { mat = maternityEstimate(s, sc), variable = variableBudget(s), over = {} } = {}) {
  const birth = birthMonth(s);
  const end = horizonEnd(s);
  const P = partner(s);
  const workEnd = birth ? addMonths(birth, 1) : end;
  {
    const inc = [], exp = [];
    inc.push([`משכורת ${me1(s)}`, sc.dvir]);
    if (sc.rent) inc.push(['שכירות מהנכס', sc.rent]);
    if (sc.reserves) inc.push(['מילואים', sc.reserves]);
    if (sc.noamMode === 'job' && ym >= addMonths(sc.noamStart, 1) && ym <= workEnd) inc.push([`משכורת ${P}`, sc.noamAmount]);
    if (sc.noamMode === 'business' && ym >= sc.noamStart && ym <= (birth || end)) inc.push([`עסק ${P}`, sc.noamAmount]);
    if (sc.noamMode === 'unemployment' && sc.unemploymentStart && ym >= sc.unemploymentStart && ym <= (birth || end)) {
      inc.push(['דמי אבטלה (הערכה)', ym === sc.unemploymentStart ? Math.round(sc.unemploymentMonthly / 2) : sc.unemploymentMonthly]);
    }
    if (birth) {
      if (ym === addMonths(birth, 2) && mat.total) inc.push(['דמי לידה (הערכה)', mat.total]);
      if (ym === addMonths(birth, 1)) inc.push(['מענק לידה', 210300]);
      if (ym >= addMonths(birth, 1)) inc.push(['קצבת ילדים', 17300]);
    }

    exp.push(['קבועות', fixedFor(s, ym)]);
    exp.push(['הוצאות שוטפות', variable]);
    if (sc.nonRecurring) exp.push(['קרן לא שוטפת', sc.nonRecurring]);
    if (sc.excellence) exp.push(['הפקדה לתיק ההשקעות', sc.excellence]);
    if (sc.peresMonthly && ym >= sc.peresStart && ym < addMonths(sc.peresStart, 13)) exp.push(['שכר לימוד', sc.peresMonthly]);
    if (sc.peresOneTime && ym === sc.peresStart) exp.push(['שכר לימוד חד-פעמי', sc.peresOneTime]);
    if (sc.carInsurance && ym === sc.carInsuranceMonth) exp.push(['חידוש ביטוח רכב', sc.carInsurance]);
    if (ym === sc.carMonth && sc.carExtra) exp.push(['רכב (תוספת על הישן)', sc.carExtra]);
    if (birth && sc.birthPrep && (ym === addMonths(birth, -1) || ym === birth)) exp.push(['הכנה ללידה', Math.round(sc.birthPrep / 2)]);
    if (birth && sc.babyMonthly && ym >= addMonths(birth, 1)) exp.push(['תינוק', sc.babyMonthly]);
    if (over.extra && over.extra[ym]) exp.push(['הוצאה שנבדקת', over.extra[ym]]);
    return { inc, exp };
  }
}

/**
 * תקציב החודש בשכבות:
 * הכנסות צפויות − קבועות − הכרחיות (לפי ממוצע) − חיסכון = פנוי למשתנות.
 * "אפשר להוציא היום" = מה שנשאר מהפנוי ÷ הימים שנשארו בחודש (כולל היום).
 * הוצאה על הכרחיות מעבר לממוצע יורדת מהפנוי.
 */
export function monthPlan(s, ym = thisMonth()) {
  const sc = s.scenario || {};
  const avgs = catAverages(s);
  const { inc, exp } = monthLines(s, sc, ym);
  const ms = monthSummary(s, ym);
  const SAVE = 'הפקדה לתיק ההשקעות';
  // הכנסה: הצפוי מהתחזית, או מה שכבר נכנס בפועל החודש אם הוא גבוה יותר (מילואים, הכנסות לא צפויות)
  const income = Math.max(sum(inc, (x) => x[1]), ms.income);
  const fixedLines = exp.filter((x) => x[0] !== 'הוצאות שוטפות' && x[0] !== SAVE && x[1]);
  const fixed = sum(fixedLines, (x) => x[1]);
  const vcats = s.categories.filter((c) => !c.deleted && c.group === 'variable');
  const row = (c) => ({ cat: c, budget: budgetOf(c, avgs), avg: avgs.byCat[c.id] || 0, spent: ms.byCat[c.id] || 0 });
  const ess = vcats.filter(isEssential).map(row);
  const disc = vcats.filter((c) => !isEssential(c)).map(row);
  const essentials = sum(ess, (e) => e.budget);
  const essSpent = sum(ess, (e) => e.spent);
  const essOver = Math.max(0, essSpent - essentials);
  const savingLines = [...exp.filter((x) => x[0] === SAVE && x[1])];
  if (s.settings.saveTarget) savingLines.push(['יעד חיסכון חודשי', s.settings.saveTarget]);
  const saving = sum(savingLines, (x) => x[1]);
  const free = income - fixed - essentials - saving; // פנוי למשתנות בתחילת החודש
  // לא מסווג לא נספר כגמיש (רובו סופר ודלק שמחכים לקובץ מקס) – הוא מוצג בנפרד כ"מחכה לסיווג"
  const uncat = ms.byCat.uncat || 0;
  const discSpent = sum(disc, (e) => e.spent);
  const discAvg = sum(disc, (e) => e.avg); // כמה הוצאתם על גמיש בממוצע בחודשים האחרונים
  const left = free - essOver - discSpent;
  const dim = daysInMonth(ym);
  const day = ym === thisMonth() ? Number(todayISO().slice(8)) : dim;
  const daysLeft = dim - day + 1;
  const perDay = left > 0 ? Math.floor(left / daysLeft) : 0;
  const plannedDisc = Math.round((Math.max(0, free) * day) / dim);
  const ratio = plannedDisc ? (discSpent + essOver) / plannedDisc : 0;
  const status = free <= 0 ? 'short' : left <= 0 ? 'over' : ratio <= 1 ? 'good' : ratio <= 1.15 ? 'close' : 'fast';
  return { ym, inc, income, incomeSoFar: ms.income, fixedLines, fixed, ess, essentials, essSpent, essOver, disc, discSpent, uncat, discAvg,
    savingLines, saving, free, left, perDay, day, dim, daysLeft, plannedDisc, status, avgMonths: avgs.months };
}

/* ---------------- מצב, התראות והחלטות ---------------- */

export function coverMonths(s) {
  return s.accounts.cushion.balance / (s.settings.essential || 1);
}

export function todayPicture(s) {
  const ym = thisMonth();
  const env = envelopes(s, ym);
  const dim = daysInMonth(ym);
  const day = Number(todayISO().slice(8));
  const daysLeft = dim - day + 1;
  const perDay = env.left > 0 ? Math.floor(env.left / daysLeft) : 0;
  const fc = forecast(s);
  const hasTx = liveTx(s).some((t) => monthKey(t.date) === ym);
  let light = 'ok', reason = 'התקציב והתחזית בסדר';
  if (fc.zeroBreak) { light = 'bad'; reason = `החיסכון לחירום ייגמר ב${monthName(fc.zeroBreak.ym)}`; }
  else if (env.left < 0) { light = 'bad'; reason = 'עברתם את התקציב של החודש'; }
  else if (fc.floorBreak) { light = 'warn'; reason = `ב${monthName(fc.floorBreak.ym)} החיסכון לחירום יורד מתחת לקו האדום`; }
  else if (env.budget && env.spent / env.budget > 0.85 && daysLeft > 5) { light = 'warn'; reason = 'כבר יצא יותר מ-85% מהתקציב של החודש'; }
  return { ym, env, daysLeft, perDay, fc, light, reason, hasTx };
}

/* ---------------- מסך הבית: קצב, רצף, מיקוד שבועי, צנצנות ---------------- */

const variableSpentUntil = (s, ym, lastDay) => {
  const cm = cats(s);
  return sum(liveTx(s).filter((t) => monthKey(t.date) === ym && t.date.slice(8) <= lastDay && ['variable', 'uncat'].includes(cm[t.cat]?.group)), (t) => -t.amount);
};

/** קצב החודש: האם ההוצאה עד היום בתוך מה שמתוכנן עד היום. */
export function monthPace(s) {
  const ym = thisMonth();
  const env = envelopes(s, ym);
  const dim = daysInMonth(ym);
  const day = Number(todayISO().slice(8));
  const planned = Math.round((env.budget * day) / dim);
  const ratio = planned ? env.spent / planned : 0;
  const status = env.left <= 0 ? 'over' : ratio <= 1 ? 'good' : ratio <= 1.15 ? 'close' : 'fast';
  return { env, planned, ratio, status, day, dim };
}

/** כמה ימים ברצף (עד אתמול) ההוצאה המצטברת החודש הייתה בתוך הקצב המתוכנן. */
export function streakDays(s) {
  const ym = thisMonth();
  const budget = variableBudget(s);
  const dim = daysInMonth(ym);
  const today = Number(todayISO().slice(8));
  let n = 0;
  for (let d = today - 1; d >= 1; d--) {
    const dd = String(d).padStart(2, '0');
    if (variableSpentUntil(s, ym, dd) <= (budget * d) / dim) n++; else break;
  }
  return n;
}

/** מיקוד לשבוע: הנושא שהכי חורג מהקצב החודש, עם תקרה שבועית פשוטה. */
export function weeklyFocus(s) {
  const ym = thisMonth();
  const dim = daysInMonth(ym);
  const day = Number(todayISO().slice(8));
  const env = envelopes(s, ym);
  const over = env.list.filter((e) => e.budget > 0).map((e) => ({ ...e, gap: e.spent - (e.budget * day) / dim })).filter((e) => e.gap > 2000).sort((a, b) => b.gap - a.gap)[0];
  if (!over) return null;
  const now = new Date(todayISO() + 'T00:00:00');
  const sunday = new Date(now); sunday.setDate(now.getDate() - now.getDay());
  const from = `${sunday.getFullYear()}-${String(sunday.getMonth() + 1).padStart(2, '0')}-${String(sunday.getDate()).padStart(2, '0')}`;
  const weekSpent = sum(liveTx(s).filter((t) => t.cat === over.cat.id && t.date >= from && t.date <= todayISO()), (t) => -t.amount);
  const limit = Math.round(((over.budget * 7) / dim) / 1000) * 1000 || Math.round((over.budget * 7) / dim);
  return { cat: over.cat, limit, weekSpent, left: limit - weekSpent };
}

/** הצנצנות: חיסכון לחירום (יעד = 6 חודשי הוצאה הכרחית) ומטרות עם סכום יעד. */
export function jars(s) {
  const out = [];
  const target = (s.settings.essential || 0) * 6;
  const cushion = s.accounts.cushion.balance;
  out.push({ id: 'cushion', name: 'חירום', amount: cushion, target, pct: target ? Math.min(1, cushion / target) : 0, sub: `${coverMonths(s).toFixed(1)} חודשים` });
  for (const g of s.goals.filter((x) => !x.deleted && x.kind !== 'life' && x.target > 0).sort((a, b) => a.priority - b.priority).slice(0, 2)) {
    out.push({ id: g.id, name: g.name.replace(/ לפני הלידה| ללידה/, '').replace('הכנה', 'לידה'), amount: g.saved, target: g.target, pct: Math.min(1, g.saved / g.target), sub: `${nis(g.saved)} מתוך ${nis(g.target)}` });
  }
  return out;
}

export function alerts(s) {
  const out = [];
  const today = todayISO();
  const late = s.tasks.filter((t) => !t.deleted && !t.done && t.due && t.due < today);
  if (late.length) out.push({ level: 'bad', icon: '⏰', text: `${late.length} משימות באיחור`, go: 'tasks' });
  const stale = daysUntil(s.accounts.checking.asOf);
  if (stale < -7) out.push({ level: 'warn', icon: '🏦', text: `יתרת העו"ש מעודכנת ל-${s.accounts.checking.asOf.split('-').reverse().join('/')} – ייבוא או עדכון ידני`, go: 'balances' });
  const unc = liveTx(s).filter((t) => t.cat === 'uncat');
  if (unc.length) out.push({ level: 'warn', icon: '❔', text: `${unc.length} תנועות לא מסווגות (${nis(-sum(unc, (t) => t.amount))})`, go: 'uncat' });
  const env = envelopes(s);
  for (const e of env.list) if (e.budget && e.spent > e.budget) out.push({ level: 'warn', icon: e.cat.icon, text: `חריגה ב${e.cat.name}: ${nis(e.spent - e.budget)} מעל התקציב`, go: 'money' });
  out.push(...detectAnomalies(s));
  return out;
}

/** מנוי חדש וחיוב כפול – זיהוי אוטומטי מתוך התנועות. */
export function detectAnomalies(s) {
  const res = [];
  const tx = liveTx(s).filter((t) => t.amount < 0);
  const cur = thisMonth(), prev = addMonths(cur, -1);
  const recent = tx.filter((t) => t.date >= addMonths(cur, -2) + '-01');
  // כפול: אותו בית עסק, אותו סכום, תוך יומיים
  // תשלומים, הוראות קבע וקבועות יורדים באותו סכום שוב ושוב – זה לא כפל
  const byKey = groupBy(recent.filter((t) => !t.installment && !/^(לאומי )?דביט/.test(t.desc) && !['fixed', 'dimona'].includes(groupOf(s, t))), (t) => `${t.desc.slice(0, 14)}|${t.amount}|${t.card || ''}`);
  for (const list of Object.values(byKey)) {
    if (list.length < 2) continue;
    list.sort((a, b) => (a.date < b.date ? -1 : 1));
    for (let i = 1; i < list.length; i++) {
      const gap = (new Date(list[i].date) - new Date(list[i - 1].date)) / 86400000;
      if (gap <= 2 && Math.abs(list[i].amount) >= 3000 && !list[i].okDup) {
        res.push({ level: 'warn', icon: '⚠️', text: `חיוב כפול אפשרי: ${list[i].desc} ${nis(-list[i].amount)}`, go: 'tx', id: list[i].id });
        break;
      }
    }
  }
  // מנוי חדש: בית עסק שחויב בחודש הקודם ובחודש הנוכחי באותו סכום, ולא הופיע קודם
  const older = new Set(tx.filter((t) => t.date < addMonths(cur, -2) + '-01').map((t) => t.desc.slice(0, 14)));
  const mPrev = tx.filter((t) => monthKey(t.date) === prev);
  const mCur = tx.filter((t) => monthKey(t.date) === cur);
  const shopping = ['super', 'fuel', 'eatout', 'health', 'clothing', 'gifts', 'leisure'];
  for (const t of mCur) {
    const k = t.desc.slice(0, 14);
    if (older.has(k) || -t.amount < 2000 || shopping.includes(t.cat) || t.installment) continue;
    if (mPrev.some((p) => p.desc.slice(0, 14) === k && p.amount === t.amount)) {
      res.push({ level: 'warn', icon: '🔁', text: `נראה כמו מנוי חדש: ${t.desc} ${nis(-t.amount)} בחודש`, go: 'tx', id: t.id });
    }
  }
  return res.slice(0, 4);
}

/**
 * יועץ מובנה: רשימת המלצות קצרות לפי חשיבות, מחושבות מהנתונים העדכניים.
 * כל המלצה: כותרת קצרה, משפט אחד, ופעולה אחת.
 */
export function advice(s) {
  const out = [];
  const tp = todayPicture(s);
  const today = todayISO();
  const P = partner(s);
  // 1. הכרית מול הרצפה
  if (tp.fc.floorBreak) {
    const dec = topDecision(s);
    const best = dec.options.find((o) => o.rec);
    out.push({ pri: tp.fc.zeroBreak ? 100 : 90, level: tp.fc.zeroBreak ? 'bad' : 'warn', icon: '⚠️',
      title: `לחזק את צנצנת החירום לפני ${monthName(tp.fc.floorBreak.ym).split(' ')[0]}`,
      text: best ? `מה הכי עוזר: ${best.t}.` : 'צריך עוד הכנסה או להוציא פחות.',
      act: 'decision', btn: 'לראות אפשרויות' });
  }
  // 2. חריגה ממעטפה החודש
  const over = tp.env.list.filter((e) => e.budget && e.spent > e.budget).sort((a, b) => (b.spent - b.budget) - (a.spent - a.budget));
  if (over.length) {
    const e = over[0];
    out.push({ pri: 70, level: 'warn', icon: e.cat.icon, title: `חריגה ב${e.cat.name}: ${nis(e.spent - e.budget)}`,
      text: over.length > 1 ? `ועוד ${over.length - 1} נושאים שעברו את התקציב. כדאי לעצור הוצאות כאלה עד סוף החודש.` : 'כדאי לעצור הוצאות כאלה עד סוף החודש.',
      act: 'cat', cat: e.cat.id, btn: 'לראות לאן הלך' });
  }
  // 3. משימות באיחור
  const late = s.tasks.filter((t) => !t.deleted && !t.done && t.due && t.due < today);
  if (late.length) out.push({ pri: 80, level: 'bad', icon: '⏰', title: late.length === 1 ? 'משימה אחת באיחור' : `${late.length} משימות באיחור`,
    text: late[0].title, act: 'tasks', btn: 'למשימות' });
  // 4. תקציב לא מציאותי
  const avg = actualAverages(s, 4);
  if (avg) {
    const budget = variableBudget(s);
    if (avg.variable > budget * 1.2) out.push({ pri: 60, level: 'warn', icon: '📊',
      title: `בפועל יוצא ${nis(avg.variable)} בחודש על השוטף`,
      text: `תכננו ${nis(budget)}. או שמוציאים פחות, או שמעדכנים את התכנון כדי שהתחזית תהיה אמיתית.`,
      act: 'budget', btn: 'לעדכן תקציב' });
  }
  // 5. נתונים ישנים / לא מסווגים
  const stale = daysUntil(s.accounts.checking.asOf);
  if (stale < -14) out.push({ pri: 50, level: 'warn', icon: '⇪', title: 'הנתונים לא עדכניים', text: `הייבוא האחרון עד ${s.accounts.checking.asOf.split('-').reverse().join('/')}. 10 דקות של ייבוא מעדכנות הכול.`, act: 'import', btn: 'לייבא' });
  const unc = liveTx(s).filter((t) => t.cat === 'uncat');
  if (unc.length) out.push({ pri: 30, level: 'info', icon: '❔', title: `${unc.length} הוצאות שלא ברור על מה`, text: 'אומרים פעם אחת על מה – והאפליקציה תזכור.', act: 'uncat', btn: 'לשייך' });
  // 6. מנוי חדש / חיוב כפול
  for (const a of detectAnomalies(s)) out.push({ pri: 55, level: 'warn', icon: a.icon, title: a.text, text: 'כדאי לבדוק שזה מוכר לכם.', act: 'tx', id: a.id, btn: 'לבדוק' });
  // 7. משימה קרובה (השבוע)
  const soon = s.tasks.filter((t) => !t.deleted && !t.done && t.due && t.due >= today && daysUntil(t.due) <= 7).sort((a, b) => (a.due < b.due ? -1 : 1));
  if (soon.length) out.push({ pri: 40, level: 'info', icon: '📌', title: 'השבוע', text: soon[0].title, act: 'tasks', btn: 'למשימות' });
  // 8. הכול טוב
  if (!out.length) out.push({ pri: 1, level: 'ok', icon: '✓', title: 'הכול בשליטה', text: `יש בחיסכון לחירום מספיק ל-${coverMonths(s).toFixed(1)} חודשים. ממשיכים ככה.`, act: 'future', btn: 'לתחזית' });
  return out.sort((a, b) => b.pri - a.pri);
}

/** "אפשר להרשות?" – השפעה על המעטפה, על הכרית ועל הרצפה. */
export function canAfford(s, { amount, payments = 1, cat = 'misc', month = thisMonth() }) {
  const per = Math.round(amount / payments);
  const base = forecast(s);
  const extra = {};
  for (let i = 0; i < payments; i++) {
    const ym = addMonths(month, i);
    if (ym > thisMonth()) extra[ym] = (extra[ym] || 0) + per;
  }
  const nowPart = month <= thisMonth() ? per : 0;
  const after = forecast(s, { extra, extraNow: nowPart });
  const env = envelopes(s);
  const e = env.list.find((x) => x.cat.id === cat);
  const lowDiff = after.low.cushion - base.low.cushion;
  let verdict = 'ok', text = 'אפשר. החיסכון לחירום נשאר מעל הקו האדום.';
  if (after.zeroBreak) { verdict = 'bad'; text = 'לא כדאי: החיסכון לחירום ייגמר.'; }
  else if (after.floorBreak && !base.floorBreak) { verdict = 'bad'; text = `לא כדאי עכשיו: זה מוריד את החיסכון לחירום מתחת לקו האדום ב${monthName(after.floorBreak.ym)}.`; }
  else if (after.floorBreak) { verdict = 'warn'; text = 'זהירות: החיסכון לחירום כבר צפוי לרדת מתחת לקו האדום, וכל הוצאה מורידה אותו עוד.'; }
  else if (e && nowPart && e.left - nowPart < 0) { verdict = 'warn'; text = `אפשר, אבל התקציב של ${e.cat.name} ייגמר החודש.`; }
  return { verdict, text, per, lowBefore: base.low, lowAfter: after.low, lowDiff, envelope: e, after };
}

/** ההחלטה הכי חשובה כרגע + אפשרויות מחושבות. */
export function topDecision(s) {
  const base = forecast(s);
  if (!base.floorBreak) {
    return { q: 'החיסכון לחירום בסדר. מה עושים עם מה שנשאר?', options: [
      { t: 'להקדים את מטרת הרכב', d: 'כל שקל ממילואים → קופת הרכב' },
      { t: 'להשאיר בחיסכון לחירום', d: `יש מספיק ל- ${coverMonths(s).toFixed(1)} חודשי הוצאה חיונית` },
    ] };
  }
  const gap = s.settings.floor - base.low.cushion;
  const opt = (t, over) => {
    const f = forecast(s, over);
    return { t, d: `הכי נמוך: ${nis(f.low.cushion)} ב${monthName(f.low.ym)}`, ok: !f.floorBreak, over, low: f.low.cushion };
  };
  // כמה מילואים בחודש צריך כדי שהרצפה לא תישבר (חיפוש בקוד, צעדים של ₪250)
  const reservesFor = (over = {}) => {
    for (let r = 25000; r <= 3000000; r += 25000) if (!forecast(s, { ...over, reserves: (s.scenario.reserves || 0) + r }).floorBreak) return r;
    return null;
  };
  const options = [];
  const rAlone = reservesFor();
  if (rAlone) options.push(opt(`עוד מילואים: בערך ${nis(rAlone)} בחודש`, { reserves: (s.scenario.reserves || 0) + rAlone }));
  const combo = { carExtra: 0, excellence: 0 };
  if (s.scenario.noamMode !== 'job') Object.assign(combo, { noamMode: 'job', noamStart: addMonths(thisMonth(), 1), noamAmount: s.scenario.noamAmount || 370000 });
  options.push(opt(`${s.scenario.noamMode !== 'job' ? `משכורת של ${partner(s)} (${nis(s.scenario.noamAmount || 370000)}) + ` : ''}הפסקה זמנית של ההפקדה לתיק ההשקעות + רכב רק מכסף של מילואים`, combo));
  const rCombo = reservesFor(combo);
  if (rCombo && forecast(s, combo).floorBreak) options.push(opt(`השילוב + מילואים בערך ${nis(rCombo)} בחודש`, { ...combo, reserves: (s.scenario.reserves || 0) + rCombo }));
  options.push(opt('רק לדחות את הרכב', { carExtra: 0 }));
  options.sort((a, b) => Number(b.ok) - Number(a.ok) || b.low - a.low);
  if (options[0]) options[0].rec = true;
  return { q: `כדי שבחיסכון לחירום יישארו לפחות ${nis(s.settings.floor)}, חסרים ${nis(gap)}. מה עושים?`, options, gap };
}

/* ---------- תקציב שבועי לגמיש ---------- */

/** השבוע (ראשון–שבת, בתוך החודש): כמה מותר לגמיש השבוע, כמה כבר יצא וכמה נשאר.
 *  התקציב = מה שנשאר מהגמיש בתחילת השבוע, מחולק לפי מספר הימים שנשארו בחודש. */
export function weekPlan(s, p = monthPlan(s)) {
  const day = 86400000;
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const today = todayISO();
  const t0 = new Date(today + 'T00:00:00Z').getTime();
  const dow = new Date(t0).getUTCDay(); // 0 = ראשון
  const ws = iso(t0 - dow * day), we = iso(t0 + (6 - dow) * day);
  const mStart = p.ym + '-01', mEnd = p.ym + '-' + String(p.dim).padStart(2, '0');
  const from = ws < mStart ? mStart : ws, to = we > mEnd ? mEnd : we;
  const dd = (a, b) => Math.round((new Date(b) - new Date(a)) / day);
  const discIds = new Set(p.disc.map((d) => d.cat.id));
  const spentIn = (a, b) => -sum(liveTx(s).filter((t) => discIds.has(t.cat) && t.date >= a && t.date <= b), (t) => t.amount);
  const before = from > mStart ? spentIn(mStart, iso(new Date(from).getTime() - day)) : 0;
  const leftAtStart = p.free - before;
  const budget = Math.max(0, Math.round((leftAtStart * (dd(from, to) + 1)) / (dd(from, mEnd) + 1)));
  const spent = spentIn(from, today);
  return { from, to, budget, spent, left: budget - spent, resetsSunday: we <= mEnd };
}