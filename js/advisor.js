// יועץ Claude: השיחה עוברת דרך Apps Script (המפתח לא בטלפון). כל מספר מגיע מכלי שרץ כאן בקוד.
import { api } from './store.js';
import * as calc from './calc.js';
import { sum, thisMonth, monthKey, addMonths, nis, todayISO, uid, toAg } from './util.js';

// הפרופיל האישי מגיע מהגיליון הפרטי (state.profile) – לא נשמר בקוד הציבורי
const system = (s) => `אתה היועץ הכלכלי האישי של משק הבית, בתוך האפליקציה "הקופה". אתה מנוסה בתכנון פיננסי למשפחות צעירות בישראל: תזרים ותקציב, חיסכון, משכנתא, פנסיה, ביטוחים וזכויות (ביטוח לאומי, מס, מילואים).

עובדות קבועות על משק הבית:
${(s.profile && s.profile.text) || '(עוד לא נטען פרופיל – בקש מהמשתמש לחבר את האפליקציה לגיליון.)'}
המשתמש שמדבר איתך עכשיו: ${s._me || 'לא ידוע'}.

כללי עבודה – חובה:
1. כל מספר בתשובה חייב להגיע מכלי (tool). אל תחשב בראש ואל תמציא נתונים. אם אין כלי שעונה – אמור שחסר נתון ומה צריך.
2. תמיד תתחיל ב"אמלק:" ומשפט-שניים של תשובה ישירה. אחר כך פירוט קצר, בעברית פשוטה, בלי ערימות מספרים.
3. כשיש החלטה – תן 2–3 אפשרויות עם המחיר של כל אחת והמלצה, וההחלטה שלהם.
4. זכויות (דמי לידה, אבטלה, עוסק, מס): הכלים נותנים הערכה בלבד. סמן "לאמת מול ביטוח לאומי / רו"ח לפני ביצוע". ציין מתי צריך רו"ח, יועץ פנסיוני או יועץ משכנתאות.
5. אל תמליץ על מוצר השקעה ספציפי. אתה לא יועץ מורשה.
6. ביטוחים – בשפה פשוטה מאוד.
7. אם המשתמש מבקש להוסיף משימה – השתמש ב-add_task.
התאריך היום: ${todayISO()}.`;

export const TOOLS = [
  { name: 'get_overview', description: 'תמונת מצב: יתרות (עו"ש, כרית, תיקים), רצפת כרית, מעטפות החודש, משימות פתוחות, מטרות, ותוצאת התחזית הבסיסית.', input_schema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'query_transactions', description: 'מחפש תנועות ומחשב סכום. סכום חיובי = הוצאה. אפשר לסנן לפי חודש (YYYY-MM), טווח תאריכים, קטגוריה (id או שם), וטקסט חופשי בתיאור.', input_schema: { type: 'object', properties: { month: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, category: { type: 'string' }, text: { type: 'string' }, limit: { type: 'integer' } }, additionalProperties: false } },
  { name: 'month_summary', description: 'סיכום חודש: הכנסות, הוצאות לפי קטגוריה, חיסכון, נטו, ומעטפות מול תקציב.', input_schema: { type: 'object', properties: { month: { type: 'string', description: 'YYYY-MM; ברירת מחדל: החודש הנוכחי' } }, additionalProperties: false } },
  { name: 'run_forecast', description: 'תחזית כרית חודש-חודש עד 07/2027. אפשר לשנות הנחות: noamMode (none|job|unemployment|business), noamAmount (₪ נטו), noamStart (YYYY-MM), reserves (₪ לחודש), excellence (₪ לחודש), carExtra (₪), carMonth, variableMode (budget|actual), peresMonthly, peresOneTime.', input_schema: { type: 'object', properties: { noamMode: { type: 'string' }, noamAmount: { type: 'number' }, noamStart: { type: 'string' }, reserves: { type: 'number' }, excellence: { type: 'number' }, carExtra: { type: 'number' }, carMonth: { type: 'string' }, variableMode: { type: 'string' }, peresMonthly: { type: 'number' }, peresOneTime: { type: 'number' } }, additionalProperties: false } },
  { name: 'can_afford', description: 'בודק אם אפשר להרשות הוצאה: השפעה על המעטפה ועל הכרית מול הרצפה. amount ב-₪.', input_schema: { type: 'object', properties: { amount: { type: 'number' }, payments: { type: 'integer' }, month: { type: 'string' }, category: { type: 'string' } }, required: ['amount'], additionalProperties: false } },
  { name: 'add_task', description: 'מוסיף משימה לרשימה המשותפת.', input_schema: { type: 'object', properties: { title: { type: 'string' }, due: { type: 'string', description: 'YYYY-MM-DD' }, owner: { type: 'string' }, note: { type: 'string' } }, required: ['title'], additionalProperties: false } },
];

