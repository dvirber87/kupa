// הקופה – ממשק המשתמש
import { getState, update, onChange, config, saveConfig, sync, syncInfo, api, touch, replaceState, resetToSeed, now, merge, connected, registerDevice, upgradeToDevice } from './store.js';
import * as calc from './calc.js';
import { prepareImport, describeCheck } from './importer.js';
import { ask, QUICK } from './advisor.js';
import * as lock from './lock.js';
import { cushionChart } from './charts.js';
import * as ag from './agenda.js';
import * as goals from './goals.js';
import { nis, money, toAg, todayISO, thisMonth, monthKey, addMonths, monthName, fmtDate, daysUntil, uid, esc, sum, clamp } from './util.js';

const $ = (sel, root = document) => root.querySelector(sel);
const view = $('#view');
let tab = 'home';
let moneyMonth = thisMonth();
const openFolds = {}; // אילו חלקים פתוחים במסך "כסף"
let taskFilter = 'open';
let agMode = 'week'; // day | week | month | tasks – נפתח על השבוע הנוכחי
let agLateOpen = false; // תיבת "באיחור" מקופלת עד שפותחים
let agGapsAll = false; // להראות את כל הפערים ולא רק 2
let agDate = todayISO();
let agWho = '';
let agCat = '';
let sandbox = null; // תרחיש "מה אם" שלא נשמר
let futMode = 'goals'; // goals | plan
let recapOpen = false; // כרטיס סיכום החודש פתוח
let popQuiet = false; // להקפיץ פעם אחת את העיגול של היום אחרי סימון
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
document.addEventListener('touchstart', () => {}, { passive: true }); // באייפון נדרש כדי שלחיצה תורגש (:active)
view.classList.add('enter'); // הכרטיסים נכנסים בתנועה רק במעבר מסך, לא בכל עדכון

/* ---------------- shell ---------------- */
// ברירת המחדל: בהיר ורגוע. מי שבחר בעצמו מצב כהה – נשאר בכהה.
if (!config.themePicked) { config.theme = 'light'; saveConfig(); }
function applyTheme() { document.documentElement.dataset.theme = config.theme; $('meta[name=theme-color]').content = config.theme === 'light' ? '#f2f2f7' : '#000000'; }
applyTheme();
$('#themeBtn').onclick = () => { config.theme = config.theme === 'light' ? 'dark' : 'light'; config.themePicked = true; saveConfig(); applyTheme(); };
$('#settingsBtn').onclick = openSettings;
$('#fab').onclick = () => (tab === 'agenda' ? openQuickAgenda(agMode === 'tasks' ? 'task' : 'event') : openQuickAdd());
document.querySelectorAll('.tabbar button').forEach((b) => (b.onclick = () => go(b.dataset.tab)));

function go(t) {
  tab = t;
  view.classList.add('enter');
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 2600); }

function openSheet(html, onMount) {
  // כפתור חץ קבוע להורדת החלון – כדי לא לחפש איפה ללחוץ מחוץ לו
  if (!$('.sheet-x')) {
    const x = document.createElement('button');
    x.className = 'sheet-x'; x.type = 'button'; x.setAttribute('aria-label', 'סגירת החלון');
    x.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    x.onclick = closeSheet;
    $('.sheet-panel').insertBefore(x, $('#sheetBody'));
  }
  $('#sheetBody').innerHTML = html;
  $('#sheet').hidden = false;
  $('.sheet-panel')?.scrollTo(0, 0);
  document.body.classList.add('sheet-open'); // הדף שמאחור לא זז ולא "זולג"
  $('#sheet').querySelectorAll('[data-close]').forEach((el) => (el.onclick = closeSheet));
  onMount?.($('#sheetBody'));
}
function closeSheet() { $('#sheet').hidden = true; $('#sheetBody').innerHTML = ''; document.body.classList.remove('sheet-open'); }

function renderSync() {
  const el = $('#syncStatus');
  const map = { local: 'שמור בטלפון · סנכרון לא הוגדר', syncing: 'מסנכרן…', ok: `מסונכרן · ${config.me}`, error: `⚠ ${syncInfo.error}` };
  el.textContent = map[syncInfo.status] || '';
}

onChange((s, kind) => { renderSync(); if (kind !== 'sync') { view.classList.remove('enter'); render(); paintShop(); } });

function render() {
  const s = getState();
  renderSync();
  $('#fab').style.display = tab === 'advisor' ? 'none' : '';
  $('#fab').setAttribute('aria-label', tab === 'agenda' ? (agMode === 'tasks' ? 'משימה חדשה' : 'אירוע חדש בלוז') : 'הוספת תנועה מהירה');
  ({ home, money: moneyView, agenda: agendaView, future, advisor: advisorView })[tab](s);
}

