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
/* ---------- דיוק מטרה בשאלות מנחות ---------- */
// כל המחירים כאן הם הערכות פתיחה בלבד – המשתמשים משנים לפי מה שהם יודעים. הסכומים בשקלים (לא באגורות).

/** איזה שאלון מתאים למטרה, לפי השם. */
export function wizardType(g) {
  const n = g.name || '';
  if (/חופשה|טיסה|חו"ל/.test(n)) return 'vacation';
  if (/לידה|תינוק/.test(n)) return 'birth';
  if (/רכב|אוטו/.test(n)) return 'car';
  if (/עסק|איפור/.test(n)) return 'business';
  return 'other';
}

export const WIZ = {
  vacation: {
    intro: 'כמה תעלה החופשה? עונים על 5 שאלות, והיעד מחושב לבד.',
    fields: [
      { k: 'flights', q: 'כמה עולות הטיסות לשניכם, הלוך וחזור?', hint: 'בערך: קפריסין או יוון ₪1,600–2,500 לזוג. חופשה בארץ – ₪0', def: 2000 },
      { k: 'nights', q: 'כמה לילות?', hint: '', def: 4, unit: 'לילות' },
      { k: 'hotel', q: 'כמה עולה לילה במלון או בדירה?', hint: 'בערך ₪400–900 ללילה', def: 600 },
      { k: 'daily', q: 'כמה תוציאו ביום על אוכל, נסיעות ובילויים?', hint: 'בערך ₪300–500 ליום לזוג', def: 400 },
      { k: 'ins', q: 'ביטוח נסיעות שמכסה הריון', hint: 'לבדוק שהפוליסה מכסה את שבוע ההריון בזמן הטיסה', def: 300 },
    ],
    items: (a) => [['טיסות', a.flights], [`לינה (${a.nights} לילות)`, a.nights * a.hotel], [`אוכל, נסיעות ובילויים (${a.nights + 1} ימים)`, (a.nights + 1) * a.daily], ['ביטוח נסיעות עם כיסוי הריון', a.ins]],
    dueHint: 'כדאי לטוס עד שבוע 28 בהריון (בערך 03/02/2027). אחרי זה חברות רבות דורשות אישור רופא – לאמת מול חברת התעופה והרופאה.',
  },
  car: {
    intro: 'כמה כסף צריך בפועל כדי להחליף רכב? היעד = מחיר הרכב, פחות מה שמקבלים על הישן ופחות הלוואה, ועוד ההוצאות הנלוות.',
    fields: [
      { k: 'price', q: 'כמה עולה הרכב שהייתם רוצים?', hint: 'משומש, 7 מקומות או משפחתי – לפי מחירון', def: 0 },
      { k: 'current', q: 'כמה תקבלו על הרכב הנוכחי?', hint: 'לפי מחירון לוי יצחק או הצעה מסוחר', def: 0 },
      { k: 'loan', q: 'כמה מתכננים לממן בהלוואה?', hint: '₪0 אם קונים במזומן. הלוואה גדולה פוגעת ביכולת לקבל משכנתא לנכס הבא', def: 0 },
      { k: 'extras', q: 'העברת בעלות, טסט, בדיקה וביטוח ראשון', hint: 'בערך ₪1,500–3,000', def: 2000 },
    ],
    items: (a) => [['הרכב החדש', a.price], ['פחות: מה שמקבלים על הרכב הנוכחי', -a.current], ['פחות: הלוואה', -a.loan], ['העברה, טסט וביטוח ראשון', a.extras]],
    dueHint: 'כל חודש שהרכב הנוכחי ממשיך לעבוד – עוד חודש של חיסכון. לבדוק מתי הטסט והביטוח הבאים.',
  },
  birth: {
    intro: 'מה צריך לקראת הלידה? מסמנים מה כבר יש או מגיע במתנה, ומשנים מחירים לפי מה שאתם יודעים.',
    list: [['קורס הכנה ללידה', 800], ['דולה', 3500], ['עגלה', 2500], ['כיסא בטיחות לרכב (סלקל)', 900], ['מיטה או עריסה', 1200], ['שידת החתלה', 600], ['בגדים, חיתולים וציוד ראשון', 1000]],
    dueHint: 'כדאי שהכול יהיה מוכן כחודש לפני הלידה.',
  },
  business: {
    intro: 'מה צריך כדי להתחיל את העסק? מסמנים מה כבר יש, ומשנים מחירים.',
    list: [['ציוד ואיפור מקצועי', 2000], ['קורס או השתלמות', 1500], ['צילום ותיק עבודות', 800], ['פרסום ראשוני', 500], ['פתיחת עוסק ורואה חשבון', 600]],
    dueHint: '',
  },
  other: { intro: 'ממה מורכבת המטרה? כל פריט עם הסכום שלו.', list: [], dueHint: '' },
};