const sh = (ag) => Math.round(ag / 100);
const findCat = (s, q) => {
  if (!q) return null;
  const c = s.categories.find((x) => x.id === q) || s.categories.find((x) => x.name.includes(q) || q.includes(x.name));
  return c || null;
};

export function runTool(s, name, input, { addTask } = {}) {
  switch (name) {
    case 'get_overview': {
      const tp = calc.todayPicture(s);
      const acc = Object.fromEntries(Object.entries(s.accounts).map(([k, a]) => [a.name, { ש: sh(a.balance), נכון_ל: a.asOf }]));
      return {
        חשבונות: acc, רצפת_כרית: sh(s.settings.floor), חודשי_כיסוי: Number(calc.coverMonths(s).toFixed(1)),
        רמזור: tp.light, סיבה: tp.reason,
        מעטפות_החודש: { תקציב: sh(tp.env.budget), יצא: sh(tp.env.spent), נשאר: sh(tp.env.left), ימים_שנשארו: tp.daysLeft, ליום: sh(tp.perDay), יש_תנועות_החודש: tp.hasTx },
        תחזית: { שפל: sh(tp.fc.low.cushion), חודש_שפל: tp.fc.low.ym, נשבר_ברצפה: tp.fc.floorBreak?.ym || null, נגמר: tp.fc.zeroBreak?.ym || null },
        תרחיש: { בן_זוג: s.scenario.noamMode, בן_זוג_סכום: sh(s.scenario.noamAmount), מילואים: sh(s.scenario.reserves), הפקדה_לתיק: sh(s.scenario.excellence), רכב: sh(s.scenario.carExtra), חודש_רכב: s.scenario.carMonth },
        מטרות: s.goals.filter((g) => !g.deleted).map((g) => ({ שם: g.name, יעד: sh(g.target), נחסך: sh(g.saved), עד: g.due })),
        משימות_פתוחות: s.tasks.filter((t) => !t.done && !t.deleted).slice(0, 12).map((t) => ({ משימה: t.title, עד: t.due, אחראי: t.owner })),
      };
    }
    case 'query_transactions': {
      const cat = findCat(s, input.category);
      let tx = calc.liveTx(s);
      if (input.month) tx = tx.filter((t) => monthKey(t.date) === input.month);
      if (input.from) tx = tx.filter((t) => t.date >= input.from);
      if (input.to) tx = tx.filter((t) => t.date <= input.to);
      if (cat) tx = tx.filter((t) => t.cat === cat.id);
      if (input.text) tx = tx.filter((t) => t.desc.toLowerCase().includes(input.text.toLowerCase()));
      tx.sort((a, b) => (a.date < b.date ? 1 : -1));
      const total = -sum(tx, (t) => t.amount);
      return { מספר_תנועות: tx.length, סכום_הוצאה_נטו: total / 100, קטגוריה: cat?.name || null,
        תנועות: tx.slice(0, input.limit || 25).map((t) => ({ תאריך: t.date, תיאור: t.desc, סכום: -t.amount / 100 })), הערה: tx.length ? '' : 'אין תנועות מתאימות – ייתכן שעוד לא יובאו קבצים לתקופה הזו' };
    }
    case 'month_summary': {
      const ym = input.month || thisMonth();
      const ms = calc.monthSummary(s, ym);
      const env = calc.envelopes(s, ym);
      const cm = calc.cats(s);
      return { חודש: ym, הכנסות: sh(ms.income), הוצאות: sh(ms.expense), חיסכון: sh(ms.saving), נטו: sh(ms.net), לא_מסווג: ms.uncat,
        לפי_קטגוריה: Object.fromEntries(Object.entries(ms.byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => [cm[k]?.name || k, sh(v)])),
        מעטפות: env.list.map((e) => ({ מעטפה: e.cat.name, תקציב: sh(e.budget), יצא: sh(e.spent), נשאר: sh(e.left) })), מספר_תנועות: ms.count };
    }
    case 'run_forecast': {
      const over = { ...input };
      for (const k of ['noamAmount', 'reserves', 'excellence', 'carExtra', 'peresMonthly', 'peresOneTime']) if (over[k] != null) over[k] = toAg(over[k]);
      const f = calc.forecast(s, over);
      return { הנחות: { ...Object.fromEntries(Object.entries(f.sc).filter(([k]) => k !== 'updatedAt').map(([k, v]) => [k, typeof v === 'number' ? sh(v) : v])), משתנות_לחודש: sh(f.variable) },
        דמי_לידה_הערכה: { ליום: f.maternity.daily, סהכ: sh(f.maternity.total), בסיס: f.maternity.basis, הערה: 'לאמת מול ביטוח לאומי' },
        חודשים: f.months.map((m) => ({ חודש: m.ym, הכנסה: sh(m.income), הוצאה: sh(m.expense), כרית_בסוף: sh(m.cushion) })),
        שפל: { סכום: sh(f.low.cushion), חודש: f.low.ym }, רצפה: sh(s.settings.floor), נשבר_ברצפה: f.floorBreak?.ym || null, נגמר: f.zeroBreak?.ym || null };
    }
    case 'can_afford': {
      const cat = findCat(s, input.category)?.id || 'misc';
      const r = calc.canAfford(s, { amount: toAg(input.amount), payments: input.payments || 1, month: input.month || thisMonth(), cat });
      return { מסקנה: r.verdict, הסבר: r.text, לתשלום: sh(r.per), שפל_לפני: sh(r.lowBefore.cushion), שפל_אחרי: sh(r.lowAfter.cushion), חודש_שפל: r.lowAfter.ym, מעטפה: r.envelope ? { שם: r.envelope.cat.name, נשאר: sh(r.envelope.left) } : null };
    }
    case 'add_task': {
      const t = { id: uid(), title: input.title, due: input.due || '', owner: input.owner || '', note: (input.note || '') + ' (נוסף ע״י היועץ)', area: 'יועץ', done: false };
      addTask?.(t);
      return { נוסף: true, משימה: t.title, עד: t.due };
    }
    default: return { error: 'unknown tool' };
  }
}

