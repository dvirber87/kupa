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
/* ---------- מטרות בתחזית ---------- */
export const GOAL_LINE = 'מטרה: ';
/** מטרות כסף פעילות עם יעד ומועד (לא מוקפאות): כל אחת = הוצאה בחודש היעד. מועד שעבר → החודש הבא. */
export function goalLines(s) {
  const first = addMonths(thisMonth(), 1);
  return (s.goals || []).filter((g) => !g.deleted && g.kind !== 'life' && !g.paused && g.target > 0 && g.due && (g.saved || 0) < g.target + 1)
    .map((g) => ({ id: g.id, name: g.name, ym: g.due < first ? first : g.due, amount: g.target }));
}

/**
 * הדרך למטרות (מסוכם עם דביר 22/12/2026): המטרות נחסכות מההכנסה החודשית, לא מהחיסכון לחירום.
 * בכל חודש עד המועד: מה שפנוי אחרי קבועות, הכרחיות וחיסכון (monthPlan.free), פחות מה שמטרות קודמות כבר לקחו.
 * חודש במינוס תורם 0. הרכב מקבל רק מה שנשאר מעבר לממוצע הבילויים (כמו funPlan).
 */
export function goalRoad(s) {
  const cur = thisMonth();
  const list = (s.goals || []).filter((g) => !g.deleted && g.kind !== 'life').sort((a, b) => (a.priority || 99) - (b.priority || 99));
  const plans = new Map();
  const plan = (ym) => { if (!plans.has(ym)) plans.set(ym, monthPlan(s, ym)); return plans.get(ym); };
  const used = new Map(); // ym → כמה כבר נלקח למטרות קודמות
  const out = [];
  for (const g of list) {
    if (g.paused) { out.push({ g, status: 'paused' }); continue; }
    if (!(g.target > 0)) { out.push({ g, status: 'undefined' }); continue; }
    const rest = Math.max(0, g.target - (g.saved || 0));
    const due = !g.due || g.due < cur ? cur : g.due;
    const car = /רכב|אוטו/.test(g.name || '');
    const avail = (ym) => { const p = plan(ym); const pk = pocketMonth(s, ym); return Math.max(0, p.free - pk - (car ? Math.max(0, (p.discAvg || 0) - pk) : 0) - (used.get(ym) || 0)); };
    const take = (to) => { let left = rest; for (let m = cur; m <= to && left > 0; m = addMonths(m, 1)) { const a = Math.min(avail(m), left); if (a > 0) { used.set(m, (used.get(m) || 0) + a); left -= a; } } };
    let got = 0, ym = cur;
    for (; ym <= due; ym = addMonths(ym, 1)) got += avail(ym);
    const perMonth = Math.ceil(rest / (monthsBetween(cur, due) + 1) / 100) * 100;
    if (got >= rest) { take(due); out.push({ g, status: 'ok', ym: due, perMonth }); continue; }
    let later = null, sumL = got;
    for (let m = addMonths(due, 1), i = 0; i < 24; m = addMonths(m, 1), i++) { sumL += avail(m); if (sumL >= rest) { later = m; break; } }
    if (later) { take(later); out.push({ g, status: 'later', ym: later, due, perMonth }); }
    else { take(due); out.push({ g, status: 'short', ym: due, room: got, gap: rest - got, perMonth }); }
  }
  return { list: out };
}
const monthsBetween = (a, b) => { const [y0, m0] = a.split('-').map(Number); const [y, m] = b.split('-').map(Number); return Math.max(0, (y - y0) * 12 + (m - m0)); };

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
    if (sc.peresMonthly && ym >= sc.peresStart && ym < addMonths(sc.peresStart, sc.peresCount || 13)) exp.push(['שכר לימוד', sc.peresMonthly]);
    if (sc.peresOneTime && ym === sc.peresStart) exp.push(['שכר לימוד חד-פעמי', sc.peresOneTime]);
    if (sc.carInsurance && ym === sc.carInsuranceMonth) exp.push(['חידוש ביטוח רכב', sc.carInsurance]);
    // מטרות כסף עם יעד: הכסף יוצא בחודש היעד. רכב והכנה ללידה – לפי המטרה (אם יש לה יעד) במקום ההערכה הישנה בתרחיש.
    const all = goalLines(s);
    const gl = over.goalLines || all;
    const covered = (re) => all.some((g) => re.test(g.name));
    if (ym === sc.carMonth && sc.carExtra && !covered(/רכב/)) exp.push(['רכב (תוספת על הישן)', sc.carExtra]);
    if (birth && sc.birthPrep && !covered(/לידה/) && (ym === addMonths(birth, -1) || ym === birth)) exp.push(['הכנה ללידה', Math.round(sc.birthPrep / 2)]);
    for (const g of gl) if (g.ym === ym) exp.push([GOAL_LINE + g.name, g.amount]);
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
  // מטרות לא נכנסות לתקציב החודשי (הן יוצאות מהחיסכון בחודש היעד, ומוצגות במסך המטרות)
  const fixedLines = exp.filter((x) => x[0] !== 'הוצאות שוטפות' && x[0] !== SAVE && !x[0].startsWith(GOAL_LINE) && x[1]);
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
  // אותו חשבון כמו במסך הבית: הכנסות − קבועות − הכרחיות − חיסכון = מה שנשאר לבילויים ופינוקים
  const plan = monthPlan(s, ym);
  const perDay = plan.perDay;
  const fc = forecast(s);
  const hasTx = liveTx(s).some((t) => monthKey(t.date) === ym);
  let light = 'ok', reason = 'התקציב והתחזית בסדר';
  if (fc.zeroBreak) { light = 'bad'; reason = `החיסכון לחירום ייגמר ב${monthName(fc.zeroBreak.ym)}`; }
  else if (plan.status === 'short') { light = 'bad'; reason = `החודש חסרים ${nis(-plan.free)} כדי לכסות את החשבונות, הסופר והחיסכון`; }
  else if (plan.status === 'over') { light = 'bad'; reason = `הכסף לבילויים ופינוקים נגמר החודש (חריגה של ${nis(-plan.left)})`; }
  else if (fc.floorBreak) { light = 'warn'; reason = `ב${monthName(fc.floorBreak.ym)} החיסכון לחירום יורד מתחת לקו האדום`; }
  else if (env.budget && env.spent / env.budget > 0.85 && daysLeft > 5) { light = 'warn'; reason = 'כבר יצא יותר מ-85% מהתקציב של החודש'; }
  return { ym, env, plan, daysLeft, perDay, fc, light, reason, hasTx };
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
  // 1. החיסכון לחירום מול הקו האדום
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

