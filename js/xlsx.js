// קורא קבצי Excel/CSV/HTML בתוך הדפדפן, בלי ספרייה חיצונית ובלי לשלוח את הקובץ לשום מקום.
// מחזיר: [{ name, rows: [[cell, ...], ...] }]

export async function readTable(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const head = String.fromCharCode(...buf.slice(0, 8));
  if (buf[0] === 0x50 && buf[1] === 0x4b) return readXlsx(buf);              // xlsx (zip)
  if (buf[0] === 0xd0 && buf[1] === 0xcf) throw new Error('old_xls');        // xls בינארי ישן
  if (head.startsWith('%PDF')) return (await import('./pdftable.js')).readPdf(buf); // נטען רק כשצריך
  const text = decodeText(buf);
  if (/<table|<tr|<html/i.test(text.slice(0, 5000)) || /<table/i.test(text)) return readHtml(text);
  return [{ name: file.name, rows: parseCsv(text) }];
}

function decodeText(buf) {
  const utf = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  if (/[֐-׿]/.test(utf) || !/�/.test(utf)) return utf;
  try { return new TextDecoder('windows-1255').decode(buf); } catch { return utf; }
}

/* ---------- HTML (לאומי מייצא .xls שהוא בעצם טבלת HTML) ---------- */
function readHtml(text) {
  const doc = new DOMParser().parseFromString(text, 'text/html');
  const tables = [...doc.querySelectorAll('table')];
  return tables.map((t, i) => ({
    name: 'table' + i,
    rows: [...t.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('th,td')].map((c) => c.textContent.replace(/\s+/g, ' ').trim())),
  })).filter((t) => t.rows.length > 1);
}

/* ---------- CSV ---------- */
export function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  const sep = (text.split('\n')[0].match(/\t/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? '\t' : ',';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cur.trim()); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur.trim()); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur.trim()); rows.push(row); }
  return rows.filter((r) => r.some((x) => x !== ''));
}

/* ---------- XLSX ---------- */
async function unzip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('bad_zip');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  for (let n = 0; n < count; n++) {
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), comLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.slice(p + 46, p + 46 + nameLen)).replace(/\\/g, '/');
    const lName = dv.getUint16(local + 26, true), lExtra = dv.getUint16(local + 28, true);
    const data = buf.slice(local + 30 + lName + lExtra, local + 30 + lName + lExtra + csize);
    files[name] = { method, data };
    p += 46 + nameLen + extraLen + comLen;
  }
  const read = async (name) => {
    const f = files[name];
    if (!f) return null;
    if (f.method === 0) return new TextDecoder().decode(f.data);
    const ds = new DecompressionStream('deflate-raw');
    const out = await new Response(new Blob([f.data]).stream().pipeThrough(ds)).arrayBuffer();
    return new TextDecoder().decode(out);
  };
  return { names: Object.keys(files), read };
}

const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

async function readXlsx(buf) {
  const z = await unzip(buf);
  const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
  // תגיות עם או בלי קידומת (x:row / row) – יש מייצאים שכותבים כך ויש כך
  const tags = (node, name) => node.getElementsByTagNameNS('*', name);
  const shared = [];
  const ss = await z.read('xl/sharedStrings.xml');
  if (ss) for (const si of tags(xml(ss), 'si')) shared.push([...tags(si, 't')].map((t) => t.textContent).join(''));
  const wb = xml(await z.read('xl/workbook.xml'));
  const rels = xml(await z.read('xl/_rels/workbook.xml.rels'));
  const relMap = {};
  for (const r of tags(rels, 'Relationship')) relMap[r.getAttribute('Id')] = r.getAttribute('Target');
  const sheets = [];
  for (const sh of tags(wb, 'sheet')) {
    const rid = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    let target = relMap[rid] || '';
    target = target.replace(/^\/?xl\//, '').replace(/^\//, '');
    const text = await z.read('xl/' + target);
    if (!text) continue;
    const doc = xml(text);
    const rows = [];
    for (const r of tags(doc, 'row')) {
      const row = [];
      for (const c of tags(r, 'c')) {
        const idx = colIndex(c.getAttribute('r') || 'A1');
        const t = c.getAttribute('t');
        const v = tags(c, 'v')[0]?.textContent ?? '';
        let val;
        if (t === 's') val = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') val = [...tags(c, 't')].map((x) => x.textContent).join('');
        else if (t === 'str' || t === 'b') val = v;
        else val = v === '' ? '' : Number(v);
        row[idx] = val;
      }
      rows.push(Array.from(row, (x) => (x === undefined ? '' : x)));
    }
    sheets.push({ name: sh.getAttribute('name'), rows });
  }
  return sheets;
}
