// קורא PDF של דוח תנועות (PDF עם טקסט, לא סרוק) ובונה ממנו שורות של טבלה – הכול בתוך הטלפון, בלי לשלוח לשום מקום.
// משתמש ב-pdf.js של Mozilla (רישיון Apache 2.0) ששמור באתר עצמו בתיקייה vendor/pdfjs, ונטען רק כשבוחרים PDF.
// מחזיר: [{ name, rows: [[cell, ...], ...] }] – אותו מבנה כמו Excel, כך שכל בדיקות הייבוא רצות כרגיל.

let lib = null;
async function pdfjs() {
  if (!lib) {
    lib = await import('../vendor/pdfjs/pdf.min.js');
    lib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.js', import.meta.url).href;
  }
  return lib;
}

const HEB = /[֐-׿]/;
// מילים שמופיעות בשורת הכותרת של דוח תנועות (לאומי, מקס ודומיהם)
const HEADER_WORD = /תאריך|סכום|יתרה|תיאור|פרטים|חובה|זכות|בית עסק|בית העסק|אסמכת|הפעולה|קטגוריה|ענף/;

/** טקסט שנשמר בסדר "חזותי" (הפוך): הופכים את המחרוזת, ומחזירים לכיוונם קטעים של ספרות ואותיות לועזיות. */
const unVisual = (s) => [...s].reverse().join('').replace(/[0-9A-Za-z.,:\/\-+()₪%]+/g, (m) => [...m].reverse().join(''));

/** איחוד פריטי טקסט קרובים באותה שורה לביטוי אחד (מילה עברית אחת יכולה להגיע בכמה חלקים). */
function phrases(items) {
  const sorted = [...items].sort((a, b) => a.x0 - b.x0);
  const out = [];
  for (const it of sorted) {
    const last = out[out.length - 1];
    if (last && it.x0 - last.x1 < Math.max(2, it.h * 0.8)) { last.parts.push(it); last.x1 = Math.max(last.x1, it.x1); }
    else out.push({ x0: it.x0, x1: it.x1, parts: [it] });
  }
  for (const p of out) {
    const heb = p.parts.some((x) => HEB.test(x.str));
    // עברית נקראת מימין לשמאל: החלק הימני ביותר בא ראשון
    const ordered = heb ? [...p.parts].sort((a, b) => b.x0 - a.x0) : p.parts;
    // רווח רק כשיש באמת רווח בין החלקים – אחרת "ס.-י" היה הופך ל"ס.- י" ונראה כמו תנועה חדשה
    p.text = ordered.reduce((acc, x, i) => {
      if (!i) return x.str;
      const prev = ordered[i - 1];
      const gap = heb ? prev.x0 - x.x1 : x.x0 - prev.x1;
      const space = /\s$/.test(acc) || /^\s/.test(x.str) || gap > x.h * 0.2;
      return acc + (space ? ' ' : '') + x.str;
    }, '').replace(/\s+/g, ' ').trim();
    p.cx = (p.x0 + p.x1) / 2;
  }
  return out.filter((p) => p.text);
}

/** פריטי טקסט של עמוד → שורות (לפי גובה), מלמעלה למטה. */
function lines(items) {
  const rows = [];
  for (const it of [...items].sort((a, b) => b.y - a.y)) {
    const row = rows.find((r) => Math.abs(r.y - it.y) <= Math.max(2, it.h * 0.45));
    if (row) row.items.push(it); else rows.push({ y: it.y, items: [it] });
  }
  return rows.map((r) => Object.assign(phrases(r.items), { y: r.y, h: Math.max(...r.items.map((i) => i.h)) }));
}

const isHeader = (ph) => ph.filter((p) => HEADER_WORD.test(p.text)).length >= 3;
const DATE = /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/;
const hasDate = (ph) => ph.some((p) => DATE.test(p.text));
const rtl = (ph) => [...ph].sort((a, b) => b.cx - a.cx).map((p) => p.text);