/** "אפשר להרשות?" – השפעה על המעטפה, על החיסכון לחירום ועל הקו האדום. */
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
  // ימי השבוע: יום "בתוך התקציב" = מה שיצא מתחילת השבוע עד סופו לא עבר את החלק היחסי של התקציב עד אותו יום
  const nDays = dd(from, to) + 1;
  const days = [];
  for (let i = 0; i < nDays; i++) {
    const d = iso(new Date(from).getTime() + i * day);
    const st = d > today ? 'future' : d === today ? 'today' : spentIn(from, d) <= (budget * (i + 1)) / nDays ? 'ok' : 'over';
    days.push({ date: d, st });
  }
  let streak = 0;
  for (const x of days.filter((x) => x.st === 'ok' || x.st === 'over').reverse()) { if (x.st !== 'ok') break; streak++; }
  return { from, to, budget, spent, left: budget - spent, resetsSunday: we <= mEnd, days, streak };
}
/* ---------- בדיקת תקינות: מה כנראה לא מדויק בנתונים, ואיך לתקן ---------- */

/** מחזירה רשימת ממצאים. לכל ממצא: kind, title, detail, ומה התיקון (ids / cat+amount). */
export function healthCheck(s) {
  const DAY = 86400000;
  const all = s.transactions.filter((t) => !t.deleted);
  const counted = all.filter((t) => !t.excluded);
  const byId = new Map(all.map((t) => [t.id, t]));
  const GEN = /^(לאומי )?דביט/;
  const issues = [];
  const ag = (a) => Math.abs(a);

  // 1. דביט שנספר פעמיים: "לאומי דביט" בעו"ש + אותה קנייה במקס (אותו סכום, עד 4 ימים)
  const maxD = counted.filter((t) => t.source === 'max' && t.debit);
  const claimed = new Set(maxD.filter((m) => m.debitPair && byId.get(m.debitPair)?.excluded).map((m) => m.id));
  const dbl = [];
  for (const l of counted.filter((t) => t.source === 'leumi' && GEN.test(t.desc) && t.amount < 0)) {
    const m = maxD.find((x) => !claimed.has(x.id) && x.amount === l.amount && ag(new Date(x.date) - new Date(l.date)) <= 4 * DAY);
    if (m) { claimed.add(m.id); dbl.push(l.id); }
  }
  if (dbl.length) issues.push({ kind: 'double', ids: dbl, amount: -sum(dbl, (id) => byId.get(id).amount),
    title: `${dbl.length} קניות בדביט נספרו פעמיים`, detail: 'כל קנייה מופיעה גם במקס (עם שם העסק) וגם בעו"ש כ"לאומי דביט". התיקון: שורת העו"ש לא תיספר.' });

  // 2. תשלומים / הוראות קבע במקס שנרשמו בחודש הקנייה ולא בחודש החיוב
  const inst = counted.filter((t) => t.source === 'max' && !t.debit && t.amount < 0 && t.chargeDate && !t.buyDate && (new Date(t.chargeDate) - new Date(t.date)) / DAY > 45);
  if (inst.length) issues.push({ kind: 'install', ids: inst.map((t) => t.id), amount: -sum(inst, (t) => t.amount),
    title: `${inst.length} תשלומים רשומים בחודש הלא נכון`, detail: 'תשלומים והוראות קבע נספרים בחודש הקנייה במקום בחודש שבו הם יורדים. התיקון: כל תשלום עובר לחודש החיוב.' });

  // 3. "תנועת היום" בעו"ש שלא הפכה לסופית, למרות שיש כבר תנועות מאוחרות יותר – כנראה בוטלה
  const lastL = counted.filter((t) => t.source === 'leumi' && !t.pending).map((t) => t.date).sort().pop() || '';
  const gone = counted.filter((t) => t.source === 'leumi' && t.pending && lastL && (new Date(lastL) - new Date(t.date)) / DAY >= 3 &&
    !counted.some((r) => r.source === 'leumi' && !r.pending && r.amount === t.amount && r.desc.split(' · ')[0] === t.desc.split(' · ')[0] && (new Date(r.date) - new Date(t.date)) / DAY >= 0 && (new Date(r.date) - new Date(t.date)) / DAY <= 5));
  if (gone.length) issues.push({ kind: 'pending', ids: gone.map((t) => t.id), amount: -sum(gone, (t) => t.amount),
    title: gone.length === 1 ? 'תנועה זמנית אחת שלא ירדה בפועל' : `${gone.length} תנועות זמניות שלא ירדו בפועל`, detail: `הופיעו ב"תנועות היום" בבנק, אבל בקבצים מאוחרים יותר אין להן גרסה סופית – כנראה הרשאה שבוטלה. התיקון: לא לספור אותן (אפשר להחזיר).` });

  // 4. קבועה שהסכום שלה השתנה: בשני החודשים המלאים האחרונים שניהם רחוקים מהתקציב באותו כיוון
  const m1 = addMonths(thisMonth(), -1), m2 = addMonths(thisMonth(), -2);
  const s1 = monthSummary(s, m1), s2 = monthSummary(s, m2);
  for (const c of s.categories.filter((x) => !x.deleted && ['fixed', 'dimona'].includes(x.group) && x.budget > 0 && (!x.until || x.until >= thisMonth()))) {
    const a1 = s1.byCat[c.id] || 0, a2 = s2.byCat[c.id] || 0;
    const off = (a) => ag(a - c.budget) > Math.max(3000, c.budget * 0.15);
    const same = Math.sign(a1 - c.budget) === Math.sign(a2 - c.budget);
    const stable = ag(a1 - a2) <= Math.max(3000, Math.max(a1, a2) * 0.15);
    if (off(a1) && off(a2) && same && stable && a1 > 0 && a2 > 0) {
      const avg = Math.round((a1 + a2) / 2 / 100) * 100;
      issues.push({ kind: 'drift', cat: c.id, amount: avg, title: `${c.icon || ''} ${c.name}: בתקציב ${nis(c.budget)}, בפועל כ-${nis(avg)}`,
        detail: `ב-${monthName(m2)} ${nis(a2)}, ב-${monthName(m1)} ${nis(a1)}. התיקון: לעדכן את התקציב ל-${nis(avg)}.` });
    }
  }

  // 5. הוצאות בלי קטגוריה ב-60 הימים האחרונים (אין תיקון אוטומטי – צריך לבחור)
  const since = new Date(Date.now() - 60 * DAY).toISOString().slice(0, 10);
  const goneIds = new Set(gone.map((t) => t.id));
  const unc = counted.filter((t) => t.cat === 'uncat' && t.amount < 0 && t.date >= since && !goneIds.has(t.id));
  if (unc.length) issues.push({ kind: 'uncat', ids: unc.map((t) => t.id), amount: -sum(unc, (t) => t.amount),
    title: `${unc.length} הוצאות בלי קטגוריה`, detail: 'הן לא נספרות באף שכבה בתקציב עד שמסווגים אותן.' });
  return issues;
}

