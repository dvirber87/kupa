// מטרות: מטרות כסף ומטרות חיים, לכל אחת רשימת צעדים. צעד עם תאריך מופיע גם בלוז.
// מבנה: { id, name, icon, kind: 'money'|'life', owner, due: 'YYYY-MM', note, priority, target, saved, steps: [{ id, text, done, date? }] }

export const isLife = (g) => g.kind === 'life';

/** המטרות הפעילות לפי סדר העדיפות. */
export const live = (s) => (s.goals || []).filter((g) => !g.deleted).sort((a, b) => (a.priority || 99) - (b.priority || 99));

export const steps = (g) => g.steps || [];

/** התקדמות 0–1: מטרת כסף לפי מה שנחסך; מטרת חיים (או כסף בלי יעד) לפי הצעדים שסומנו. */
export function progress(g) {
  if (!isLife(g) && g.target > 0) return Math.max(0, Math.min(1, (g.saved || 0) / g.target));
  const st = steps(g);
  return st.length ? st.filter((x) => x.done).length / st.length : 0;
}

/** הצעד הפתוח הראשון ברשימה של מטרה. */
export const nextOf = (g) => steps(g).find((x) => !x.done) || null;

/** הצעד הבא של הבית: המטרה הכי חשובה שיש לה צעד פתוח. */
export function nextStep(s) {
  for (const g of live(s)) { const step = nextOf(g); if (step) return { goal: g, step }; }
  return null;
}

/* ---------- מטרות שזזות: הפקדות לפי סדר החשיבות ---------- */

/** כמה חודשים נשארו עד מועד המטרה, כולל החודש הנוכחי (לפחות 1). בלי מועד – 12. */
export function monthsLeft(g, ym) {
  if (!g.due) return 12;
  const [y, m] = g.due.split('-').map(Number);
  const [y0, m0] = ym.split('-').map(Number);
  return Math.max(1, (y - y0) * 12 + (m - m0) + 1);
}

/** כמה צריך לשים בצד כל חודש כדי להגיע ליעד בזמן (מעוגל למעלה לשקל שלם). */
export function monthlyNeed(g, ym) {
  if (isLife(g) || !(g.target > 0)) return 0;
  const rest = Math.max(0, g.target - (g.saved || 0));
  return Math.ceil(rest / monthsLeft(g, ym) / 100) * 100;
}

/** כמה נכנס למטרה בחודש מסוים. */
export const inMonth = (g, ym) => (g.deposits || []).filter((d) => !d.deleted && d.ym === ym).reduce((a, d) => a + d.amount, 0);

/** מטרות כסף פתוחות (יש יעד ועוד לא הושלמו), לפי סדר החשיבות. */
export const openMoney = (s) => live(s).filter((g) => !isLife(g) && g.target > 0 && (g.saved || 0) < g.target);

/** חלוקת סכום לפי סדר החשיבות: קודם הצורך החודשי של כל מטרה לפי הסדר,
 *  ומה שנשאר – למטרה הראשונה שעוד לא הושלמה, ואז לבאה. */
export function allocate(s, amount, ym) {
  const list = openMoney(s);
  const got = new Map();
  let left = Math.max(0, amount);
  for (const g of list) {
    const give = Math.min(monthlyNeed(g, ym) - inMonth(g, ym), g.target - (g.saved || 0), left);
    if (give > 0) { got.set(g.id, give); left -= give; }
  }
  for (const g of list) {
    if (left <= 0) break;
    const give = Math.min(g.target - (g.saved || 0) - (got.get(g.id) || 0), left);
    if (give > 0) { got.set(g.id, (got.get(g.id) || 0) + give); left -= give; }
  }
  return { parts: list.filter((g) => got.has(g.id)).map((g) => ({ goal: g, amount: got.get(g.id) })), rest: left };
}