/** העמודות לפי שורת הכותרת. כותרת שנשברה לשתי שורות ("יתרה" / "בש"ח") מאוחדת לעמודה אחת. */
function headerCols(pageLines, hi, used) {
  const base = pageLines[hi];
  const cols = base.map((p) => ({ text: p.text, x0: p.x0, x1: p.x1, cx: p.cx }));
  pageLines.forEach((ph, i) => {
    if (i === hi || hasDate(ph) || Math.abs(ph.y - base.y) > base.h * 1.8) return;
    used.add(i);
    for (const p of ph) {
      const c = cols.find((k) => p.x0 < k.x1 && p.x1 > k.x0);
      if (!c) { cols.push({ text: p.text, x0: p.x0, x1: p.x1, cx: p.cx }); continue; }
      c.text = ph.y > base.y ? `${p.text} ${c.text}` : `${c.text} ${p.text}`; // ב-PDF, y גדול = למעלה
      c.x0 = Math.min(c.x0, p.x0); c.x1 = Math.max(c.x1, p.x1); c.cx = (c.x0 + c.x1) / 2;
    }
  });
  return cols.sort((a, b) => b.cx - a.cx); // מימין לשמאל, כמו גיליון בעברית
}

/** בונה טבלה. כל תנועה = השורה שיש בה תאריך + שורות ההמשך סביבה (תא שנשבר לכמה שורות).
 *  כל ביטוי נכנס לעמודה הקרובה אליו, כך שתא ריק לא מזיז את השאר. */
function toTable(pagesLines) {
  let cols = null;
  const rows = [];
  for (const pageLines of pagesLines) {
    const used = new Set();
    const hi = pageLines.findIndex(isHeader);
    if (hi >= 0) { cols = headerCols(pageLines, hi, used); used.add(hi); }
    pageLines.forEach((ph, i) => { if (!used.has(i) && (!cols || i < hi)) { used.add(i); rows.push(rtl(ph)); } });
    if (hi >= 0) rows.push(cols.map((c) => c.text));
    if (!cols) continue;
    const rest = pageLines.map((ph, i) => ({ ph, i })).filter((x) => !used.has(x.i));
    const anchors = rest.filter((x) => hasDate(x.ph)).map((x) => ({ ...x, lines: [x.ph] }));
    const leftovers = [];
    for (const x of rest.filter((r) => !hasDate(r.ph))) {
      let best = null;
      for (const a of anchors) if (!best || Math.abs(a.ph.y - x.ph.y) < Math.abs(best.ph.y - x.ph.y)) best = a;
      if (best && Math.abs(best.ph.y - x.ph.y) <= best.ph.h * 2.6) best.lines.push(x.ph); else leftovers.push(x.ph);
    }
    for (const a of anchors) {
      const cells = cols.map(() => []);
      for (const ph of a.lines) for (const p of ph) {
        let best = 0;
        for (let i = 1; i < cols.length; i++) if (Math.abs(cols[i].cx - p.cx) < Math.abs(cols[best].cx - p.cx)) best = i;
        cells[best].push({ ...p, y: ph.y });
      }
      // בתוך תא: שורה עליונה קודם, ובאותה שורה מימין לשמאל
      // שורה שנגמרת במקף ("ס.-") ממשיכה בלי רווח ("ס.-י")
      rows.push(cells.map((list) => list.sort((p, q) => q.y - p.y || q.cx - p.cx).map((p) => p.text).reduce((acc, t) => (!acc ? t : acc + (/-$/.test(acc) ? '' : ' ') + t), '')));
    }
    for (const ph of leftovers) rows.push(rtl(ph));
  }
  return rows;
}

export async function readPdf(buf) {
  const { getDocument } = await pdfjs();
  const doc = await getDocument({ data: buf, isEvalSupported: false, disableFontFace: true }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const tc = await page.getTextContent();
    pages.push(tc.items.filter((it) => it.str && it.str.trim()).map((it) => {
      const h = Math.abs(it.transform[3]) || Math.abs(it.height) || 8;
      return { str: it.str, x0: it.transform[4], x1: it.transform[4] + (it.width || 0), y: it.transform[5], h };
    }));
  }
  doc.destroy();
  if (!pages.some((p) => p.length)) throw new Error('pdf_scan');
  let pagesLines = pages.map(lines);
  // אם לא נמצאה שורת כותרת – אולי העברית נשמרה הפוך. מנסים שוב אחרי היפוך.
  if (!pagesLines.flat().some(isHeader)) {
    const flipped = pages.map((p) => lines(p.map((it) => ({ ...it, str: HEB.test(it.str) ? unVisual(it.str) : it.str }))));
    if (flipped.flat().some(isHeader)) pagesLines = flipped;
  }
  return [{ name: 'PDF', rows: toTable(pagesLines) }];
}