/* ---------------- HOME ---------------- */
function home(s) {
  if (!s.profile?.text && !connected()) {
    view.innerHTML = `<section class="card hero"><div style="position:relative;z-index:1">
      <div class="hero-label">ברוכים הבאים</div>
      <div class="hero-big" style="font-size:34px">הקופה של הבית</div>
      <p class="hero-sub" style="line-height:1.7">קיבלת קישור הצטרפות בוואטסאפ? העתיקו אותו (לחיצה ארוכה ← העתקה) ולחצו כאן:</p>
      <button class="btn block" id="joinPaste" style="margin-top:10px;font-size:17px;padding:16px">📋 הדבקת קישור ההצטרפות</button>
      <input class="in" id="joinText" placeholder="או הדביקו את הקישור כאן" style="margin-top:10px;direction:ltr" autocapitalize="off" autocorrect="off" spellcheck="false">
      <button class="link" id="welcomeGo" style="margin-top:12px">חיבור ידני (כתובת + קוד)</button></div></section>`;
    $('#welcomeGo').onclick = openSettings;
    $('#joinPaste').onclick = async () => {
      let t = '';
      try { t = await navigator.clipboard.readText(); } catch { /* אין הרשאה – נשתמש בשדה */ }
      if (!t) { $('#joinText').focus(); return toast('הדביקו את הקישור בשדה שמתחת'); }
      joinFrom(t);
    };
    $('#joinText').oninput = (e) => { if (/#(join|j)=/.test(e.target.value)) joinFrom(e.target.value); };
    return;
  }
  // מסך הבית בסגנון אפליקציית בנק: יתרה גדולה למעלה, 4 פעולות מהירות, החודש בכרטיס אחד, הלוז והמטרות.
  // כל כרטיס נפתח בנגיעה – בלי קישורים שחוזרים על אותה פעולה. הפירוט המלא נמצא במסך "כסף".
  const hour = new Date().getHours();
  const hello = hour < 12 ? 'בוקר טוב' : hour < 18 ? 'צהריים טובים' : 'ערב טוב';

  // v44 – לפי ההדמיה שאושרה (22/12/2026): עו"ש במרכז, מה עוד ירד עד סוף החודש, כמה אפשר להוציא היום, מטרות.
  view.innerHTML = `
    <div class="hello"><div>${hello}${config.me ? `, ${esc(config.me)}` : ''}</div>${shopPill(s)}</div>
    ${balanceCard(s)}
    ${pocketCard(s)}
    ${recapCard(s)}
    ${stepCard(s)}
    ${agendaBrief(s)}
    ${goalRows(s)}
  `;
  view.querySelectorAll('[data-act]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); act(b.dataset.act); }));
  view.querySelectorAll('[data-goal]').forEach((b) => (b.onclick = () => openGoal(b.dataset.goal)));
  view.querySelectorAll('[data-pocket]').forEach((b) => (b.onclick = () => openQuickAdd({ cat: 'leisure', pocket: b.dataset.pocket })));
  if ($('#recapBtn')) $('#recapBtn').onclick = () => { recapOpen = !recapOpen; view.classList.remove('enter'); home(getState()); };
  if ($('#quietBtn')) $('#quietBtn').onclick = toggleQuiet;
  $('#agBrief').onclick = () => { agMode = 'day'; agDate = todayISO(); go('agenda'); };
  refreshGoogle();
}

/** "הצעד של היום": פעולה אחת בלבד, החשובה ביותר – עו"ש ישן (מעל 3 ימים) → ייבוא, אחרת תנועות שמחכות לסיווג. כשאין – לא מוצג. */
function stepCard(s) {
  const chk = s.accounts.checking;
  const ago = chk.asOf ? -daysUntil(chk.asOf) : null;
  const card = (act, ic, cls, sub, go) => `<button class="card hm3-step ${cls}" data-act="${act}"><span class="hm3-si">${ic}</span><span class="hm3-st"><b>הצעד של היום</b><small>${sub}</small></span><span class="hm3-go">${go}</span></button>`;
  if (ago == null || ago > 3) return card('import', '⇪', 'warn', `העו"ש נכון ל-${chk.asOf ? fmtDate(chk.asOf).slice(0, 5) : '—'}${ago ? ` · לפני ${ago} ימים` : ''}`, 'לייבא');
  const unc = s.transactions.filter((t) => !t.deleted && !t.excluded && t.cat === 'uncat' && t.amount < 0 && monthKey(t.date) === thisMonth());
  if (unc.length) return card('uncat', '🏷', '', `${unc.length === 1 ? 'קנייה אחת' : `${unc.length} קניות`} של ${nis(-sum(unc, (t) => t.amount))} ${unc.length === 1 ? 'מחכה' : 'מחכות'} לסיווג`, 'לסווג');
  return '';
}

/** העו"ש עכשיו, ושורה אחת: מה צפוי בסוף החודש. נגיעה פותחת את הפירוט (calc.monthEnd). */
function balanceCard(s) {
  const chk = s.accounts.checking;
  const m = calc.monthEnd(s);
  const names = m.events.slice(0, 2).map((e) => e.name.replace(/^שכר לימוד /, '').replace(/ שעוד לא ירדו$/, '')).concat(m.dailyTotal ? ['יומיומי'] : []);
  const line = !m.none && names.length ? `<span class="hm3-end"><span>עד סוף החודש: ${esc(names.join(', '))}</span><b class="${m.endBal < 0 ? 'bad-t' : ''}">ב-${fmtDate(m.endDate).slice(0, 5)} ≈ <bdi dir="ltr">${m.endBal < 0 ? '−' : ''}${nis(Math.abs(m.endBal))}</bdi> ‹</b></span>` : '';
  return `<button class="hm3-bal" data-act="monthend"><span class="hm-k">בעו"ש עכשיו</span><b class="hm-bal ${chk.balance < 0 ? 'bad-t' : ''}">${money(chk.balance)}</b>${line}</button>`;
}

/** הפירוט של "עד סוף החודש", ומשם גם "בבנק כתוב סכום אחר?". */
function openMonthEnd() {
  const s = getState();
  const chk = s.accounts.checking;
  const m = calc.monthEnd(s);
  const sgn = (a) => `<bdi dir="ltr">${a < 0 ? '−' : '+'}${nis(Math.abs(a))}</bdi>`;
  const rows = m.events.map((e) => `<div class="hm2-r"><span>${fmtDate(e.date).slice(0, 5)} · ${esc(e.name)}</span><span class="${e.amount > 0 ? 'ok-t' : ''}">${sgn(e.amount)}</span></div>`).join('');
  const daily = m.dailyTotal ? `<div class="hm2-r muted"><span>סופר, דלק ובילויים (לפי הממוצע)</span><span>≈ ${sgn(-m.dailyTotal)}</span></div>` : '';
  openSheet(`<h3>עד סוף החודש</h3>
    <p class="src">בעו"ש ${money(chk.balance)}, נכון ל-${fmtDate(chk.asOf)}</p>
    ${m.none ? '<p class="muted">אין עדיין יתרה עדכנית. כדאי לייבא מהבנק.</p>' : `<div class="hm2-list">${rows}${daily}
      <div class="hm2-r hm2-tot ${m.endBal < 0 ? 'bad-t' : ''}"><span>צפוי ב-${fmtDate(m.endDate).slice(0, 5)}</span><span>≈ <bdi dir="ltr">${m.endBal < 0 ? '−' : ''}${nis(Math.abs(m.endBal))}</bdi></span></div></div>`}
    <button class="btn ghost block" id="meGap" style="margin-top:14px">בבנק כתוב סכום אחר?</button>`, (root) => {
    $('#meGap', root).onclick = openBankGap;
  });
}

/** הכיס של כל אחד השבוע (נגיעה בשם = רישום הוצאה מהכיס), ומתחת ימים בלי בילויים. הסכום נקבע ב"עריכת התקציב". */
function pocketCard(s) {
  const p = calc.pocket(s), q = calc.quietDays(s);
  const names = s.settings.names || [];
  const DAYN = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
  const top = p.amount > 0 ? `<div class="hm4-h"><b>הכיס שלכם השבוע</b><small>${p.started ? 'מתחדש ביום ראשון' : 'מתחיל ביום ראשון'}</small></div>
    ${p.people.map((x) => `<button class="hm4-p ${ag.ownerCls(x.name, names)} ${x.left < 0 ? 'over' : ''}" data-pocket="${esc(x.name)}" aria-label="רישום הוצאה מהכיס של ${esc(x.name)}">
      <span>${esc(x.name)}</span><span class="hm4-bar"><i style="width:${clamp((x.left / p.amount) * 100, 0, 100)}%"></i></span><b>${x.left < 0 ? `עבר ב-${nis(-x.left)}` : nis(x.left)}</b></button>`).join('')}` : '';
  const pop = popQuiet && q.marked; popQuiet = false;
  const streak = q.streak === 1 ? '' : q.streak === 2 ? '🔥 יומיים ברצף' : q.streak ? `🔥 ${q.streak} ימים ברצף` : '';
  const btn = q.spentToday ? '<span class="hm4-note">היום כבר יצא כסף על בילויים</span>'
    : `<button class="hm4-btn ${q.marked ? 'on' : ''}" id="quietBtn">${q.marked ? '✓ סומן. לביטול' : 'היום בלי בילויים'}</button>`;
  return `<section class="card hm4">${top}
    <div class="hm4-q ${top ? 'sep' : ''}"><div class="hm4-h"><b>ימים בלי בילויים</b><small>${streak}</small></div>
      <div class="hm4-days">${q.days.map((d, i) => `<span class="s-${d.st} ${d.today ? 'now' : ''} ${d.today && pop ? 'pop' : ''}"><i>${d.st === 'ok' ? '✓' : ''}</i>${DAYN[i]}</span>`).join('')}</div>
      ${btn}
      ${q.count ? `<div class="hm4-note">${q.count === 1 ? 'יום אחד' : q.count === 2 ? 'יומיים' : `${q.count} ימים`} השבוע ≈ ${nis(q.less)} פחות מהרגיל</div>` : ''}</div>
  </section>`;
}

function toggleQuiet() {
  const d = todayISO();
  popQuiet = true;
  update((st) => {
    st.noSpend ||= [];
    const x = st.noSpend.find((y) => y.id === d);
    if (x) { x.deleted = !x.deleted; touch(x); } else st.noSpend.push(touch({ id: d }));
  });
}

/** סיכום החודש שנסגר: מופיע רק ב-7 הימים הראשונים של החודש (calc.monthRecap). */
function recapCard(s) {
  const r = calc.monthRecap(s);
  if (!r.show) return '';
  const mon = monthName(r.ym).split(' ')[0], cur = monthName(thisMonth()).split(' ')[0];
  const body = recapOpen ? `<div class="rc-b">
      ${r.good.length ? `<small>מה הלך טוב ב${mon}</small>${r.good.map((g) => `<div class="rc-r"><span><i>${g.icon}</i>${esc(g.t)}</span><b>${g.v}</b></div>`).join('')}` : ''}
      ${r.next ? `<div class="rc-n ${r.good.length ? 'sep' : ''}"><small>דבר אחד ל${cur}</small><span>${esc(r.next)}</span></div>` : ''}
      ${r.full ? '' : `<small class="rc-w">הנתונים של ${mon} עוד חלקיים. ההשוואה לממוצע תופיע אחרי ייבוא וסיווג.</small>`}</div>` : '';
  return `<section class="card rc"><button class="rc-h" id="recapBtn" aria-expanded="${recapOpen}"><span><b>${mon} נסגר</b><small>הסיכום שלכם מוכן</small></span><span class="rc-c" aria-hidden="true">‹</span></button>${body}</section>`;
}

/** "מהכיס של" – מוצג רק להוצאות על בילויים ופינוקים. */
const pocketPick = (s, cat, cur) => (calc.pocketWeek(s) > 0 && calc.isDisc(s, cat)
  ? `<label class="f">מהכיס של</label><div class="chips">${[...s.settings.names, ''].map((n) => `<button type="button" class="chip ${n === (cur || '') ? 'on' : ''}" data-pk="${esc(n)}">${n ? esc(n) : 'לא מהכיס'}</button>`).join('')}</div>` : '');
/** המטרות: רק מטרות שיש להן סכום (או צעדים), במצב במילה אחת לפי "הדרך" (calc.goalRoad). השאר – שורה אחת. */
function goalRows(s) {
  const all = goals.live(s).filter((g) => !g.paused);
  const shown = all.filter((g) => (!goals.isLife(g) && g.target > 0) || (goals.isLife(g) && goals.steps(g).length)).slice(0, 3);
  const rest = all.length - shown.length;
  if (!all.length) return '';
  const road = new Map(calc.goalRoad(s).list.map((r) => [r.g.id, r]));
  const short = (n) => n.replace(/ לפני הלידה| ללידה| בחו"ל/g, '').replace(/^הכנה$/, 'לידה');
  const mm = (ym) => `${ym.slice(5)}/${ym.slice(2, 4)}`;
  const rows = shown.map((g) => {
    const r = road.get(g.id);
    const pct = Math.round(goals.progress(g) * 100);
    const what = goals.isLife(g) ? `${goals.steps(g).filter((x) => x.done).length} מתוך ${goals.steps(g).length} צעדים`
      : `${nis(g.target)}${g.due ? ` עד ${monthName(g.due)}` : ''}`;
    const [cls, txt] = goals.isLife(g) ? ['', `${pct}%`]
      : (g.saved || 0) >= g.target ? ['ok-t', '✓ הושלם']
      : r?.status === 'ok' ? ['ok-t', '✓ מכוסה']
      : r?.status === 'later' ? ['warn-t', `צפוי ${mm(r.ym)}`]
      : r?.status === 'short' ? ['warn-t', `חסרים ${nis(r.gap)}`] : ['', `${pct}%`];
    return `<button class="hm3-g" data-goal="${g.id}"><span>${g.icon ? `${g.icon} ` : ''}${esc(short(g.name))} <small>· ${what}</small></span><span class="${cls}">${txt}</span></button>`;
  }).join('');
  const more = rest > 0 ? `<button class="hm3-more" data-act="goals">${rest === 1 ? 'ועוד מטרה אחת מחכה לסכום' : `ועוד ${rest} מטרות מחכות לסכום`} ‹</button>` : '';
  return `<section class="card hm3-goals"><div class="hm3-h">מטרות</div>${rows}${more}</section>`;
}

/** למעלה: היתרה בעו"ש, ומתחתיה הערכה לנקודה הכי נמוכה בשבועיים הקרובים (calc.upcoming – כולל ממוצע הוצאות יומי). */
function heroCard(s) {
  const chk = s.accounts.checking;
  const u = calc.upcoming(s, 14);
  const lowCls = u.low.amount < 0 ? 'bad-t' : u.low.amount < 100000 ? 'warn-t' : '';
  return `<button class="card hm-hero" data-act="balances">
    <span class="hm-k">בעו"ש · נכון ל-${fmtDate(chk.asOf).slice(0, 5)}</span>
    <b class="hm-bal ${chk.balance < 0 ? 'bad-t' : ''}">${money(chk.balance)}</b>
    ${u.low.date ? `<span class="hm-low"><span>צפוי לרדת עד</span><b class="${lowCls}">${money(u.low.amount)} ב-${fmtDate(u.low.date).slice(0, 5)}</b></span>` : ''}
  </button>`;
}

/** פעולות מהירות בעיגולים: ייבוא, לסווג (רק כשיש – סופר את החודש הנוכחי, כמו בבדיקת הנתונים), הפקדה ותנועות. */
function quickActs(s) {
  const ym = thisMonth();
  const unc = s.transactions.filter((t) => !t.deleted && !t.excluded && t.cat === 'uncat' && t.amount < 0 && monthKey(t.date) === ym).length;
  const lastImp = (s.imports || []).filter((i) => !i.deleted).map((i) => i.date).sort().pop();
  const impAgo = lastImp ? -daysUntil(lastImp) : null;
  const impSub = impAgo == null ? 'עוד לא' : impAgo === 0 ? 'היום' : impAgo === 1 ? 'אתמול' : `לפני ${impAgo} ימים`;
  const b = (act, ic, label, sub = '', cls = '') => `<button class="hm-qa ${cls}" data-act="${act}"><span class="hm-qi">${ic}</span><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</button>`;
  const list = [
    b('import', '⇪', 'ייבוא', impSub, impAgo == null || impAgo > 7 ? 'warn' : ''),
    unc ? b('uncat', '🏷', 'לסווג', unc === 1 ? 'תנועה אחת' : `${unc} תנועות`, 'warn') : '',
    goals.openMoney(s).length ? b('deposit', '🐷', 'הפקדה', 'למטרות') : b('goals', '🎯', 'מטרות'),
    b('tx', '☰', 'תנועות'),
  ].filter(Boolean);
  return `<div class="hm-qas" style="grid-template-columns:repeat(${list.length},1fr)">${list.join('')}</div>`;
}

/** החודש בכרטיס אחד: כמה יצא מתוך מה שנכנס, ושורה אחת לבילויים ופינוקים (מ-monthPlan, אותו מספר כמו במסך "כסף"). */
function monthCard(s) {
  const ms = calc.monthSummary(s, thisMonth());
  const p = calc.monthPlan(s);
  const pct = ms.income > 0 ? ms.expense / ms.income : 0;
  const cls = pct > 1 ? 'bad' : pct > 0.85 ? 'warn' : 'ok';
  const fun = p.status === 'short' ? `<b class="bad-t">חסרים ${nis(-p.free)}</b>`
    : p.left > 0 ? `<b>נשארו ${nis(p.left)}</b>`
    : `<b class="bad-t">עברתם ב-${nis(-p.left)}</b>`;
  // התקציב השבועי לבילויים (calc.weekPlan: מה שנשאר בתחילת השבוע, לפי הימים שנשארו בחודש; מתאפס ביום ראשון)
  const w = calc.weekPlan(s, p);
  const week = w.budget > 0
    ? `השבוע: נשארו <b class="${w.left < 0 ? 'bad-t' : ''}">${w.left < 0 ? '−' : ''}${nis(Math.abs(w.left))}</b> מתוך ${nis(w.budget)}`
    : `השבוע: אין תקציב לבילויים${w.spent > 0 ? ` · הוצאתם ${nis(w.spent)}` : ''}`;
  return `<button class="card hm-month" data-act="money">
    <span class="hm-mh"><span>${monthName(thisMonth())}</span><span class="muted">›</span></span>
    <span class="hm-mr"><span>יצא <b>${nis(ms.expense)}</b></span><span class="muted">מתוך ${nis(ms.income)} שנכנס</span></span>
    <span class="bar ${cls}"><span style="width:${clamp(pct * 100, 0, 100)}%"></span></span>
    <span class="hm-mr"><span class="muted">בילויים ופינוקים</span>${fun}</span>
    <span class="hm-mr muted" style="font-size:12.5px;margin-top:-4px">${week}</span>
  </button>`;
}

/** המטרות: שלוש החשובות, שם ואחוז. נגיעה פותחת את המטרה. */
function goalChips(s) {
  const list = goals.live(s);
  if (!list.length) return '';
  const short = (n) => n.replace(/ לפני הלידה| ללידה| בחו"ל/g, '').replace(/^הכנה$/, 'לידה');
  return `<div class="hm-sec">מטרות</div><div class="hm-goals">${list.slice(0, 3).map((g) => {
    const isMoney = !goals.isLife(g) && g.target > 0;
    const st = goals.steps(g);
    const pct = Math.round(goals.progress(g) * 100);
    const v = isMoney || st.length ? `${pct}%` : '—';
    return `<button class="hm-goal" data-goal="${g.id}"><span>${g.icon || '🎯'} ${esc(short(g.name))}</span><b>${v}</b><span class="bar ok"><span style="width:${clamp(pct, 0, 100)}%"></span></span></button>`;
  }).join('')}</div>`;
}

/** מה ידוע על תנועה לא מסווגת: האם בוטלה, מאיזה קובץ יגיע הפירוט (ובאילו תאריכים בדיוק), ומה סיווגתם בעבר לדומות. */
function uncatInfo(s, t) {
  const day = 86400000;
  const shift = (iso, d) => new Date(new Date(iso).getTime() + d * day).toISOString().slice(0, 10);
  const live = s.transactions.filter((x) => !x.deleted && x.id !== t.id);
  const lastOf = (src) => live.filter((x) => x.source === src && !x.pending).map((x) => x.date).sort().pop() || '';
  const lastLeumi = lastOf('leumi'), lastMax = lastOf('max');
  const generic = /^(לאומי )?דביט/.test(t.desc);
  const lines = [];
  let cancel = false;
  lines.push(`מקור: ${t.source === 'leumi' ? 'עו"ש לאומי' : t.source === 'max' ? 'מקס' : 'ידני'}${t.file ? ` · קובץ "${esc(t.file)}"` : ''}${t.card ? ` · כרטיס ${esc(t.card)}` : ''}`);
  if (t.pending) {
    const later = lastLeumi > shift(t.date, 3);
    const final = live.find((x) => x.source === 'leumi' && !x.pending && x.amount === t.amount && Math.abs(new Date(x.date) - new Date(t.date)) <= 5 * day);
    if (later && !final) {
      cancel = true;
      lines.push(`<b>כנראה בוטלה:</b> זו הייתה "תנועה של היום" (עוד לא סופית) בייבוא מלאומי. בייבוא מאוחר יותר, שמגיע עד ${fmtDate(lastLeumi)}, אין חיוב סופי של ${nis(-t.amount)}, וגם במקס אין קנייה כזו. אם אינכם זוכרים קנייה כזו – "לא לספור".`);
    } else lines.push('זו "תנועה של היום" שעוד לא נקלטה סופית בעו"ש. בייבוא הבא מלאומי היא תתעדכן.');
  }
  if (generic && !cancel) {
    const from = shift(t.date, -4), to = shift(t.date, 4);
    if (lastMax >= to) lines.push(`קנייה בכרטיס דביט. קובץ מקס כבר מכסה עד ${fmtDate(lastMax)}, ואין בו קנייה של ${nis(-t.amount)} בין ${fmtDate(from)} ל-${fmtDate(to)} – כנראה כרטיס אחר. סווגו כאן לפי הזיכרון.`);
    else lines.push(`קנייה בכרטיס דביט: שם בית העסק מופיע רק במקס. לייבא קובץ מקס שכולל עסקאות מ-<b>${fmtDate(from)}</b> עד <b>${fmtDate(to)}</b>${lastMax ? ` (הקובץ האחרון ממקס מגיע עד ${fmtDate(lastMax)})` : ''} – והשורה תוחלף לבד בפירוט.`);
  }
  const key = t.desc.replace(/\s*·.*$/, '').split(/\s+/).slice(0, 3).join(' ');
  const cm = calc.cats(s);
  const similar = generic ? [] : live.filter((x) => x.cat !== 'uncat' && cm[x.cat] && (x.desc.includes(key) || (t.desc.includes('·') && x.desc.includes(t.desc.split('·')[1].trim().split(/\s+/).slice(0, 2).join(' '))))).slice(-3);
  if (similar.length) lines.push(`בעבר סיווגתם דומות: ${similar.map((x) => `${fmtDate(x.date)} ${nis(Math.abs(x.amount))} → ${cm[x.cat].icon} ${esc(cm[x.cat].name)}`).join(' · ')}`);
  const same = live.filter((x) => x.amount === t.amount && x.source !== t.source && Math.abs(new Date(x.date) - new Date(t.date)) <= 10 * day && !x.excluded);
  if (same.length) lines.push(`אותו סכום בדיוק ${same.length === 1 ? 'מופיע' : 'מופיעים'} גם ב: ${same.map((x) => `${esc(x.desc)} (${fmtDate(x.date)})`).join(', ')} – ייתכן שזו אותה הוצאה.`);
  return { html: `<div class="uc-info">${lines.map((l) => `<div>${l}</div>`).join('')}</div>`, cancel };
}

/** כרטיס "היום בלוז" במסך הבית: מה עוד מחכה היום, של שנינו. */
function agendaBrief(s) {
  const b = ag.todayBrief(s);
  const names = s.settings.names;
  const lines = b.upcoming.slice(0, 3).map((i) => `<div class="ag-brief-line ${ag.ownerCls(i.owner, names)}"><i></i><span>${i.start ? `<b>${i.start}</b> ` : ''}${esc(i.title)}</span><span class="muted small">${esc(i.owner || '')}</span></div>`).join('');
  return `<button class="card ag-brief" id="agBrief">
    <div class="row"><span class="muted small">היום בלוז</span><span class="muted small">›</span></div>
    ${ag.whereHTML(s, todayISO(), true)}
    ${ag.reviewDue(s, config.me) ? '<div class="ag-brief-rv">🗓 סקירת השבוע מחכה לך ›</div>' : ''}
    ${lines || '<div class="muted" style="margin-top:6px">אין עוד כלום בלוז היום</div>'}
    ${b.upcoming.length > 3 ? `<div class="src" style="margin-top:4px">ועוד ${b.upcoming.length - 3}…</div>` : ''}
  </button>`;
}

/* ---------------- רשימת קניות משותפת ----------------
   פריט = { id, text, done, addedBy, at }. נמחק = deleted (נשאר לסנכרון ולהצעות "קנינו לאחרונה"). */
const shopLive = (s) => (s.shopping || []).filter((i) => !i.deleted);
function shopRow(s) {
  const open = shopLive(s).filter((i) => !i.done);
  const peek = open.slice(0, 3).map((i) => i.text).join(', ') + (open.length > 3 ? ` ועוד ${open.length - 3}` : '');
  return `<button class="card bal-row shop-row" data-act="shop"><span>🛒 רשימת קניות</span>${open.length ? `<small class="shop-peek">${esc(peek)}</small><b>${open.length}</b>` : '<small>ריקה – להוספה ›</small>'}</button>`;
}
/** כפתור קבוע ליד הברכה: כמה פריטים ברשימה, ונקודה כשבן/בת הזוג הוסיפו משהו מאז הפעם האחרונה שפתחתי. */
function shopPill(s) {
  const open = shopLive(s).filter((i) => !i.done);
  const fresh = open.some((i) => i.addedBy && i.addedBy !== config.me && (i.at || '') > (config.shopSeen || ''));
  return `<button class="shop-pill ${fresh ? 'fresh' : ''}" data-act="shop" aria-label="רשימת קניות">🛒${open.length ? `<b>${open.length}</b>` : '<small>קניות</small>'}${fresh ? '<i></i>' : ''}</button>`;
}
function openShop() {
  config.shopSeen = now(); saveConfig();
  openSheet(`<h3>🛒 רשימת קניות</h3>
    <div class="shop-bud" id="shopBud"></div>
    <form class="shop-add" id="shopAdd"><input id="shopIn" placeholder="מה צריך? למשל: חלב 2" autocomplete="off" enterkeyhint="done" maxlength="60"><button class="btn" type="submit">הוספה</button></form>
    <div class="shop-recent" id="shopRecent"></div>
    <div id="shopList"></div>`, (root) => {
    $('#shopAdd', root).onsubmit = (e) => { e.preventDefault(); const inp = $('#shopIn', root); addShop(inp.value); inp.value = ''; inp.focus(); };
    paintShop();
  });
}
function addShop(text) {
  const t = String(text || '').trim().replace(/\s+/g, ' ');
  if (!t) return;
  update((st) => {
    st.shopping ||= [];
    if (st.shopping.some((i) => !i.deleted && !i.done && i.text === t)) return; // כבר ברשימה
    st.shopping.push(touch({ id: uid(), text: t, done: false, addedBy: config.me, at: now() }));
  });
}
/** מצייר מחדש רק את תוכן הרשימה (לא את שדה ההקלדה), גם כשמגיע עדכון מהטלפון השני. */
function paintShop() {
  const root = $('#sheetBody');
  const list = root && $('#shopList', root);
  if (!list) return;
  const s = getState();
  const names = s.settings.names || [];
  const items = shopLive(s);
  const open = items.filter((i) => !i.done).sort((a, b) => (a.at || '').localeCompare(b.at || ''));
  const done = items.filter((i) => i.done).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  const row = (i) => `<button class="shop-it ${i.done ? 'done' : ''} ${ag.ownerCls(i.addedBy, names)}" data-shop="${i.id}"><span class="shop-ck">${i.done ? '✓' : ''}</span><span class="shop-t">${esc(i.text)}</span><i title="${esc(i.addedBy || '')}"></i></button>`;
  list.innerHTML = items.length
    ? `${open.length ? open.map(row).join('') : '<p class="muted shop-empty">הכול נקנה ✓</p>'}
       ${done.length ? `<div class="shop-dh"><span>נקנה (${done.length})</span><button class="link" id="shopClear">ניקוי</button></div>${done.map(row).join('')}` : ''}`
    : '<p class="muted shop-empty">הרשימה ריקה. מה שמוסיפים כאן מופיע גם בטלפון של בן/בת הזוג.</p>';
  // מה שקנינו לאחרונה ולא ברשימה עכשיו – נגיעה מחזירה
  const onList = new Set(items.map((i) => i.text)); // מה שכבר מופיע ברשימה (גם מסומן) לא מוצע שוב
  const freq = new Map();
  for (const i of s.shopping || []) if (i.deleted && !onList.has(i.text)) freq.set(i.text, (freq.get(i.text) || 0) + 1);
  const recent = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => t);
  $('#shopRecent', root).innerHTML = recent.length ? `<span class="muted small">קנינו לאחרונה:</span>${recent.map((t) => `<button class="chip" data-re="${esc(t)}">+ ${esc(t)}</button>`).join('')}` : '';
  const sup = calc.envelopes(s).list.find((e) => e.cat.id === 'super');
  $('#shopBud', root).innerHTML = sup ? `נשאר ל${esc(sup.cat.name)} החודש: <b class="${sup.left < 0 ? 'bad-t' : ''}">${nis(sup.left)}</b>` : '';
  list.querySelectorAll('[data-shop]').forEach((b) => (b.onclick = () => update((st) => { const it = st.shopping.find((x) => x.id === b.dataset.shop); if (it) { it.done = !it.done; touch(it); } })));
  root.querySelectorAll('[data-re]').forEach((b) => (b.onclick = () => addShop(b.dataset.re)));
  const clr = $('#shopClear', root);
  if (clr) clr.onclick = () => update((st) => { for (const it of st.shopping) if (!it.deleted && it.done) { it.deleted = true; touch(it); } });
}

function runTip(t) {
  closeSheet();
  if (t.act === 'decision') return openDecision();
  if (t.act === 'cat') return openTxList({ cat: t.cat, month: thisMonth() });
  if (t.act === 'budget') return openBudget();
  return act(t.act, t);
}

function openTips(list) {
  openSheet(`<h3>המלצות היועץ</h3><p class="src" style="margin-top:-6px">מחושב מהנתונים העדכניים, לפי סדר חשיבות.</p>
    ${list.map((t, i) => `<div class="alert ${t.level === 'info' ? '' : t.level}" style="align-items:flex-start">
      <span class="ai">${t.icon}</span><div style="flex:1"><b>${esc(t.title)}</b><div class="muted small" style="margin-top:2px">${esc(t.text)}</div>
      <button class="link" data-t="${i}" style="margin-top:6px">${esc(t.btn)} ›</button></div></div>`).join('')}`, (root) => {
    root.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => runTip(list[b.dataset.t])));
  });
}

function openDecision() {
  const s = getState();
  const dec = calc.topDecision(s);
  openSheet(`<h3>מה עושים?</h3><p class="muted" style="margin-top:-4px">${esc(dec.q)}</p>
    <div class="opts">${dec.options.map((o, i) => `
      <button class="opt ${o.rec ? 'rec' : ''}" data-opt="${i}"><b>${o.rec ? '★ מומלץ: ' : ''}${esc(o.t)}</b>
      <span class="muted small">${o.ok ? 'מספיק – החיסכון לחירום נשאר בצד ✓' : 'עוזר, אבל לא מספיק לבד'}</span></button>`).join('')}</div>
    <p class="src">לחיצה מראה גרף. שום דבר לא משתנה בלי אישור.</p>`, (root) => {
    root.querySelectorAll('[data-opt]').forEach((b) => (b.onclick = () => openOption(dec.options[b.dataset.opt])));
  });
}

function act(what, extra) {
  if (what === 'import') return openImport();
  if (what === 'balances') return openBalances();
  if (what === 'bankgap') return openBankGap();
  if (what === 'monthend') return openMonthEnd();
  if (what === 'uncat') return openUncat();
  if (what === 'decision') return openDecision();
  if (what === 'tx') return openTxList({ id: extra?.id });
  if (what === 'tasks') { agMode = 'tasks'; return go('agenda'); }
  if (what === 'goals') { futMode = 'goals'; return go('future'); }
  if (what === 'shop') return openShop();
  if (what === 'deposit') return openGoalDeposit();
  if (what === 'levers') return openLevers();
  if (['home', 'money', 'agenda', 'future', 'advisor'].includes(what)) return go(what);
}

function openOption(o) {
  const s = getState();
  const base = calc.forecast(s);
  const f = calc.forecast(s, o.over || {});
  openSheet(`
    <h3>${esc(o.t)}</h3>
    <div class="grid2">
      <div class="kpi"><div class="k">בלי שינוי – הכי נמוך</div><div class="v">${money(base.low.cushion)}</div><div class="src">${monthName(base.low.ym)}</div></div>
      <div class="kpi"><div class="k">עם השינוי – הכי נמוך</div><div class="v ${f.floorBreak ? 'warn-t' : 'ok-t'}">${money(f.low.cushion)}</div><div class="src">${monthName(f.low.ym)}</div></div>
    </div>
    <div style="margin:12px 0">${cushionChart(f.months, s.settings.floor, { compare: base.months })}</div>
    <div class="legend"><span><i style="background:var(--gold)"></i>עם השינוי</span><span><i style="background:var(--ink3)"></i>היום</span><span><i style="background:var(--bad)"></i>קו אדום</span></div>
    ${o.over ? '<button class="btn block" id="adopt" style="margin-top:14px">לאמץ לתוכנית (התחזית תתעדכן)</button>' : ''}
    <p class="src">אימוץ משנה רק את ההנחות בתחזית – לא כסף אמיתי. ${o.over?.noamMode ? 'לפני חתימה על משרה – לאמת מול ביטוח לאומי (דמי לידה).' : ''}</p>`, (root) => {
    const b = $('#adopt', root);
    if (b) b.onclick = () => { update((st) => { Object.assign(st.scenario, o.over); touch(st.scenario); }); closeSheet(); toast('התוכנית עודכנה'); };
  });
}

/* ---------------- MONEY ---------------- */
function moneyView(s) {
  const ms = calc.monthSummary(s, moneyMonth);
  const env = calc.envelopes(s, moneyMonth);
  const fixed = calc.fixedStatus(s, moneyMonth);
  const months = [...new Set([thisMonth(), ...calc.liveTx(s).map((t) => monthKey(t.date))])].sort().reverse().slice(0, 8);
  const cm = calc.cats(s);
  const others = Object.entries(ms.byCat).filter(([k]) => !['variable'].includes(cm[k]?.group) && !fixed.some((f) => f.cat.id === k));
  const essL = env.list.filter((e) => e.essential), discL = env.list.filter((e) => !e.essential);
  const discSpent = sum(discL, (e) => e.budget - e.left);
  const flex = moneyMonth === thisMonth() ? (() => { const f = calc.funPlan(s); const free = calc.monthPlan(s).free; return free > 0 ? f.budget : free; })() : null; // הסכום לבילויים החודש – אותו מספר כמו בבית ובתקציב
  const pctOf = (l) => { const b = sum(l, (e) => e.budget); return b ? sum(l, (e) => e.budget - e.left) / b : 0; };
  // כל חלק מקופל לשורה אחת עם הסיכום שלו; נפתח בנגיעה (והמצב נשמר בין רינדורים)
  const fold = (key, title, list, total, pct, body, payBar = false) => {
    const cls = pct == null ? '' : payBar ? 'ok' : pct > 1 ? 'bad' : pct > 0.85 ? 'warn' : 'ok';
    return `<details class="card fold" data-fold="${key}" ${openFolds[key] ? 'open' : ''}>
      <summary><span class="fold-t">${title}</span><span class="fold-v">${total}</span><span class="fold-ch" aria-hidden="true">‹</span>
        ${pct == null ? '' : `<span class="bar ${cls} fold-bar"><span style="width:${clamp(pct * 100, 0, 100)}%"></span></span>`}</summary>
      <div class="fold-b">${body}</div></details>`;
  };

  view.innerHTML = `
    <div class="chips" style="margin-bottom:12px">${months.map((m) => `<button class="chip ${m === moneyMonth ? 'on' : ''}" data-m="${m}">${monthName(m, true)}</button>`).join('')}</div>
    <section class="card">
      <div class="grid2" style="grid-template-columns:1fr 1fr 1fr">
        <div><div class="muted small">נכנס</div><div class="ok-t" style="font-weight:700">${money(ms.income)}</div></div>
        <div><div class="muted small">יצא</div><div style="font-weight:700">${money(ms.expense)}</div></div>
        <div><div class="muted small">נשאר</div><div class="${ms.net < 0 ? 'bad-t' : 'ok-t'}" style="font-weight:700">${money(ms.net, { plus: true })}</div></div>
      </div>
      ${ms.saving ? `<div class="src" style="margin-top:8px">הופקד לחיסכון: ${money(ms.saving)} (לא נספר כהוצאה)</div>` : ''}
      ${!ms.count ? `<div class="src" style="margin-top:8px">אין תנועות לחודש הזה עדיין.</div>` : ''}
    </section>

    <div class="row" style="gap:8px;margin-bottom:6px">
      <button class="btn block" data-act="import">⇪ ייבוא לאומי + מקס</button>
      <button class="btn ghost" data-act="alltx">כל התנועות</button>
    </div>

    ${moneyMonth === thisMonth() ? healthRow(s) + planCard(s) + upcomingCard(s) : ''}

    ${fold('ess', '🛒 הכרחיות – לפי ממוצע', essL, `${nis(sum(essL, (e) => e.budget - e.left))} מתוך ${nis(sum(essL, (e) => e.budget))}`, pctOf(essL),
      (essL.map(envRow).join('') || '<div class="muted small">אין נושאים מסומנים כהכרחיים</div>') + '<button class="link small" data-act="budget" style="margin-top:6px">עריכת התקציב ›</button>')}
    ${fold('disc', '🎈 בילויים ופינוקים', discL, `${nis(discSpent)}${flex == null ? '' : flex > 0 ? ` מתוך ${nis(flex)}` : ' · אין כסף פנוי לזה החודש'}`, flex == null ? pctOf(discL) : flex > 0 ? discSpent / flex : (discSpent > 0 ? 2 : 0),
      discL.map(envRow).join('') + '<div class="src" style="margin-top:6px">הסכום ליד כל נושא הוא קו מנחה. מה שקובע הוא הסכום הכולל שנשאר לבילויים ופינוקים.</div>')}
    ${fold('fixed', '📌 תשלומים קבועים', fixed, `שולמו ${nis(sum(fixed, (f) => f.paid))} מתוך ${nis(sum(fixed, (f) => f.expected))}`, sum(fixed, (f) => f.expected) ? sum(fixed, (f) => f.paid) / sum(fixed, (f) => f.expected) : 0,
      fixed.map((f) => `<div class="item" data-cat="${f.cat.id}"><span class="ic">${f.cat.icon}</span><div class="main"><div class="t">${esc(f.cat.name)}</div><div class="s">צפוי ${money(f.expected)}${f.cat.until ? ` · עד ${monthName(f.cat.until, true)}` : ''}</div></div>
        <span class="amt ${f.paid >= f.expected * 0.95 ? 'ok-t' : 'muted'}">${f.paid ? money(f.paid) : 'טרם'}</span></div>`).join(''), true)}
    ${others.length ? fold('other', '📎 עוד הוצאות החודש', others, nis(sum(others, ([, v]) => v)), null,
      others.map(([k, v]) => `<div class="item" data-cat="${k}"><span class="ic">${cm[k]?.icon || '•'}</span><div class="main"><div class="t">${esc(cm[k]?.name || k)}</div></div><span class="amt">${money(v)}</span></div>`).join('')) : ''}
  `;
  view.querySelectorAll('details.fold').forEach((d) => (d.ontoggle = () => { openFolds[d.dataset.fold] = d.open; }));
  view.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => { moneyMonth = b.dataset.m; render(); }));
  view.querySelectorAll('[data-cat]').forEach((b) => (b.onclick = () => openTxList({ cat: b.dataset.cat, month: moneyMonth })));
  view.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => ({ import: openImport, alltx: () => openTxList({}), budget: openBudget, levers: openLevers, health: openHealth })[b.dataset.act]()));
}

function envRow(e) {
  const cls = e.pct > 1 ? 'bad' : e.pct > 0.85 ? 'warn' : 'ok';
  return `<div class="env" data-cat="${e.cat.id}">
    <div class="row"><span>${e.cat.icon} ${esc(e.cat.name)}</span><span class="small"><b class="${e.left < 0 ? 'bad-t' : ''}">${money(e.left)}</b> <span class="muted">/ ${money(e.budget)}${e.essential && e.cat.budgetMode === 'manual' ? ' (ידני)' : ''}</span></span></div>
    <div class="bar ${cls}"><span style="width:${clamp(e.pct * 100, 0, 100)}%"></span></div></div>`;
}