/* ---------- חיובים צפויים: מה יורד מהעו"ש בימים הקרובים, ואיפה הנקודה הנמוכה ---------- */

/** הנכס: שכירות מול משכנתא, כמה מהתשלום הוא ריבית (הערכה לפי הריביות השמורות), ומתי הריבית מתעדכנת. */
export function propertyInfo(s) {
  const m = s.accounts?.mortgage;
  const tracks = m?.tracks || [];
  if (!tracks.length) return null;
  const live = liveTx(s);
  const last = (cat) => live.filter((t) => t.cat === cat && !t.pending).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const rents = live.filter((t) => t.cat === 'in_rent' && t.amount > 0).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 3).map((t) => t.amount).sort((a, b) => a - b);
  const rent = rents.length ? rents[Math.floor(rents.length / 2)] : 0; // חציון: חודש עם החזר חד-פעמי לא מטה
  const pay = Math.abs(last('mortgage')?.amount || m.monthly || 0);
  const total = sum(tracks, (t) => t.balance);
  const variable = sum(tracks.filter((t) => t.variable), (t) => t.balance);
  const reset = tracks.map((t) => t.reset).filter((d) => d && d >= todayISO()).sort()[0] || '';
  return { rent, pay, flow: rent - pay, interest: Math.round(sum(tracks, (t) => t.balance * t.rate / 1200)), variableShare: total ? variable / total : 0, reset };
}

