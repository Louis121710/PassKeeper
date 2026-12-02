// Shared basics for the interface: state, small helpers, icons, toast messages and the theme.
// The page talks to the rest of the app ONLY through window.api (see src/preload/preload.js).

export const api = window.api;
export const $ = (id) => document.getElementById(id);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Everything the page remembers while it runs. Nothing here is written to disk by the page.
export const S = {
    status: null, profile: { name: '' }, creds: [], trash: [], settings: {}, autotype: null, appInfo: null, demo: null,
    recoveryEnabled: false, wizKey: '',
    view: 'vault', filter: 'all', tag: '', query: '', editing: -1, editType: 'login', editFav: false, cardShown: false,
    pinBuf: '', pinLen: 4, busy: false, wizard: 1, waitTimer: null,
    audit: null, auditAt: null, auditFailed: 0, scanning: false, rev: 0,    // breach check; rev changes whenever items change
    hFilter: 'all', revealed: new Set(), histShown: new Set(),
    resume: null,                                                          // where you were when the vault locked (memory only)
    auth: { accounts: [], codes: {}, timer: null, fetching: false, editing: '' },
    authTab: 'codes', mvFilter: 'todo'
};
export const G = { length: 20, lower: true, upper: true, digits: true, symbols: true, value: '' };

// Modules call each other through here, which avoids import cycles. app.js fills it in.
export const hooks = {};

/* ---------- icons ---------- */
const ICONS = {
    user: '<path d="M12 3l4 4-4 4-4-4z"/><path d="M4 21v-3l4-4h8l4 4v3"/>',
    key: '<path d="M16 3l5 5-5 5-5-5z"/><path d="M12.5 11.5L3 21M6 18l3 3M9 15l2.5 2.5"/>',
    eye: '<path d="M2 12l5-6h10l5 6-5 6H7z"/><path d="M12 9.5l2.5 2.5-2.5 2.5L9.5 12z"/>',
    eyeoff: '<path d="M2 12l5-6h10l5 6-5 6H7z"/><path d="M3 3l18 18"/>',
    copy: '<path d="M9 9h12v12H9z"/><path d="M5 15H3V3h12v2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    shield: '<path d="M12 2l8 3v7l-8 10-8-10V5z"/>',
    grid: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    gear: '<path d="M12 9l3 3-3 3-3-3z"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    lock: '<path d="M4 11h16v11H4z"/><path d="M8 11V6l2-3h4l2 3v5"/>',
    unlock: '<path d="M4 11h16v11H4z"/><path d="M8 11V6l2-3h4l2 3"/>',
    globe: '<path d="M8 2h8l6 6v8l-6 6H8l-6-6V8z"/><path d="M2 12h20M12 2v20"/>',
    trash: '<path d="M3 6h18M8 6V3h8v3m-9 0l1 15h8l1-15"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>',
    search: '<path d="M8 4h6l4 4v6l-4 4H8l-4-4V8z"/><path d="M21 21l-4-4"/>',
    download: '<path d="M12 3v12m0 0l-4-4m4 4l4-4M4 21h16"/>',
    refresh: '<path d="M20 4v6h-6M4 20v-6h6"/><path d="M20 10L16 6H8l-4 4M4 14l4 4h8l4-4"/>',
    backspace: '<path d="M21 4H8l-7 8 7 8h13z"/><path d="M17 9l-6 6M11 9l6 6"/>',
    alert: '<path d="M12 3L2 21h20z"/><path d="M12 10v5M12 18v.01"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    repeat: '<path d="M17 1l4 4-4 4M3 11V9l2-2h16M7 23l-4-4 4-4M21 13v2l-2 2H3"/>',
    clock: '<path d="M8 3h8l5 5v8l-5 5H8l-5-5V8z"/><path d="M12 7v5l3 2"/>',
    star: '<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
    external: '<path d="M7 17L17 7M8 7h9v9"/>',
    folder: '<path d="M3 5h6l2 2h10v13H3z"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    help: '<path d="M8 2h8l6 6v8l-6 6H8l-6-6V8z"/><path d="M9.5 9.5L11 8h2l1.5 1.5v2L12 13.5V15M12 17.5v.01"/>',
    note: '<path d="M5 3h9l5 5v13H5z"/><path d="M14 3v5h5M8 13h8M8 17h5"/>',
    card: '<path d="M2 5h20v14H2z"/><path d="M2 10h20M6 15h4"/>',
    id: '<path d="M3 4h18v16H3z"/><path d="M9 8l2.5 2.5L9 13l-2.5-2.5z"/><path d="M5.5 18l2-3h3l2 3M15 9h4M15 13h4"/>',
    undo: '<path d="M3 7v6h6"/><path d="M3 13l4-5h8l5 5v4"/>'
};
const LOGO = '<svg class="ic logo-mark" viewBox="0 0 512 512" aria-hidden="true"><polygon points="56,0 456,0 512,56 512,456 456,512 56,512 0,456 0,56" fill="var(--logo-bg, #2a54d0)"/><polygon points="256,64 408,116 408,268 256,448" fill="#cfdcff"/><polygon points="256,64 104,116 104,268 256,448" fill="#fff"/><polygon points="256,184 304,232 256,280 208,232" fill="var(--logo-bg, #2a54d0)"/><polygon points="236,270 276,270 288,350 224,350" fill="var(--logo-bg, #2a54d0)"/></svg>';
export const icon = (n) => n === 'logo' ? LOGO : `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="miter">${ICONS[n] || ''}</svg>`;
export const fillIcons = (root = document) => root.querySelectorAll('[data-ic]').forEach((el) => {
    if (!el.dataset.icDone) { el.insertAdjacentHTML('afterbegin', icon(el.dataset.ic)); el.dataset.icDone = '1'; }
});

