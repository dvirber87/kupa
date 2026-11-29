// כלים כלליים: כסף באגורות, תאריכים, מזהים
export const nis = (agorot, opts = {}) => {
  const v = (agorot || 0) / 100;
  const digits = opts.cents ? 2 : 0;
  const s = Math.abs(v).toLocaleString('he-IL', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const sign = v < 0 ? '−' : (opts.plus && v > 0 ? '+' : '');
  return `${sign}₪${s}`;
};
// HTML ready, isolated LTR span
export const money = (agorot, opts) => `<span class="money">${nis(agorot, opts)}</span>`;
export const toAg = (shekels) => Math.round(Number(shekels || 0) * 100);

export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const monthKey = (iso) => (iso || '').slice(0, 7);
export const thisMonth = () => monthKey(todayISO());
export const addMonths = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
export const monthsBetween = (a, b) => {
  const [y1, m1] = a.split('-').map(Number); const [y2, m2] = b.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
};
const HE_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
export const monthName = (ym, short = false) => {
  const [y, m] = ym.split('-').map(Number);
  const n = HE_MONTHS[m - 1];
  return short ? `${n.slice(0, 3)}׳ ${String(y).slice(2)}` : `${n} ${y}`;
};
export const fmtDate = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y.slice(2)}`;
};
export const daysInMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
export const daysUntil = (iso) => Math.round((new Date(iso + 'T00:00:00') - new Date(todayISO() + 'T00:00:00')) / 86400000);

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const hash = (s) => { // FNV-1a, יציב בין מכשירים
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
};
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + f(x), 0);
export const groupBy = (arr, f) => arr.reduce((m, x) => { const k = f(x); (m[k] ||= []).push(x); return m; }, {});
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** הסתרת מספרי חשבון/כרטיס/ת"ז מתוך טקסט חופשי (6 ספרות ומעלה, כולל מפרידים). */
export const maskDigits = (s) => String(s || '').replace(/\d[\d\- ]{5,}\d/g, (m) => {
  const d = m.replace(/\D/g, '');
  return d.length >= 6 ? '••' + d.slice(-2) : m;
});