/** לפי מה שחוזר בעו"ש כל חודש (יום קבוע בחודש), חיובי מקס שכבר ידועים, והוצאה יומיומית לפי הממוצע. */
export function upcoming(s, days = 14) {
  const DAY = 86400000;
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const today = todayISO();
  const end = iso(new Date(today).getTime() + days * DAY);
  const chk = s.accounts.checking;
  const start = chk.asOf && chk.asOf < today ? iso(new Date(chk.asOf).getTime() + DAY) : today;
  const cm = cats(s);
  const live = liveTx(s);
  const from = addMonths(thisMonth(), -3) + '-01';
  const groups = ['fixed', 'dimona', 'income', 'saving'];
  const byCat = {};
  for (const t of live) {
    if (t.source !== 'leumi' || t.pending || t.date < from) continue;
    if (groups.includes(cm[t.cat]?.group)) (byCat[t.cat] ||= []).push(t);
  }
  const events = [];
  for (const [cid, list] of Object.entries(byCat)) {
    const c = cm[cid];
    if (['fixed', 'dimona'].includes(c.group) && !(c.budget > 0)) continue; // מושהה (למשל פרס)
    const perMonth = {};
    for (const t of list) { const k = t.date.slice(0, 7); if (!perMonth[k] || ag2(t.amount) > ag2(perMonth[k].amount)) perMonth[k] = t; }
    const occ = Object.values(perMonth).sort((a, b) => (a.date < b.date ? -1 : 1));
    if (occ.length < 2) continue;
    // רק מה שחוזר באותו סכום בערך (עד 25% הבדל בין שתי הפעמים האחרונות) – מענקים חד-פעמיים לא נחשבים
    const [pa, pb] = occ.slice(-2).map((t) => ag2(t.amount));
    if (ag2(pa - pb) > Math.max(pa, pb) * 0.25) continue;
    const dms = occ.map((t) => Number(t.date.slice(8))).sort((a, b) => a - b);
    const dom = dms[Math.floor(dms.length / 2)];
    const amount = occ[occ.length - 1].amount;
    for (const ym of [thisMonth(), addMonths(thisMonth(), 1)]) {
      const date = ym + '-' + String(Math.min(dom, daysInMonth(ym))).padStart(2, '0');
      if (date < start || date > end) continue;
      if (live.some((t) => t.cat === cid && t.source === 'leumi' && monthKey(t.date) === ym)) continue; // כבר ירד החודש
      events.push({ date, name: c.name, icon: c.icon || '•', amount, kind: c.group });
    }
  }
  // שכר לימוד בתשלומים (מהתרחיש): יום קבוע בחודש, והתשלום הראשון ביום משלו
  const sc = s.scenario || {};
  if (sc.peresMonthly && sc.peresStart) {
    for (const ym of [thisMonth(), addMonths(thisMonth(), 1)]) {
      if (ym < sc.peresStart || ym >= addMonths(sc.peresStart, sc.peresCount || 13)) continue;
      const day = ym === sc.peresStart && sc.peresFirstDay ? sc.peresFirstDay : sc.peresDay || 15;
      let date = ym + '-' + String(day).padStart(2, '0');
      if (date < start && ym === thisMonth()) date = start; // היום עבר ועוד לא ירד – עדיין צפוי
      if (date < start || date > end) continue;
      if (live.some((t) => cm[t.cat]?.name?.includes('פרס') && monthKey(t.date) === ym && t.amount < 0)) continue; // כבר ירד
      events.push({ date, name: 'שכר לימוד פרס', icon: '🎓', amount: -sc.peresMonthly, kind: 'fixed' });
    }
  }
  const bills = {};
  for (const t of live) if (t.source === 'max' && !t.debit && t.chargeDate && t.chargeDate >= start && t.chargeDate <= end) bills[t.chargeDate] = (bills[t.chargeDate] || 0) + t.amount;
  for (const [d, a] of Object.entries(bills)) events.push({ date: d, name: 'חיוב מקס (מה שכבר ידוע)', icon: '💳', amount: a, kind: 'card' });
  // קניות בדביט שכבר בוצעו אבל עוד לא ירדו מהעו"ש (יורדות כמה ימים אחרי הקנייה)
  const deb = {};
  for (const t of live) if (t.source === 'max' && t.debit && !t.debitPair && t.amount < 0) {
    const d = t.chargeDate || t.date;
    if (d >= start && d <= end) { const k = d < today ? today : d; deb[k] = (deb[k] || 0) + t.amount; }
  }
  for (const [d, a] of Object.entries(deb)) events.push({ date: d, name: 'קניות בדביט שעוד לא ירדו', icon: '💳', amount: a, kind: 'card' });
  events.sort((a, b) => (a.date < b.date ? -1 : 1));
  const p = monthPlan(s);
  // הוצאה יומיומית (סופר, דלק, פארם, בילויים): מה שנשאר מהממוצע החודש מחולק לימים שנשארו; בחודש הבא – הממוצע המלא
  const monthEnd = p.ym + '-' + String(p.dim).padStart(2, '0');
  const restDays = Math.max(1, Math.round((new Date(monthEnd) - new Date(start)) / DAY) + 1);
  const dailyNow = Math.round((Math.max(0, p.essentials - p.essSpent) + Math.max(0, (p.discAvg || 0) - p.discSpent)) / restDays);
  const dailyNext = Math.round((p.essentials + (p.discAvg || 0)) / 30);
  const daily = dailyNow;
  let bal = chk.balance, low = { amount: bal, date: chk.asOf };
  for (let t = new Date(start).getTime(); iso(t) <= end; t += DAY) {
    const d = iso(t);
    bal -= d <= monthEnd ? dailyNow : dailyNext;
    for (const e of events.filter((x) => x.date === d)) bal += e.amount;
    if (bal < low.amount) low = { amount: bal, date: d };
  }
  const nDays = Math.round((new Date(end) - new Date(start)) / DAY) + 1;
  return { start, end, asOf: chk.asOf, balance: chk.balance, events, daily, nDays, endBal: bal, low };
}
const ag2 = (a) => Math.abs(a);

