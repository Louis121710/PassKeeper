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
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    key: '<path d="M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M17.9 17.9A10.9 10.9 0 0 1 12 20c-7 0-11-8-11-8a18.5 18.5 0 0 1 5.1-5.9M9.9 4.2A9.1 9.1 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.2 3.2M14.1 14.1a3 3 0 1 1-4.2-4.2M1 1l22 22"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    unlock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2m-9 0l1 14h8l1-14"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    download: '<path d="M12 3v12m0 0l-4-4m4 4l4-4M4 21h16"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>',
    backspace: '<path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zM18 9l-6 6M12 9l6 6"/>',
    alert: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    repeat: '<path d="M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    star: '<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
    external: '<path d="M7 17L17 7M8 7h9v9"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4.5M12 17.5h.01"/>',
    note: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
    card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
    id: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 17c.6-2 2-3 3.5-3s2.9 1 3.5 3M15 9h4M15 13h4"/>',
    undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>'
};
const LOGO = '<svg class="ic logo-mark" viewBox="0 0 512 512" aria-hidden="true"><polygon points="56,0 456,0 512,56 512,456 456,512 56,512 0,456 0,56" fill="var(--logo-bg, #2a54d0)"/><polygon points="256,64 408,116 408,268 256,448" fill="#cfdcff"/><polygon points="256,64 104,116 104,268 256,448" fill="#fff"/><polygon points="256,184 304,232 256,280 208,232" fill="var(--logo-bg, #2a54d0)"/><polygon points="236,270 276,270 288,350 224,350" fill="var(--logo-bg, #2a54d0)"/></svg>';
export const icon = (n) => n === 'logo' ? LOGO : `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ''}</svg>`;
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