/** מסך "כסף": התקציב של החודש בשכבות – מאיפה מגיע ה"פנוי". */
function planCard(s) {
  const w = calc.homeWeek(s); // אותו חישוב כמו בדף הבית – מספר אחד לבילויים בכל האפליקציה
  const p = w.plan, f = w.fun;
  const goalSave = p.free > 0 ? Math.max(0, p.free - f.budget) : 0;
  const goalWhy = [f.others > 0 ? 'מטרות' : '', f.car > 0 ? 'רכב' : ''].filter(Boolean).join(', ');
  const ln = (label, v, cls = '', sub = '') => `<div class="pl-row ${cls}"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><b>${v}</b></div>`;
  return `<div class="section-title">התקציב של החודש</div>
    <section class="card plan">
      ${ln('הכנסות צפויות', money(p.income), 'pl-in', `נכנס עד עכשיו ${nis(p.incomeSoFar)}`)}
      ${ln('− קבועות', money(p.fixed), '', esc(p.fixedLines.slice(0, 3).map((x) => x[0]).join(', ')))}
      ${ln('− הכרחיות', money(p.essentials), '', p.avgMonths.length ? `ממוצע ${p.avgMonths.length} חודשים` : 'לפי התקציב')}
      ${ln('− חיסכון', money(p.saving), '', esc(p.savingLines.map((x) => x[0]).join(', ') || 'לא הוגדר יעד'))}
      ${goalSave ? ln('− חיסכון למטרות', money(goalSave), '', esc(goalWhy)) : ''}
      ${ln('= נשאר לבילויים ופינוקים', money(p.free > 0 ? f.budget : p.free), `pl-free ${p.free < 0 ? 'bad-t' : ''}`, p.free > 0 && f.pocket ? `מתוכם דמי כיס ${nis(f.pocket)}` : '')}
      <div class="pl-day">${p.free > 0 ? (w.budget > 0 ? `השבוע נשארו ${nis(Math.max(0, w.left))} · אפשר <b>${nis(w.today)}</b> היום` : 'הפנוי של החודש נגמר') : `חסרים ${nis(f.pocket - p.free)}${f.pocket ? ` (כולל דמי כיס ${nis(f.pocket)})` : ''} – יוצאים מהחיסכון לחירום`}</div>
      ${p.essOver ? `<div class="src">ההכרחיות עברו את הממוצע ב-${nis(p.essOver)}, וזה ירד מהפנוי.</div>` : ''}
      <div class="src">${p.free > 0 && p.left > 0 ? `כל שקל שלא יוצא על בילויים נשאר כחיסכון נוסף בסוף החודש.` : ''}</div>
      <button class="btn ghost block lev-open" data-act="levers">${p.free < (p.discAvg || 0) ? '🎚 איך סוגרים את הפער' : '🎚 מה קורה אם משנים משהו'} ›</button>
    </section>`;
}

/** בדיקת תקינות הנתונים – שורה אחת במסך כסף, ונפתחת לרשימה עם תיקון בנגיעה. */
function healthRow(s) {
  const list = calc.healthCheck(s);
  if (!list.length) return '';
  return `<button class="card hc-row" data-act="health"><span>🩺 ${list.length === 1 ? 'דבר אחד' : list.length + ' דברים'} בנתונים כנראה לא מדויקים</span><small>בדיקה ותיקון ›</small></button>`;
}

function openHealth() {
  const draw = () => {
    const s = getState();
    const list = calc.healthCheck(s);
    if (!list.length) { closeSheet(); return toast('הנתונים תקינים ✓'); }
    openSheet(`<h3>בדיקת הנתונים</h3>
      <p class="src" style="margin-top:-4px">האפליקציה בודקת אחרי כל ייבוא אם משהו נספר פעמיים, נרשם בחודש הלא נכון או השתנה. שום דבר לא משתנה בלי נגיעה שלכם, ואפשר להחזיר כל תיקון מתוך התנועה.</p>
      ${list.map((i, k) => `<div class="hc-item">
        <div class="hc-t">${esc(i.title)}</div>
        <div class="hc-d">${esc(i.detail)}</div>
        ${i.ids && i.kind !== 'drift' ? `<div class="hc-x">${i.ids.slice(0, 4).map((id) => { const t = s.transactions.find((x) => x.id === id); return t ? `<button class="hc-tx" data-tx="${id}">${esc(t.desc)} · ${fmtDate(t.date)} · ${nis(-t.amount)} ›</button>` : ''; }).join('')}${i.ids.length > 4 ? `<small>ועוד ${i.ids.length - 4}</small>` : ''}</div>` : ''}
        <button class="btn ${i.kind === 'uncat' ? 'ghost' : ''} hc-fix" data-fix="${k}">${{ double: 'לא לספור את הכפילויות', install: 'להעביר לחודש החיוב', pending: 'לא לספור', drift: 'לעדכן את התקציב', uncat: 'לסווג עכשיו' }[i.kind]}</button>
      </div>`).join('')}`, (root) => {
      root.querySelectorAll('.hc-tx').forEach((b) => (b.onclick = () => openTx(b.dataset.tx)));
      root.querySelectorAll('[data-fix]').forEach((b) => (b.onclick = () => {
        const i = list[Number(b.dataset.fix)];
        if (i.kind === 'uncat') return openUncat();
        const why = { double: 'דביט – הקנייה כבר נספרה במקס', pending: 'תנועה זמנית שלא ירדה בפועל (כנראה הרשאה שבוטלה)' }[i.kind];
        update((st) => {
          if (i.kind === 'drift') { const c = st.categories.find((x) => x.id === i.cat); c.budget = i.amount; touch(c); return; }
          for (const id of i.ids) {
            const t = st.transactions.find((x) => x.id === id);
            if (!t) continue;
            if (i.kind === 'install') { t.buyDate = t.date; t.date = t.chargeDate; } else { t.excluded = true; t.excludedWhy = why; }
            touch(t);
          }
        });
        toast('תוקן');
        draw();
      }));
    });
  };
  draw();
}

/** חיובים צפויים: מה יורד מהעו"ש ב-14 הימים הקרובים, ואיפה היתרה הכי נמוכה. */
function upcomingCard(s) {
  const u = calc.upcoming(s, 14);
  const lowCls = u.low.amount < 0 ? 'bad-t' : u.low.amount < 100000 ? 'warn-t' : 'ok-t';
  const ev = u.events.map((e) => `<div class="up-r"><span class="up-d">${fmtDate(e.date).slice(0, 5)}</span><span class="up-n">${e.icon} ${esc(e.name)}</span><b class="${e.amount > 0 ? 'ok-t' : ''}">${money(e.amount, { plus: true })}</b></div>`).join('');
  return `<div class="section-title">צפוי לרדת ב-14 הימים הקרובים</div>
    <section class="card upc">
      ${ev || '<div class="muted small">אין חיובים קבועים צפויים בתקופה הזאת.</div>'}
      <div class="up-r up-daily"><span class="up-d">כל יום</span><span class="up-n">🛒 סופר, דלק, פארם ובילויים (לפי הממוצע)</span><b>${money(-u.daily)}</b></div>
      <div class="up-low"><span>העו"ש בנקודה הכי נמוכה</span><b class="${lowCls}">${money(u.low.amount)}</b><small>${u.low.date ? `בערך ב-${fmtDate(u.low.date)}` : ''}</small></div>
      <div class="src">לפי יתרה של ${money(u.balance)} מ-${fmtDate(u.asOf)}, החיובים שחוזרים כל חודש בעו"ש וחיובי מקס שכבר ידועים. זו הערכה – לא כולל הוצאות חריגות.</div>
    </section>`;
}

/** "איך סוגרים את הפער": מתגים על מה שאפשר לשנות, והתוצאה מתעדכנת מיד. לא משנה כלום עד "לשמור". */
function openLevers() {
  const s = getState();
  const sc = s.scenario || {};
  const p = calc.monthPlan(s);
  const ym = thisMonth();
  const goalNeed = sum(goals.openMoney(s), (g) => goals.monthlyNeed(g, ym));
  const round50 = (v) => Math.round(v / 5000) * 5000;
  const L = [
    { key: 'excellence', name: 'הפקדה לתיק ההשקעות', why: 'כסף שעובר כל חודש לתיק. אפשר להקטין זמנית ולחזור אחרי שהמטרות מכוסות.', max: sc.excellence || 0, val: sc.excellence || 0, sc: true },
    { key: 'nonRecurring', name: 'קרן לא שוטפת', why: 'סכום שנשמר כל חודש בצד להוצאות שלא חוזרות כל חודש (חגים, תיקונים, מתנות).', max: sc.nonRecurring || 0, val: sc.nonRecurring || 0, sc: true },
    { key: 'disc', name: 'תקרה לבילויים ופינוקים', why: `בממוצע אתם מוציאים ${nis(p.discAvg || 0)} בחודש על בגדים, מתנות, אוכל בחוץ ופנאי. כמה אתם רוצים להגביל?`, max: round50(Math.max(p.discAvg || 0, 50000)), val: round50(p.discAvg || 0) },
  ].filter((l) => l.max > 0);
  const val = Object.fromEntries(L.map((l) => [l.key, l.val]));
  const base = p.free + (sc.excellence || 0) + (sc.nonRecurring || 0); // מה שנשאר אחרי קבועות (בלי הקרן) והכרחיות, לפני חיסכון
  const paint = (root) => {
    const free = base - (val.excellence || 0) - (val.nonRecurring || 0);
    const after = free - (val.disc || 0); // מה שנשאר אחרי הבילויים – יכול ללכת למטרות
    const goalCov = goalNeed ? Math.max(0, after) / goalNeed : 1;
    for (const l of L) $(`[data-v="${l.key}"]`, root).textContent = nis(val[l.key]);
    $('#levRes', root).innerHTML = `
      <div class="lev-line"><span>נשאר אחרי החשבונות, הסופר והחיסכון</span><b class="${free < 0 ? 'bad-t' : ''}">${money(free)}</b></div>
      <div class="lev-line"><span>− בילויים ופינוקים (התקרה שבחרתם)</span><b>${money(-(val.disc || 0))}</b></div>
      <div class="lev-line lev-tot"><span>${after >= 0 ? 'נשאר בכל חודש – אפשר להעביר למטרות' : 'חסר בכל חודש – יוצא מהחיסכון לחירום'}</span><b class="${after < 0 ? 'bad-t' : 'ok-t'}">${money(after)}</b></div>
      ${goalNeed ? `<div class="lev-goal"><span>כדי להגיע למטרות בזמן צריך ${nis(goalNeed)} בחודש</span><span class="bar ${goalCov >= 1 ? 'ok' : goalCov >= 0.5 ? 'warn' : 'bad'}"><span style="width:${clamp(goalCov * 100, 0, 100)}%"></span></span><small>${goalCov >= 1 ? 'מכוסה ✓' : `מכוסה ${Math.round(goalCov * 100)}% · חסרים ${nis(goalNeed - Math.max(0, after))} בחודש – אפשר לדחות תאריך יעד או להקטין סכום`}</small></div>` : ''}`;
    const changed = L.some((l) => l.sc && val[l.key] !== l.val);
    $('#levSave', root).hidden = !changed;
  };
  openSheet(`<h3>איך סוגרים את הפער</h3>
    <p class="src" style="margin-top:-4px">מזיזים את הפסים ורואים מיד מה קורה לחודש. שום דבר לא נשמר עד שלוחצים "לשמור".</p>
    ${L.map((l) => `<div class="lev">
      <div class="lev-h"><b>${esc(l.name)}</b><span data-v="${l.key}"></span></div>
      <input type="range" min="0" max="${l.max}" step="any" value="${l.val}" data-l="${l.key}" data-max="${l.max}" aria-label="${esc(l.name)}">
      <div class="lev-w">${esc(l.why)}${l.sc && l.val ? ` עכשיו: ${nis(l.val)}.` : ''}</div></div>`).join('')}
    <div class="card lev-res" id="levRes"></div>
    <button class="btn block" id="levSave" hidden>לשמור את השינוי בהפקדות</button>
    <p class="src">השמירה משנה רק את התוכנית (הפקדה לתיק וקרן לא שוטפת), לא מעבירה כסף. התקרה לבילויים היא כלי לחשוב – היא לא נשמרת.</p>`, (root) => {
    root.querySelectorAll('[data-l]').forEach((r) => (r.oninput = () => {
      // קפיצות של ₪50; בקצה – הסכום המדויק של היום (כדי שאפשר יהיה לחזור בדיוק למה שהיה)
      const mx = Number(r.dataset.max), v = Number(r.value);
      val[r.dataset.l] = v >= mx - 2500 ? mx : Math.round(v / 5000) * 5000;
      paint(root);
    }));
    $('#levSave', root).onclick = () => {
      update((st) => { for (const l of L.filter((x) => x.sc)) st.scenario[l.key] = val[l.key]; touch(st.scenario); });
      closeSheet(); toast('התוכנית עודכנה');
    };
    paint(root);
  });
}

function txRow(t, cm) {
  const c = cm[t.cat] || { icon: '❔', name: 'לא מסווג' };
  return `<div class="item" data-tx="${t.id}"><span class="ic">${c.icon}</span><div class="main"><div class="t">${esc(t.desc)}</div>
    <div class="s">${fmtDate(t.date)} · ${esc(c.name)}${t.source === 'manual' ? ' · ידני' : t.card ? ' · ' + esc(t.card) : ''}${t.excluded ? ' · לא נספר' : ''}</div></div>
    <span class="amt ${t.amount > 0 ? 'pos' : ''}">${money(t.amount, { cents: true, plus: true })}</span></div>`;
}

function openTxList({ cat, month, id } = {}) {
  const s = getState();
  const cm = calc.cats(s);
  let q = '';
  const draw = (root) => {
    let tx = s.transactions.filter((t) => !t.deleted);
    if (id) tx = tx.filter((t) => t.id === id);
    if (cat) tx = tx.filter((t) => t.cat === cat);
    if (month) tx = tx.filter((t) => monthKey(t.date) === month);
    if (q) tx = tx.filter((t) => t.desc.includes(q));
    tx.sort((a, b) => (a.date < b.date ? 1 : -1));
    const total = -sum(tx.filter((t) => !t.excluded), (t) => t.amount);
    $('#txl', root).innerHTML = `<div class="src" style="margin:6px 0">${tx.length} תנועות · סה"כ ${money(total, { cents: true })}</div>` +
      (tx.slice(0, 300).map((t) => txRow(t, cm)).join('') || '<div class="empty">אין תנועות</div>');
    root.querySelectorAll('[data-tx]').forEach((el) => (el.onclick = () => openTx(el.dataset.tx)));
  };
  openSheet(`<h3>${cat ? `${cm[cat]?.icon} ${esc(cm[cat]?.name)}` : 'תנועות'}${month ? ` · ${monthName(month)}` : ''}</h3>
    <input class="in" id="q" placeholder="חיפוש לפי בית עסק…"><div id="txl"></div>`, (root) => {
    draw(root);
    $('#q', root).oninput = (e) => { q = e.target.value.trim(); draw(root); };
  });
}

function catPicker(s, current, groups = ['variable', 'fixed', 'annual', 'dimona', 'income', 'saving', 'transfer', 'card_bill', 'uncat']) {
  const order = groups;
  const list = s.categories.filter((c) => !c.deleted && order.includes(c.group)).sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  return `<div class="chips" style="flex-wrap:wrap">${list.map((c) => `<button class="chip ${c.id === current ? 'on' : ''}" data-pick="${c.id}">${c.icon} ${esc(c.name)}</button>`).join('')}</div>`;
}

function openTx(txId) {
  const s = getState();
  const t = s.transactions.find((x) => x.id === txId);
  if (!t) return;
  let pick = t.cat;
  const words = t.desc.split(/\s+/).slice(0, 2).join(' ');
  let pk = t.pocket || '';
  const info = t.cat === 'uncat' && !t.excluded ? uncatInfo(s, t) : null;
  openSheet(`<h3>${esc(t.desc)}</h3>
    <div class="row"><span class="muted">${fmtDate(t.date)}${t.chargeDate ? ` · חיוב ${fmtDate(t.chargeDate)}` : ''} · ${t.source === 'leumi' ? 'עו"ש לאומי' : t.source === 'max' ? 'מקס' : 'ידני'}</span><b>${money(t.amount, { cents: true, plus: true })}</b></div>
    ${t.excluded ? `<div class="alert warn" style="margin-top:10px"><span class="ai">ℹ</span><span>${esc(t.excludedWhy || 'לא נספר')}</span></div>` : ''}
    ${info ? info.html : ''}
    ${info?.cancel ? '<button class="btn ghost block" id="txCancel" style="margin-top:8px">🚫 לא לספור – החיוב בוטל</button>' : ''}
    <label class="f">קטגוריה</label>${catPicker(s, t.cat)}<div id="pkBox"></div>
    <label class="f"><input type="checkbox" id="rule" checked> לשייך ככה גם בעתיד כל הוצאה עם "<span id="rw">${esc(words)}</span>"</label>
    <label class="f">הערה</label><input class="in" id="note" value="${esc(t.note || '')}">
    <div class="row" style="margin-top:14px;gap:8px"><button class="btn block" id="save">שמירה</button>
    ${t.source === 'manual' ? '<button class="btn danger" id="del">מחיקה</button>' : ''}</div>`, (root) => {
    const drawPk = () => { $('#pkBox', root).innerHTML = pocketPick(s, pick, pk); root.querySelectorAll('[data-pk]').forEach((b) => (b.onclick = () => { pk = b.dataset.pk; drawPk(); })); };
    drawPk();
    root.querySelectorAll('[data-pick]').forEach((b) => (b.onclick = () => { pick = b.dataset.pick; root.querySelectorAll('[data-pick]').forEach((x) => x.classList.toggle('on', x === b)); drawPk(); }));
    $('#save', root).onclick = () => {
      const mkRule = $('#rule', root).checked && pick !== t.cat;
      update((st) => {
        const tx = st.transactions.find((x) => x.id === txId);
        tx.cat = pick; const own = calc.isDisc(s, pick) ? pk : ''; if ((tx.pocket || '') !== own) tx.pocket = own; tx.note = $('#note', root).value; touch(tx);
        if (mkRule) {
          st.rules.push(touch({ id: uid(), match: words, cat: pick }));
          for (const o of st.transactions) if (!o.deleted && o.cat === 'uncat' && o.desc.includes(words)) { o.cat = pick; touch(o); }
        }
      });
      closeSheet(); toast(mkRule ? 'נשמר + נוצר כלל לפעם הבאה' : 'נשמר');
    };
    const d = $('#del', root);
    if (d) d.onclick = () => { update((st) => { const tx = st.transactions.find((x) => x.id === txId); tx.deleted = true; touch(tx); }); closeSheet(); toast('נמחק'); };
    const cx = $('#txCancel', root);
    if (cx) cx.onclick = () => { update((st) => { const tx = st.transactions.find((x) => x.id === txId); tx.excluded = true; tx.excludedWhy = 'תנועה זמנית שלא נקלטה סופית בעו"ש (בוטלה)'; touch(tx); }); closeSheet(); toast('לא נספר'); };
  });
}

function openQuickAdd(preset = {}) {
  const s = getState();
  let kind = preset.kind || 'expense';
  let pick = preset.cat || 'super';
  let pk = preset.pocket || '';
  openSheet(`<h3>תנועה מהירה</h3>
    <div class="seg" id="kind"><button data-k="expense" class="on">הוצאה</button><button data-k="income">הכנסה</button></div>
    <label class="f">סכום (₪)</label><input class="in" id="amt" inputmode="decimal" placeholder="0" style="font-size:28px;font-weight:700;direction:ltr;text-align:right">
    <label class="f">על מה</label><input class="in" id="desc" placeholder="למשל: שופרסל">
    <label class="f">קטגוריה</label><div id="cp"></div><div id="pkBox"></div>
    <label class="f">תאריך</label><input class="in" id="date" type="date" value="${todayISO()}">
    <button class="btn block" id="add" style="margin-top:16px">הוספה</button>
    <p class="src">תנועה ידנית תוחלף אוטומטית כשהתנועה תגיע בייבוא מהבנק או ממקס.</p>`, (root) => {
    const drawCats = () => {
      $('#cp', root).innerHTML = catPicker(s, pick, kind === 'income' ? ['income'] : ['variable', 'fixed', 'annual', 'dimona']);
      root.querySelectorAll('[data-pick]').forEach((b) => (b.onclick = () => { pick = b.dataset.pick; drawCats(); }));
      $('#pkBox', root).innerHTML = kind === 'income' ? '' : pocketPick(s, pick, pk);
      root.querySelectorAll('[data-pk]').forEach((b) => (b.onclick = () => { pk = b.dataset.pk; drawCats(); }));
    };
    drawCats();
    root.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => {
      kind = b.dataset.k; root.querySelectorAll('[data-k]').forEach((x) => x.classList.toggle('on', x === b));
      pick = kind === 'income' ? 'in_other' : 'super'; drawCats();
    }));
    setTimeout(() => $('#amt', root).focus(), 250);
    $('#add', root).onclick = () => {
      const a = toAg(String($('#amt', root).value).replace(',', '.'));
      if (!a) return toast('חסר סכום');
      const desc = $('#desc', root).value.trim() || calc.cats(s)[pick]?.name;
      update((st) => st.transactions.push(touch({ id: 'm' + uid(), date: $('#date', root).value, amount: kind === 'income' ? a : -a, desc, cat: pick, source: 'manual', ...(kind === 'expense' && pk && calc.isDisc(s, pick) ? { pocket: pk } : {}) })));
      closeSheet(); toast('נוסף ✓');
    };
  });
}

function openBudget() {
  const s = getState();
  const vlist = s.categories.filter((c) => !c.deleted && c.group === 'variable');
  const flist = s.categories.filter((c) => !c.deleted && ['fixed', 'dimona'].includes(c.group));
  const avgs = calc.catAverages(s);
  const inp = (id, v, ph = '') => `<input class="in" data-b="${id}" inputmode="numeric" value="${v}" placeholder="${ph}" style="padding:8px;direction:ltr">`;
  openSheet(`<h3>תקציב חודשי</h3>
    <p class="src" style="margin-top:-6px">הכרחיות: אם משאירים ריק – לפי הממוצע${avgs.months.length ? ` של ${avgs.months.map((m) => monthName(m, true)).join(', ')}` : ''}. משתנות: קו מנחה בלבד.</p>
    <label class="f">כמה לחסוך כל חודש (מעבר להפקדה לתיק ההשקעות)</label>
    <input class="in" id="saveT" inputmode="numeric" value="${s.settings.saveTarget ? Math.round(s.settings.saveTarget / 100) : ''}" placeholder="0" style="direction:ltr">
    <label class="f">דמי כיס לכל אחד בשבוע</label>
    <input class="in" id="pocketW" inputmode="numeric" value="${Math.round(calc.pocketWeek(s) / 100)}" style="direction:ltr">
    <table class="t" style="margin-top:12px"><tr><th>נושא משתנה</th><th>הכרחי</th><th>₪ לחודש</th></tr>
    ${vlist.map((c) => { const e = calc.isEssential(c); const a = Math.round((avgs.byCat[c.id] || 0) / 100);
      return `<tr><td>${c.icon} ${esc(c.name)}<div class="src">ממוצע ₪${a.toLocaleString('he-IL')}</div></td>
        <td style="width:54px;text-align:center"><input type="checkbox" data-ess="${c.id}" ${e ? 'checked' : ''}></td>
        <td style="width:100px">${inp(c.id, e && c.budgetMode !== 'manual' ? '' : Math.round(c.budget / 100), e ? String(a) : '')}</td></tr>`; }).join('')}
    </table>
    <table class="t" style="margin-top:12px"><tr><th>קבועה</th><th>₪ לחודש</th></tr>
    ${flist.map((c) => `<tr><td>${c.icon} ${esc(c.name)}${c.src ? `<div class="src">${esc(c.src)}</div>` : ''}</td><td style="width:100px">${inp(c.id, Math.round(c.budget / 100))}</td></tr>`).join('')}
    </table><button class="btn block" id="sv" style="margin-top:14px">שמירה</button>`, (root) => {
    $('#sv', root).onclick = () => {
      update((st) => {
        const t = toAg($('#saveT', root).value);
        if ((st.settings.saveTarget || 0) !== t) { st.settings.saveTarget = t; touch(st.settings); }
        const w = Math.max(0, toAg($('#pocketW', root).value));
        if (calc.pocketWeek(st) !== w) { st.settings.pocketWeek = w; touch(st.settings); }
        root.querySelectorAll('[data-b]').forEach((i) => {
          const c = st.categories.find((x) => x.id === i.dataset.b);
          const box = root.querySelector(`[data-ess="${c.id}"]`);
          const before = JSON.stringify([c.budget, c.essential, c.budgetMode]);
          if (box) c.essential = box.checked;
          const raw = i.value.trim();
          if (box && box.checked && raw === '') c.budgetMode = 'avg';
          else { c.budget = toAg(raw); if (box) c.budgetMode = box.checked ? 'manual' : undefined; }
          if (JSON.stringify([c.budget, c.essential, c.budgetMode]) !== before) touch(c);
        });
      });
      closeSheet(); toast('התקציב עודכן');
    };
  });
}