/** למה בבנק כתוב סכום אחר: קניות בדביט שעוד לא ירדו, ותנועות קבועות שמועדן כבר הגיע. rest = מה שנשאר בלי הסבר. */
export function bankGap(s, bank) {
  const gap = bank - s.accounts.checking.balance;
  const today = todayISO();
  const parts = [];
  let rest = gap;
  // פריט נכנס להסבר רק אם הוא באמת מקטין את הפער
  const add = (p) => { if (Math.abs(rest - p.amount) < Math.abs(rest)) { parts.push(p); rest -= p.amount; } };
  const { start, events } = upcoming(s, 0);
  liveTx(s).filter((t) => t.source === 'max' && t.debit && !t.debitPair && t.amount < 0 && t.date <= today && (t.chargeDate || t.date) >= start)
    .sort((a, b) => a.amount - b.amount).forEach((t) => add({ date: t.date, name: t.desc, amount: t.amount, kind: 'debit' }));
  events.filter((e) => e.kind !== 'card').sort((a, b) => ag2(b.amount) - ag2(a.amount)).forEach((e) => add({ date: e.date, name: e.name, amount: e.amount, kind: 'due' }));
  return { gap, parts, rest };
}

/* ---------- דף הבית: כמה אפשר להוציא על בילויים (v44) ---------- */

