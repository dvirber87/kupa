// נתוני פתיחה כלליים בלבד (הקוד הזה ציבורי ב-GitHub Pages – אין כאן שום מידע אישי).
// הנתונים האישיים של משק הבית נטענים מהגיליון הפרטי ב-Google בחיבור הראשון (apps-script/Seed.gs).
import { toAg } from './util.js';

const OLD = '2000-01-01T00:00:00.000Z'; // ישן בכוונה – כל נתון מהגיליון גובר עליו

const C = (id, name, icon, group, budget, kw = [], extra = {}) =>
  ({ id, name, icon, group, budget: toAg(budget), kw, updatedAt: OLD, ...extra });

export const GENERIC_CATEGORIES = [
  C('in_dvir', 'משכורת 1', '💼', 'income', 0, ['משכורת', 'שכר עבודה']),
  C('in_noam', 'משכורת 2', '💼', 'income', 0),
  C('in_reserve', 'מילואים', '🎖️', 'income', 0, ['מילואים', 'צה"ל', 'משרד הביטחון', 'משרד הבטחון']),
  C('in_grant', 'מלגות ומענקים', '🎓', 'income', 0, ['מלגה']),
  C('in_btl', 'ביטוח לאומי והחזרים', '🏛️', 'income', 0, ['ביטוח לאומי', 'החזר מס']),
  C('in_other', 'הכנסה אחרת', '➕', 'income', 0),
  C('insurance', 'ביטוחים', '🛡️', 'fixed', 0, ['ביטוח', 'הראל', 'כלל ביטוח', 'מנורה', 'הפניקס', 'מגדל', 'איילון']),
  C('healthfund', 'קופ"ח ושב"ן', '🩺', 'fixed', 0, ['מכבי', 'כללית', 'מאוחדת']),
  C('phone', 'תקשורת', '📱', 'fixed', 0, ['פלאפון', 'סלקום', 'פרטנר', 'הוט', 'בזק', 'גולן טלקום']),
  C('utilities', 'חשמל ומים', '💡', 'fixed', 0, ['חברת החשמל', 'תאגיד מים', 'סופרגז', 'אמישראגז']),
  C('subs', 'מנויים', '🔁', 'fixed', 0, ['spotify', 'netflix', 'apple.com', 'icloud']),
  C('super', 'סופר ומזון', '🛒', 'variable', 1500, ['שופרסל', 'רמי לוי', 'יוחננוף', 'ויקטורי', 'אושר עד', 'טיב טעם', 'חצי חינם', 'סופר', 'מכולת']),
  C('fuel', 'דלק ותחבורה', '⛽', 'variable', 1000, ['פז', 'סונול', 'דלק', 'דור אלון', 'רב קו', 'חניון', 'פנגו', 'כביש 6']),
  C('home', 'בית ומשק', '🧺', 'variable', 500, ['איקאה', 'ace', 'הום סנטר', 'מקס סטוק']),
  C('clothing', 'ביגוד והנעלה', '👕', 'variable', 400, ['קסטרו', 'פוקס', 'h&m', 'זארה', 'רנואר', 'גולף']),
  C('gifts', 'מתנות ואירועים', '🎁', 'variable', 500, ['bit', 'ביט', 'פייבוקס', 'paybox']),
  C('eatout', 'אוכל בחוץ', '🍕', 'variable', 200, ['מסעדה', 'קפה', 'פיצה', 'בורגר', 'wolt', 'וולט', '10bis']),
  C('health', 'בריאות ופארם', '💊', 'variable', 300, ['סופר-פארם', 'סופר פארם', 'בית מרקחת']),
  C('leisure', 'פנאי', '🎬', 'variable', 200, ['סינמה', 'yes planet']),
  C('misc', 'שונות', '🧩', 'variable', 400),
  C('car', 'רכב – ביטוח ותיקונים', '🚗', 'annual', 0, ['מוסך', 'טסט', 'רישוי']),
  C('vacation', 'חופשות וטיולים', '✈️', 'annual', 0, ['אל על', 'booking', 'airbnb', 'מלון']),
  C('onetime', 'חד-פעמי אחר', '📦', 'annual', 0),
  C('saving', 'חיסכון והשקעות', '📈', 'saving', 0, ['קרן כספית', 'ני"ע', 'ניירות ערך', 'השתלמות']),
  C('transfer', 'העברות פנימיות / מעבר', '🔄', 'transfer', 0, ['העברה עצמית']),
  C('card_bill', 'חיוב כרטיס מרוכז', '💳', 'card_bill', 0, ['מקס איט', 'max it', 'מקס-איט', 'לאומי קארד', 'ישראכרט', 'כרטיסי אשראי']),
  C('uncat', 'לא מסווג', '❔', 'uncat', 0),
];

// מיפוי קטגוריות של מקס → שלנו
export const MAX_CAT_MAP = {
  'מזון וצריכה': 'super', 'מזון ומשקאות': 'super', 'סופרמרקטים': 'super',
  'תחבורה ורכבים': 'fuel', 'דלק': 'fuel', 'רכב ותחבורה': 'fuel',
  'מסעדות, קפה וברים': 'eatout', 'מסעדות': 'eatout',
  'אופנה': 'clothing', 'ביגוד והנעלה': 'clothing',
  'רפואה ובתי מרקחת': 'health', 'רפואה': 'health', 'קוסמטיקה וטיפוח': 'health',
  'עיצוב הבית': 'home', 'ריהוט ובית': 'home', 'חשמל ומחשבים': 'home',
  'פנאי, בידור וספורט': 'leisure', 'פנאי ובידור': 'leisure',
  'ביטוח': 'insurance', 'ביטוח ופיננסים': 'insurance',
  'תקשורת ומחשבים': 'phone', 'תקשורת': 'phone',
  'חשמל וגז': 'utilities', 'עירייה וממשלה': 'misc',
  'תיירות': 'vacation', 'טיסות ותיירות': 'vacation',
  'מוסדות': 'misc', 'שונות': 'misc', 'העברת כספים': 'gifts',
};

const acc = (name) => ({ name, balance: 0, asOf: '2000-01-01', updatedAt: OLD });

export function makeSeedState() {
  return {
    schema: 1,
    createdAt: OLD,
    profile: { text: '', updatedAt: OLD },
    settings: { floor: toAg(30000), essential: toAg(10000), payday: 9, dueDate: '', names: ['אני', 'בן/בת זוג'], cardLabels: {}, updatedAt: OLD },
    accounts: {
      checking: acc('עו"ש'), cushion: acc('חיסכון לחירום – קרן כספית'), excellence: { ...acc('תיק השקעות'), monthly: 0 },
      hishtalmut: acc('קרן השתלמות'), pension: acc('פנסיה'), dimona: acc('נכס'), mortgage: { ...acc('משכנתא'), monthly: 0 },
    },
    scenario: {
      dvir: 0, rent: 0, noamMode: 'none', noamAmount: 0, noamStart: '2027-01', reserves: 0, excellence: 0,
      peresMonthly: 0, peresStart: '2026-12', peresOneTime: 0, variableMode: 'budget', variableActual: 0,
      nonRecurring: 0, carExtra: 0, carMonth: '2027-02', carInsurance: 0, birthPrep: 0, babyMonthly: 0, updatedAt: OLD,
    },
    categories: GENERIC_CATEGORIES,
    rules: [], goals: [], tasks: [], events: [], transactions: [], imports: [], chat: [],
  };
}