/** לולאת שיחה: שולח, מריץ כלים מקומית, מחזיר תשובה סופית. */
export async function ask(s, history, userText, { onStep, addTask } = {}) {
  const messages = [...history, { role: 'user', content: userText }];
  const used = [];
  for (let step = 0; step < 8; step++) {
    const res = await api('claude', { body: { system: system(s), tools: TOOLS, messages, effort: 'low' } });
    const msg = res.message;
    messages.push({ role: 'assistant', content: msg.content });
    if (msg.stop_reason === 'refusal') return { text: 'היועץ לא יכול לענות על השאלה הזו. נסו לנסח אחרת.', messages, used };
    if (msg.stop_reason !== 'tool_use') {
      const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      return { text, messages, used };
    }
    const results = [];
    for (const b of msg.content.filter((x) => x.type === 'tool_use')) {
      let out;
      try { out = runTool(s, b.name, b.input || {}, { addTask }); } catch (e) { out = { error: String(e.message) }; }
      used.push(b.name);
      onStep?.(b.name);
      results.push({ type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(out) });
    }
    messages.push({ role: 'user', content: results });
  }
  return { text: 'אמלק: לא הצלחתי לסיים את החישוב. נסו שאלה ממוקדת יותר.', messages, used };
}

/** מצב חינמי: הודעה מוכנה להדבקה ב-Claude – שאלה + תמונת מצב שחושבה כאן בקוד. */
export function snapshotPrompt(s, question) {
  const ov = runTool(s, 'get_overview', {});
  const ms = runTool(s, 'month_summary', {});
  const prev = runTool(s, 'month_summary', { month: addMonths(thisMonth(), -1) });
  const fc = runTool(s, 'run_forecast', {});
  const lines = [
    `שאלה: ${question}`,
    '',
    'אתה היועץ הכלכלי של משק הבית שלנו. ענה בעברית פשוטה, התחל ב"אמלק:", תן 2–3 אפשרויות עם המחיר של כל אחת והמלצה.',
    'כל המספרים למטה חושבו באפליקציית "הקופה" מהנתונים המאומתים שלנו – השתמש רק בהם ואל תמציא נתונים. אם חסר נתון, אמור מה חסר.',
    'זכויות (ביטוח לאומי, מס): לסמן "לאמת לפני ביצוע". לא להמליץ על מוצר השקעה ספציפי.',
    `שואל/ת: ${s._me || ''} · תאריך: ${todayISO()}`,
    '',
    s.profile?.text ? `רקע:\n${s.profile.text}\n` : '',
    `תמונת מצב: ${JSON.stringify(ov)}`,
    `החודש: ${JSON.stringify(ms)}`,
    `החודש הקודם: ${JSON.stringify(prev)}`,
    `תחזית (תוכנית נוכחית): ${JSON.stringify({ שפל: fc.שפל, רצפה: fc.רצפה, נשבר_ברצפה: fc.נשבר_ברצפה, נגמר: fc.נגמר, חודשים: fc.חודשים, דמי_לידה: fc.דמי_לידה_הערכה })}`,
  ];
  return lines.filter((l) => l !== '').join('\n');
}

export const QUICK = [
  'מה המצב שלנו החודש?',
  'אפשר להרשות לקנות משהו ב-₪800?',
  'מה יקרה אם בן/בת הזוג יתחילו לעבוד בחודש הבא ב-₪4,000?',
  'כמה הוצאנו על דלק בחודש שעבר?',
  'סיכום חודש: מה הלך טוב, איפה ברח הכסף, ו-3 פעולות לחודש הבא',
  'מה הכי חשוב לעשות השבוע?',
];
