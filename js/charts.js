// גרף החיסכון לחירום: עמודה לכל חודש (כמה יהיה בסוף החודש) מול הקו האדום. SVG פשוט, נראה טוב בבהיר ובכהה.
import { monthName, nis } from './util.js';

export function cushionChart(months, floor, { compare } = {}) {
  const W = 340, H = 200, pl = 6, pr = 6, pt = 24, pb = 22;
  const vals = months.map((m) => m.cushion).concat(compare ? compare.map((m) => m.cushion) : [], [floor, 0]);
  const max = Math.max(...vals) * 1.12, min = Math.min(0, ...vals);
  const n = months.length;
  const slot = (W - pl - pr) / Math.max(1, n);
  const bw = Math.min(28, slot * 0.58);
  const cx = (i) => W - pr - slot * (i + 0.5); // מימין לשמאל: החודש הראשון בצד ימין
  const y = (v) => pt + ((max - v) * (H - pt - pb)) / (max - min || 1);
  const low = months.reduce((a, m, i) => (m.cushion < a.v ? { v: m.cushion, i } : a), { v: Infinity, i: 0 });
  const bar = (v, i, cls) => {
    const top = Math.min(y(v), y(0)), h = Math.max(2, Math.abs(y(v) - y(0)));
    return `<rect class="${cls}" x="${(cx(i) - bw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="6"/>`;
  };
  // סכום מעל עמודה: רק בראשונה, בנמוכה ובאחרונה – כדי שלא יהיה צפוף
  const show = new Set([0, low.i, n - 1]);
  const k = (v) => (Math.abs(v) >= 100000 ? `₪${(v / 100000).toFixed(Math.abs(v) >= 1000000 ? 0 : 1)} אלף` : nis(v));
  return `
  <svg class="chart" style="direction:ltr" viewBox="0 0 ${W} ${H}" role="img" aria-label="כמה יהיה בחיסכון לחירום בסוף כל חודש, מול הקו האדום">
    <line x1="${pl}" x2="${W - pr}" y1="${y(0)}" y2="${y(0)}" style="stroke:var(--line)"/>
    ${compare ? compare.map((m, i) => `<rect class="ghost" x="${(cx(i) - bw / 2 - 3).toFixed(1)}" y="${Math.min(y(m.cushion), y(0)).toFixed(1)}" width="${(bw + 6).toFixed(1)}" height="${Math.max(2, Math.abs(y(m.cushion) - y(0))).toFixed(1)}" rx="7"/>`).join('') : ''}
    ${months.map((m, i) => bar(m.cushion, i, m.cushion < floor ? 'b-low' : 'b-ok')).join('')}
    <line x1="${pl}" x2="${W - pr}" y1="${y(floor)}" y2="${y(floor)}" style="stroke:var(--bad)" stroke-dasharray="5 4" stroke-width="1.5"/>
    <text class="t-red" direction="rtl" x="${pl}" y="${(y(floor) - 5).toFixed(1)}" text-anchor="end">קו אדום ${nis(floor)}</text>
    ${months.map((m, i) => (show.has(i) ? `<text class="t-val ${i === low.i ? 't-low' : ''}" direction="rtl" x="${cx(i)}" y="${(Math.min(y(m.cushion), y(0)) - 6).toFixed(1)}" text-anchor="middle">${k(m.cushion)}</text>` : '')).join('')}
    ${months.map((m, i) => `<text class="t-m" x="${cx(i)}" y="${H - 6}" text-anchor="middle">${monthName(m.ym, true).split(' ')[0]}</text>`).join('')}
  </svg>`;
}

export function miniBars(items) { // [{label, value, color}]
  const max = Math.max(1, ...items.map((i) => Math.abs(i.value)));
  return items.map((i) => `
    <div style="margin:6px 0">
      <div class="row small"><span>${i.label}</span><span class="money">${nis(i.value)}</span></div>
      <div class="bar"><span style="width:${(Math.abs(i.value) / max) * 100}%;background:${i.color || ''}"></span></div>
    </div>`).join('');
}