/* ---------------- IMPORT ---------------- */
function openImport() {
  openSheet(`<h3>ייבוא חודשי</h3>
    <ol class="muted" style="line-height:1.9;padding-inline-start:18px;margin-top:0">
      <li>לאומי: חשבון ← תנועות בעו"ש ← ייצוא ל-Excel (מתחילת השנה)</li>
      <li>מקס: פירוט עסקאות ← ייצוא ל-Excel (מתחילת השנה)</li>
      <li>לבחור את שני הקבצים יחד ↓</li>
    </ol>
    <label class="btn block" style="display:block;text-align:center">בחירת קבצים<input type="file" id="files" multiple hidden></label>
    <p class="src">באייפון: "בחירת קבצים" ← "עיון" ← "הורדות". לא רואים את הקובץ? באפליקציית הבנק ב"שיתוף" לבחור "שמירה בקבצים".</p>
    <div id="rep" style="margin-top:14px"></div>
    <p class="src">הקבצים נקראים בתוך הטלפון בלבד. מספרי חשבון וכרטיס מוסתרים ולא נשמרים. ייבוא חוזר של אותו קובץ לא יוצר כפילויות.</p>`, (root) => {
    $('#files', root).onchange = async (e) => {
      const files = [...e.target.files];
      if (!files.length) return;
      $('#rep', root).innerHTML = '<div class="muted">קורא ובודק…</div>';
      try {
        const p = await prepareImport(getState(), files);
        showImportReport(root, p);
      } catch (err) { $('#rep', root).innerHTML = `<div class="alert bad">שגיאה: ${esc(err.message)}</div>`; }
    };
  });
}

function showImportReport(root, p) {
  const lines = describeCheck(p.checks);
  const critical = (p.checks.balance && !p.checks.balance.pass) || (p.checks.cards && !p.checks.cards.ok);
  const cov = Object.entries(p.checks.coverage).map(([k, v]) => `${k === 'leumi' ? 'עו"ש' : 'מקס'}: ${fmtDate(v.from)}–${fmtDate(v.to)} (${v.count})`).join(' · ');
  $('#rep', root).innerHTML = `
    ${p.report.warnings.map((w) => `<div class="alert warn"><span class="ai">!</span><span>${esc(w)}</span></div>`).join('')}
    <div class="card" style="margin:0 0 10px">
      <h2>דוח התאמה</h2>
      <div class="small muted">${cov || 'לא נמצאו תנועות'}</div>
      <hr class="sep">
      <div class="stack small">
        <div>חדשות: <b>${p.fresh.length}</b> · כבר קיימות (דולגו): ${p.dup}</div>
        <div>דביט שנספר פעם אחת (הוסר מצד מקס): ${p.debitMatched}${p.debitUnmatched ? ` · דביט בלי התאמה בעו"ש: ${p.debitUnmatched}` : ''}</div>
        ${lines.map((l) => `<div class="${l.ok ? 'ok-t' : 'bad-t'}">${l.ok ? '✓' : '✗'} ${esc(l.t)}</div>`).join('') || '<div class="muted">בדיקות יתרה/כרטיס ירוצו כשיש עמודת יתרה וקובץ מקס.</div>'}
        <div>לא מסווגות: ${p.uncat.length}</div>
        ${p.cancelled && p.cancelled.length ? `<div>תנועות היום שבוטלו (יוצאו מהספירה): ${p.cancelled.length}</div>` : ''}
        ${p.latestBalance ? `<div>יתרת עו"ש אחרונה: <b>${money(p.latestBalance.amount, { cents: true })}</b> (${fmtDate(p.latestBalance.date)})</div>` : ''}
      </div>
      ${critical ? '<div class="alert bad" style="margin-top:10px"><span class="ai">✗</span><span>בדיקת אמינות נכשלה. אפשר לשמור, אבל המספרים יסומנו "לא מאומת" עד שנמצא את הפער (בדרך כלל: קובץ מקס לא מכסה את כל התקופה).</span></div>' : ''}
    </div>
    <button class="btn block" id="commit" ${p.fresh.length || p.latestBalance ? '' : 'disabled'}>שמירה (${p.fresh.length} תנועות)</button>`;
  $('#commit', root).onclick = () => {
    update((st) => {
      for (const r of p.fresh) {
        const { order, sheet, file, balance, ...tx } = r;
        // תנועה ידנית תואמת מוחלפת בתנועה מהבנק
        const man = st.transactions.find((m) => m.source === 'manual' && !m.deleted && m.amount === tx.amount && Math.abs(new Date(m.date) - new Date(tx.date)) <= 3 * 86400000);
        if (man && !tx.excluded) { man.deleted = true; man.note = 'הוחלף בייבוא'; touch(man); tx.cat = man.cat !== 'uncat' ? man.cat : tx.cat; if (man.pocket) tx.pocket = man.pocket; }
        st.transactions.push(touch(tx));
      }
      for (const id of p.supersede || []) { const t = st.transactions.find((x) => x.id === id); if (t) { t.deleted = true; t.note = 'הוחלף בגרסה הסופית מהבנק'; touch(t); } }
      for (const id of p.excludeExisting || []) { const t = st.transactions.find((x) => x.id === id); if (t) { t.excluded = true; t.excludedWhy = 'דביט – הפירוט נמצא במקס'; touch(t); } }
      for (const id of p.cancelled || []) { const t = st.transactions.find((x) => x.id === id); if (t && !t.excluded) { t.excluded = true; t.excludedWhy = 'תנועת היום שלא הופיעה בקובץ מאוחר יותר – כנראה הרשאה שבוטלה'; touch(t); } }
      st.settings.cardLabels = p.cardLabels; touch(st.settings);
      if (p.latestBalance && p.latestBalance.date >= st.accounts.checking.asOf) {
        Object.assign(st.accounts.checking, { balance: p.latestBalance.amount, asOf: p.latestBalance.date, note: 'מהייבוא' }); touch(st.accounts.checking);
      }
      st.imports.push(touch({ id: uid(), date: todayISO(), files: p.report.files, added: p.fresh.length, checks: { balance: p.checks.balance, cards: p.checks.cards && { total: p.checks.cards.total, pass: p.checks.cards.pass } } }));
    });
    closeSheet();
    toast(`נשמרו ${p.fresh.length} תנועות`);
    // בדיקת תקינות אחרי כל ייבוא: אם נמצא משהו מעבר לסיווג – פותחים את הבדיקה; אחרת ממשיכים לסיווג
    const issues = calc.healthCheck(getState()).filter((i) => i.kind !== 'uncat');
    if (issues.length) setTimeout(openHealth, 400);
    else if (p.uncat.length) setTimeout(openUncat, 400);
  };
}

function openUncat() {
  const s = getState();
  const list = s.transactions.filter((t) => !t.deleted && !t.excluded && t.cat === 'uncat').sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  if (!list.length) return toast('אין תנועות לא מסווגות');
  openTx(list[0].id);
}

/* ---------------- TASKS ---------------- */
function taskRow(t) {
  const d = t.due ? daysUntil(t.due) : null;
  const tag = t.done ? '' : d == null ? '' : d < 0 ? `<span class="tag bad">באיחור ${-d} ימים</span>` : d === 0 ? '<span class="tag warn">היום</span>' : d <= 7 ? `<span class="tag warn">עוד ${d} ימים</span>` : `<span class="tag">${fmtDate(t.due)}</span>`;
  return `<div class="task ${t.done ? 'done' : ''}"><button class="check" data-done="${t.id}" aria-label="סימון כבוצע">${t.done ? '✓' : ''}</button>
    <div class="main" data-task="${t.id}" style="cursor:pointer;flex:1"><div class="t">${esc(t.title)}</div>
    <div class="s muted small">${t.owner ? esc(t.owner) : ''}${t.area ? ' · ' + esc(t.area) : ''}${t.recurring ? ' · חודשי 🔁' : ''}${t.remind && !t.done ? ' · ⏰ ' + esc(t.remind.time) : ''} ${tag}</div></div>
    ${!t.done && (!t.owner || t.owner === ag.BOTH) ? `<button class="ag-take" data-take="t${t.id}">עליי</button>` : ''}</div>`;
}
function bindTasks(root) {
  root.querySelectorAll('[data-take]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); takeItem(b.dataset.take); }));
  root.querySelectorAll('[data-done]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); toggleTask(b.dataset.done); }));
  root.querySelectorAll('[data-task]').forEach((b) => (b.onclick = () => openTask(b.dataset.task)));
}
function toggleTask(id) {
  const cur = getState().tasks.find((x) => x.id === id);
  if (cur && !cur.done) dropReminder(id); // בוצע → התזכורת יורדת מהיומן
  update((st) => {
    const t = st.tasks.find((x) => x.id === id);
    t.done = !t.done; touch(t);
    if (t.done && t.recurring === 'monthly' && t.due) {
      const nextDue = addMonths(monthKey(t.due), 1) + t.due.slice(7);
      if (!st.tasks.some((x) => !x.deleted && x.title === t.title && x.due === nextDue)) { const { remind, ...rest } = t; st.tasks.push(touch({ ...rest, id: uid(), due: nextDue, done: false })); }
    }
  });
}

function tasksView(s, el = view) {
  const today = todayISO();
  let list = s.tasks.filter((t) => !t.deleted);
  if (taskFilter === 'open') list = list.filter((t) => !t.done);
  if (taskFilter === 'me') list = list.filter((t) => !t.done && t.owner === config.me);
  if (taskFilter === 'other') list = list.filter((t) => !t.done && t.owner && t.owner !== config.me);
  if (taskFilter === 'done') list = list.filter((t) => t.done);
  list.sort((a, b) => ((a.due || '9') < (b.due || '9') ? -1 : 1));
  const groups = taskFilter === 'done' ? [['הושלמו', list]] : [
    ['באיחור', list.filter((t) => t.due && t.due < today)],
    ['השבוע', list.filter((t) => t.due && t.due >= today && daysUntil(t.due) <= 7)],
    ['החודש', list.filter((t) => t.due && daysUntil(t.due) > 7 && daysUntil(t.due) <= 31)],
    ['בהמשך', list.filter((t) => !t.due || daysUntil(t.due) > 31)],
  ];
  const other = s.settings.names.find((n) => n !== config.me) || 'בן/בת הזוג';
  el.innerHTML = `
    <div class="chips" style="margin-bottom:6px">
      ${[['open', 'פתוחות'], ['me', 'שלי'], ['other', `של ${other}`], ['done', 'הושלמו']].map(([k, l]) => `<button class="chip ${taskFilter === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}
    </div>
    ${groups.filter(([, l]) => l.length).map(([title, l]) => `<div class="section-title">${title} <span class="muted small">${l.length}</span></div><section class="card">${l.map(taskRow).join('')}</section>`).join('') || '<div class="empty">אין משימות כאן</div>'}`;
  el.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { taskFilter = b.dataset.f; render(); }));
  bindTasks(el);
}

/* ---------------- לוז ---------------- */
function refreshGoogle(force = false) {
  if (!connected()) return;
  ag.loadGoogle(api, agDate, '', force).then((changed) => { if (changed && (tab === 'agenda' || tab === 'home')) render(); });
}