/** הצורך החודשי של מטרת כסף פתוחה (כמו goals.monthlyNeed – כאן כדי לא ליצור תלות בין הקבצים). */
const goalNeed = (g, ym) => {
  if (g.kind === 'life' || !(g.target > 0) || (g.saved || 0) >= g.target) return 0;
  let n = 12;
  if (g.due) { const [y, m] = g.due.split('-').map(Number); const [y0, m0] = ym.split('-').map(Number); n = Math.max(1, (y - y0) * 12 + (m - m0) + 1); }
  return Math.ceil(Math.max(0, g.target - (g.saved || 0)) / n / 100) * 100;
};

/**
 * הכסף לבילויים החודש, לפי מה שסוכם עם דביר (22/12/2026):
 * הכנסות − קבועות − הכרחיות (ממוצע) − חיסכון − חיסכון למטרות לפי סדר החשיבות.
 * הרכב מוותר ראשון: הוא מקבל רק מה שנשאר מעבר לממוצע הבילויים שלכם.
 */
export function funPlan(s, p = monthPlan(s)) {
  const list = (s.goals || []).filter((g) => !g.deleted && !g.paused).sort((a, b) => (a.priority || 99) - (b.priority || 99));
  const isCar = (g) => /רכב|אוטו/.test(g.name || '');
  const need = (g) => goalNeed(g, p.ym);
  // כל המטרות (כולל הלידה) נחסכות מההכנסה; החיסכון לחירום לא מממן מטרות (דביר, 22/12/2026)
  const others = sum(list.filter((g) => !isCar(g)), need);
  const carNeed = sum(list.filter(isCar), need);
  const pocket = pocketMonth(s, p.ym); // דמי הכיס שמורים קודם, והם חלק מהסכום לבילויים
  const room = p.free - pocket - others; // מה שנשאר אחרי דמי הכיס והמטרות החשובות
  const car = Math.min(carNeed, Math.max(0, room - Math.max(0, (p.discAvg || 0) - pocket)));
  const budget = pocket + Math.max(0, room - car);
  // carCut = מה שהרכב ויתר עליו לטובת הבילויים (לא מה שחסר לו כי אין מספיק כסף בכלל)
  return { budget, pocket, others, carNeed, car, carCut: Math.min(carNeed, Math.max(0, room)) - car, room };
}

/* ---------- דמי כיס שבועיים וימים בלי בילויים (v52, אושר 25/12/2026) ---------- */

