// נעילת האפליקציה: קוד אישי (4–6 ספרות) ו-Face ID / טביעת אצבע.
// הקוד לא נשמר – נשמרת רק "טביעת אצבע" מגובבת שלו (PBKDF2). Face ID עובד דרך מפתח-גישה (passkey) של המכשיר.
const KEY = 'kupa.lock.v1';
let cfg = JSON.parse(localStorage.getItem(KEY) || 'null');
const save = () => (cfg ? localStorage.setItem(KEY, JSON.stringify(cfg)) : localStorage.removeItem(KEY));

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

async function derive(pin, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: 210000 }, k, 256);
  return b64(bits);
}

export const enabled = () => !!cfg?.hash;
export const hasBio = () => !!cfg?.cred;
export const after = () => cfg?.after ?? 1;
export async function bioSupported() {
  try { return !!(window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())); } catch { return false; }
}

export async function setPin(pin) {
  const salt = b64(rand(16));
  cfg = { ...(cfg || {}), salt, hash: await derive(pin, salt), len: pin.length, after: cfg?.after ?? 1, fails: 0, waitUntil: 0 };
  save();
}
export function disable() { cfg = null; save(); }
export function setAfter(min) { if (cfg) { cfg.after = min; save(); } }

/** הפעלת Face ID: יוצר מפתח-גישה מקומי שדורש זיהוי (פנים/אצבע) בכל פתיחה. */
export async function enableBio(label) {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: rand(32),
    rp: { name: 'הקופה', id: location.hostname },
    user: { id: rand(16), name: `kupa-${label}`, displayName: `הקופה · ${label}` },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
    timeout: 60000,
  } });
  cfg.cred = b64(cred.rawId);
  save();
}
export function disableBio() { if (cfg) { delete cfg.cred; save(); } }

async function bioCheck() {
  const a = await navigator.credentials.get({ publicKey: {
    challenge: rand(32), rpId: location.hostname, timeout: 60000, userVerification: 'required',
    allowCredentials: [{ type: 'public-key', id: unb64(cfg.cred) }],
  } });
  return !!a && new Uint8Array(a.response.authenticatorData)[32] & 0x04; // הדגל "המשתמש זוהה"
}

/* ---------------- מסך הנעילה ---------------- */
let locked = false, hiddenAt = 0, entry = '';
const waitLeft = () => Math.max(0, Math.ceil(((cfg?.waitUntil || 0) - Date.now()) / 1000));

function unlock() {
  locked = false; entry = '';
  cfg.fails = 0; cfg.waitUntil = 0; save();
  document.getElementById('lock')?.remove();
  document.body.classList.remove('is-locked');
}

function paint(msg = '') {
  const el = document.getElementById('lock');
  if (!el) return;
  const w = waitLeft();
  el.querySelector('.lk-dots').innerHTML = Array.from({ length: cfg.len || 4 }, (_, i) => `<i class="${i < entry.length ? 'on' : ''}"></i>`).join('');
  el.querySelector('.lk-msg').textContent = w ? `יותר מדי ניסיונות. אפשר לנסות שוב בעוד ${w} שניות` : msg;
}

async function tryPin() {
  const ok = (await derive(entry, cfg.salt)) === cfg.hash;
  if (ok) return unlock();
  cfg.fails = (cfg.fails || 0) + 1;
  if (cfg.fails >= 5) cfg.waitUntil = Date.now() + Math.min(900, 30 * 2 ** (cfg.fails - 5)) * 1000; // 30ש׳, 60ש׳… עד 15 דק׳
  save();
  entry = '';
  const el = document.getElementById('lock');
  el?.querySelector('.lk-dots').classList.add('shake');
  setTimeout(() => el?.querySelector('.lk-dots').classList.remove('shake'), 400);
  paint('קוד שגוי');
  if (cfg.waitUntil) { const t = setInterval(() => { paint(); if (!waitLeft()) clearInterval(t); }, 1000); }
}

async function tryBio() {
  try { if (await bioCheck()) unlock(); } catch { paint('לא זוהה – אפשר להקיש קוד'); }
}

export function show() {
  if (!enabled() || locked) return;
  locked = true; entry = '';
  document.body.classList.add('is-locked');
  const el = document.createElement('div');
  el.id = 'lock';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'האפליקציה נעולה');
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', hasBio() ? 'bio' : '', '0', 'del'];
  el.innerHTML = `<div class="lk-top"><img src="icons/sprout-192.png" alt="" class="lk-icon"><div class="lk-title">הקופה נעולה</div><div class="lk-sub">הקישו את הקוד</div>
    <div class="lk-dots" aria-hidden="true"></div><div class="lk-msg" aria-live="polite"></div></div>
    <div class="lk-pad">${keys.map((k) => k === '' ? '<span></span>'
      : k === 'del' ? '<button data-k="del" aria-label="מחיקה">⌫</button>'
      : k === 'bio' ? '<button data-k="bio" aria-label="פתיחה עם Face ID" class="lk-bio"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M9 9v1M15 9v1M12 9v4h-1M9 16c1.6 1.2 4.4 1.2 6 0"/></svg></button>'
      : `<button data-k="${k}">${k}</button>`).join('')}</div>`;
  document.body.appendChild(el);
  el.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.k;
    if (k === 'bio') return tryBio();
    if (waitLeft()) return paint();
    if (k === 'del') entry = entry.slice(0, -1);
    else if (entry.length < (cfg.len || 4)) entry += k;
    paint();
    if (entry.length === (cfg.len || 4)) setTimeout(tryPin, 120);
  }));
  paint();
  if (hasBio()) setTimeout(tryBio, 350);
}

/** נועל בפתיחה, ושוב אחרי זמן ברקע. ברקע מסתירים את התוכן (גם מצילום המסך של מחליף האפליקציות). */
export function init() {
  if (enabled()) show();
  document.addEventListener('visibilitychange', () => {
    if (!enabled()) return;
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); document.body.classList.add('is-covered'); return; }
    document.body.classList.remove('is-covered');
    if (Date.now() - hiddenAt >= after() * 60000) show();
  });
}