function agendaView(s) {
  const names = s.settings.names;
  const ready = connected();
  if (agMode !== 'tasks') refreshGoogle();
  if (ready) ag.loadAhead(api).then((changed) => { if (changed && tab === 'agenda') render(); });
  // תיאום: מה השתנה אצל הצד השני, ופערים
  const changes = ag.changesSince(s, config.me);
  ag.setFresh(changes.map((c) => c.ref));
  const gapList = ag.gaps(s, config.me);
  const ws = ag.weekStart(agDate);
  const title = agMode === 'day' ? ag.dayTitle(agDate)
    : agMode === 'week' ? `${fmtDate(ws).slice(0, 5)} – ${fmtDate(ag.addDays(ws, 6)).slice(0, 5)}`
    : monthName(agDate.slice(0, 7));
  const g = ag.gcalInfo;
  const gNote = !ready ? '<p class="src ag-note">כדי לראות כאן גם את יומני Google – מחברים את הקופה בהגדרות.</p>'
    : g.err === 'unknown_action' ? '<p class="src ag-note">יומני Google עוד לא מחוברים: צריך לעדכן את השרת (מדריך ההתקנה, שלב 5).</p>'
    : g.err && g.err !== 'not_configured' ? `<p class="src ag-note">יומן Google לא נטען (${esc(g.err)}). מוצג מה שנשמר בטלפון.</p>`
    : g.missing?.length ? `<p class="src ag-note">היומן של ${esc(g.missing.join(', '))} עוד לא משותף עם השרת.</p>` : '';
  view.innerHTML = `
    <div class="seg" style="margin-bottom:10px">${[['day', 'יום'], ['week', 'שבוע'], ['month', 'חודש'], ['tasks', 'משימות']].map(([k, l]) => `<button data-mode="${k}" class="${agMode === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${agMode === 'tasks' ? '<div id="agBody"></div>' : `
    <div class="ag-nav">
      <button class="icon-btn" data-step="-1" aria-label="הקודם">›</button>
      <button class="ag-title" id="agToday"><b>${esc(title)}</b>${agDate !== todayISO() ? '<span class="src">חזרה להיום</span>' : ''}</button>
      <button class="icon-btn" data-step="1" aria-label="הבא">‹</button>
    </div>
    <div class="ag-filters">
      <div class="ag-who">${[['', 'כולם', ''], ...names.map((n) => [n, n, ag.ownerCls(n, names)])].map(([k, l, c]) => `<button class="chip ${agWho === k ? 'on' : ''} ${c}" data-who="${esc(k)}">${c ? '<i></i>' : ''}${esc(l)}</button>`).join('')}</div>
      <select class="in ag-catsel" id="agCatSel" aria-label="נושא">${[['', 'כל הנושאים'], ...ag.evCats(s).map((c) => [c, c])].map(([k, l]) => `<option value="${esc(k)}" ${agCat === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
    </div>
    ${gNote}
    ${ag.pulseHTML(s, config.me, changes, gapList, agGapsAll)}
    ${ag.lateHTML(s, agWho, agLateOpen)}
    <div id="agBody">${agMode === 'day' ? ag.dayHTML(s, agDate, agWho, agCat) : agMode === 'week' ? ag.weekHTML(s, agDate, agWho, agCat) : ag.monthHTML(s, agDate, agWho, agCat)}</div>`}`;
  const body = $('#agBody');
  if (agMode === 'tasks') tasksView(s, body);
  const late = $('#agLate');
  if (late) late.ontoggle = () => { agLateOpen = late.open; const h = late.querySelector('.ag-late-h'); if (h) h.textContent = late.open ? 'סגירה' : 'פתיחה'; };
  view.querySelectorAll('[data-tick]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); tickItem(b.dataset.tick); }));
  view.querySelectorAll('[data-snooze]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); snoozeKey(b.dataset.snooze); }));
  view.querySelectorAll('[data-take]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); takeItem(b.dataset.take); }));
  const nw = $('#agNew'); if (nw) nw.onclick = () => openChanges(changes);
  view.querySelectorAll('[data-gapok]').forEach((b) => (b.onclick = () => { ag.gapOk(b.dataset.gapok); render(); }));
  view.querySelectorAll('[data-gap]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.gap;
    if (k === 'tasks') { agMode = 'tasks'; return render(); }
    if (k) openAgendaItem(k);
  }));
  const ga = $('#agGapsAll'); if (ga) ga.onclick = () => { agGapsAll = true; render(); };
  view.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => openQuickAgenda('event', b.dataset.add)));
  view.querySelectorAll('[data-where]').forEach((b) => (b.onclick = () => openWhere(b.dataset.where)));
  view.querySelectorAll('[data-review]').forEach((b) => (b.onclick = () => openReview(b.dataset.review)));
  view.querySelectorAll('[data-jump]').forEach((b) => (b.onclick = () => {
    const el = document.getElementById('ag-' + b.dataset.jump);
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 70, behavior: 'smooth' });
  }));
  const cs = $('#agCatSel'); if (cs) cs.onchange = () => { agCat = cs.value; render(); };
  view.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => { agMode = b.dataset.mode; render(); }));
  view.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => {
    const n = Number(b.dataset.step);
    agDate = agMode === 'day' ? ag.addDays(agDate, n) : agMode === 'week' ? ag.addDays(agDate, 7 * n) : addMonths(agDate.slice(0, 7), n) + '-01';
    render();
  }));
  const tdy = $('#agToday'); if (tdy) tdy.onclick = () => { agDate = todayISO(); render(); };
  view.querySelectorAll('[data-who]').forEach((b) => (b.onclick = () => { agWho = b.dataset.who; render(); }));
  view.querySelectorAll('[data-day]').forEach((b) => (b.onclick = () => {
    if (agMode === 'month' && b.classList.contains('ag-cell') && b.dataset.day !== agDate) { agDate = b.dataset.day; return render(); }
    agDate = b.dataset.day; agMode = 'day'; render(); window.scrollTo({ top: 0 });
  }));
  view.querySelectorAll('[data-it]').forEach((b) => (b.onclick = () => openAgendaItem(b.dataset.it)));
}

/** סימון משימה או צעד כבוצע ישר מהלוז (בלי לפתוח חלון). */
/** דחיית משימה/צעד שבאיחור: "key|3" (ימים) או "key|next" (יום ראשון הבא). */
function snoozeKey(v) {
  const at = v.lastIndexOf('|');
  const key = v.slice(0, at), days = v.slice(at + 1);
  let res = null;
  update((st) => { res = ag.snoozeItem(st, key, days); if (res) touch(res.obj); });
  if (res) toast(`נדחה ל-${fmtDate(res.to)}`);
}

function tickItem(key) {
  if (key[0] === 't') { toggleTask(key.slice(1)); return toast('בוצע ✓'); }
  if (key[0] !== 's') return;
  const k = key.slice(1); const at = k.lastIndexOf(':');
  const gid = k.slice(0, at), sid = k.slice(at + 1);
  update((st) => { const g = st.goals.find((y) => y.id === gid); const x = g && (g.steps || []).find((y) => y.id === sid); if (x) { x.done = true; touch(g); } });
  toast('כל הכבוד ✓');
}

/** "עליי": משימה או צעד של שנינו עוברים אליי, והצד השני רואה שזה סגור. */
function takeItem(key) {
  const me = config.me;
  if (key[0] === 't') {
    update((st) => { const t = st.tasks.find((x) => x.id === key.slice(1)); if (t) { t.owner = me; touch(t); } });
  } else if (key[0] === 's') {
    const k = key.slice(1); const at = k.lastIndexOf(':');
    const gid = k.slice(0, at), sid = k.slice(at + 1);
    update((st) => { const g = st.goals.find((y) => y.id === gid); const x = g && (g.steps || []).find((y) => y.id === sid); if (x) { x.owner = me; touch(g); } });
  }
  toast(`עכשיו זה על ${me} ✓`);
}

/** מה השתנה אצל הצד השני מאז "ראיתי". */
function openChanges(list) {
  openSheet(`<h3>מה חדש</h3>
    <div class="ag-list">${list.map((c, i) => `<button class="ag-chg" data-chg="${i}"><b>${esc(c.title)}</b><span>${esc(c.who)} · ${esc(c.what)}${c.date ? ' · ' + fmtDate(c.date).slice(0, 5) : ''}</span></button>`).join('')}</div>
    <button class="btn block" id="seenOk" style="margin-top:14px">ראיתי ✓</button>
    <p class="src">אחרי "ראיתי" הרשימה מתאפסת, והנקודות על האירועים נעלמות.</p>`, (root) => {
    root.querySelectorAll('[data-chg]').forEach((b) => (b.onclick = () => { const c = list[+b.dataset.chg]; if (c.key) { closeSheet(); openAgendaItem(c.key); } }));
    $('#seenOk', root).onclick = () => { ag.markSeen(); closeSheet(); render(); };
  });
}

function openAgendaItem(key) {
  if (key[0] === 't') return openTask(key.slice(1));
  if (key[0] === 's') return openStep(key);
  const at = key.lastIndexOf('@'); // מזהי Google כוללים @ בעצמם
  const id = key.slice(0, at); const day = key.slice(at + 1);
  if (key[0] === 'e') return openEvent(id, day);
  const g = ag.findG(id);
  if (g) openGEvent(g);
}

/** "איפה אני" ביום מסוים: בחירה מהירה, או טקסט חופשי. נשמר כאירוע נסתר (where) שמסתנכרן לשני הטלפונים. */
function openWhere(day) {
  const s = getState();
  const me = config.me;
  const mine = (s.events || []).find((e) => !e.deleted && e.where && e.date === day && e.owner === me);
  const auto = ag.whereOf({ ...s, events: (s.events || []).filter((e) => e !== mine) }, day)[me];
  openSheet(`<h3>איפה אני ב${esc(ag.dayTitle(day))}?</h3>
    ${auto ? `<p class="src">מהיומן: ${esc(auto.text)}. מה שתבחר/י כאן יחליף את זה בשורה.</p>` : ''}
    <div class="chips" id="whPick">${ag.WHERE_PICKS.map((w) => `<button class="chip ${mine && mine.title === w ? 'on' : ''}" data-w="${w}">${w}</button>`).join('')}</div>
    <label class="f">או במילים שלך</label>
    <input class="in" id="whTxt" maxlength="30" placeholder="למשל: בתל אביב עד 18:00" value="${mine && !ag.WHERE_PICKS.includes(mine.title) ? esc(mine.title) : ''}">
    <div class="row" style="gap:8px;margin-top:14px"><button class="btn block" id="whSave">שמירה</button>${mine ? '<button class="btn ghost" id="whClr">ניקוי</button>' : ''}</div>`, (root) => {
    const save = (text) => {
      const t = String(text || '').trim().slice(0, 30);
      if (!t) return toast('בחר/י או כתוב/כתבי משהו');
      update((st) => {
        const x = (st.events || []).find((e) => !e.deleted && e.where && e.date === day && e.owner === me);
        if (x) { x.title = t; touch(x); } else st.events.push(touch({ id: 'w' + uid(), where: true, title: t, date: day, owner: me }));
      });
      closeSheet(); toast('עודכן ✓');
    };
    root.querySelectorAll('[data-w]').forEach((b) => (b.onclick = () => save(b.dataset.w)));
    $('#whSave', root).onclick = () => save($('#whTxt', root).value);
    const clr = $('#whClr', root);
    if (clr) clr.onclick = () => { update((st) => { const x = st.events.find((e) => e.id === mine.id); if (x) { x.deleted = true; touch(x); } }); closeSheet(); };
  });
}

/** סקירת שבוע: חלון אחד, ואז "עברתי על זה" – הצד השני רואה שעברת. */
function openReview(ws) {
  const paint = (root) => {
    const s = getState();
    root.innerHTML = ag.reviewHTML(s, config.me, ws);
    root.querySelectorAll('[data-take]').forEach((b) => (b.onclick = () => { takeItem(b.dataset.take); paint(root); }));
    root.querySelectorAll('[data-tick]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); tickItem(b.dataset.tick); paint(root); }));
    root.querySelectorAll('[data-snooze]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); snoozeKey(b.dataset.snooze); paint(root); }));
    root.querySelectorAll('[data-day]').forEach((b) => (b.onclick = () => { closeSheet(); agDate = b.dataset.day; agMode = 'day'; go('agenda'); }));
    $('#rvOk', root).onclick = () => {
      update((st) => {
        const id = 'rv' + ws + config.me;
        const x = (st.events || []).find((e) => e.id === id);
        if (x) { x.deleted = false; touch(x); } else st.events.push(touch({ id, review: true, title: 'סקירת שבוע', date: ws, owner: config.me }));
      });
      closeSheet(); toast('מעולה ✓ שבוע טוב');
    };
  };
  openSheet('<div id="rvBody"></div>', (root) => paint($('#rvBody', root)));
}

/** בחירת נושא לאירוע (צ׳יפים). */
const catPickHTML = (s, cur) => `<div class="chips" id="ecat">${[['', 'בלי'], ...ag.evCats(s).map((c) => [c, c])].map(([k, l]) => `<button type="button" class="chip ${cur === k ? 'on' : ''}" data-ec="${esc(k)}">${esc(l)}</button>`).join('')}</div>`;
const bindCatPick = (root, set) => root.querySelectorAll('[data-ec]').forEach((b) => (b.onclick = () => { set(b.dataset.ec); root.querySelectorAll('[data-ec]').forEach((x) => x.classList.toggle('on', x === b)); }));

const G_ERR = {
  no_access: (o) => `אין הרשאה לשנות את היומן של ${o}. צריך לשתף את היומן עם החשבון של השרת עם ההרשאה "ביצוע שינויים באירועים" (ביומן Google: הגדרות היומן ← שיתוף עם אנשים מסוימים).`,
  not_found: () => 'האירוע לא נמצא ביומן – אולי כבר שונה או נמחק. מרעננים…',
  no_calendar: (o) => `היומן של ${o} לא זמין לשרת.`,
  unknown_action: () => 'צריך קודם לעדכן את השרת.',
};
const gErr = (e, owner) => (G_ERR[e.message] ? G_ERR[e.message](owner || '') : 'לא נשמר ביומן: ' + e.message);

/** "עד תאריך": כשיש תאריך סיום אחרי ההתחלה – אירוע של כמה ימים, כל היום (שורת השעות נעלמת). */
function bindMultiDay(root, dSel, eSel, timesSel, sSel, enSel) {
  const d = $(dSel, root), e = $(eSel, root), times = $(timesSel, root);
  const sync = () => {
    if (e.value && d.value && e.value <= d.value) e.value = '';
    const multi = !!e.value;
    times.hidden = multi;
    if (multi) { $(sSel, root).value = ''; $(enSel, root).value = ''; }
  };
  e.onchange = sync;
  d.addEventListener('change', sync);
}

/** אירוע מיומן Google: אותו טופס כמו אירוע בלוז. השינוי נשמר ישירות ביומן. */
function openGEvent(g) {
  const s = getState();
  const d1 = g.start.slice(0, 10), d2 = g.end.slice(0, 10);
  let cat = g.cat || '';
  const names = s.settings.names;
  let who = g.who || g.owner || '';
  openSheet(`<div class="ev-head"><h3>עריכת אירוע</h3>${g.owner ? `<span class="src">ביומן של ${esc(g.owner)}</span>` : ''}</div>
    <input class="in ev-title" id="gt" value="${esc(g.title)}" aria-label="מה">
    <label class="f">של מי</label>
    <div class="ev-who" id="gwho">${[...names, ag.BOTH].map((n) => `<button type="button" data-w="${esc(n)}" class="${ag.ownerCls(n, names)} ${n === who ? 'on' : ''}"><i></i>${esc(n)}</button>`).join('')}</div>
    <label class="f">נושא</label>${catPickHTML(s, cat)}
    <label class="f">מתי</label>
    <div class="ev-when">
      <div class="ev-dates"><input class="in" id="gd" type="date" value="${d1}" aria-label="מתאריך"><span>עד</span><input class="in" id="gde" type="date" value="${d2 > d1 ? d2 : ''}" aria-label="עד תאריך (לכמה ימים)"></div>
      <div class="ev-times" id="gtimes" ${d2 > d1 ? 'hidden' : ''}><input class="in" id="gs" type="time" value="${g.allDay ? '' : g.start.slice(11)}" aria-label="משעה"><span>עד</span><input class="in" id="ge" type="time" value="${g.allDay ? '' : g.end.slice(11)}" aria-label="עד שעה"></div>
    </div>
    <p class="src ev-hint">בלי שעה = כל היום. תאריך ב"עד" = אירוע של כמה ימים (למשל מילואים).${g.rec ? ' <b>אירוע חוזר: השינוי יחול רק על המופע הזה.</b>' : ''}</p>
    <details class="ev-more" ${g.place || g.note ? 'open' : ''}><summary>עוד פרטים: מקום, הערה</summary>
      <label class="f">איפה</label><input class="in" id="gp" value="${esc(g.place || '')}">
      <label class="f">הערה</label><textarea class="in" id="gn" rows="2">${esc(g.note || '')}</textarea>
    </details>
    <div id="gres" class="src" style="margin-top:8px"></div>
    <div class="ev-actions"><button class="btn block" id="gsv">שמירה ביומן</button><button class="btn danger" id="gdl">מחיקה</button></div>
    <p class="src">נשמר ישירות ביומן Google${g.owner ? ' של ' + esc(g.owner) : ''} ומופיע בשני הטלפונים.</p>`, (root) => {
    bindCatPick(root, (v) => { cat = v; });
    root.querySelectorAll('[data-w]').forEach((b) => (b.onclick = () => { who = b.dataset.w; root.querySelectorAll('[data-w]').forEach((x) => x.classList.toggle('on', x === b)); }));
    bindMultiDay(root, '#gd', '#gde', '#gtimes', '#gs', '#ge');
    const res = (t) => { $('#gres', root).textContent = t; };
    const done = (msg) => { closeSheet(); toast(msg); ag.loadGoogle(api, agDate, '', true).then(() => render()); };
    $('#gsv', root).onclick = async () => {
      const multi = $('#gde', root).value > $('#gd', root).value;
      const data = { title: $('#gt', root).value.trim(), date: $('#gd', root).value, start: multi ? '' : $('#gs', root).value, end: multi ? '' : $('#ge', root).value,
        dateEnd: multi ? $('#gde', root).value : '', place: $('#gp', root).value.trim(), note: $('#gn', root).value, cat, who };
      if (!data.title) return toast('חסר מה');
      if (!data.date) return toast('חסר תאריך');
      if (data.start && data.end && data.end <= data.start) return toast('שעת הסיום לפני ההתחלה');
      res('שומר ביומן…');
      try { await api('gupdate', { owner: g.owner, id: g.id, ...data }); ag.noteMyGEdit(g.id); done('נשמר ביומן Google ✓'); }
      catch (e) { res('✗ ' + gErr(e, g.owner)); if (e.message === 'not_found') ag.loadGoogle(api, agDate, '', true).then(() => render()); }
    };
    $('#gdl', root).onclick = async () => {
      if (!confirm(g.rec ? 'למחוק את המופע הזה של האירוע החוזר מיומן Google?' : 'למחוק את האירוע מיומן Google?')) return;
      res('מוחק…');
      try { await api('gdelete', { owner: g.owner, id: g.id }); done('נמחק מיומן Google'); }
      catch (e) { res('✗ ' + gErr(e, g.owner)); }
    };
  });
}

/** הוספה מהירה ללוז: משפט אחד → אירוע או משימה. תגית לא נכונה / "טופס מלא" → הטופס הרגיל, ממולא. */
function openQuickAgenda(mode = 'event', onDay = '') {
  const s = getState();
  const names = s.settings.names;
  const day = onDay || (agDate < todayISO() ? todayISO() : agDate);
  let r = null;
  const parse = (v) => {
    r = ag.parseQuick(v, names, config.me, todayISO(), ag.evCats(s));
    if (mode === 'task' && r.kind === 'event' && !r.hit.time && !r.hit.date) r.kind = 'task';
    if (r.kind === 'event' && !r.hit.date) r.date = day;
    return r;
  };
  const full = () => {
    closeSheet();
    if (!r || !r.title) return mode === 'task' ? openTask(null) : openEvent(null);
    if (r.kind === 'task') return openTask(null, { title: r.title, due: r.date, owner: r.owner, ...(r.start ? { remind: { date: r.date || todayISO(), time: r.start } } : {}) });
    openEvent(null, null, r.date, { title: r.title, date: r.date, dateEnd: r.dateEnd, start: r.start, end: r.end, owner: r.owner, cat: r.cat });
  };
  openSheet(`<h3>${mode === 'task' ? 'משימה חדשה' : onDay ? `מה יש ב${ag.dayTitle(onDay)}?` : 'מה להוסיף ללוז?'}</h3>
    <input class="in qa-in" id="qa" autocomplete="off" enterkeyhint="done" placeholder="${mode === 'task' ? 'לשלם ארנונה עד ראשון' : 'מחר 18:00 רופאה נועם'}" aria-label="מה, מתי ומי – במשפט אחד">
    <div id="qaPrev">${ag.quickPreviewHTML({ title: '' }, names)}</div>
    <div class="row" style="gap:8px;margin-top:12px"><button class="btn block" id="qaSave">שמירה</button><button class="btn ghost" id="qaMore">טופס מלא ›</button></div>
    <p class="src">מזהה: היום / מחר / ימי השבוע / 25/12, שעה 18:00, שם, ו"עד" או "לקנות…" למשימה. לחיצה על תגית – לתיקון.</p>`, (root) => {
    const inp = $('#qa', root);
    const paint = () => { parse(inp.value); $('#qaPrev', root).innerHTML = ag.quickPreviewHTML(r, names); root.querySelectorAll('[data-fix]').forEach((b) => (b.onclick = full)); };
    inp.oninput = paint;
    inp.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); $('#qaSave', root).click(); } };
    $('#qaMore', root).onclick = full;
    $('#qaSave', root).onclick = () => {
      parse(inp.value);
      if (!r.title) { inp.focus(); return toast('כתבו מה – למשל "רופאה"'); }
      if (r.kind === 'task') {
        if (r.start) return full(); // שעה במשימה = תזכורת – מאשרים בטופס
        update((st) => { st.tasks.push(touch({ id: uid(), done: false, area: '', note: '', recurring: '', title: r.title, due: r.date, owner: r.owner })); });
        closeSheet(); toast('משימה נוספה ✓');
        if (tab === 'agenda') render();
        return;
      }
      const data = { title: r.title, owner: r.owner, date: r.date, dateEnd: r.dateEnd, start: r.start, end: r.end, cat: r.cat, place: '', note: '', repeat: '', until: '' };
      let saved;
      update((st) => { st.events ||= []; saved = touch(ag.newEvent(data)); st.events.push(saved); });
      closeSheet();
      agDate = r.date;
      if (tab === 'agenda') render();
      if (!connected()) return toast('נשמר בלוז ✓');
      toast('נשמר בלוז ✓ · מוסיף ליומן Google…');
      api('event', { event: saved, defaultOwner: '' })
        .then((x) => { update((st) => { const y = st.events.find((z) => z.id === saved.id); if (y) { y.gid = x.gid; touch(y); } }); toast(`נוסף גם ליומן Google${x.calendarOf ? ' של ' + x.calendarOf : ''} ✓`); })
        .catch((err) => toast(err.message === 'unknown_action' ? 'השרת עוד לא עודכן – נשמר רק בלוז' : 'ליומן Google לא נוסף: ' + err.message));
    };
    setTimeout(() => inp.focus(), 50);
  });
}

function openEvent(id, occ, day, pre = {}) {
  const s = getState();
  const names = s.settings.names;
  const base = day || (agDate < todayISO() ? todayISO() : agDate);
  const e = id ? s.events.find((x) => x.id === id) : { title: '', date: base, start: '', end: '', owner: config.me, place: '', note: '', repeat: '', until: '', ...pre };
  if (!e) return;
  const canG = connected();
  let owner = e.owner || config.me;
  let cat = e.cat || (!id && agCat) || '';
  const more = !!(e.repeat || e.place || e.note);
  openSheet(`<div class="ev-head"><h3>${id ? 'עריכת אירוע' : 'אירוע חדש'}</h3><span class="src">${ag.dayTitle(e.date)}</span></div>
    <input class="in ev-title" id="et" value="${esc(e.title)}" placeholder="מה? (הרצאה, משמרת, תור…)" aria-label="מה">
    <label class="f">של מי</label>
    <div class="ev-who" id="eo">${[...names, ag.BOTH].map((n) => `<button type="button" data-o="${esc(n)}" class="${ag.ownerCls(n, names)} ${n === owner ? 'on' : ''}"><i></i>${esc(n)}</button>`).join('')}</div>
    <label class="f">נושא</label>${catPickHTML(s, cat)}
    <label class="f">מתי</label>
    <div class="ev-when">
      <div class="ev-dates"><input class="in" id="ed" type="date" value="${e.date}" aria-label="מתאריך"><span>עד</span><input class="in" id="ede" type="date" value="${e.dateEnd || ''}" aria-label="עד תאריך (לכמה ימים)"></div>
      <div class="ev-times" id="etimes" ${e.dateEnd ? 'hidden' : ''}><input class="in" id="es" type="time" value="${e.start || ''}" aria-label="משעה"><span>עד</span><input class="in" id="ee" type="time" value="${e.end || ''}" aria-label="עד שעה"></div>
    </div>
    <p class="src ev-hint">בלי שעה = כל היום. תאריך ב"עד" = אירוע של כמה ימים (למשל מילואים, חופשה).</p>
    <details class="ev-more" ${more ? 'open' : ''}><summary>עוד פרטים: חוזר כל שבוע, מקום, הערה</summary>
      <label class="f">חוזר</label><select class="in" id="er"><option value="">פעם אחת</option><option value="weekly" ${e.repeat === 'weekly' ? 'selected' : ''}>כל שבוע</option></select>
      <div id="ub" ${e.repeat ? '' : 'hidden'}><label class="f">חוזר עד (לא חובה)</label><input class="in" id="eu" type="date" value="${e.until || ''}"></div>
      <label class="f">איפה</label><input class="in" id="ep" value="${esc(e.place || '')}">
      <label class="f">הערה</label><textarea class="in" id="en" rows="2">${esc(e.note || '')}</textarea>
    </details>
    ${!id && canG ? '<label class="ev-check"><input type="checkbox" id="eg" checked> להוסיף גם ליומן Google (ווידג׳ט והתראות בטלפון)</label>' : ''}
    ${e.gid ? '<p class="src">✓ נמצא גם ביומן Google. שינוי כאן לא משנה שם – לעדכן גם ביומן.</p>' : ''}
    <div class="ev-actions"><button class="btn block" id="esv">שמירה</button>${id ? '<button class="btn danger" id="edl">מחיקה</button>' : ''}</div>
    ${id && e.repeat && occ ? `<button class="btn ghost block" id="eskip" style="margin-top:8px">לבטל רק את ${fmtDate(occ)}</button>` : ''}
    ${id && e.by ? `<p class="src">עודכן לאחרונה ע"י ${esc(e.by)}</p>` : ''}`, (root) => {
    root.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => { owner = b.dataset.o; root.querySelectorAll('[data-o]').forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#ed', root).onchange = (ev) => { const h = root.querySelector('.ev-head .src'); if (h && ev.target.value) h.textContent = ag.dayTitle(ev.target.value); };
    bindCatPick(root, (v) => { cat = v; });
    $('#er', root).onchange = (ev) => { $('#ub', root).hidden = !ev.target.value; };
    bindMultiDay(root, '#ed', '#ede', '#etimes', '#es', '#ee');
    $('#esv', root).onclick = () => {
      const data = { title: $('#et', root).value.trim(), owner, date: $('#ed', root).value, start: $('#es', root).value, end: $('#ee', root).value,
        repeat: $('#er', root).value, until: $('#er', root).value ? $('#eu', root).value : '', place: $('#ep', root).value.trim(), note: $('#en', root).value, cat,
        dateEnd: $('#ede', root).value > $('#ed', root).value ? $('#ede', root).value : '' };
      if (data.dateEnd) { data.start = ''; data.end = ''; if (data.repeat) return toast('אירוע של כמה ימים לא יכול לחזור כל שבוע'); }
      if (!data.title) return toast('חסר מה');
      if (!data.date) return toast('חסר תאריך');
      if (!data.start) data.end = '';
      if (data.start && data.end && data.end <= data.start) return toast('שעת הסיום לפני ההתחלה');
      const toGoogle = !id && $('#eg', root)?.checked;
      let saved;
      update((st) => {
        st.events ||= [];
        if (id) { saved = st.events.find((x) => x.id === id); Object.assign(saved, data); touch(saved); }
        else { saved = touch(ag.newEvent(data)); st.events.push(saved); }
      });
      closeSheet(); toast('נשמר בלוז ✓');
      if (toGoogle) {
        api('event', { event: saved, defaultOwner: '' })
          .then((r) => { update((st) => { const x = st.events.find((y) => y.id === saved.id); if (x) { x.gid = r.gid; touch(x); } }); toast(`נוסף גם ליומן Google${r.calendarOf ? ' של ' + r.calendarOf : ''} ✓`); })
          .catch((err) => toast(err.message === 'unknown_action' ? 'השרת עוד לא עודכן – נשמר רק בלוז' : 'ליומן Google לא נוסף: ' + err.message));
      }
    };
    const dl = $('#edl', root);
    if (dl) dl.onclick = () => {
      if (e.repeat && !confirm('למחוק את האירוע החוזר מכל השבועות?')) return;
      update((st) => { const x = st.events.find((y) => y.id === id); x.deleted = true; touch(x); });
      closeSheet(); toast('נמחק');
    };
    const sk = $('#eskip', root);
    if (sk) sk.onclick = () => { update((st) => { const x = st.events.find((y) => y.id === id); x.skip = [...(x.skip || []), occ]; touch(x); }); closeSheet(); toast(`בוטל ל-${fmtDate(occ)}`); };
  });
}

function openTask(id, pre = {}) {
  const s = getState();
  const t = id ? s.tasks.find((x) => x.id === id) : { title: '', due: '', owner: config.me, area: '', note: '', ...pre };
  openSheet(`<h3>${id ? 'משימה' : 'משימה חדשה'}</h3>
    <label class="f">מה צריך לעשות</label><input class="in" id="tt" value="${esc(t.title)}">
    <div class="grid2"><div><label class="f">עד מתי</label><input class="in" id="td" type="date" value="${t.due || ''}"></div>
    <div><label class="f">מי</label><select class="in" id="to">${[...s.settings.names, 'שנינו'].map((n) => `<option ${n === t.owner ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
    <label class="f">הערה</label><textarea class="in" id="tn" rows="3">${esc(t.note || '')}</textarea>
    <label class="f"><input type="checkbox" id="tr" ${t.recurring ? 'checked' : ''}> חוזרת כל חודש</label>
    <div class="rm-box">
      <label class="f rm-on"><input type="checkbox" id="rOn" ${t.remind ? 'checked' : ''}> ⏰ תזכורת בטלפון</label>
      <div class="grid2 rm-when" ${t.remind ? '' : 'hidden'}><input class="in" id="rD" type="date" value="${(t.remind && t.remind.date) || t.due || todayISO()}"><input class="in" id="rT" type="time" value="${(t.remind && t.remind.time) || '09:00'}"></div>
      <p class="src rm-note" ${t.remind ? '' : 'hidden'}>ההתראה קופצת ביומן Google של מי שהמשימה שלו (של שנינו – אצל שניכם), בדיוק בשעה הזו. כשמסמנים "בוצע" – היא נמחקת.</p>
    </div>
    <div class="row" style="gap:8px;margin-top:14px"><button class="btn block" id="ts">שמירה</button>
    ${id ? '<button class="btn danger" id="tx">מחיקה</button>' : ''}</div>`, (root) => {
    const rOn = $('#rOn', root);
    rOn.onchange = () => root.querySelectorAll('.rm-when, .rm-note').forEach((el) => (el.hidden = !rOn.checked));
    $('#ts', root).onclick = () => {
      const data = { title: $('#tt', root).value.trim(), due: $('#td', root).value, owner: $('#to', root).value, note: $('#tn', root).value, recurring: $('#tr', root).checked ? 'monthly' : '' };
      if (!data.title) return toast('חסרה כותרת');
      const want = rOn.checked ? { date: $('#rD', root).value, time: $('#rT', root).value } : null;
      if (want && (!want.date || !want.time)) return toast('לתזכורת צריך תאריך ושעה');
      const tid = id || uid();
      update((st) => { if (id) { Object.assign(st.tasks.find((x) => x.id === id), data); touch(st.tasks.find((x) => x.id === id)); } else st.tasks.push(touch({ id: tid, done: false, area: '', ...data })); });
      closeSheet(); toast('נשמר');
      const old = t.remind && t.remind.ids && t.remind.ids.length ? t.remind : null;
      const sig = (r) => (r ? [r.date, r.time, r.owner, r.title].join('|') : '');
      if (sig(want && { ...want, owner: data.owner, title: data.title }) !== sig(old)) syncReminder(tid, want, old);
    };
    if (id) $('#tx', root).onclick = () => { dropReminder(id); update((st) => { const x = st.tasks.find((y) => y.id === id); x.deleted = true; touch(x); }); closeSheet(); };
  });
}

/** קובע / מעדכן / מבטל תזכורת ביומן Google למשימה. ה-ids נשמרים במשימה כדי שאפשר יהיה למחוק אחר כך. */
async function syncReminder(tid, want, old) {
  if (!connected()) { if (want) toast('תזכורת ביומן צריכה שהקופה תהיה מחוברת לשרת'); return; }
  const setR = (r) => update((st) => { const x = st.tasks.find((y) => y.id === tid); if (!x) return; if (r) x.remind = r; else delete x.remind; touch(x); });
  try {
    if (!want) { if (old) await api('unremind', { ids: old.ids }); setR(null); return; }
    const t = getState().tasks.find((x) => x.id === tid);
    const r = await api('remind', { task: { id: tid, title: t.title, note: t.note || '' }, date: want.date, time: want.time, owner: t.owner, old: old ? old.ids : [] });
    setR({ ...want, owner: t.owner, title: t.title, ids: r.ids });
    toast(r.missing && r.missing.length ? `⏰ נקבע · ליומן של ${r.missing.join(', ')} עוד אין גישה` : `⏰ תזכורת ב-${fmtDate(want.date).slice(0, 5)} ${want.time} ✓`);
  } catch (e) {
    toast(e.message === 'no_calendar' ? 'אין גישה ליומן של מי שהמשימה שלו – התזכורת לא נקבעה' : e.message === 'unknown_action' ? 'צריך לעדכן את השרת' : 'התזכורת לא נקבעה: ' + e.message);
  }
}
/** משימה בוצעה או נמחקה – מורידים את התזכורת מהיומן (בשקט). */
function dropReminder(tid) {
  const t = getState().tasks.find((x) => x.id === tid);
  if (!t || !t.remind) return;
  const ids = t.remind.ids || [];
  update((st) => { const x = st.tasks.find((y) => y.id === tid); if (x) { delete x.remind; touch(x); } }, { silent: true });
  if (ids.length && connected()) api('unremind', { ids }).catch(() => {});
}

/* ---------------- FUTURE ---------------- */
function future(s) {
  if (futMode === 'goals') return goalsView(s);
  const sc = sandbox || s.scenario;
  const base = calc.forecast(s);
  const f = sandbox ? calc.forecast(s, sandbox) : base;
  const monthsOpts = (sel) => { const out = []; for (let m = thisMonth(); m <= calc.horizonEnd(s); m = addMonths(m, 1)) out.push(`<option value="${m}" ${m === sel ? 'selected' : ''}>${monthName(m)}</option>`); return out.join(''); };
  const slider = (key, label, max, step) => `<label class="f">${label}: <b class="money" id="v_${key}">${nis(sc[key])}</b></label><input type="range" data-s="${key}" min="0" max="${max}" step="${step}" value="${Math.round(sc[key] / 100)}">`;
  const cover = calc.coverMonths(s);

  view.innerHTML = `${futSeg()}
    <div class="section-title">החיסכון לחירום בחודשים הקרובים ${sandbox ? '<span class="tag warn">מה-אם (לא נשמר)</span>' : ''}</div>
    <section class="card">
      <div class="fc-say">
        <div class="fc-line"><span class="fc-ic ${f.floorBreak ? 'bad' : 'ok'}">${f.floorBreak ? '!' : '✓'}</span><span>${f.floorBreak
          ? `ב${monthName(f.floorBreak.ym)} החיסכון יורד <b>מתחת לקו האדום</b> (${money(s.settings.floor)}).`
          : `החיסכון נשאר <b>מעל הקו האדום</b> (${money(s.settings.floor)}) בכל החודשים.`}</span></div>
        <div class="fc-line"><span class="fc-ic">↓</span><span>החודש שבו יישאר הכי מעט: <b>${monthName(f.low.ym)}</b> – ${money(f.low.cushion)} בחיסכון.</span></div>
      </div>
      ${cushionChart(f.months, s.settings.floor, { compare: sandbox ? base.months : null })}
      <div class="legend"><span><i class="lg-bar" style="background:var(--ok)"></i>כמה יהיה בסוף החודש</span><span><i class="lg-bar" style="background:var(--bad)"></i>מתחת לקו האדום</span>${sandbox ? '<span><i class="lg-bar lg-ghost"></i>התוכנית בלי השינוי</span>' : ''}</div>
      <div class="src" style="margin-top:8px">הקו האדום = הסכום שלא רוצים שהחיסכון לחירום ירד ממנו. החישוב כולל את כל מה שצפוי להיכנס ולצאת (משכורות, קבועות, שוטף, רכב, לידה). היום יש בחיסכון מספיק ל-${cover.toFixed(1)} חודשים של הוצאות הכרחיות.</div>
      <button class="link" id="fcTable" style="margin-top:6px">פירוט חודש-חודש ›</button>
    </section>

    <div class="section-title">מה יקרה אם…</div>
    <section class="card">
      <label class="f">${esc(calc.partner(s))}${s.settings.dueDate ? ' עד הלידה' : ''}</label>
      <div class="seg" id="noam">${[['none', 'בלי הכנסה'], ['job', 'משרה'], ['unemployment', 'אבטלה'], ['business', 'עסק']].map(([k, l]) => `<button data-n="${k}" class="${sc.noamMode === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${sc.noamMode === 'job' || sc.noamMode === 'business' ? `${slider('noamAmount', 'כמה תרוויח בחודש (נטו)', 9000, 100)}<label class="f">מתחילה ב</label><select class="in" data-sel="noamStart">${monthsOpts(sc.noamStart)}</select>` : ''}
      ${slider('reserves', 'מילואים בממוצע לחודש', 12000, 250)}
      ${slider('excellence', 'הפקדה לתיק ההשקעות', 2000, 100)}
      ${slider('carExtra', 'רכב – תוספת על הרכב הישן', 30000, 1000)}
      <label class="f">קונים רכב ב</label><select class="in" data-sel="carMonth">${monthsOpts(sc.carMonth)}</select>
      ${slider('peresMonthly', 'שכר לימוד לחודש', 2000, 50)}
      <label class="f">הוצאות שוטפות (סופר, דלק, בילויים…)</label>
      <div class="seg" id="vm"><button data-v="budget" class="${sc.variableMode === 'budget' ? 'on' : ''}">לפי תקציב (${money(calc.forecast(s, { variableMode: 'budget' }).variable)})</button><button data-v="actual" class="${sc.variableMode === 'actual' ? 'on' : ''}">כמו בפועל (${money(sc.variableActual)})</button></div>
      ${sandbox ? `<div class="row" style="gap:8px;margin-top:14px"><button class="btn block" id="keep">לשמור כתוכנית</button><button class="btn ghost" id="undo">ביטול</button></div>` : ''}
    </section>

    <div class="section-title">אפשר להרשות?</div>
    <section class="card">
      <div class="grid2"><div><label class="f">סכום (₪)</label><input class="in" id="ca" inputmode="decimal" placeholder="1,800"></div>
      <div><label class="f">תשלומים</label><input class="in" id="cp" inputmode="numeric" value="1"></div></div>
      <label class="f">קטגוריה</label><select class="in" id="cc">${s.categories.filter((c) => ['variable', 'annual'].includes(c.group) && !c.deleted).map((c) => `<option value="${c.id}">${c.icon} ${esc(c.name)}</option>`).join('')}</select>
      <button class="btn block" id="cgo" style="margin-top:12px">בדיקה</button>
      <div id="cres" style="margin-top:12px"></div>
    </section>

    <div class="section-title">כל מה שיש לנו <button class="link" id="accEdit">עדכון</button></div>
    <section class="card">${Object.entries(s.accounts).map(([k, a]) => `<div class="item" style="cursor:default"><div class="main"><div class="t">${esc(accName(a))}</div><div class="s">נכון ל-${fmtDate(a.asOf)}${a.note ? ' · ' + esc(a.note) : ''}</div>${k === 'mortgage' ? propertyLine(s) : ''}${k === 'cushion' ? fundsLine(a) : ''}</div><span class="amt">${money(a.balance)}</span></div>`).join('')}
      <div class="row" style="margin-top:8px"><b>סה"כ, אחרי המשכנתא (הערכה)</b><b class="gold-t">${money(sum(Object.values(s.accounts), (a) => a.balance))}</b></div></section>`;

  const setSand = (k, v) => { sandbox = { ...(sandbox || s.scenario), [k]: v }; render(); };
  view.querySelectorAll('[data-s]').forEach((r) => {
    r.oninput = () => { $('#v_' + r.dataset.s).textContent = nis(toAg(r.value)); };
    r.onchange = () => setSand(r.dataset.s, toAg(r.value));
  });
  view.querySelectorAll('[data-sel]').forEach((r) => (r.onchange = () => setSand(r.dataset.sel, r.value)));
  view.querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => setSand('noamMode', b.dataset.n)));
  view.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => setSand('variableMode', b.dataset.v)));
  bindFutSeg();
  const keep = $('#keep'); if (keep) keep.onclick = () => { const sb = sandbox; sandbox = null; update((st) => { Object.assign(st.scenario, sb); touch(st.scenario); }); toast('התוכנית עודכנה'); };
  const undo = $('#undo'); if (undo) undo.onclick = () => { sandbox = null; render(); };
  $('#fcTable').onclick = () => openForecastTable(f);
  $('#accEdit').onclick = openBalances;
  $('#cgo').onclick = () => {
    const a = toAg(String($('#ca').value).replace(/,/g, ''));
    if (!a) return;
    const r = calc.canAfford(getState(), { amount: a, payments: Math.max(1, Number($('#cp').value) || 1), cat: $('#cc').value });
    $('#cres').innerHTML = `<div class="alert ${r.verdict}"><span class="ai">${r.verdict === 'ok' ? '✓' : r.verdict === 'warn' ? '!' : '✗'}</span><span><b>${esc(r.text)}</b><br>
      ${r.envelope ? `ב${esc(r.envelope.cat.name)} נשאר ${money(r.envelope.left)} החודש. ` : ''}החיסכון לחירום בנקודה הכי נמוכה: ${money(r.lowBefore.cushion)} ← ${money(r.lowAfter.cushion)}.</span></div>`;
  };
}