export const POCKET_FROM = '2026-12-27'; // השבוע הראשון (יום ראשון)
const utc = (d) => new Date(d + 'T00:00:00Z').getTime();
const addD = (d, n) => new Date(utc(d) + n * 86400000).toISOString().slice(0, 10);
const sundayOf = (d) => addD(d, -new Date(utc(d)).getUTCDay());
/** דמי כיס לכל אחד בשבוע. 0 = כבוי. */
export const pocketWeek = (s) => s.settings.pocketWeek ?? 5000;
/** דמי הכיס של שניכם בחודש: לפי מספר ימי ראשון שבו. */
export function pocketMonth(s, ym) {
  let n = 0;
  for (let i = 1; i <= daysInMonth(ym); i++) { const d = `${ym}-${String(i).padStart(2, '0')}`; if (d >= POCKET_FROM && new Date(utc(d)).getUTCDay() === 0) n++; }
  return n * pocketWeek(s) * (s.settings.names?.length || 2);
}
/** הכיס השבוע (ראשון–שבת): כמה נשאר לכל אחד, לפי תנועות שסומנו "מהכיס של". */
export function pocket(s) {
  const today = todayISO(), amount = pocketWeek(s);
  const started = today >= POCKET_FROM;
  const from = started ? sundayOf(today) : POCKET_FROM, to = addD(from, 6);
  const people = (s.settings.names || []).map((name) => {
    const spent = -sum(liveTx(s).filter((t) => t.pocket === name && t.date >= from && t.date <= to), (t) => t.amount);
    return { name, spent, left: amount - spent };
  });
  return { amount, started, from, to, people };
}
export const isDisc = (s, id) => { const c = cats(s)[id]; return !!c && c.group === 'variable' && !isEssential(c); };
/** ימים בלי בילויים: יום שסומן ושאין בו הוצאה על בילויים ופינוקים. סופר, דלק וחשבונות לא שוברים את הרצף. */
export function quietDays(s) {
  const today = todayISO(), from = sundayOf(today);
  const disc = new Set(s.categories.filter((c) => isDisc(s, c.id)).map((c) => c.id));
  const spent = new Set(liveTx(s).filter((t) => t.amount < 0 && disc.has(t.cat)).map((t) => t.date));
  const marked = new Set((s.noSpend || []).filter((x) => !x.deleted).map((x) => x.id));
  const ok = (d) => marked.has(d) && !spent.has(d);
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addD(from, i)).map((d) => ({ date: d, today: d === today, st: ok(d) ? 'ok' : spent.has(d) && d <= today ? 'spent' : d > today ? 'future' : 'none' }));
  let streak = 0;
  for (let d = ok(today) ? today : addD(today, -1); ok(d); d = addD(d, -1)) streak++;
  const count = days.filter((d) => d.st === 'ok').length;
  const perDay = (sum([...disc], (id) => catAverages(s).byCat[id] || 0) * 12) / 365;
  return { today, days, streak, count, marked: ok(today), spentToday: spent.has(today), less: Math.round(count * perDay) };
}

/**
 * סיכום החודש שנסגר (v53): עד 3 דברים שהלכו טוב, ודבר אחד לחודש החדש. רק מה שבאמת קרה – אם אין מה לשבח, good ריק.
 * השוואות להוצאות מופיעות רק כשהייבוא מכסה את כל החודש ואין בו תנועות לא מסווגות.
 */
