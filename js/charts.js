// גרף הכרית: קו תחזית מול קו הרצפה. SVG פשוט, נראה טוב בבהיר ובכהה.
import { monthName, nis } from './util.js';

export function cushionChart(months, floor, { compare } = {}) {
  const W = 340, H = 170, pl = 22, pr = 44, pt = 12, pb = 24;
  const vals = months.map((m) => m.cushion).concat(compare ? compare.map((m) => m.cushion) : [], [floor, 0]);
  const max = Math.max(...vals) * 1.08, min = Math.min(0, ...vals);
  const x = (i) => pl + (i * (W - pl - pr)) / Math.max(1, months.length - 1);
  const y = (v) => pt + ((max - v) * (H - pt - pb)) / (max - min || 1);
  const path = (arr) => arr.map((m, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(m.cushion).toFixed(1)}`).join(' ');
  const area = `${path(months)} L${x(months.length - 1)},${y(min)} L${x(0)},${y(min)} Z`;
  const ticks = months.map((m, i) => (i % 2 === 0 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${monthName(m.ym, true)}</text>` : '')).join('');
  const low = months.reduce((a, m, i) => (m.cushion < a.v ? { v: m.cushion, i } : a), { v: Infinity, i: 0 });
  return `
  <svg class="chart" style="direction:ltr" viewBox="0 0 ${W} ${H}" role="img" aria-label="כמה יהיה בחיסכון לחירום בכל חודש, מול הקו האדום">
    <defs><linearGradient id="g1" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="var(--gold)" stop-opacity=".35"/><stop offset="1" stop-color="var(--gold)" stop-opacity="0"/>
    </linearGradient></defs>
    <line x1="${pl}" x2="${W - pr}" y1="${y(0)}" y2="${y(0)}" stroke="var(--line)"/>
    <line x1="${pl}" x2="${W - pr}" y1="${y(floor)}" y2="${y(floor)}" stroke="var(--bad)" stroke-dasharray="4 4" stroke-width="1.4"/>
    <text x="${W - pr + 4}" y="${y(floor) - 2}" style="fill:var(--bad)">קו אדום</text>
    <text x="${W - pr + 4}" y="${y(floor) + 9}" style="fill:var(--bad)">${nis(floor)}</text>
    <text x="${x(0) + 4}" y="${y(months[0].cushion) - 7}" text-anchor="start" style="fill:var(--ink2)">${nis(months[0].cushion)}</text>
    <text x="${x(low.i)}" y="${y(low.v) - 9}" text-anchor="middle" style="fill:var(--bad);font-weight:700">${nis(low.v)}</text>
    <path d="${area}" fill="url(#g1)"/>
    ${compare ? `<path d="${path(compare)}" fill="none" stroke="var(--ink3)" stroke-width="1.6" stroke-dasharray="3 3"/>` : ''}
    <path d="${path(months)}" fill="none" stroke="var(--gold)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
    ${months.map((m, i) => `<circle cx="${x(i)}" cy="${y(m.cushion)}" r="${i === low.i ? 4.5 : 2.6}" style="fill:${m.cushion < floor ? 'var(--bad)' : 'var(--gold)'}"/>`).join('')}
    ${ticks}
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