function openForecastTable(f) {
  openSheet(`<h3>פירוט חודש-חודש</h3>
    <table class="t"><tr><th>חודש</th><th>נכנס</th><th>יוצא</th><th>בחיסכון</th></tr>
    ${f.months.map((m) => `<tr data-fm="${m.ym}" style="cursor:pointer"><td>${monthName(m.ym, true)}</td><td>${money(m.income)}</td><td>${money(m.expense)}</td><td class="${m.cushion < getState().settings.floor ? 'warn-t' : ''}"><b>${money(m.cushion)}</b></td></tr>`).join('')}
    </table><div id="fmd" style="margin-top:12px"></div><p class="src">ההנחות: המשכורת הקבועה לפי החודש החלש, מילואים לא בבסיס, הכנסת בן/בת הזוג לפי הבחירה. משכורת נכנסת בחודש שאחרי העבודה. דמי לידה בתשלום אחד חודשיים אחרי הלידה (הערכה).</p>`, (root) => {
    root.querySelectorAll('[data-fm]').forEach((tr) => (tr.onclick = () => {
      const m = f.months.find((x) => x.ym === tr.dataset.fm);
      $('#fmd', root).innerHTML = `<div class="card"><h2>${monthName(m.ym)}</h2>${m.inc.map(([l, v]) => `<div class="row small"><span>${esc(l)}</span><span class="ok-t">${money(v)}</span></div>`).join('')}<hr class="sep">${m.exp.map(([l, v]) => `<div class="row small"><span>${esc(l)}</span><span>${money(-v)}</span></div>`).join('')}</div>`;
    }));
  });
}

/* ---------------- GOALS ---------------- */
const futSeg = () => `<div class="seg fut-seg"><button data-f="goals" class="${futMode === 'goals' ? 'on' : ''}">מטרות</button><button data-f="plan" class="${futMode === 'plan' ? 'on' : ''}">תחזית ומה-אם</button></div>`;
const bindFutSeg = () => view.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { futMode = b.dataset.f; render(); window.scrollTo({ top: 0, behavior: 'instant' }); }));
const goalSub = (g) => {
  const st = goals.steps(g);
  if (goals.isLife(g)) return st.length ? `${st.filter((x) => x.done).length} מתוך ${st.length} צעדים` : 'עוד אין צעדים';
  return g.target ? `${money(g.saved)} מתוך ${money(g.target)}` : 'חסר סכום יעד';
};

/** שורת "הדרך" של מטרה: האם התחזית מאפשרת אותה במועד, בלי לרדת מתחת לקו האדום. */
function roadLine(r) {
  if (!r) return '';
  const m = (ym) => monthName(ym, true);
  const t = {
    ok: () => `<span class="ok-t">✓ מגיעים בזמן</span> – ${nis(r.perMonth)} בחודש מההכנסה`,
    later: () => `<span class="warn-t">⏳ ב${m(r.due)} עוד חסר; מגיעים ב${m(r.ym)}</span>`,
    short: () => `<span class="bad-t">✗ עד ${m(r.ym)} ההכנסה מספיקה ל-${nis(r.room)}</span> – חסרים ${nis(r.gap)}. אפשר להקטין, לדחות או להוסיף הכנסה`,
    undefined: () => '❔ עוד אין סכום – <b>לדייק בשאלות ›</b>',
    paused: () => '⏸ מוקפא – בלי הפקדות עד שהמטרות שלפניו מכוסות',
  }[r.status]();
  return `<div class="small goal-road">${t}</div>`;
}

/** שורת הנכס מתחת למשכנתא: כמה נשאר מהשכירות, כמה מהתשלום הוא ריבית, ומתי הריבית מתעדכנת. */
function propertyLine(s) {
  const p = calc.propertyInfo(s);
  if (!p) return '';
  return `<div class="s">שכירות פחות משכנתא: ${money(p.flow)} בחודש</div>
    <div class="s">ריבית ≈${money(p.interest)} מתוך ${money(p.pay)}${p.reset ? ' · מתעדכנת ' + fmtDate(p.reset) : ''}</div>`;
}

/** השם הישן שנשמר בנתונים ("כרית") מוצג כ"חיסכון לחירום". */
const accName = (a) => String(a.name || '').replace(/^כרית/, 'חיסכון לחירום');

/** הקרנות שמרכיבות את החיסכון לחירום – מוצגות רק כשהסכום שלהן תואם ליתרה. */
function fundsLine(a) {
  const f = a.funds || [];
  if (!f.length || Math.abs(sum(f, (x) => x.balance) - a.balance) > 100) return '';
  return `<div class="s">${f.map((x) => `${esc(x.name)} ${nis(x.balance)}`).join(' · ')}</div>`;
}