export function monthRecap(s) {
  const cur = thisMonth(), ym = addMonths(cur, -1);
  const end = `${ym}-${String(daysInMonth(ym)).padStart(2, '0')}`;
  const ms = monthSummary(s, ym);
  const full = (s.accounts.checking.asOf || '') >= end && !ms.uncat;
  const good = [];
  const dep = sum((s.goals || []).filter((g) => !g.deleted), (g) => sum((g.deposits || []).filter((d) => !d.deleted && d.ym === ym), (d) => d.amount));
  if (dep > 0) good.push({ icon: '🎯', t: 'נכנס למטרות', v: nis(dep) });
  const disc = new Set(s.categories.filter((c) => isDisc(s, c.id)).map((c) => c.id));
  const spentDays = new Set(ms.tx.filter((t) => t.amount < 0 && disc.has(t.cat)).map((t) => t.date));
  const quiet = (s.noSpend || []).filter((x) => !x.deleted && monthKey(x.id) === ym && !spentDays.has(x.id)).length;
  if (quiet) good.push({ icon: '✓', t: 'ימים בלי בילויים', v: String(quiet) });
  const prev = [...new Set(liveTx(s).map((t) => monthKey(t.date)))].filter((m) => m < ym).sort().slice(-3).map((m) => monthSummary(s, m));
  const diffs = full && prev.length >= 2 ? s.categories.filter((c) => !c.deleted && c.group === 'variable')
    .map((c) => { const avg = Math.round(sum(prev, (x) => x.byCat[c.id] || 0) / prev.length); return { c, avg, d: (ms.byCat[c.id] || 0) - avg }; })
    .filter((x) => x.avg > 0 && Math.abs(x.d) >= Math.max(5000, x.avg * 0.1)).sort((a, b) => a.d - b.d) : [];
  if (diffs.length && diffs[0].d < 0) good.push({ icon: diffs[0].c.icon || '•', t: `${diffs[0].c.name}, מול הממוצע`, v: `${nis(-diffs[0].d)} פחות` });
  if (full && ms.net > 0 && good.length < 3) good.push({ icon: '₪', t: 'נכנס יותר ממה שיצא', v: nis(ms.net) });
  // דבר אחד לחודש החדש
  const sc = s.scenario || {}, p = monthPlan(s), free = p.free - pocketMonth(s, cur);
  const worst = diffs[diffs.length - 1];
  const goal = (s.goals || []).filter((g) => !g.deleted && !g.paused && goalNeed(g, cur) > 0).sort((a, b) => (a.priority || 99) - (b.priority || 99))[0];
  let next = '';
  if (sc.carInsurance && sc.carInsuranceMonth === cur) next = `ביטוח הרכב מתוכנן לחודש הזה: ${nis(sc.carInsurance)}`;
  else if (free < 0) next = `לפי התחזית חסרים החודש ${nis(-free)}. כדאי לדחות מה שלא דחוף`;
  else if (worst && worst.d > 0) next = `${worst.c.name}: בחודש שעבר יצאו ${nis(worst.d)} יותר מהממוצע`;
  else if (goal && free >= 10000) next = `להפקיד ${nis(Math.min(goalNeed(goal, cur), free))} ל${goal.name}`;
  return { ym, good, next, full, show: Number(todayISO().slice(8)) <= 7 && !!(good.length || next) && ms.count > 0 };
}

/** השבוע (ראשון–שבת): התקציב לבילויים השבוע, כמה יצא, ו"אפשר להוציא היום" = מה שנשאר ÷ הימים שנשארו בשבוע. */
export function homeWeek(s) {
  const p = monthPlan(s);
  const f = funPlan(s, p);
  const w = weekPlan(s, { ...p, free: f.budget });
  const today = todayISO();
  const daysLeft = Math.round((new Date(w.to) - new Date(today)) / 86400000) + 1;
  const today_ = w.left > 0 ? Math.floor(w.left / Math.max(1, daysLeft)) : 0;
  return { ...w, daysLeft, today: today_, fun: f, plan: p };
}

/** מה עוד ירד מהעו"ש עד סוף החודש, והיתרה הצפויה ב-1 לחודש הבא. */
export function monthEnd(s) {
  const ym = thisMonth();
  const dim = daysInMonth(ym);
  const days = Math.max(0, dim - Number(todayISO().slice(8)));
  const end = ym + '-' + String(dim).padStart(2, '0');
  const chk = s.accounts.checking;
  // בלי תאריך יתרה (או יתרה מלפני יותר מחודש) אין על מה לבנות תחזית
  if (!chk.asOf || daysUntil(chk.asOf) < -31) return { events: [], dailyTotal: 0, endBal: chk.balance, endDate: end, balance: chk.balance, asOf: chk.asOf, none: true };
  const u = upcoming(s, days);
  const events = u.events.filter((e) => e.date <= end);
  return { ...u, events, dailyTotal: u.daily * u.nDays, endDate: end };
}