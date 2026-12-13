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
