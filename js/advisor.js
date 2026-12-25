// היועץ בתוך האפליקציה. המספרים מחושבים כאן בקוד; ה-AI (Gemini דרך השרת שלנו) רק מסביר.
// פרטיות: יוצאים רק סיכומים לפי נושא. בלי שמות (במקומם P1/P2), בלי תיאורי תנועות, בלי הערות ובלי משימות.
import { api } from './store.js';
import * as calc from './calc.js';
import { live as goalsLive, isLife, progress } from './goals.js';
import { thisMonth, monthKey, addMonths, nis, toAg, monthName } from './util.js';

const sh = (ag) => Math.round(ag / 100);
const findCat = (s, q) => {
  if (!q) return null;
  const c = s.categories.find((x) => x.id === q) || s.categories.find((x) => x.name.includes(q) || q.includes(x.name));
  return c || null;
};

/** כלים מקומיים: כל מספר שהיועץ רואה מגיע מכאן. */
export function runTool(s, name, input = {}) {
  switch (name) {
    case 'get_overview': {
      const tp = calc.todayPicture(s);
      return {
        חשבונות: Object.fromEntries(Object.values(s.accounts).map((a) => [a.name, sh(a.balance)])),
        קו_אדום_לחיסכון: sh(s.settings.floor), חודשי_כיסוי: Number(calc.coverMonths(s).toFixed(1)),
        מצב: tp.reason,
        // אותו חשבון כמו במסך הבית – כדי שהיועץ לא יסתור את האפליקציה
        תקציב_החודש: { הכנסות_צפויות: sh(tp.plan.income), קבועות: sh(tp.plan.fixed), הכרחיות_לפי_ממוצע: sh(tp.plan.essentials), חיסכון: sh(tp.plan.saving),
          נשאר_לבילויים_ופינוקים: sh(tp.plan.free), יצא_על_בילויים: sh(tp.plan.discSpent), נשאר_עכשיו: sh(Math.max(0, tp.plan.left)), ממוצע_בילויים_בחודש: sh(tp.plan.discAvg || 0),
          דמי_כיס_לכל_אחד_בשבוע: sh(calc.pocketWeek(s)), ימים_שנשארו: tp.daysLeft, אפשר_ליום: sh(tp.perDay) },
        תחזית: { הכי_נמוך: sh(tp.fc.low.cushion), חודש_הכי_נמוך: tp.fc.low.ym, מתחת_לקו_האדום_ב: tp.fc.floorBreak?.ym || null, נגמר_ב: tp.fc.zeroBreak?.ym || null },
        // מטרת חיים: רק שם ואחוז (בלי צעדים, הערות או תאריכים)
        מטרות: goalsLive(s).map((g) => (isLife(g) ? { שם: g.name, סוג: 'חיים', התקדמות: Math.round(progress(g) * 100) + '%' } : { שם: g.name, יעד: sh(g.target), נחסך: sh(g.saved), עד: g.due })),
      };
    }
    case 'month_summary': {
      const ym = input.month || thisMonth();
      const ms = calc.monthSummary(s, ym);
      const env = calc.envelopes(s, ym);
      const cm = calc.cats(s);
      return { חודש: ym, הכנסות: sh(ms.income), הוצאות: sh(ms.expense), חיסכון: sh(ms.saving), נטו: sh(ms.net), לא_מסווג: ms.uncat,
        לפי_נושא: Object.fromEntries(Object.entries(ms.byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => [cm[k]?.name || k, sh(v)])),
        תקציב_מול_ביצוע: env.list.map((e) => ({ נושא: e.cat.name, תקציב: sh(e.budget), יצא: sh(e.spent), נשאר: sh(e.left) })) };
    }
    case 'run_forecast': {
      const over = { ...input };
      for (const k of ['noamAmount', 'reserves', 'excellence', 'carExtra']) if (over[k] != null) over[k] = toAg(over[k]);
      const f = calc.forecast(s, over);
      return { חודשים: f.months.map((m) => ({ חודש: m.ym, נכנס: sh(m.income), יוצא: sh(m.expense), חיסכון_בסוף: sh(m.cushion) })),
        הכי_נמוך: { סכום: sh(f.low.cushion), חודש: f.low.ym }, קו_אדום: sh(s.settings.floor),
        מתחת_לקו_האדום_ב: f.floorBreak?.ym || null, נגמר_ב: f.zeroBreak?.ym || null,
        דמי_לידה_הערכה: { סהכ: sh(f.maternity.total), הערה: 'הערכה – לאמת מול ביטוח לאומי' } };
    }
    case 'can_afford': {
      const cat = findCat(s, input.category)?.id || 'misc';
      const r = calc.canAfford(s, { amount: toAg(input.amount), payments: input.payments || 1, month: input.month || thisMonth(), cat });
      return { סכום: input.amount, מסקנה: r.verdict, הסבר: r.text, הכי_נמוך_לפני: sh(r.lowBefore.cushion), הכי_נמוך_אחרי: sh(r.lowAfter.cushion),
        תקציב_הנושא: r.envelope ? { נושא: r.envelope.cat.name, נשאר: sh(r.envelope.left) } : null };
    }
    case 'category_trend': {
      const c = findCat(s, input.category);
      if (!c) return null;
      const months = [0, -1, -2, -3].map((d) => addMonths(thisMonth(), d));
      return { נושא: c.name, לפי_חודש: Object.fromEntries(months.map((ym) => [ym, sh(calc.monthSummary(s, ym).byCat[c.id] || 0)])) };
    }
    default: return null;
  }
}