function goalsView(s) {
  const list = goals.live(s);
  const road = calc.goalRoad(s);
  const byId = Object.fromEntries(road.list.map((r) => [r.g.id, r]));
  view.innerHTML = `${futSeg()}
    <div class="road-h">המטרות נחסכות מההכנסה החודשית, לפי סדר העדיפות. החיסכון לחירום נשאר בצד ולא מממן מטרות.</div>
    ${list.map((g, i) => {
      const p = Math.round(goals.progress(g) * 100);
      const nx = goals.nextOf(g);
      return `<section class="card goal" data-goal="${g.id}" role="button">
        <div class="ring" style="--p:${p}"><div>${g.icon || '🎯'}</div></div>
        <div class="goal-main"><div class="goal-t">${esc(g.name)}</div>
          <div class="muted small">${goalSub(g)}${g.due ? ' · עד ' + monthName(g.due) : ''}</div>
          ${goals.isLife(g) ? '' : roadLine(byId[g.id])}
          ${nx ? `<div class="goal-next">הבא: ${esc(nx.text)}${nx.date ? ' · ' + fmtDate(nx.date) : ''}</div>` : ''}
          <div class="goal-tags"><span class="tag">${goals.isLife(g) ? 'חיים' : 'כסף'}</span><span class="tag">${esc(g.owner || ag.BOTH)}</span><b>${p}%</b></div></div>
        <div class="goal-move"><button data-up="${g.id}" ${i === 0 ? 'disabled' : ''} aria-label="להעלות בעדיפות">▲</button><button data-down="${g.id}" ${i === list.length - 1 ? 'disabled' : ''} aria-label="להוריד בעדיפות">▼</button></div>
      </section>`;
    }).join('') || '<div class="empty">עוד אין מטרות.</div>'}
    ${goals.openMoney(s).length ? '<button class="btn block" id="gDep" style="margin-top:6px">₪ הפקדה למטרות – לפי סדר החשיבות</button>' : ''}
    <button class="btn ghost block" id="gAdd" style="margin-top:6px">+ מטרה חדשה</button>`;
  bindFutSeg();
  view.querySelectorAll('[data-goal]').forEach((b) => (b.onclick = () => (byId[b.dataset.goal]?.status === 'undefined' ? openGoalWizard(b.dataset.goal) : openGoal(b.dataset.goal))));
  view.querySelectorAll('[data-up],[data-down]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); moveGoal(b.dataset.up || b.dataset.down, b.dataset.up ? -1 : 1); }));
  $('#gAdd').onclick = () => openGoalEdit(null);
  if ($('#gDep')) $('#gDep').onclick = () => openGoalDeposit();
}

/** הפקדה למטרות: סכום אחד מתחלק אוטומטית לפי סדר החשיבות – קודם הצורך החודשי של כל מטרה, והעודף לראשונה. */
function openGoalDeposit() {
  const s = getState();
  const ym = thisMonth();
  const open = goals.openMoney(s);
  const need = sum(open, (g) => Math.max(0, goals.monthlyNeed(g, ym) - goals.inMonth(g, ym)));
  openSheet(`<h3>הפקדה למטרות</h3>
    <p class="muted small" style="margin-top:0">כמה העברתם החודש לחיסכון בשביל המטרות? הסכום יתחלק לפי סדר החשיבות: קודם מה שכל מטרה צריכה החודש כדי להגיע בזמן, והעודף – לראשונה ברשימה.</p>
    <label class="f">סכום (₪)</label><input class="in" id="depAmt" inputmode="numeric" placeholder="${need ? Math.round(need / 100) : ''}">
    ${need ? `<div class="src">כדי לעמוד בכל המועדים צריך החודש ${nis(need)}.</div>` : ''}
    <div id="depPrev" style="margin-top:12px"></div>
    <button class="btn block" id="depOk" disabled>הפקדה</button>
    <p class="src">ההפקדה רק נרשמת כאן – את הכסף עצמו מעבירים בבנק. אפשר לתקן סכום של מטרה במסך המטרה ("כבר בצד").</p>`, (root) => {
    let plan = null;
    const draw = () => {
      const amt = toAg($('#depAmt', root).value);
      plan = amt > 0 ? goals.allocate(getState(), amt, ym) : null;
      $('#depPrev', root).innerHTML = plan ? `<section class="card plan" style="margin:0 0 10px">
          ${plan.parts.map((x) => `<div class="pl-row"><span>${x.goal.icon || '🎯'} ${esc(x.goal.name)}<small>${nis((x.goal.saved || 0) + x.amount)} מתוך ${nis(x.goal.target)} אחרי ההפקדה</small></span><b>${nis(x.amount)}</b></div>`).join('')}
          ${plan.rest > 0 ? `<div class="src">${nis(plan.rest)} נשארים – כל המטרות הגיעו ליעד.</div>` : ''}
        </section>` : '';
      $('#depOk', root).disabled = !(plan && plan.parts.length);
    };
    $('#depAmt', root).oninput = draw;
    $('#depOk', root).onclick = () => {
      if (!plan) return;
      update((st) => {
        for (const x of plan.parts) {
          const g = st.goals.find((y) => y.id === x.goal.id);
          if (!g) continue;
          g.saved = (g.saved || 0) + x.amount;
          g.deposits = g.deposits || [];
          g.deposits.push({ id: uid(), ym, amount: x.amount, by: config.me, at: now() });
          touch(g);
        }
      });
      showDeposit(plan.parts);
    };
  });
}

/** רגע ההצלחה אחרי הפקדה: הטבעת מתמלאת, וחגיגה קטנה רק כשעוברים רבע, חצי, שלושה רבעים או מסיימים. */
function showDeposit(parts) {
  const list = parts.map((x) => {
    const g = getState().goals.find((y) => y.id === x.goal.id) || x.goal;
    const to = g.saved || 0, from = to - x.amount, q = (v) => Math.floor((v / g.target) * 4 + 1e-9);
    return { g, amount: x.amount, to, from, hit: q(to) > q(from) ? Math.min(4, q(to)) : 0 };
  });
  const m = [...list].sort((a, b) => b.hit - a.hit)[0], g = m.g;
  const C = 2 * Math.PI * 42, off = (v) => C * (1 - clamp(v / g.target, 0, 1));
  const left = nis(Math.max(0, g.target - m.to));
  const msg = m.hit === 4 ? 'הגעתם. כל הסכום בצד.' : m.hit ? `${['', 'עברתם רבע מהדרך.', 'חצי דרך מאחוריכם.', 'נשאר רק הרבע האחרון.'][m.hit]} נשארו ${left}.` : `נשארו ${left}.`;
  openSheet(`<h3>נכנסו ${nis(sum(list, (x) => x.amount))} למטרות</h3>
    <div class="dp ${m.hit ? 'hit' : ''}">
      <div class="dp-r"><svg viewBox="0 0 112 112" aria-hidden="true"><circle class="dp-bg" cx="56" cy="56" r="42"/><circle class="dp-h" cx="56" cy="56" r="42"/>
        <circle class="dp-a ${m.hit === 4 ? 'full' : ''}" id="dpA" cx="56" cy="56" r="42" stroke-dasharray="${C}" stroke-dashoffset="${off(calm() ? m.to : m.from)}" transform="rotate(-90 56 56)"/></svg><span>${g.icon || '🎯'}</span></div>
      <div class="dp-n">${esc(g.name)}</div>
      <div class="dp-v"><b id="dpV">${nis(calm() ? m.to : m.from)}</b> <small>מתוך ${nis(g.target)}</small></div>
      <div class="dp-m">${msg}</div>
    </div>
    ${list.length > 1 ? `<section class="card plan" style="margin:8px 0 0">${list.filter((x) => x !== m).map((x) => `<div class="pl-row"><span>${x.g.icon || '🎯'} ${esc(x.g.name)}<small>${nis(x.to)} מתוך ${nis(x.g.target)}</small></span><b>${nis(x.amount)}</b></div>`).join('')}</section>` : ''}
    <button class="btn block" id="dpX" style="margin-top:14px">סגירה</button>`, (root) => {
    $('#dpX', root).onclick = closeSheet;
    if (calm()) return;
    const el = $('#dpV', root), t0 = performance.now() + 250;
    setTimeout(() => { $('#dpA', root)?.setAttribute('stroke-dashoffset', off(m.to)); }, 250);
    const tick = (t) => {
      if (!el.isConnected) return;
      const p = clamp((t - t0) / 900, 0, 1);
      el.textContent = nis(p === 1 ? m.to : Math.round((m.from + (m.to - m.from) * (1 - (1 - p) ** 3)) / 100) * 100);
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
function moveGoal(id, dir) {
  update((st) => {
    const list = goals.live(st);
    const i = list.findIndex((g) => g.id === id); const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    list.forEach((g, k) => { if (g.priority !== k + 1) { g.priority = k + 1; touch(g); } });
  });
}

/** כרטיס מטרה: התקדמות + רשימת הצעדים (סימון והוספה נשמרים מיד). */
function openGoal(id) {
  const g = getState().goals.find((x) => x.id === id);
  if (!g) return;
  const list = goals.steps(g);
  const p = Math.round(goals.progress(g) * 100);
  openSheet(`<div class="goal-head"><div class="ring" style="--p:${p}"><div>${g.icon || '🎯'}</div></div><div><h3 style="margin:0">${esc(g.name)}</h3>
      <div class="muted small">${goals.isLife(g) ? 'מטרת חיים' : 'מטרת כסף'} · ${esc(g.owner || ag.BOTH)}${g.due ? ' · עד ' + monthName(g.due) : ''} · ${p}%</div></div></div>
    ${!goals.isLife(g) ? `<div class="muted" style="margin:10px 0 4px">${g.target ? `${money(g.saved)} מתוך ${money(g.target)} · חסר ${money(Math.max(0, g.target - g.saved))}` : 'עוד אין סכום יעד'}</div>
      ${((r) => (r && r.status !== 'undefined' ? roadLine(r) : ''))(calc.goalRoad(getState()).list.find((r) => r.g.id === id))}
      ${g.plan?.items?.length ? `<section class="card plan gw-sum">${g.plan.items.filter((x) => !x.have && x.amount).map((x) => `<div class="pl-row"><span>${esc(x.name)}</span><b>${money(x.amount * 100)}</b></div>`).join('')}</section>` : ''}
      <button class="btn ${g.target ? 'ghost' : ''} block" id="gWiz" style="margin:8px 0">🧭 ${g.plan ? 'לעדכן את הפירוט' : 'לדייק בשאלות'}</button>` : ''}
    ${g.note ? `<p class="src">${esc(g.note)}</p>` : ''}
    <div class="section-title">צעדים</div>
    <section class="card steps">${list.map((x) => `<div class="step-row ${x.done ? 'done' : ''}">
        <button class="chk" data-tick="${x.id}" aria-label="${x.done ? 'ביטול סימון' : 'סימון כבוצע'}">${x.done ? '✓' : ''}</button>
        <span class="st-t">${esc(x.text)}${x.date ? `<small>${fmtDate(x.date)} · בלוז</small>` : ''}</span>
        <button class="st-x" data-del="${x.id}" aria-label="מחיקת הצעד">✕</button></div>`).join('') || '<div class="muted small" style="padding:8px 0">עוד אין צעדים. מה הדבר הראשון שצריך לעשות?</div>'}
      <div class="step-add"><input class="in" id="stT" placeholder="צעד חדש"><input class="in" id="stD" type="date" aria-label="תאריך (לא חובה)"><button class="btn" id="stA">הוספה</button></div>
    </section>
    <p class="src">תאריך לצעד הוא לא חובה. צעד עם תאריך מופיע בלוז, וסימון שם מסמן גם כאן.</p>
    <button class="btn ghost block" id="gEd" style="margin-top:10px">עריכת המטרה</button>`, (root) => {
    const change = (fn) => { update((st) => { const x = st.goals.find((y) => y.id === id); x.steps = x.steps || []; fn(x); touch(x); }); openGoal(id); };
    root.querySelectorAll('[data-tick]').forEach((b) => (b.onclick = () => change((x) => { const k = x.steps.find((y) => y.id === b.dataset.tick); if (k) k.done = !k.done; })));
    root.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => change((x) => { x.steps = x.steps.filter((y) => y.id !== b.dataset.del); })));
    $('#stA', root).onclick = () => {
      const text = $('#stT', root).value.trim(); if (!text) return toast('מה הצעד?');
      const date = $('#stD', root).value;
      change((x) => x.steps.push({ id: uid(), text, done: false, ...(date ? { date } : {}) }));
    };
    $('#stT', root).onkeydown = (e) => { if (e.key === 'Enter') $('#stA', root).click(); };
    $('#gEd', root).onclick = () => openGoalEdit(id);
    if ($('#gWiz', root)) $('#gWiz', root).onclick = () => openGoalWizard(id);
  });
}

/** דיוק מטרה בשאלות מנחות: התשובות → פירוט → סכום יעד. נשמר רק בלחיצה על "שמירה". */
function openGoalWizard(id) {
  const g = getState().goals.find((x) => x.id === id);
  if (!g) return;
  const type = goals.wizardType(g);
  const W = goals.WIZ[type];
  const prev = g.plan && g.plan.type === type ? g.plan : null;
  const ans = W.fields ? Object.fromEntries(W.fields.map((f) => [f.k, prev?.answers?.[f.k] ?? f.def])) : null;
  let items = W.list ? (prev?.items || W.list.map(([name, amount]) => ({ name, amount, have: false }))).map((x) => ({ ...x })) : null;
  const n = (v) => Math.max(0, Number(String(v).replace(/[^\d.]/g, '')) || 0);
  const compute = () => (W.fields ? W.items(ans).map(([name, amount]) => ({ name, amount, have: false })) : items);
  const total = () => Math.max(0, Math.round(sum(compute().filter((x) => !x.have), (x) => x.amount)));
  const drawList = (root) => {
    $('#gwList', root).innerHTML = items.map((x, i) => `<div class="gw-it ${x.have ? 'have' : ''}">
      <input class="in gw-n" data-n="${i}" value="${esc(x.name)}" aria-label="פריט">
      <input class="in gw-a" data-a="${i}" inputmode="numeric" value="${x.amount}" aria-label="סכום">
      <button class="gw-h" data-h="${i}" aria-pressed="${x.have}">${x.have ? 'יש ✓' : 'יש?'}</button></div>`).join('') + '<button class="link small" id="gwAdd">+ פריט</button>';
    root.querySelectorAll('[data-n]').forEach((el) => (el.oninput = () => { items[el.dataset.n].name = el.value; }));
    root.querySelectorAll('[data-a]').forEach((el) => (el.oninput = () => { items[el.dataset.a].amount = n(el.value); paint(root); }));
    root.querySelectorAll('[data-h]').forEach((b) => (b.onclick = () => { items[b.dataset.h].have = !items[b.dataset.h].have; drawList(root); paint(root); }));
    $('#gwAdd', root).onclick = () => { items.push({ name: '', amount: 0, have: false }); drawList(root); paint(root); };
  };
  const paint = (root) => {
    const lines = compute().filter((x) => !x.have && x.amount);
    $('#gwTot', root).innerHTML = (W.fields ? lines.map((x) => `<div class="pl-row"><span>${esc(x.name)}</span><b>${money(x.amount * 100)}</b></div>`).join('') : '')
      + `<div class="pl-row pl-free"><span>היעד</span><b>${money(total() * 100)}</b></div>`;
  };
  openSheet(`<h3>${g.icon || '🎯'} ${esc(g.name)}</h3>
    <p class="src" style="margin-top:-4px">${esc(W.intro)}</p>
    ${W.fields ? W.fields.map((f) => `<label class="f">${esc(f.q)}</label>
      <div class="gw-q"><input class="in" data-k="${f.k}" inputmode="numeric" value="${ans[f.k]}"><span>${f.unit || '₪'}</span></div>
      ${f.hint ? `<div class="gw-hint">${esc(f.hint)}</div>` : ''}`).join('') : '<div id="gwList"></div>'}
    <label class="f">עד מתי?</label><input class="in" id="gwDue" type="month" value="${g.due || ''}">
    ${W.dueHint ? `<div class="gw-hint">${esc(W.dueHint)}</div>` : ''}
    <section class="card plan" id="gwTot" style="margin:14px 0 10px"></section>
    <button class="btn block" id="gwSave">שמירה</button>
    <p class="src">הסכומים הם הערכה שלכם – אפשר לחזור ולעדכן בכל רגע. אחרי השמירה מסך המטרות בודק אם התחזית מאפשרת את המטרה בזמן.</p>`, (root) => {
    root.querySelectorAll('[data-k]').forEach((el) => (el.oninput = () => { ans[el.dataset.k] = n(el.value); paint(root); }));
    if (items) drawList(root);
    paint(root);
    $('#gwSave', root).onclick = () => {
      const due = $('#gwDue', root).value;
      update((st) => {
        const x = st.goals.find((y) => y.id === id);
        x.target = total() * 100;
        if (due) x.due = due;
        x.kind = 'money';
        x.plan = { type, answers: ans, items: compute().map((it) => ({ name: it.name.trim(), amount: Math.round(it.amount), have: !!it.have })).filter((it) => it.name), at: now(), by: config.me };
        touch(x);
      });
      toast('היעד עודכן');
      openGoal(id);
    };
  });
}

const GOAL_ICONS = ['🎯', '🚗', '🍼', '✈️', '🏡', '💼', '🎓', '📚', '💪', '❤️', '💄', '🧘'];

function openGoalEdit(id) {
  const s = getState();
  const g = id ? s.goals.find((x) => x.id === id) : { name: '', icon: '🎯', kind: 'life', owner: ag.BOTH, due: '', note: '', target: 0, saved: 0 };
  let kind = g.kind || 'money', owner = g.owner || ag.BOTH, icon = g.icon || '🎯';
  const owners = [...s.settings.names, ag.BOTH];
  const amt = (sel, root) => toAg(String($(sel, root).value).replace(/[,₪\s]/g, ''));
  openSheet(`<h3>${id ? 'עריכת מטרה' : 'מטרה חדשה'}</h3>
    <label class="f">שם</label><input class="in" id="gN" value="${esc(g.name)}" placeholder="למשל: לסיים את התואר">
    <label class="f">סמל</label><div class="chips" id="gI">${[...new Set([icon, ...GOAL_ICONS])].map((c) => `<button type="button" class="chip" data-i="${c}" ${c === icon ? 'aria-pressed="true"' : ''}>${c}</button>`).join('')}</div>
    <label class="f">סוג</label><div class="seg" id="gK"><button type="button" data-k="money" class="${kind === 'money' ? 'on' : ''}">כסף</button><button type="button" data-k="life" class="${kind === 'life' ? 'on' : ''}">חיים</button></div>
    <label class="f">של מי</label><div class="seg" id="gO">${owners.map((o) => `<button type="button" data-o="${esc(o)}" class="${o === owner ? 'on' : ''}">${esc(o)}</button>`).join('')}</div>
    <div id="gMoney" ${kind === 'money' ? '' : 'hidden'}><div class="grid2"><div><label class="f">יעד (₪)</label><input class="in" id="gt" inputmode="numeric" value="${Math.round((g.target || 0) / 100)}"></div>
      <div><label class="f">כבר בצד (₪)</label><input class="in" id="gs" inputmode="numeric" value="${Math.round((g.saved || 0) / 100)}"></div></div></div>
    <label class="f">עד חודש</label><input class="in" id="gd" type="month" value="${g.due || ''}">
    <label class="f">הערה</label><textarea class="in" id="gn" rows="3">${esc(g.note || '')}</textarea>
    <div class="row" style="gap:8px;margin-top:14px"><button class="btn block" id="gsv">שמירה</button>${id ? '<button class="btn danger" id="gdel">מחיקה</button>' : ''}</div>`, (root) => {
    const pick = (sel, attr, set) => {
      const bs = root.querySelectorAll(`${sel} [data-${attr}]`);
      bs.forEach((b) => (b.onclick = () => { set(b.dataset[attr]); bs.forEach((x) => x.classList.toggle('on', x === b)); }));
    };
    root.querySelector(`#gI [aria-pressed]`)?.classList.add('on');
    pick('#gI', 'i', (v) => (icon = v));
    pick('#gK', 'k', (v) => { kind = v; $('#gMoney', root).hidden = v !== 'money'; });
    pick('#gO', 'o', (v) => (owner = v));
    $('#gsv', root).onclick = () => {
      const name = $('#gN', root).value.trim(); if (!name) return toast('חסר שם למטרה');
      const data = { name, icon, kind, owner, due: $('#gd', root).value, note: $('#gn', root).value.trim() };
      if (kind === 'money') Object.assign(data, { target: amt('#gt', root), saved: amt('#gs', root) });
      let gid = id;
      update((st) => {
        if (id) {
          const x = st.goals.find((y) => y.id === id); Object.assign(x, data); touch(x);
          if (id === 'g_car' && kind === 'money') { st.scenario.carExtra = x.target; touch(st.scenario); }
        } else {
          gid = 'g' + uid();
          st.goals.push(touch({ id: gid, priority: goals.live(st).length + 1, target: 0, saved: 0, steps: [], ...data }));
        }
      });
      toast('נשמר'); openGoal(gid);
    };
    if (id) $('#gdel', root).onclick = () => {
      if (!confirm(`למחוק את המטרה "${g.name}"?`)) return;
      update((st) => { const x = st.goals.find((y) => y.id === id); x.deleted = true; touch(x); });
      closeSheet(); toast('המטרה נמחקה');
    };
  });
}

/** צעד של מטרה שנלחץ בלוז. */
function openStep(key) {
  const k = key.slice(1); const at = k.lastIndexOf(':');
  const gid = k.slice(0, at), sid = k.slice(at + 1);
  const g = getState().goals.find((x) => x.id === gid);
  const step = g && goals.steps(g).find((x) => x.id === sid);
  if (!step) return;
  openSheet(`<h3>${g.icon || '🎯'} ${esc(step.text)}</h3>
    <p class="muted" style="margin-top:-4px">צעד במטרה "${esc(g.name)}"${step.date ? ' · ' + fmtDate(step.date) : ''}</p>
    <div class="row" style="gap:8px;margin-top:12px"><button class="btn block" id="sTick">${step.done ? 'ביטול הסימון' : '✓ בוצע'}</button><button class="btn ghost" id="sGo">למטרה ›</button></div>`, (root) => {
    $('#sTick', root).onclick = () => {
      update((st) => { const x = st.goals.find((y) => y.id === gid); const s2 = x.steps.find((y) => y.id === sid); s2.done = !s2.done; touch(x); });
      closeSheet(); toast(step.done ? 'הסימון בוטל' : 'כל הכבוד ✓');
    };
    $('#sGo', root).onclick = () => openGoal(gid);
  });
}

/** "בבנק כתוב סכום אחר?" – מקלידים את הסכום מהבנק ורואים ממה נוצר הפער. לא משנה נתונים. */
function openBankGap() {
  const chk = getState().accounts.checking;
  openSheet(`<h3>למה בבנק כתוב סכום אחר?</h3>
    <p class="src">באפליקציה: ${money(chk.balance)}, נכון ל-${fmtDate(chk.asOf)}</p>
    <label class="f" for="bgIn">כמה כתוב בבנק עכשיו (₪)</label>
    <input class="in" id="bgIn" inputmode="decimal" style="direction:ltr;text-align:right">
    <div id="bgRes" style="margin-top:14px"></div>`, (root) => {
    const res = $('#bgRes', root);
    const sgn = (a) => `<bdi dir="ltr">${a < 0 ? '−' : '+'}${nis(Math.abs(a))}</bdi>`;
    $('#bgIn', root).oninput = (e) => {
      const bank = toAg(e.target.value.replace(/[−–]/g, '-').replace(/[^\d.-]/g, '')); // "2,365 ₪" תקין
      if (!/\d/.test(e.target.value) || !Number.isFinite(bank)) { res.innerHTML = ''; return; }
      const g = calc.bankGap(getState(), bank);
      if (Math.abs(g.gap) < 100) { res.innerHTML = '<p class="ok-t">אין פער ✓</p>'; return; }
      const row = (n, a, cls = '') => `<div class="hm2-r ${cls}"><span>${n}</span><span>${sgn(a)}</span></div>`;
      res.innerHTML = `${row('הפער', g.gap)}
        ${g.parts.length ? `<div class="hm2-list"><div class="hm2-lh">מה כנראה יצר אותו</div>${g.parts.map((p) => row(`${fmtDate(p.date).slice(0, 5)} · ${esc(p.name)}`, p.amount)).join('')}</div>` : ''}
        ${Math.abs(g.rest) >= 100 ? `<div class="hm2-r hm2-tot"><span>עוד לא מוסבר</span><span>${sgn(g.rest)}</span></div>
          <p class="src">כנראה תנועות שעוד לא יובאו לאפליקציה.</p>
          <button class="btn block" id="bgImp" style="margin-top:10px">לייבא מהבנק</button>` : '<p class="ok-t" style="margin-top:10px">כל הפער מוסבר ✓</p>'}`;
      const imp = $('#bgImp', root);
      if (imp) imp.onclick = openImport;
    };
  });
}

function openBalances() {
  const s = getState();
  openSheet(`<h3>עדכון יתרות</h3><p class="src">עו"ש מתעדכן לבד מהייבוא. כאן אפשר לעדכן ידנית (למשל אחרי העברה מהחיסכון לחירום).</p>
    ${Object.entries(s.accounts).map(([k, a]) => `<label class="f">${esc(accName(a))} <span class="src">(נכון ל-${fmtDate(a.asOf)})</span></label><input class="in" data-acc="${k}" inputmode="decimal" value="${(a.balance / 100).toFixed(2)}" style="direction:ltr;text-align:right">`).join('')}
    <button class="btn block" id="bs" style="margin-top:14px">שמירה (תאריך: היום)</button>`, (root) => {
    $('#bs', root).onclick = () => {
      update((st) => root.querySelectorAll('[data-acc]').forEach((i) => { const a = st.accounts[i.dataset.acc]; const v = toAg(i.value); if (v !== a.balance) { a.balance = v; a.asOf = todayISO(); a.note = 'עודכן ידנית'; touch(a); } }));
      closeSheet(); toast('היתרות עודכנו');
    };
  });
}

/* ---------------- ADVISOR ---------------- */
// עונה כאן בתוך האפליקציה. עם מפתח Gemini בשרת – יועץ חכם; בלי – המנוע המובנה.
let busy = false;
function advisorView(s) {
  const shown = (s.chat || []).filter((m) => m.show && m.text);
  const smart = config.hasAi && connected();
  view.innerHTML = `
    <section class="card">
      <div style="font-size:19px;font-weight:700">היועץ של הבית ✦</div>
      <div class="muted small" style="margin-top:4px;line-height:1.6">${smart
        ? 'עונה כאן לפי המספרים שלכם. יוצאים רק סיכומים לפי נושא – בלי שמות, בלי פירוט קניות ובלי הערות.'
        : 'עונה כאן מהמנוע המובנה של האפליקציה. היועץ החכם יופעל ברגע שיתווסף מפתח חינמי בשרת.'}
        לא יועץ מורשה; זכויות – לאמת מול ביטוח לאומי / רו״ח.</div>
    </section>
    <div class="chips" style="margin-bottom:12px">${QUICK.map((q, i) => `<button class="chip" data-q="${i}">${esc(q)}</button>`).join('')}</div>
    <div class="chat" id="chat">${shown.map((m) => `<div class="msg ${m.role === 'user' ? 'me' : 'ai'}">${fmtAi(m.text)}${m.local && m.role !== 'user' ? `<div class="tools">מהמנוע המובנה${m.note ? ' · ' + esc(m.note) : ''}</div>` : ''}</div>`).join('') || '<div class="empty">שאלו כל דבר על הכסף של הבית.</div>'}
      ${busy ? '<div class="msg ai"><span class="typing"><i></i><i></i><i></i></span> <span class="muted small">חושב…</span></div>' : ''}</div>
    <div class="composer"><textarea class="in" id="qin" rows="1" placeholder="למשל: אפשר לקנות עגלה ב-₪1,800 החודש?"></textarea><button class="btn" id="send" ${busy ? 'disabled' : ''}>שלח</button></div>
    ${shown.length ? '<button class="link" id="clr" style="margin-top:10px">ניקוי השיחה</button>' : ''}`;
  view.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => send(QUICK[b.dataset.q])));
  $('#send').onclick = () => send($('#qin').value);
  $('#qin').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(e.target.value); } };
  const clr = $('#clr'); if (clr) clr.onclick = () => update((st) => { st.chat = []; }, {});
  const c = $('#chat'); c.lastElementChild?.scrollIntoView({ block: 'end' });
}