/* ---------- small helpers ---------- */
export const hue = (name) => { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
export const initial = (name) => (String(name).trim()[0] || '?').toUpperCase();
// host: when given (and site logos are on) a logo is loaded into the circle later; the letter shows until then
export const avatar = (name, host = '') => `<span class="av"${host ? ` data-host="${esc(host)}"` : ''} style="--h:${hue(name)}">${esc(initial(name))}</span>`;
export const secondsLabel = (s) => (s >= 60 ? s / 60 + ' min' : s + 's');
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const dateLabel = (iso) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
export const timeLabel = (iso) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function showMsg(text, kind = 'err') {
    const m = $('authMsg');
    m.textContent = text || '';
    m.className = 'msg' + (text ? ' ' + kind : '');
}

/* ---------- toast ---------- */
// opts: a number (show a countdown ring for that many seconds) or { ring, action: { label, run } }
let toastTimer;
let toastRun = null;
export function toast(text, opts) {
    const o = typeof opts === 'number' ? { ring: opts } : (opts || {});
    const t = $('toast');
    toastRun = o.action ? o.action.run : null;
    t.innerHTML = (o.ring ? `<svg class="tring" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" style="animation-duration:${o.ring}s"></circle></svg>` : '')
        + '<span></span>' + (o.action ? `<button class="toast-btn" data-act="toast-action">${icon('undo')}${esc(o.action.label)}</button>` : '');
    t.querySelector('span').textContent = text;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), o.ring ? o.ring * 1000 : o.action ? 9000 : Math.min(9000, Math.max(3200, text.length * 55)));
}
export function runToastAction() {
    const run = toastRun;
    toastRun = null;
    $('toast').classList.remove('show');
    if (run) run();
}
export const closeToast = () => $('toast').classList.remove('show');

export function reportError(e) {
    console.error(e);
    const msg = (e && e.message) || String(e);
    if (!$('lock').hidden) showMsg(msg);
    else toast('Something went wrong: ' + msg);
}

/* ---------- theme (light by default; saved on this computer, not inside the vault, so the sign-in screen can use it too) ---------- */
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
export function getTheme() {
    try { return localStorage.getItem('pk-theme') || 'light'; } catch (e) { return 'light'; }
}
export function applyTheme(pref) {
    const dark = pref === 'dark' || (pref === 'system' && darkQuery.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}
export function setTheme(pref) {
    try { localStorage.setItem('pk-theme', pref); } catch (e) { /* not saved, still applied for this session */ }
    applyTheme(pref);
    if (hooks.renderThemeSeg) hooks.renderThemeSeg();
}
darkQuery.addEventListener('change', () => { if (getTheme() === 'system') applyTheme('system'); });

/* ---------- strength meter (bar + label under a password box) ---------- */
export function meter(barId, labelId, pw) {
    const s = window.PKStrength.assess(pw);
    const colors = ['#f26d6d', '#f2894d', '#f2b441', '#7bd36b', '#3ccf91'];
    const bar = $(barId);
    bar.style.width = pw ? (s.score + 1) * 20 + '%' : '0';
    bar.style.background = colors[s.score];
    $(labelId).textContent = pw ? s.label + (s.weak && s.reasons[0] ? ' · ' + s.reasons[0] : '') : '';
}

/* ---------- saving a setting (used by Settings and by a few other places) ---------- */
export async function saveSetting(patch, message, password) {
    const r = await api.saveSettings(patch, password);
    if (!r.ok) { toast(r.error); return false; }
    Object.assign(S.settings, patch);
    if (r.autotype) S.autotype = r.autotype; // whether the auto-type shortcut could be registered
    if (message) toast(message);
    return true;
}