/* ---------- הסתרת שמות ---------- */
const aliases = (s) => (s.settings.names || []).map((n, i) => [n, `P${i + 1}`]);
// שם העיר של נכס ("נכס X") ושמות בנקים/חברות כרטיסים – לא יוצאים
const places = (s) => [...new Set(Object.values(s.accounts || {}).map((a) => (a.name.match(/נכס\s+([^\s(]+)/) || [])[1]).filter(Boolean))];
const BRANDS = /(?<!ביטוח )לאומי|אקסלנס|ישראכרט|הפועלים|דיסקונט|מזרחי[- ]?טפחות|(?<![א-ת])(?:מקס|כאל)(?![א-ת])/g;
export function anonymize(s, text) {
  let t = String(text || '');
  for (const [n, a] of aliases(s)) if (n) t = t.split(n).join(a);
  for (const p of places(s)) t = t.split(p).join('הנכס').split('נכס הנכס').join('הנכס');
  return t.replace(BRANDS, '').replace(/\d{7,}/g, '•••'); // מספרי חשבון/כרטיס – לעולם לא יוצאים
}
const restore = (s, text) => { let t = String(text || ''); for (const [n, a] of aliases(s)) t = t.split(a).join(n); return t; };

const amountIn = (q) => {
  const m = q.replace(/,/g, '').match(/(?:₪\s*)?(\d{2,7})(?:\s*(?:₪|ש"ח|שח|שקל))?/);
  return m ? Number(m[1]) : 0;
};
const catIn = (s, q) => s.categories.find((c) => !c.deleted && c.name.split(/\s+ו?/).some((w) => w.length > 2 && q.includes(w)));

/** תמונת מצב מוסתרת לשאלה הזו בלבד. */
export function snapshot(s, question) {
  const out = {
    כללי: runTool(s, 'get_overview'),
    החודש: runTool(s, 'month_summary'),
    חודש_קודם: runTool(s, 'month_summary', { month: addMonths(thisMonth(), -1) }),
    תחזית: runTool(s, 'run_forecast'),
  };
  if (s.settings.dueDate) out.כללי.לידה_צפויה = monthKey(s.settings.dueDate);
  const amt = amountIn(question);
  if (amt >= 10) out.בדיקת_הוצאה = runTool(s, 'can_afford', { amount: amt, category: catIn(s, question)?.id });
  const c = catIn(s, question);
  if (c) out.נושא_בשאלה = runTool(s, 'category_trend', { category: c.id });
  return anonymize(s, JSON.stringify(out));
}

/** תשובה בלי AI (אין מפתח, אין רשת, או שנגמרה המכסה היומית): מהמנוע המובנה. */
export function localAnswer(s, q) {
  const amt = amountIn(q);
  const c = catIn(s, q);
  if (amt >= 10 && /לקנות|להרשות|לשלם|להוציא|קנייה|לקחת/.test(q)) {
    const r = runTool(s, 'can_afford', { amount: amt, category: c?.id });
    return `אמלק: ${r.הסבר}\nהחיסכון לחירום בנקודה הכי נמוכה: ${nis(r.הכי_נמוך_לפני * 100)} ← ${nis(r.הכי_נמוך_אחרי * 100)}.`
      + (r.תקציב_הנושא ? `\nבתקציב של ${r.תקציב_הנושא.נושא} נשאר החודש ${nis(r.תקציב_הנושא.נשאר * 100)}.` : '');
  }
  if (c) {
    const t = runTool(s, 'category_trend', { category: c.id });
    const [cur, prev] = Object.values(t.לפי_חודש);
    return `אמלק: על ${c.name} יצא החודש ${nis(cur * 100)}, ובחודש שעבר ${nis(prev * 100)}.\n`
      + Object.entries(t.לפי_חודש).map(([ym, v]) => `• ${ym.split('-').reverse().join('/')}: ${nis(v * 100)}`).join('\n');
  }
  const tp = calc.todayPicture(s);
  const tips = calc.advice(s).slice(0, 3);
  const p = tp.plan;
  const now = p.free <= 0 ? `החודש אין כסף פנוי לבילויים ופינוקים – ${nis(p.income)} נכנסים, ו-${nis(p.fixed + p.essentials + p.saving)} הולכים לקבועות, להכרחיות ולחיסכון.`
    : p.left > 0 ? `נשאר לבילויים ופינוקים החודש ${nis(p.left)} – בערך ${nis(p.perDay)} ליום.`
    : `הכסף לבילויים ופינוקים נגמר החודש (חריגה של ${nis(-p.left)}).`;
  const far = tp.fc.floorBreak && !/חירום/.test(tp.reason) ? `\nבתחזית: ב${monthName(tp.fc.floorBreak.ym)} החיסכון לחירום יורד מתחת לקו האדום.` : '';
  return `אמלק: ${tp.reason}\n${now}${far}\n\nהכי חשוב עכשיו:\n`
    + tips.map((t, i) => `${i + 1}. ${t.title}${t.text ? ' – ' + t.text : ''}`).join('\n');
}

/** שאלה ליועץ: AI אם יש, ואם לא – המנוע המובנה. */
export async function ask(s, history, question, { hasAi } = {}) {
  if (hasAi && navigator.onLine) {
    try {
      const r = await api('ask', {
        question: anonymize(s, question),
        snapshot: snapshot(s, question),
        history: history.slice(-8).map((m) => ({ role: m.role, text: anonymize(s, m.text) })),
      });
      return { text: restore(s, r.text), source: 'ai' };
    } catch (e) {
      const why = { ai_quota: 'נגמרה המכסה החינמית להיום', no_ai_key: 'היועץ החכם עוד לא הופעל בשרת' }[e.message] || 'היועץ החכם לא זמין כרגע';
      return { text: localAnswer(s, question), source: 'local', note: why };
    }
  }
  return { text: localAnswer(s, question), source: 'local', note: navigator.onLine ? '' : 'אין אינטרנט' };
}

export const QUICK = [
  'מה המצב שלנו החודש?',
  'אפשר להרשות לקנות משהו ב-₪800?',
  'כמה הוצאנו על סופר בחודש שעבר?',
  'סיכום חודש: מה הלך טוב, איפה ברח הכסף, ו-3 פעולות לחודש הבא',
  'מה הכי חשוב לעשות השבוע?',
];