function fmtAi(t) { return esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^#+\s*(.+)$/gm, '<b>$1</b>').replace(/^\s*[*-]\s+/gm, '• '); }

async function send(text) {
  text = (text || '').trim();
  if (!text || busy) return;
  const history = (getState().chat || []).filter((m) => m.show && m.text && !m.local).slice(-8).map((m) => ({ role: m.role, text: m.text }));
  update((st) => { st.chat = st.chat || []; st.chat.push({ role: 'user', text, show: true }); }, {});
  busy = true; render();
  try {
    const r = await ask(getState(), history, text, { hasAi: config.hasAi && connected() });
    update((st) => { st.chat.push({ role: 'assistant', text: r.text, show: true, local: r.source === 'local', note: r.note || '' }); st.chat = st.chat.slice(-40); }, {});
  } catch (e) {
    update((st) => { st.chat.push({ role: 'assistant', text: 'משהו השתבש: ' + e.message, show: true, local: true }); }, {});
  } finally { busy = false; render(); }
}

/* ---------------- SETTINGS ---------------- */
const ago = (ms) => { if (!ms) return ''; const d = Math.floor((Date.now() - ms) / 86400000); return d <= 0 ? 'היום' : d === 1 ? 'אתמול' : `לפני ${d} ימים`; };

/** שורה אחת לכל שם + סוג מכשיר. ids: החיבור של המכשיר הזה אחרון, כדי שניתוק יגמור קודם את האחרים. */
function groupDevices(list) {
  const m = new Map();
  for (const d of list) {
    const k = `${ag.canon(d.name || '')}|${d.model || ''}`;
    const g = m.get(k) || { name: ag.canon(d.name || ''), model: d.model || '', seen: 0, me: false, ids: [] };
    g.seen = Math.max(g.seen, d.seen || 0);
    if (d.me) { g.me = true; g.ids.push(d.id); } else g.ids.unshift(d.id);
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.seen - a.seen);
}

function openSettings() {
  const s = getState();
  const on = connected();
  openSheet(`<h3>הגדרות</h3>
    <label class="f">מי משתמש בטלפון הזה</label>
    <div class="seg" id="me">${s.settings.names.map((n) => `<button data-me="${n}" class="${config.me === n ? 'on' : ''}">${n}</button>`).join('')}</div>

    <hr class="sep"><b>🔒 אבטחה</b>
    ${lock.enabled() ? `
      <p class="src" style="margin:6px 0">האפליקציה נעולה בקוד${lock.hasBio() ? ' וב-Face ID' : ''}. ברקע התוכן מוסתר.</p>
      <label class="f">נעילה אחרי יציאה מהאפליקציה</label>
      <div class="seg" id="after">${[[0, 'מיד'], [1, 'דקה'], [5, '5 דקות']].map(([m, t]) => `<button data-after="${m}" class="${lock.after() === m ? 'on' : ''}">${t}</button>`).join('')}</div>
      <div id="bioRow"></div>
      <div class="row" style="gap:8px;margin-top:10px"><button class="btn ghost block" id="pinChange">שינוי קוד</button><button class="btn ghost block" id="pinOff">ביטול הנעילה</button></div>`
    : `<p class="src" style="margin:6px 0">מי שמחזיק את הטלפון פתוח רואה את כל הכסף של הבית. נעילה בקוד (ו-Face ID) סוגרת את זה.</p>
      <button class="btn block" id="pinOn">הפעלת נעילה</button>`}

    <hr class="sep"><b>חיבור וסנכרון</b>
    ${on ? `
      <p class="src" style="margin:6px 0">מחובר ✓ ${config.device ? '· לטלפון הזה יש מפתח אישי' : '· עובר למפתח אישי…'}${config.lastSync ? ' · סנכרון אחרון: ' + new Date(config.lastSync).toLocaleString('he-IL') : ''}</p>
      <button class="btn ghost block" id="snow">סנכרון עכשיו</button>
      <label class="f">מכשירים מחוברים</label>
      <div id="devs" class="stack"><div class="muted small">טוען…</div></div>
      <button class="btn block" id="invite" style="margin-top:10px">💬 הזמנת ${esc(other())} (קישור חד-פעמי)</button>`
    : `
      <label class="f">כתובת השרת (Apps Script /exec)</label><input class="in" id="url" type="url" inputmode="url" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" value="${esc(config.url)}" placeholder="https://script.google.com/macros/s/…/exec" style="direction:ltr">
      <label class="f">קוד משפחתי <button class="link" id="showCode" type="button">הצגה</button></label><input class="in" id="code" type="password" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" style="direction:ltr">
      <button class="btn block" id="conn" style="margin-top:10px">חיבור</button>
      <p class="src">הקוד משמש פעם אחת: הטלפון מקבל מפתח אישי, והקוד לא נשמר בו.</p>`}
    <div id="cres" class="src" style="margin-top:8px"></div>

    <hr class="sep"><b>✦ היועץ</b>
    <p class="src" style="margin:6px 0">${config.hasAi ? 'היועץ החכם פעיל (Gemini). יוצאים רק סיכומים לפי נושא, בלי שמות ובלי פירוט קניות.' : 'עונה מהמנוע המובנה. כדי להפעיל יועץ חכם בחינם: מפתח מ-Google AI Studio נשמר בשרת בשם GEMINI_API_KEY.'}</p>

    <hr class="sep"><b>נושאים בלוז</b>
    <label class="f">מופרדים בפסיק</label><input class="in" id="evcats" value="${esc(ag.evCats(s).join(', '))}">
    <button class="btn ghost block" id="evcsave" style="margin-top:8px">שמירת נושאים</button>

    <hr class="sep"><b>התקנה במסך הבית</b>
    <button class="btn ghost block" id="howInstall" style="margin-top:8px">איך מוסיפים את הקופה למסך הבית</button>
    <hr class="sep"><b>כללי</b>
    <div class="grid2"><div><label class="f">קו אדום לחיסכון (₪)</label><input class="in" id="floor" inputmode="numeric" value="${s.settings.floor / 100}"></div>
    <div><label class="f">הוצאה חיונית לחודש</label><input class="in" id="ess" inputmode="numeric" value="${s.settings.essential / 100}"></div></div>
    <button class="btn ghost block" id="gsave" style="margin-top:10px">שמירת כללי</button>
    <hr class="sep"><b>גיבוי</b>
    <div class="row" style="gap:8px;margin-top:8px"><button class="btn ghost block" id="exp">הורדת גיבוי</button><label class="btn ghost block" style="text-align:center">שחזור<input type="file" id="imp" hidden></label></div>
    <button class="btn danger block" id="reset" style="margin-top:10px">איפוס לנתוני הפתיחה</button>
    <p class="src">הנתונים נשמרים בטלפון ובגיליון Google שלך בלבד. קובץ גיבוי שהורד אינו מוצפן – לשמור במקום בטוח.</p>`, (root) => {
    root.querySelectorAll('[data-me]').forEach((b) => (b.onclick = () => { config.me = b.dataset.me; saveConfig(); root.querySelectorAll('[data-me]').forEach((x) => x.classList.toggle('on', x === b)); renderSync(); }));
    const res = (t) => { $('#cres', root).textContent = t; };

    // אבטחה
    const pinOn = $('#pinOn', root); if (pinOn) pinOn.onclick = () => openPinSetup();
    const pinCh = $('#pinChange', root); if (pinCh) pinCh.onclick = () => openPinSetup();
    const pinOff = $('#pinOff', root); if (pinOff) pinOff.onclick = () => { if (confirm('לבטל את נעילת האפליקציה בטלפון הזה?')) { lock.disable(); toast('הנעילה בוטלה'); openSettings(); } };
    root.querySelectorAll('[data-after]').forEach((b) => (b.onclick = () => { lock.setAfter(Number(b.dataset.after)); root.querySelectorAll('[data-after]').forEach((x) => x.classList.toggle('on', x === b)); }));
    const bioRow = $('#bioRow', root);
    if (bioRow) lock.bioSupported().then((ok) => {
      if (!ok) { bioRow.innerHTML = '<p class="src">Face ID לא זמין בדפדפן הזה.</p>'; return; }
      bioRow.innerHTML = lock.hasBio()
        ? '<button class="btn ghost block" id="bioOff" style="margin-top:10px">ביטול Face ID</button>'
        : '<button class="btn block" id="bioOn" style="margin-top:10px">הפעלת Face ID</button>';
      const a = $('#bioOn', root); if (a) a.onclick = async () => { try { await lock.enableBio(config.me); toast('Face ID הופעל ✓'); openSettings(); } catch { toast('לא הצלחתי להפעיל Face ID'); } };
      const b = $('#bioOff', root); if (b) b.onclick = () => { lock.disableBio(); openSettings(); };
    });

    // חיבור
    const conn = $('#conn', root);
    if (conn) conn.onclick = async () => {
      // מנקים רווחים ותווים נסתרים שהאייפון מוסיף בהעתקה
      const clean = (v) => v.replace(/[\s​-‏‪-‮⁠﻿]/g, '');
      const url = clean($('#url', root).value).replace(/^Https:/, 'https:');
      const code = clean($('#code', root).value);
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return res('✗ הכתובת צריכה להתחיל ב-https://script.google.com/macros/s/ ולהיגמר ב-/exec');
      if (!code) return res('✗ שדה "קוד משפחתי" ריק');
      config.url = url; saveConfig();
      res('בודק…');
      try { await registerDevice({ code, name: config.me }); res('מחובר ✓'); await sync(); openSettings(); }
      catch (e) {
        if (e.message === 'unknown_action') { config.code = code; saveConfig(); res('מחובר ✓ (השרת עוד בגרסה ישנה)'); await sync(); return; }
        res({ unauthorized: '✗ קוד משפחתי שגוי', locked: '✗ יותר מדי ניסיונות. אפשר לנסות שוב בעוד שעה' }[e.message] || '✗ לא הצלחתי להתחבר: ' + e.message);
      }
    };
    const sc = $('#showCode', root); if (sc) sc.onclick = () => { const c = $('#code', root); c.type = c.type === 'password' ? 'text' : 'password'; };
    const snow = $('#snow', root); if (snow) snow.onclick = () => sync().then(() => toast(syncInfo.status === 'ok' ? 'סונכרן ✓' : syncInfo.error));
    const inv = $('#invite', root); if (inv) inv.onclick = () => invitePartner();
    const devs = $('#devs', root);
    if (devs) api('devices').then((r) => {
      // כל התחברות יוצרת מפתח חדש בשרת. כאן מוצגת שורה אחת לכל מכשיר (שם + סוג), עם תאריך החיבור האחרון.
      const groups = groupDevices(r.devices);
      devs.innerHTML = groups.map((g, i) => `<div class="row" style="justify-content:space-between;padding:8px 0">
        <span><b>${esc(g.name || 'ללא שם')}</b> <span class="muted small">${esc(g.model)}${g.me ? ' · המכשיר הזה' : ''} · ${new Date(g.seen).toLocaleDateString('en-GB')}</span></span>
        <button class="link" data-rev="${i}" style="color:var(--bad)">ניתוק</button></div>`).join('') || '<div class="muted small">אין</div>';
      devs.querySelectorAll('[data-rev]').forEach((b) => (b.onclick = async () => {
        const g = groups[+b.dataset.rev];
        const many = g.ids.length > 1 ? ` ינותקו כל ${g.ids.length} החיבורים של "${g.name} · ${g.model}", גם אם אלה כמה מכשירים.` : '';
        if (!confirm(g.me ? `לנתק את המכשיר הזה?${many} הנתונים יימחקו ממנו (בגיליון הם נשארים).` : `לנתק את המכשיר?${many} בפעם הבאה שיתחבר לאינטרנט – כל הנתונים יימחקו ממנו.`)) return;
        try { for (const id of g.ids) await api('revoke', { id }); toast('נותק ✓'); if (g.me) { const { wipeDevice } = await import('./store.js'); wipeDevice(); } else openSettings(); }
        catch (e) { toast('לא הצלחתי לנתק: ' + e.message); }
      }));
    }).catch((e) => { devs.innerHTML = `<div class="muted small">${e.message === 'unknown_action' ? 'השרת עוד בגרסה ישנה' : 'לא הצלחתי לטעון'}</div>`; });

    $('#evcsave', root).onclick = () => {
      const list = [...new Set($('#evcats', root).value.split(/[,،\n]/).map((x) => x.trim().slice(0, 30)).filter(Boolean))].slice(0, 16);
      update((st) => { st.settings.evCats = list.length ? list : ag.DEFAULT_CATS; touch(st.settings); });
      toast('הנושאים נשמרו ✓');
    };
    $('#howInstall', root).onclick = () => openInstallHelp(false);
    $('#gsave', root).onclick = () => { update((st) => { st.settings.floor = toAg($('#floor', root).value); st.settings.essential = toAg($('#ess', root).value); touch(st.settings); }); toast('נשמר'); };
    $('#exp', root).onclick = () => {
      const blob = new Blob([JSON.stringify(getState(), null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `kupa-backup-${todayISO()}.json`; a.click();
    };
    $('#imp', root).onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { const data = JSON.parse(await f.text()); replaceState(merge(data, getState())); toast('שוחזר ומוזג ✓'); closeSheet(); } catch { toast('קובץ גיבוי לא תקין'); }
    };
    $('#reset', root).onclick = () => { if (confirm('לאפס את כל הנתונים בטלפון הזה לנתוני הפתיחה? (הגיליון ב-Google לא נמחק)')) { resetToSeed(); closeSheet(); toast('אופס'); } };
  });
}

/** קביעת קוד נעילה: מקישים פעמיים. */
function openPinSetup() {
  openSheet(`<h3>קוד לנעילת האפליקציה</h3>
    <p class="muted" style="margin-top:-4px">4 עד 6 ספרות. לא קוד שמשמש למשהו אחר (כמו כרטיס אשראי).</p>
    <label class="f">קוד</label><input class="in" id="p1" type="password" inputmode="numeric" maxlength="6" autocomplete="off" style="direction:ltr;font-size:22px;letter-spacing:8px;text-align:center">
    <label class="f">שוב, לאימות</label><input class="in" id="p2" type="password" inputmode="numeric" maxlength="6" autocomplete="off" style="direction:ltr;font-size:22px;letter-spacing:8px;text-align:center">
    <div id="pres" class="src" style="margin-top:8px"></div>
    <button class="btn block" id="psave" style="margin-top:10px">שמירה</button>`, (root) => {
    $('#p1', root).focus();
    $('#psave', root).onclick = async () => {
      const a = $('#p1', root).value, b = $('#p2', root).value;
      if (!/^\d{4,6}$/.test(a)) return ($('#pres', root).textContent = '✗ 4 עד 6 ספרות');
      if (/^(\d)\1+$/.test(a) || '0123456789'.includes(a) || '9876543210'.includes(a)) return ($('#pres', root).textContent = '✗ קוד קל מדי לניחוש (כמו 1234 או 0000)');
      if (a !== b) return ($('#pres', root).textContent = '✗ הקודים לא זהים');
      await lock.setPin(a);
      toast('הנעילה הופעלה ✓');
      openSettings();
    };
  });
}

/* ---------------- הצטרפות בקישור אחד ---------------- */
const b64e = (o) => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64d = (s) => JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/')))));
const other = () => getState().settings.names.find((n) => n !== config.me) || 'בן/בת הזוג';
const appUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
let lastJoinLink = '';

// קישור קצר: מזהה הפריסה + הזמנה חד-פעמית (48 שעות) + שם. הקוד המשפחתי לא נשלח.
async function makeJoinLink(name) {
  const dep = (config.url.match(/\/macros\/s\/([\w-]+)\/exec/) || [])[1];
  const r = await api('invite', { name });
  return `${appUrl()}#j=${b64e({ d: dep, i: r.invite, n: name })}`;
}

async function joinFrom(text) {
  const m = String(text || '').match(/#(?:join|j)=([\w-]+)/);
  let d = null;
  try { d = m && b64d(m[1]); } catch { d = null; }
  if (d && d.d && !d.u) d.u = `https://script.google.com/macros/s/${d.d}/exec`;
  if (!d || !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(d.u) || !(d.i || d.c)) { toast('הקישור לא תקין – בקשו קישור חדש'); return false; }
  lastJoinLink = String(text).trim();
  // באייפון, ספארי והאייקון במסך הבית הם שני "טלפונים" נפרדים. ההזמנה חד-פעמית → משתמשים בה רק באייקון.
  if (isIOS() && !isStandalone()) { openInstallHelp(true); return false; }
  config.url = d.u;
  if (d.n) { config.me = ag.canon(d.n); config.meWanted = ag.canon(d.n); }
  saveConfig();
  try { await registerDevice(d.i ? { invite: d.i, name: d.n } : { code: d.c, name: d.n }); }
  catch (e) {
    if (e.message === 'unknown_action' && d.c) { config.code = d.c; saveConfig(); } // שרת ישן
    else {
      toast({ invite_expired: 'הקישור כבר נוצל או שפג תוקפו – בקשו קישור חדש', unauthorized: 'הקישור כבר לא בתוקף – בקשו קישור חדש', locked: 'יותר מדי ניסיונות – נסו שוב בעוד שעה' }[e.message] || 'אין חיבור – נסו שוב עוד רגע');
      return false;
    }
  }
  toast(`מחובר${/^נו?עם$/.test(d.n) ? 'ת' : ''} ✓ טוען את הנתונים…`);
  await sync();
  render();
  if (!isStandalone() && !isIOS()) setTimeout(() => openInstallHelp(false), 800);
  if (!lock.enabled()) setTimeout(() => toast('מומלץ: הגדרות ← אבטחה ← הפעלת נעילה'), 4000);
  return true;
}

async function invitePartner() {
  const name = other();
  let link;
  try { link = await makeJoinLink(name); }
  catch (e) { return toast(e.message === 'unknown_action' ? 'צריך קודם לעדכן את השרת' : 'לא הצלחתי ליצור הזמנה: ' + e.message); }
  // הקישור בשורה נפרדת בסוף, וגם כשדה url – כך וואטסאפ מציג אותו כקישור לחיץ
  const msg = `היי ${name} 💛 זו האפליקציה של הכסף של הבית ("הקופה").\n`
    + `1. לחצי על הקישור למטה.\n`
    + `2. באייפון: כפתור השיתוף ⬆ ← "הוספה למסך הבית".\n`
    + `3. פותחים מהאייקון ← "הדבקת קישור ההצטרפות".\n`
    + `🔒 הקישור עובד פעם אחת בלבד ובתוקף ל-48 שעות.`;
  const full = `${msg}\n\n${link}`;
  openSheet(`<h3>שליחת קישור ל${esc(name)}</h3>
    <p class="muted" style="margin-top:-4px">קישור חד-פעמי, בתוקף ל-48 שעות. בוחרים איך לשלוח:</p>
    <a class="btn block" id="waSend" style="display:block;text-align:center;text-decoration:none;font-size:17px;padding:16px" href="https://wa.me/?text=${encodeURIComponent(full)}" target="_blank" rel="noopener">💬 שליחה בוואטסאפ</a>
    <button class="btn ghost block" id="shareSend" style="margin-top:10px">שיתוף בדרך אחרת</button>
    <button class="btn ghost block" id="copySend" style="margin-top:10px">📋 העתקת הקישור בלבד</button>
    <p class="src" style="margin-top:12px">אחרי ש${esc(name)} מתחבר${/^נו?עם$/.test(name) ? 'ת' : ''} – אפשר למחוק את ההודעה מוואטסאפ. הקישור כבר לא יעבוד.</p>`, (root) => {
    $('#shareSend', root).onclick = () => { if (navigator.share) navigator.share({ title: 'הקופה', text: msg, url: link }).catch(() => {}); else toast('השיתוף לא נתמך כאן – השתמשו בוואטסאפ או בהעתקה'); };
    $('#copySend', root).onclick = () => navigator.clipboard.writeText(link).then(() => toast('הקישור הועתק ✓ – הדביקו בוואטסאפ'), () => toast('לא הצלחתי להעתיק'));
  });
}

function openInstallHelp(fromLink) {
  const ios = isIOS();
  openSheet(`<h3>${fromLink ? 'עוד רגע מחוברים' : 'הוספה למסך הבית'}</h3>
    <p class="muted" style="margin-top:-4px">כדי שהקופה תיפתח כמו אפליקציה, מאייקון במסך הבית:</p>
    ${ios ? `
      ${fromLink ? `<div class="alert"><span class="ai">1</span><span>קודם: <button class="btn" id="copyJoin" style="padding:8px 12px">📋 העתקת הקישור</button><br><span class="small muted">נצטרך אותו עוד רגע, באייקון החדש.</span></span></div>` : ''}
      <div class="alert"><span class="ai">${fromLink ? 2 : 1}</span><span>לוחצים על כפתור <b>השיתוף ⬆</b> בתחתית המסך של ספארי</span></div>
      <div class="alert"><span class="ai">${fromLink ? 3 : 2}</span><span>גוללים ובוחרים <b>"הוספה למסך הבית"</b> ← <b>"הוספה"</b></span></div>
      <div class="alert"><span class="ai">${fromLink ? 4 : 3}</span><span>פותחים את <b>"הקופה"</b> מהאייקון${fromLink ? ' ולוחצים <b>"הדבקת קישור ההצטרפות"</b>' : ''}. זהו!</span></div>`
    : `
      <div class="alert"><span class="ai">1</span><span>לוחצים על <b>⋮</b> (שלוש נקודות) למעלה בכרום</span></div>
      <div class="alert"><span class="ai">2</span><span>בוחרים <b>"התקנת אפליקציה"</b> או <b>"הוספה למסך הבית"</b></span></div>
      <div class="alert"><span class="ai">3</span><span>פותחים את <b>"הקופה"</b> מהאייקון – כבר מחובר. זהו!</span></div>`}
    <button class="btn ghost block" data-close style="margin-top:8px">הבנתי</button>`, (root) => {
    const c = $('#copyJoin', root);
    if (c) c.onclick = () => navigator.clipboard.writeText(lastJoinLink).then(() => toast('הועתק ✓'), () => toast('לא הצלחתי להעתיק – אפשר להעתיק מוואטסאפ'));
    root.querySelectorAll('[data-close]').forEach((el) => (el.onclick = closeSheet));
  });
}

/* ---------------- boot ---------------- */
lock.init(); // קודם כול: מסך נעילה (אם הופעל)
getState();
/** שינוי שם (נעם → נועם): הטלפון, רשימת האנשים, "של מי" בכל משימה/אירוע/מטרה, ופעם אחת גם בכותרות.
 *  הנתונים משתנים רק כשהם עדכניים (אחרי סנכרון מוצלח, או בטלפון שלא מחובר) – אחרת עותק ישן היה "מנצח" שינויים חדשים מהטלפון השני. */
const TITLE_FIX = 'נעם→נועם';
const renameText = (v) => typeof v === 'string'
  ? Object.entries(ag.ALIAS).reduce((t, [a, b]) => t.replace(new RegExp(`(^|[^\\u05D0-\\u05EA])([ובכלמשה]{0,3})${a}(?![\\u05D0-\\u05EA])`, 'g'), `$1$2${b}`), v) : v;
function renamePeople() {
  const c = ag.canon;
  if (config.me && c(config.me) !== config.me) { config.me = c(config.me); saveConfig(); }
  if (config.meWanted && c(config.meWanted) !== config.meWanted) { config.meWanted = c(config.meWanted); saveConfig(); }
  if (connected() && syncInfo.status !== 'ok') return false; // מחכים לנתונים טריים מהשרת
  const s = getState();
  // מכשיר ריק (לפני שהצטרף) – לא נוגעים: חותמת זמן חדשה על הגדרות ברירת המחדל דרסה את ההגדרות האמיתיות בסנכרון
  if (!connected() && !s.profile?.text) return false;
  const bad = (v) => typeof v === 'string' && c(v) !== v;
  const titles = s.settings.titleFix !== TITLE_FIX;
  const badT = (v) => titles && renameText(v) !== v;
  const need = (s.settings.names || []).some(bad) || titles
    || (s.tasks || []).some((t) => !t.deleted && (bad(t.owner) || bad(t.area)))
    || (s.events || []).some((e) => !e.deleted && bad(e.owner))
    || (s.goals || []).some((g) => !g.deleted && (bad(g.owner) || (g.steps || []).some((x) => bad(x.owner))));
  if (!need) return false;
  update((st) => {
    // חותמת זמן רק כשבאמת שונה שם; סימון התיקון לבדו לא "מנצח" הגדרות מהטלפון השני
    if ((st.settings.names || []).some(bad)) { st.settings.names = st.settings.names.map(c); touch(st.settings); }
    if (titles) st.settings.titleFix = TITLE_FIX;
    for (const t of st.tasks || []) if (!t.deleted && (bad(t.owner) || bad(t.area) || badT(t.title))) {
      t.owner = bad(t.owner) ? c(t.owner) : t.owner; t.area = bad(t.area) ? c(t.area) : t.area; if (badT(t.title)) t.title = renameText(t.title); touch(t);
    }
    for (const e of st.events || []) if (!e.deleted && (bad(e.owner) || badT(e.title))) { if (bad(e.owner)) e.owner = c(e.owner); if (badT(e.title)) e.title = renameText(e.title); touch(e); }
    for (const g of st.goals || []) {
      if (g.deleted) continue;
      let ch = false;
      if (bad(g.owner)) { g.owner = c(g.owner); ch = true; }
      if (badT(g.name)) { g.name = renameText(g.name); ch = true; }
      for (const x of g.steps || []) {
        if (bad(x.owner)) { x.owner = c(x.owner); ch = true; }
        if (badT(x.text)) { x.text = renameText(x.text); ch = true; }
      }
      if (ch) touch(g);
    }
  }, { silent: true });
  return true;
}
renamePeople();
onChange((s, kind) => {
  if (kind === 'sync' && syncInfo.status === 'ok') setTimeout(() => { if (renamePeople()) render(); }, 0); // סנכרון הסתיים – עכשיו הנתונים טריים
  if ((s.settings.names || []).some((n) => ag.canon(n) !== n)) return; // שם ישן עד הסנכרון – לא נוגעים ב"מי אני"
  if (config.meWanted && s.settings.names.includes(config.meWanted)) { config.me = config.meWanted; delete config.meWanted; saveConfig(); return; }
  if (!config.meWanted && (!config.me || !s.settings.names.includes(config.me))) { config.me = s.settings.names[0]; saveConfig(); }
});
function checkJoinHash() {
  if (!/^#(join|j)=/.test(location.hash)) return;
  const link = location.href;
  history.replaceState(null, '', location.pathname); // ההזמנה לא נשארת בשורת הכתובת
  setTimeout(() => joinFrom(link), 300);
}
checkJoinHash();
window.addEventListener('hashchange', checkJoinHash);
if (!config.me) { config.me = getState().settings.names[0]; saveConfig(); }
// טלפון שמחובר עדיין בקוד המשפחתי → מקבל מפתח אישי (לפני כל קריאה אחרת); ואז בודקים אם היועץ החכם פעיל
const upgraded = upgradeToDevice();
render();
upgraded
  .then(() => (connected() ? api('ping').then((r) => { if (config.hasAi !== !!r.hasAi) { config.hasAi = !!r.hasAi; saveConfig(); if (tab === 'advisor') render(); } }) : null))
  .catch(() => {})
  .finally(() => sync().catch(() => {}));
window.addEventListener('online', () => sync().catch(() => {}));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { sync().catch(() => {}); refreshGoogle(); } });
// "בזמן אמת": כל 2 דקות כשהאפליקציה פתוחה – מושכים שינויים של השני (בלי לכתוב אם אין חדש)
setInterval(() => { if (document.visibilityState === 'visible') { sync().catch(() => {}); refreshGoogle(); } }, 120000);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
