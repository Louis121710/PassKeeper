(function () {
'use strict';
/* PassKeeper interface. It talks to the rest of the app ONLY through window.api (see preload.js). */

const api = window.api;
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = {
    status: null, profile: { name: '' }, creds: [], settings: { autoLockMinutes: 5 },
    view: 'vault', filter: 'all', query: '', audit: null, editing: -1,
    pinBuf: '', pinLen: 4, busy: false, wizard: 1, cardShown: false,
    auditAt: null, auditFailed: 0, scanning: false, rev: 0, // breach-check state; rev changes whenever items change
    hFilter: 'all', revealed: new Set(),                     // health page: active tile filter, passwords shown on screen
    histShown: new Set(),                                    // drawer: previous passwords currently shown
    resume: null,                                            // where you were when the vault locked (memory only, see captureResume)
    auth: { accounts: [], codes: {}, timer: null, fetching: false, editing: '' }, // Authenticator tab (the secret keys never reach this page)
    authTab: 'codes', mvFilter: 'todo'                       // Authenticator: which section is showing, and the "Move my accounts" filter
};
const DRAWER_FIELDS = ['dName', 'dUrl', 'dUser', 'dPass', 'dCard', 'dPhone', 'dLoc', 'dKeys', 'dChange'];
const G = { length: 20, lower: true, upper: true, digits: true, symbols: true, value: '' };

/* ---------- icons ---------- */
const ICONS = {
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    key: '<path d="M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2m-9 0l1 14h8l1-14"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    download: '<path d="M12 3v12m0 0l-4-4m4 4l4-4M4 21h16"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>',
    backspace: '<path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zM18 9l-6 6M12 9l6 6"/>',
    logo: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><circle cx="12" cy="10" r="2"/><path d="M12 12v4"/>',
    alert: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    repeat: '<path d="M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3"/>',
    unlock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    star: '<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
    external: '<path d="M7 17L17 7M8 7h9v9"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    eyeoff: '<path d="M17.9 17.9A10.9 10.9 0 0 1 12 20c-7 0-11-8-11-8a18.5 18.5 0 0 1 5.1-5.9M9.9 4.2A9.1 9.1 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.2 3.2M14.1 14.1a3 3 0 1 1-4.2-4.2M1 1l22 22"/>'
};
const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ''}</svg>`;

/* ---------- small helpers ---------- */
const hue = (name) => { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
const initial = (name) => (String(name).trim()[0] || '?').toUpperCase();
const avatar = (name) => `<span class="av" style="--h:${hue(name)}">${esc(initial(name))}</span>`;

function hostOf(url) {
    if (!url) return '';
    try { return new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url).hostname.replace(/^www\./, ''); } catch (e) { return url; }
}

/* ---------- where "Open login" goes ----------
   Handles the odd addresses phones and Chrome save: app logins (android://...@com.facebook.katana/),
   addresses typed without ".com", and items that have no address at all but a well-known name. */
const KNOWN_LOGINS = {
    facebook: 'https://www.facebook.com/login', instagram: 'https://www.instagram.com/accounts/login/', whatsapp: 'https://web.whatsapp.com/',
    messenger: 'https://www.messenger.com/login', google: 'https://accounts.google.com/signin', gmail: 'https://accounts.google.com/signin',
    youtube: 'https://accounts.google.com/signin', twitter: 'https://x.com/login', linkedin: 'https://www.linkedin.com/login',
    netflix: 'https://www.netflix.com/login', spotify: 'https://accounts.spotify.com/login', amazon: 'https://www.amazon.com/ap/signin',
    microsoft: 'https://login.live.com', outlook: 'https://login.live.com', apple: 'https://appleid.apple.com/sign-in', icloud: 'https://www.icloud.com',
    paypal: 'https://www.paypal.com/signin', github: 'https://github.com/login', reddit: 'https://www.reddit.com/login', tiktok: 'https://www.tiktok.com/login',
    snapchat: 'https://accounts.snapchat.com/accounts/login', discord: 'https://discord.com/login', steam: 'https://store.steampowered.com/login',
    dropbox: 'https://www.dropbox.com/login', pinterest: 'https://www.pinterest.com/login', twitch: 'https://www.twitch.tv/login',
    samsung: 'https://account.samsung.com', telegram: 'https://web.telegram.org', ebay: 'https://signin.ebay.com', uber: 'https://auth.uber.com/login'
};
const brandKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const androidPackage = (url) => { const m = /^android(?:app)?:\/\/(?:.*@)?([a-z0-9_.]+)/i.exec(String(url || '').trim()); return m ? m[1].toLowerCase() : ''; };
function findKnown(s) {
    const k = brandKey(s);
    if (!k) return '';
    if (KNOWN_LOGINS[k]) return KNOWN_LOGINS[k];
    const hit = Object.keys(KNOWN_LOGINS).find((name) => name.length >= 5 && k.includes(name));
    return hit ? KNOWN_LOGINS[hit] : '';
}

// Returns a real web address to open for an item, or '' if we cannot work one out
function loginUrlFor(c) {
    const raw = String(c.url || '').trim();
    const pkg = androidPackage(raw);
    if (raw && !pkg) {
        let u = raw.replace(/\s+/g, '');
        if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
        try {
            const x = new URL(u);
            if (!x.hostname.includes('.') && x.hostname !== 'localhost') x.hostname += '.com'; // "facebook" -> facebook.com
            return x.href;
        } catch (e) { return ''; }
    }
    const parts = pkg.split('.'); // com.facebook.katana -> "facebook"
    const known = findKnown(parts[1]) || findKnown(c.site_name);
    if (known) return known;
    return pkg && parts.length >= 2 && /^(com|org|net|io|co|app)$/.test(parts[0]) ? `https://www.${parts[1]}.${parts[0]}/` : '';
}

function displayName(c) {
    const generic = ['sign up', 'signup', 'account', 'login', 'signin', 'register', 'home', 'portal', 'auth'];
    const n = (c.site_name || '').trim();
    if (n && !generic.includes(n.toLowerCase()) && !n.startsWith('http')) return n;
    try {
        const host = new URL(loginUrlFor(c)).hostname.replace(/^www\./, '');
        const parts = host.split('.');
        const brand = parts.length >= 2 ? parts[parts.length - 2] : host;
        return brand.charAt(0).toUpperCase() + brand.slice(1);
    } catch (e) {
        return n || 'Untitled';
    }
}

function changeUrl(url) {
    try { return new URL(url.startsWith('http') ? url : 'https://' + url).origin + '/settings'; } catch (e) { return url; }
}

function strength(pw) {
    let pool = 0;
    if (/[a-z]/.test(pw)) pool += 26;
    if (/[A-Z]/.test(pw)) pool += 26;
    if (/\d/.test(pw)) pool += 10;
    if (/[^A-Za-z0-9]/.test(pw)) pool += 32;
    const bits = pw.length * Math.log2(pool || 1);
    const score = bits < 28 ? 0 : bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
    return { score, bits, label: ['Very weak', 'Weak', 'Okay', 'Strong', 'Excellent'][score] };
}

function meter(barId, labelId, pw) {
    const s = strength(pw);
    const colors = ['#f26d6d', '#f2894d', '#f2b441', '#7bd36b', '#3ccf91'];
    const bar = $(barId);
    bar.style.width = pw ? (s.score + 1) * 20 + '%' : '0';
    bar.style.background = colors[s.score];
    $(labelId).textContent = pw ? s.label : '';
}

function showMsg(text, kind = 'err') {
    const m = $('authMsg');
    m.textContent = text || '';
    m.className = 'msg' + (text ? ' ' + kind : '');
}

// ringSeconds: show a countdown ring for that many seconds (used while a copied password is on the clipboard)
let toastTimer;
function toast(text, ringSeconds) {
    const t = $('toast');
    t.innerHTML = (ringSeconds ? `<svg class="tring" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" style="animation-duration:${ringSeconds}s"></circle></svg>` : '') + '<span></span>';
    t.lastChild.textContent = text;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ringSeconds ? ringSeconds * 1000 : Math.min(9000, Math.max(3200, text.length * 55)));
}

/* ---------- theme (light by default; saved on this computer, not inside the vault, so the sign-in screen can use it too) ---------- */
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
function getTheme() {
    try { return localStorage.getItem('pk-theme') || 'light'; } catch (e) { return 'light'; }
}
function applyTheme(pref) {
    const dark = pref === 'dark' || (pref === 'system' && darkQuery.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}
function setTheme(pref) {
    try { localStorage.setItem('pk-theme', pref); } catch (e) { /* not saved, still applied for this session */ }
    applyTheme(pref);
    renderThemeSeg();
}
darkQuery.addEventListener('change', () => { if (getTheme() === 'system') applyTheme('system'); });

function reportError(e) {
    console.error(e);
    const msg = (e && e.message) || String(e);
    if (!$('lock').hidden) showMsg(msg);
    else toast('Something went wrong: ' + msg);
}

/* =====================================================================
   LOCK SCREEN
   ===================================================================== */
function setDoorAvatar(name) {
    const av = $('doorAv');
    if (name) av.textContent = initial(name); else av.innerHTML = icon('lock');
    av.style.setProperty('--h', name ? hue(name) : 220);
}
function bad() {
    const c = $('lockCard');
    c.classList.add('shake');
    setTimeout(() => c.classList.remove('shake'), 450);
}
function buildKeypad() {
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'];
    $('keypad').innerHTML = keys.map((k) => k === '' ? '<span></span>'
        : k === 'back' ? `<button data-act="pin-key" data-key="back" aria-label="Delete">${icon('backspace')}</button>`
        : `<button data-act="pin-key" data-key="${k}">${k}</button>`).join('');
}

function showPanel(name) {
    $('panelCreate').hidden = name !== 'create';
    $('panelPin').hidden = name !== 'pin';
    $('panelPass').hidden = name !== 'pass';
    showMsg('');
    const st = S.status || {};
    if (name === 'pin') {
        S.pinBuf = '';
        S.pinLen = st.pinLength || 4;
        $('pinTitle').textContent = `Welcome back, ${st.profileName}`;
        $('pinDots').innerHTML = '<i></i>'.repeat(S.pinLen);
    } else if (name === 'pass') {
        $('passTitle').textContent = `Welcome back, ${st.profileName}`;
        $('usePinLink').hidden = !st.pinEnabled;
        setTimeout(() => $('lpPass').focus(), 50);
    } else {
        wizGo(1);
    }
}

function route() {
    const st = S.status;
    if (!st.exists) { setDoorAvatar(''); return showPanel('create'); }
    setDoorAvatar(st.profileName);
    showPanel(st.pinEnabled ? 'pin' : 'pass');
}

/* --- create-profile wizard --- */
function wizGo(n) {
    S.wizard = n;
    [1, 2, 3].forEach((i) => { $('wz' + i).hidden = i !== n; });
    document.querySelectorAll('#wzDots i').forEach((d, i) => d.classList.toggle('on', i < n));
    showMsg('');
    setTimeout(() => { const f = $(['', 'cpName', 'cpPass', 'cpPin'][n]); if (f) f.focus(); }, 50);
}

function wizNext() {
    if (S.wizard === 1) {
        const name = $('cpName').value.trim();
        if (!name) return showMsg('Give your profile a name.');
        setDoorAvatar(name);
        wizGo(2);
    } else if (S.wizard === 2) {
        const p1 = $('cpPass').value;
        if (p1.length < 10) return showMsg('Use at least 10 characters.');
        if (p1 !== $('cpPass2').value) return showMsg('The two passwords do not match.');
        wizGo(3);
    }
}

async function finishCreate(withPin) {
    const name = $('cpName').value.trim();
    const password = $('cpPass').value;
    const pin = withPin ? $('cpPin').value.trim() : '';
    if (withPin) {
        if (!/^\d{4,8}$/.test(pin)) return showMsg('A PIN must be 4 to 8 digits.');
        if (!S.status.pinSupported) return showMsg('PIN unlock needs your computer\u2019s secure keychain, which is not available here. You can skip it.');
    }
    S.busy = true;
    showMsg('Building your vault\u2026', 'info');
    const res = await api.createProfile({ name, password, pin: pin || undefined });
    S.busy = false;
    if (!res.ok) return showMsg(res.error || 'Could not create your profile.');
    ['cpPass', 'cpPass2', 'cpPin'].forEach((id) => { $(id).value = ''; });
    await enter();
}

/* --- PIN + password sign-in --- */
function pinPress(k) {
    if (S.busy) return;
    if (k === 'back') S.pinBuf = S.pinBuf.slice(0, -1);
    else if (/^\d$/.test(k) && S.pinBuf.length < S.pinLen) S.pinBuf += k;
    document.querySelectorAll('#pinDots i').forEach((d, i) => d.classList.toggle('on', i < S.pinBuf.length));
    if (S.pinBuf.length === S.pinLen) submitPin();
}

async function submitPin() {
    S.busy = true;
    const res = await api.unlockPin(S.pinBuf);
    S.busy = false;
    if (res.ok) return enter();

    S.pinBuf = '';
    document.querySelectorAll('#pinDots i').forEach((d) => d.classList.remove('on'));
    bad();
    if (res.locked || res.unavailable) {
        S.status.pinEnabled = false;
        showPanel('pass');
        showMsg(res.locked ? 'Too many wrong PINs. PIN unlock is switched off. Sign in with your password.' : 'PIN unlock is not available right now. Sign in with your password.');
    } else if (res.error) {
        showMsg(res.error);
    } else {
        showMsg(`Wrong PIN. ${res.remaining} attempt${res.remaining === 1 ? '' : 's'} left.`);
    }
}

async function submitPassword() {
    if (S.busy) return;
    const pw = $('lpPass').value;
    if (!pw) return showMsg('Enter your account password.');
    S.busy = true;
    showMsg('Unlocking\u2026', 'info');
    const res = await api.unlockPassword(pw);
    S.busy = false;
    if (res.ok) { $('lpPass').value = ''; return enter(); }
    bad();
    showMsg(res.error || 'That password is not correct.');
}

/* --- entering and leaving the vault --- */
async function enter() {
    const d = await api.getData();
    if (!d.ok) return showMsg(d.error || 'Could not open the vault.');
    S.profile = d.profile;
    S.creds = d.credentials;
    S.settings = d.settings;
    S.autotype = d.autotype;
    const resume = S.resume; // where you were when it locked, if anywhere
    S.resume = null;
    S.audit = null; S.auditAt = null; S.auditFailed = 0; S.hFilter = 'all'; S.revealed.clear();
    S.filter = 'all'; S.query = ''; $('search').value = '';
    const st = await api.status();
    if (st.ok) S.status = st;

    $('lock').classList.add('leaving');
    await sleep(250);
    $('lock').hidden = true;
    $('lock').classList.remove('leaving');
    $('app').hidden = false;
    if (resume && S.settings.resumeAfterLock !== false) applyResume(resume);
    else { go('vault'); document.querySelector('main').scrollTop = 0; }
    armIdle();
}

// What you were doing when the vault locked: the page, filters, search, scroll position, and any item or
// password change you had open, unsaved typing included. Kept in memory only (never written to disk) and
// used once, right after you unlock.
function captureResume() {
    if (S.settings.resumeAfterLock === false || $('app').hidden) return null;
    const r = {
        view: S.view, filter: S.filter, query: S.query, hFilter: S.hFilter, authTab: S.authTab, mvFilter: S.mvFilter,
        scroll: document.querySelector('main').scrollTop,
        audit: S.audit ? { results: S.audit, at: S.auditAt, failed: S.auditFailed, count: S.creds.length } : null
    };
    if (!$('drawer').hidden) r.drawer = { editing: S.editing, editFav: S.editFav, fields: Object.fromEntries(DRAWER_FIELDS.map((id) => [id, $(id).value])) };
    if (!$('changeDlg').hidden) r.change = { i: CG.i, pw: CG.pw };
    return r;
}

function applyResume(r) {
    S.filter = r.filter; S.query = r.query; S.hFilter = r.hFilter; S.authTab = r.authTab; S.mvFilter = r.mvFilter;
    $('search').value = r.query;
    if (r.audit && r.audit.count === S.creds.length) { S.audit = r.audit.results; S.auditAt = r.audit.at; S.auditFailed = r.audit.failed; }
    go(r.view);
    if (r.drawer && (r.drawer.editing < 0 || S.creds[r.drawer.editing])) {
        openDrawer(r.drawer.editing);
        DRAWER_FIELDS.forEach((id) => { $(id).value = r.drawer.fields[id]; });
        S.editFav = r.drawer.editFav;
        renderDrawerStar();
        updateDrawerLive();
    }
    if (r.change && S.creds[r.change.i]) startChange(r.change.i, r.change.pw).catch(reportError);
    requestAnimationFrame(() => { document.querySelector('main').scrollTop = r.scroll; });
}

async function goLock(message, forget) {
    clearTimeout(idleTimer);
    if (!$('app').hidden) S.resume = forget ? null : captureResume(); // (already locked: keep what was captured the first time)
    try { await api.lock(); } catch (e) { console.error(e); }
    S.creds = []; S.audit = null; S.auditFailed = 0; S.auditAt = null; S.revealed.clear();
    stopAuthTicker(); S.auth.accounts = []; S.auth.codes = {}; $('authGrid').innerHTML = ''; // no codes stay on screen while locked
    closeDrawer(); closeChange(); closeImport(); closePalette(); closeAuthDlg(); closeAuthEdit();
    $('grid').innerHTML = '';
    $('app').hidden = true;
    $('lock').hidden = false;
    $('lpPass').value = '';
    const st = await api.status();
    if (st.ok) S.status = st;
    route();
    if (message) showMsg(message, 'info');
}

let idleTimer;
let lastArm = 0;
function armIdle() {
    lastArm = Date.now();
    clearTimeout(idleTimer);
    const m = S.settings.autoLockMinutes;
    if (!m || $('app').hidden) return;
    idleTimer = setTimeout(() => goLock('Locked after inactivity.'), m * 60000);
}

/* =====================================================================
   VAULT
   ===================================================================== */
function weakReason(pw) {
    if (pw.length < 8) return `Only ${pw.length} character${pw.length === 1 ? '' : 's'} long. Use at least 12.`;
    const missing = [];
    if (!/[a-z]/.test(pw)) missing.push('lowercase letters');
    if (!/[A-Z]/.test(pw)) missing.push('uppercase letters');
    if (!/\d/.test(pw)) missing.push('numbers');
    if (!/[^A-Za-z0-9]/.test(pw)) missing.push('symbols');
    if (!missing.length) return 'Easy to guess. Make it longer and less predictable.';
    const list = missing.length > 1 ? missing.slice(0, -1).join(', ') + ' and ' + missing[missing.length - 1] : missing[0];
    return `Easy to guess. Try adding ${list}.`;
}

function analyze() {
    const groups = new Map(); // password -> indexes of every item using it
    S.creds.forEach((c, i) => {
        if (!c.password) return;
        if (!groups.has(c.password)) groups.set(c.password, []);
        groups.get(c.password).push(i);
    });
    return S.creds.map((c, i) => {
        const pw = c.password || '';
        const b = S.audit ? S.audit[i] : null;
        const same = pw ? groups.get(pw) : [];
        const weak = !!pw && (pw.length < 8 || strength(pw).score < 2);
        return {
            i,
            weak,
            weakWhy: weak ? weakReason(pw) : '',
            reused: same.length > 1,
            sharedWith: same.filter((j) => j !== i).map((j) => displayName(S.creds[j])),
            breached: !!(b && b.breachCount > 0),
            breachCount: b ? b.breachCount : 0,
            card: !!c.card
        };
    });
}

// What is wrong with one password, in plain words (most serious first). Used by the health page and the item drawer.
function issuesFor(a) {
    const out = [];
    if (a.breached) out.push({ tone: 'red', ic: 'alert', title: `Seen ${a.breachCount.toLocaleString()} times in data breaches`, detail: 'Attackers already know this password. Change it on the website now, and anywhere else you used it.' });
    if (a.reused) {
        const names = a.sharedWith.length > 3 ? a.sharedWith.slice(0, 3).join(', ') + ` and ${a.sharedWith.length - 3} more` : a.sharedWith.join(', ');
        out.push({ tone: 'amber', ic: 'repeat', title: `Reused on ${a.sharedWith.length + 1} accounts`, detail: `Also used for ${names}. If one of these sites is hacked, the others are at risk.` });
    }
    if (a.weak) out.push({ tone: 'amber', ic: 'unlock', title: 'Weak password', detail: a.weakWhy });
    return out;
}

const issueListHtml = (issues) => `<ul class="issues">${issues.map((x) =>
    `<li class="issue ${x.tone}"><span class="issue-ic">${icon(x.ic)}</span><div><b>${esc(x.title)}</b><span>${esc(x.detail)}</span></div></li>`).join('')}</ul>`;

function score(an) {
    if (!an.length) return 100;
    const penalty = an.reduce((s, a) => s + (a.breached ? 1 : a.weak ? 0.8 : a.reused ? 0.6 : 0), 0);
    return Math.max(0, Math.round(100 * (1 - penalty / an.length)));
}

function setRing(boxId, arcId, numId, sc, n) {
    const box = $(boxId);
    box.classList.remove('low', 'mid', 'good');
    box.classList.add(sc >= 80 ? 'good' : sc >= 50 ? 'mid' : 'low');
    $(arcId).style.strokeDashoffset = String(326.7 * (1 - sc / 100));
    $(numId).textContent = n ? String(sc) : '\u2013';
}

function go(view) {
    S.view = view;
    S.revealed.clear(); // passwords shown on the health page hide again when you leave it
    ['vault', 'auth', 'health', 'gen', 'settings'].forEach((v) => { $('view-' + v).hidden = v !== view; });
    document.querySelectorAll('#nav [data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    $('searchWrap').hidden = view !== 'vault';
    $('actVault').hidden = view === 'auth';
    $('actAuth').hidden = view !== 'auth';
    if (view === 'auth') { loadAuth().catch(reportError); startAuthTicker(); } else stopAuthTicker();
    renderHeader();
    if (view === 'vault') renderVault();
    if (view === 'health') renderHealth();
    if (view === 'settings') renderSettings();
    if (view === 'gen' && !G.value) genNew();
}

function render() {
    renderHeader();
    renderVault();
    if (S.view === 'health') renderHealth();
    if (S.view === 'settings') renderSettings();
}

function renderHeader() {
    const n = S.creds.length;
    const na = S.auth.accounts.length;
    $('pageTitle').textContent = { vault: 'Vault', auth: 'Authenticator', health: 'Vault health', gen: 'Password generator', settings: 'Settings' }[S.view];
    $('pageSub').textContent = {
        vault: `${n} item${n === 1 ? '' : 's'}`,
        auth: na ? `${na} account${na === 1 ? '' : 's'} · 2-step codes` : 'Your 2-step codes',
        health: 'Weak, reused and breached passwords',
        gen: 'Create strong, random passwords',
        settings: 'Appearance, security and your data'
    }[S.view];
    $('sideName').textContent = S.profile.name;
    $('sideAv').textContent = initial(S.profile.name);
    $('sideAv').style.setProperty('--h', hue(S.profile.name));
}

function renderVault() {
    const an = analyze();
    const n = S.creds.length;
    const sc = score(an);
    const weak = an.filter((a) => a.weak).length;
    const reused = an.filter((a) => a.reused).length;
    const breached = S.audit ? an.filter((a) => a.breached).length : null;
    const cards = an.filter((a) => a.card).length;

    setRing('scoreBox', 'arc', 'scoreNum', sc, n);
    $('heroTitle').textContent = !n ? 'Your vault is empty' : sc >= 85 ? 'Your vault looks healthy' : sc >= 55 ? 'A few things need attention' : 'Your vault needs attention';
    $('heroSub').textContent = !n ? 'Add your first password, or import a CSV from Chrome.'
        : `${n} item${n === 1 ? '' : 's'} protected \u00b7 ` + (weak + reused ? `${weak} weak, ${reused} reused` : 'no weak or reused passwords');
    $('stats').innerHTML = [['Items', n, ''], ['Weak', weak, weak ? 'warn' : ''], ['Reused', reused, reused ? 'warn' : ''], ['Breached', breached === null ? '\u2013' : breached, breached ? 'bad' : '']]
        .map(([l, v, tone]) => `<div class="stat"><b class="${tone}">${v}</b><span>${l}</span></div>`).join('');
    const favs = S.creds.filter((c) => c.favorite).length;
    $('chips').innerHTML = [['all', 'All', n], ['fav', 'Favorites', favs], ['weak', 'Weak', weak], ['reused', 'Reused', reused], ['breached', 'Breached', breached || 0], ['cards', 'Cards', cards]]
        .map(([f, l, c]) => `<button class="chip ${S.filter === f ? 'on' : ''}" data-act="filter" data-f="${f}">${l}<small>${c}</small></button>`).join('');
    renderGrid(an);
}

function cardHtml({ c, i, a }) {
    const name = displayName(c);
    const lu = loginUrlFor(c);
    return `<article class="item" data-act="open" data-i="${i}" tabindex="0">
        <div class="item-top">${avatar(name)}<div class="item-id"><h3>${esc(name)}</h3><p>${lu ? `<button class="hostlink" data-act="login" data-i="${i}" title="Open the login page">${esc(hostOf(lu))}</button>` : 'No website'}</p></div></div>
        <div class="item-user">${esc(c.username || '\u2013')}</div>
        <div class="item-badges">${a.breached ? '<span class="b red">Breached</span>' : ''}${a.reused ? '<span class="b amber">Reused</span>' : ''}${a.weak ? '<span class="b amber">Weak</span>' : ''}${c.card ? '<span class="b">Card</span>' : ''}</div>
        <div class="item-btns">
            <button class="icon star ${c.favorite ? 'on' : ''}" data-act="fav" data-i="${i}" title="${c.favorite ? 'Remove from favorites' : 'Add to favorites'}" aria-label="${c.favorite ? 'Remove from favorites' : 'Add to favorites'}">${icon('star')}</button>
            <button class="icon" data-act="copy-user" data-i="${i}" title="Copy username" aria-label="Copy username">${icon('user')}</button>
            <button class="icon" data-act="copy-pass" data-i="${i}" title="Copy password" aria-label="Copy password">${icon('key')}</button>
            ${lu ? `<button class="primary sm" data-act="login" data-i="${i}" title="Open the login page for ${esc(hostOf(lu))}">Open login${icon('external')}</button>` : ''}
        </div>
    </article>`;
}

function renderGrid(an = analyze()) {
    const q = S.query.trim().toLowerCase();
    const rows = S.creds.map((c, i) => ({ c, i, a: an[i] })).filter(({ c, a }) => {
        if (S.filter === 'weak' && !a.weak) return false;
        if (S.filter === 'reused' && !a.reused) return false;
        if (S.filter === 'breached' && !a.breached) return false;
        if (S.filter === 'cards' && !a.card) return false;
        if (S.filter === 'fav' && !c.favorite) return false;
        if (!q) return true;
        return [c.site_name, c.username, c.url, c.phone, c.location, displayName(c)].some((v) => v && String(v).toLowerCase().includes(q));
    }).sort((x, y) => (y.c.favorite ? 1 : 0) - (x.c.favorite ? 1 : 0)); // favorites first, otherwise the order you added them
    $('grid').innerHTML = rows.length
        ? '<div class="list-head"><span>Name</span><span>Username</span><span>Status</span><span></span></div>' + rows.map(cardHtml).join('')
        : S.creds.length
            ? `<div class="empty"><div class="empty-ic">${icon('search')}</div><h3>No matching items</h3><p>Try a different search or filter.</p></div>`
            : `<div class="empty"><div class="empty-ic">${icon('key')}</div><h3>No items yet</h3><p>Add your first password, or import them from Chrome.</p>
                <div class="empty-actions"><button class="primary" data-act="new">${icon('plus')}New item</button><button class="ghost" data-act="import">${icon('download')}Import</button></div></div>`;
}

/* --- saving --- */
async function reload() {
    const d = await api.getData();
    if (d.ok) { S.creds = d.credentials; S.settings = d.settings; render(); }
}

async function persist() {
    const res = await api.saveCredentials(S.creds);
    if (!res.ok) {
        toast('Could not save: ' + res.error);
        await reload();
        return false;
    }
    S.audit = null; // breach results no longer line up once items change
    S.auditAt = null; S.auditFailed = 0; S.rev++; S.revealed.clear();
    return true;
}

/* --- copy --- */
async function copyText(text, secret, label) {
    if (!text) return toast('Nothing to copy');
    const res = await api.copy(text, !!secret);
    if (!res.ok) return toast(res.error);
    if (!secret) return toast(`${label || 'Text'} copied`);
    toast(res.seconds ? `${label || 'Password'} copied \u00b7 clears in ${secondsLabel(res.seconds)}` : `${label || 'Password'} copied`, res.seconds);
}
const copyCred = (i, field) => copyText(S.creds[i] && S.creds[i][field], field === 'password', field === 'password' ? 'Password' : 'Username');

/* --- item drawer --- */
function openDrawer(i) {
    S.editing = i;
    S.cardShown = false;
    const c = i >= 0 ? S.creds[i] : {};
    $('dTitle').textContent = i >= 0 ? displayName(c) : 'New item';
    $('dSub').textContent = i >= 0 ? (c.username || 'No username') : 'Saved encrypted on this computer';
    $('dAvatar').innerHTML = avatar(i >= 0 ? displayName(c) : '+');
    $('dName').value = c.site_name || '';
    $('dUrl').value = c.url || '';
    $('dUser').value = c.username || '';
    $('dPass').value = c.password || '';
    $('dPass').type = 'password';
    $('dPass').placeholder = 'Password';
    $('dCard').value = c.card || '';
    $('dPhone').value = c.phone || '';
    $('dLoc').value = c.location || '';
    $('dKeys').value = c.security_keys || '';
    $('dChange').value = c.change_url || (c.url ? changeUrl(c.url) : '');
    $('dDelete').hidden = i < 0;
    S.editFav = !!c.favorite;
    renderDrawerStar();
    $('dLogin').innerHTML = i >= 0 && loginUrlFor(c)
        ? `<div class="signin-box"><button class="primary" data-act="login-site">${icon('external')}Open login page</button>`
          + `<p class="hint">${openHint(c)}${androidPackage(c.url) || !c.url ? ' This item has no web address saved, so we use ' + esc(hostOf(loginUrlFor(c))) + '. Put the right website in the Website box if that is wrong.' : ''}</p></div>`
        : '';
    const issues = i >= 0 ? issuesFor(analyze()[i]) : [];
    $('dIssue').innerHTML = !issues.length ? '' : `<div class="issue-box">${issueListHtml(issues)}`
        + `<button class="primary sm" data-act="change-flow" data-i="${i}">Change password</button>`
        + '<p class="hint">We’ll make a strong new password, open the website for you, and save it once you’ve changed it there.</p></div>';
    S.histShown.clear();
    renderHistory(i >= 0 ? c : {});
    updateDrawerLive();
    $('scrim').hidden = false;
    $('drawer').hidden = false;
    if (i < 0) setTimeout(() => $('dName').focus(), 80);
}

function renderDrawerStar() {
    const b = $('dStar');
    b.classList.toggle('on', !!S.editFav);
    b.title = b.ariaLabel = S.editFav ? 'Remove from favorites' : 'Add to favorites';
}

function closeDrawer() {
    $('dIssue').innerHTML = '';
    $('dLogin').innerHTML = '';
    $('scrim').hidden = true;
    $('drawer').hidden = true;
    DRAWER_FIELDS.forEach((id) => { $(id).value = ''; });
    S.editing = -1;
}

function parseCard(s) {
    const [num = '', exp = ''] = String(s || '').split('|').map((x) => x.trim());
    return { num, exp };
}

function updateCredit() {
    const raw = $('dCard').value.trim();
    $('credit').hidden = !raw;
    if (!raw) return;
    const { num, exp } = parseCard(raw);
    const digits = num.replace(/\D/g, '');
    $('ccNum').textContent = S.cardShown ? (digits.replace(/(.{4})/g, '$1 ').trim() || num)
        : '\u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 ' + (digits.slice(-4) || '\u2022\u2022\u2022\u2022');
    $('ccExp').textContent = exp || 'MM/YY';
    $('ccName').textContent = S.profile.name.toUpperCase();
}

function updateDrawerLive() {
    meter('dMeterBar', 'dMeterLabel', $('dPass').value);
    updateCredit();
}

function scramble(inp) {
    const real = inp.value;
    inp.type = 'text';
    if (!real) return;
    const chars = '!@#$%^&*abcdefghijklmnopqrstuvwxyz0123456789';
    let n = 0;
    const t = setInterval(() => {
        n++;
        const keep = Math.floor(real.length * n / 8);
        inp.value = real.slice(0, keep) + Array.from({ length: real.length - keep }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
        if (n >= 8) { clearInterval(t); inp.value = real; }
    }, 40);
}

async function saveItem() {
    const i = S.editing;
    const url = $('dUrl').value.trim();
    const rec = {
        ...(i >= 0 ? S.creds[i] : {}), // keep any field we don't show, so nothing is lost on edit
        site_name: $('dName').value.trim(),
        url,
        change_url: $('dChange').value.trim() || (url ? changeUrl(url) : ''),
        username: $('dUser').value.trim(),
        password: $('dPass').value,
        card: $('dCard').value.trim(),
        phone: $('dPhone').value.trim(),
        location: $('dLoc').value.trim(),
        security_keys: $('dKeys').value,
        favorite: !!S.editFav
    };
    if (!rec.site_name) return toast('Give this item a name first.');
    const before = i >= 0 ? S.creds[i] : null;
    if (before && before.password && before.password !== rec.password) { // typed a different password by hand: keep the old one in the history too
        rec.history = [{ password: before.password, date: new Date().toISOString() }, ...(before.history || [])].slice(0, 5);
        rec.changed_at = new Date().toISOString();
    }
    if (i >= 0) S.creds[i] = rec; else S.creds.push(rec);
    if (await persist()) { closeDrawer(); render(); toast('Saved'); }
}

async function deleteItem() {
    const i = S.editing;
    if (i < 0 || !confirm('Delete this item? This cannot be undone.')) return;
    S.creds.splice(i, 1);
    if (await persist()) { closeDrawer(); render(); toast('Deleted'); }
}

// Opens the website typed in the drawer (signed in if this item is already saved)
async function openSite() {
    const url = loginUrlFor({ url: $('dUrl').value, site_name: $('dName').value });
    if (!url) return toast('Add the website first.');
    const res = S.editing >= 0 ? await signIn(S.editing, url) : await api.openExternal(url);
    if (!res.ok) toast(res.error || 'Could not open that page.');
}

/* --- previous passwords (kept when a password is changed, in case a website did not accept the new one) --- */
function renderHistory(c) {
    const h = (c && c.history) || [];
    $('dHistory').innerHTML = !h.length ? '' : '<label>Previous passwords</label><ul class="history">' + h.map((x, n) => {
        const shown = S.histShown.has(n);
        const when = new Date(x.date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
        return `<li><span class="hint">${esc(when)}</span><code class="${shown ? '' : 'masked'}">${shown ? esc(x.password) : '•'.repeat(10)}</code>
            <button class="icon" data-act="hist-show" data-n="${n}" title="${shown ? 'Hide' : 'Show'}" aria-label="${shown ? 'Hide' : 'Show'}">${icon(shown ? 'eyeoff' : 'eye')}</button>
            <button class="icon" data-act="hist-copy" data-n="${n}" title="Copy" aria-label="Copy">${icon('copy')}</button></li>`;
    }).join('') + '</ul>';
}

/* --- import --- */
function openImport() { $('importDlg').hidden = false; }
function closeImport() { $('importDlg').hidden = true; $('spassPw').value = ''; }

async function finishImport(res, fileAdvice) {
    await reload();
    let filled = false;
    S.creds.forEach((c) => { if (!c.change_url && c.url) { c.change_url = changeUrl(c.url); filled = true; } });
    if (filled) await persist();
    render();
    alert(`Imported ${res.count} password${res.count === 1 ? '' : 's'}` + (res.skipped ? ` (${res.skipped} duplicates skipped)` : '') + '.\n\n' + fileAdvice);
}

async function importCsv() {
    const res = await api.importChrome();
    if (!res.ok) {
        if (res.message !== 'Cancelled') toast(res.error || res.message || 'Import failed.');
        return;
    }
    closeImport();
    await finishImport(res, 'Delete the exported CSV file now: it holds your passwords in plain text.');
}

async function importSpass() {
    const pw = $('spassPw').value;
    if (!pw) return toast('Type the password you chose when you exported from Samsung Pass.');
    const res = await api.importSpass(pw);
    if (!res.ok) {
        if (res.message !== 'Cancelled') toast(res.error || res.message || 'Import failed.');
        return;
    }
    closeImport();
    await finishImport(res, 'You can delete the Samsung Pass export file now. It is only protected by the password you chose for it.');
}

/* =====================================================================
   SIGN IN, FAVORITES, QUICK LAUNCH
   ===================================================================== */
const secondsLabel = (s) => s >= 60 ? s / 60 + ' min' : s + 's';
const usesWindow = () => S.settings.openIn === 'window';

// The small hint shown under the "Open login page" button
function openHint(c) {
    if (usesWindow()) return c.password ? 'Opens in a PassKeeper window and fills in your username and password. Then press the site’s sign-in button.' : 'Opens in a PassKeeper window.';
    return S.settings.copyOnOpen !== false && c.password ? 'Opens in your browser and copies your password, so you can paste it into the site.' : 'Opens in your browser.';
}

// Opens an item's login page. Default: your normal browser, with the password copied ready to paste.
// Optional (Settings): PassKeeper's own private window, which fills in the login itself.
async function signIn(i, urlOverride) {
    const c = S.creds[i];
    const url = urlOverride || (c && loginUrlFor(c));
    if (!c || !url) return toast('Add a website to this item first.');
    const name = displayName(c);

    if (usesWindow()) {
        toast(c.password ? `Opening ${name}. Your login will be filled in.` : `Opening ${name}…`);
        const res = await api.openLogin({ url, index: i });
        if (!res.ok) toast(res.error || 'Could not open that page.');
        return res;
    }

    const res = await api.openExternal(url);
    if (!res.ok) { toast(res.error || 'Could not open your browser.'); return res; }
    if (S.settings.copyOnOpen !== false && c.password) {
        const cp = await api.copy(c.password, true);
        if (cp.ok) toast(`Opened ${name}. Password copied: paste it on the site.` + (cp.seconds ? ` (clears in ${secondsLabel(cp.seconds)})` : ''), cp.seconds);
    } else {
        toast(`Opened ${name} in your browser.`);
    }
    return res;
}

async function toggleFav(i) {
    const c = S.creds[i];
    if (!c) return;
    c.favorite = !c.favorite;
    const res = await api.saveCredentials(S.creds); // saved directly: marking a favorite does not change any password, so breach results stay valid
    if (!res.ok) { c.favorite = !c.favorite; return toast('Could not save: ' + res.error); }
    render();
    toast(c.favorite ? `${displayName(c)} added to favorites` : `${displayName(c)} removed from favorites`);
}

const P = { sel: 0, rows: [] };

function openPalette() {
    if (!S.creds.length) return toast('Add some items first, then you can launch them from here.');
    $('palette').hidden = false;
    $('palInput').value = '';
    P.sel = 0;
    renderPalette();
    $('palInput').focus();
}
function closePalette() { $('palette').hidden = true; }

function renderPalette() {
    const q = $('palInput').value.trim().toLowerCase();
    P.rows = S.creds.map((c, i) => ({ c, i }))
        .filter(({ c }) => !q || [c.site_name, c.url, c.username, displayName(c)].some((v) => v && String(v).toLowerCase().includes(q)))
        .sort((x, y) => (y.c.favorite ? 1 : 0) - (x.c.favorite ? 1 : 0) || displayName(x.c).localeCompare(displayName(y.c)))
        .slice(0, 8);
    P.sel = Math.min(P.sel, Math.max(0, P.rows.length - 1));
    $('palList').innerHTML = P.rows.length ? P.rows.map(({ c, i }, n) => `<button class="pal-item ${n === P.sel ? 'sel' : ''}" data-act="pal-pick" data-i="${i}" data-n="${n}">
            ${avatar(displayName(c))}
            <span class="grow"><b>${esc(displayName(c))}</b><small>${esc(c.username || 'No username')} · ${esc(hostOf(loginUrlFor(c)) || 'no website')}</small></span>
            ${c.favorite ? `<span class="star-on">${icon('star')}</span>` : ''}
            <span class="go">${loginUrlFor(c) ? 'Open login' : 'Open'}${icon(loginUrlFor(c) ? 'external' : 'key')}</span></button>`).join('')
        : '<div class="pal-empty">No matching sites.</div>';
    const sel = $('palList').querySelector('.sel');
    if (sel) sel.scrollIntoView({ block: 'nearest' });
}

function palettePick(i) {
    closePalette();
    const c = S.creds[i];
    if (c && loginUrlFor(c)) signIn(i).catch(reportError); else openDrawer(i);
}

/* --- guided "change password": new password on the clipboard, open the site, then save once the site accepted it --- */
const CG = { i: -1, pw: '', shown: false };

function renderChange() {
    const el = $('cgPass');
    el.textContent = CG.shown ? CG.pw : '•'.repeat(20);
    el.classList.toggle('masked', !CG.shown);
}

async function newChangePassword() {
    const r = await api.generate({ length: 20 });
    if (!r.ok) return toast(r.error);
    CG.pw = r.password;
    renderChange();
}

async function startChange(i, restorePw) { // restorePw: put the dialog back exactly as it was (after the vault locked)
    const c = S.creds[i];
    if (!c) return;
    closeDrawer();
    CG.i = i;
    CG.shown = false;
    $('cgTitle').textContent = `Change password for ${displayName(c)}`;
    const lu = loginUrlFor(c);
    $('cgOpenBtn').innerHTML = lu ? `<button class="ghost" data-act="cg-open">${icon('external')}Open login page</button>` : '';
    $('cgOpenNote').textContent = !lu ? 'This item has no website saved, so open the site yourself.'
        : usesWindow() ? 'Opens a PassKeeper window and signs in with your current password.'
        : S.settings.copyOnOpen !== false && c.password ? 'Opens in your browser and copies your current password. Paste it to sign in.' : 'Opens in your browser. Sign in with your current password.';
    $('changeDlg').hidden = false;
    if (restorePw) { CG.pw = restorePw; renderChange(); } else await newChangePassword();
}

function closeChange() {
    $('changeDlg').hidden = true;
    CG.i = -1;
    CG.pw = '';
}

async function saveChange() {
    const c = S.creds[CG.i];
    if (!c || !CG.pw) return;
    const now = new Date().toISOString();
    if (c.password) c.history = [{ password: c.password, date: now }, ...(c.history || [])].slice(0, 5); // keep the old one, just in case
    c.password = CG.pw;
    c.changed_at = now;
    const name = displayName(c);
    if (await persist()) { closeChange(); render(); toast(`New password saved for ${name}`); }
}

/* =====================================================================
   AUTHENTICATOR (2-step codes)
   The app computes the codes; this page only receives the code that is showing right now, never the secret key.
   ===================================================================== */
const RING = 94.25; // circumference of the countdown ring

function formatCode(code) {
    const half = Math.ceil(code.length / 2);
    return code.slice(0, half) + ' ' + code.slice(half);
}

async function refreshCodes() {
    if (!S.auth.accounts.length) { S.auth.codes = {}; return; }
    const r = await api.totpCodes();
    if (r.ok) S.auth.codes = r.codes;
}

async function loadAuth() {
    const r = await api.totpList();
    if (r.ok) S.auth.accounts = r.accounts;
    await refreshCodes();
    renderAuth();
    renderMove();
    renderAuthTab();
    renderHeader();
}

/* ---------- "Move my accounts": a checklist for re-adding your 2-step codes here, site by site ---------- */
// Where each well-known site keeps its two-step settings (pages can move: if one does not land right, the hint says what to look for)
const SECURITY_PAGES = {
    google: 'https://myaccount.google.com/signinoptions/two-step-verification', gmail: 'https://myaccount.google.com/signinoptions/two-step-verification',
    microsoft: 'https://account.microsoft.com/security', outlook: 'https://account.microsoft.com/security', hotmail: 'https://account.microsoft.com/security',
    github: 'https://github.com/settings/security', dropbox: 'https://www.dropbox.com/account/security', linkedin: 'https://www.linkedin.com/psettings/two-step-verification',
    paypal: 'https://www.paypal.com/myaccount/security/', apple: 'https://appleid.apple.com/account/manage', icloud: 'https://appleid.apple.com/account/manage',
    facebook: 'https://accountscenter.facebook.com/password_and_security', instagram: 'https://accountscenter.instagram.com/password_and_security',
    amazon: 'https://www.amazon.com/a/settings/approval', twitter: 'https://x.com/settings/security', discord: 'https://discord.com/login'
};
function securityUrlFor(c) {
    const key = brandKey(displayName(c));
    const brand = brandKey((hostOf(loginUrlFor(c)).split('.').slice(-2, -1)[0]) || '');
    const hit = [key, brand].map((k) => SECURITY_PAGES[k] || Object.keys(SECURITY_PAGES).filter((n) => n.length >= 5 && k.includes(n)).map((n) => SECURITY_PAGES[n])[0]).find(Boolean);
    return hit || '';
}

// Is there already an Authenticator account in PassKeeper for this item?
function hasCodes(c) {
    const nk = brandKey(displayName(c));
    const hb = brandKey(hostOf(loginUrlFor(c)).split('.').slice(-2, -1)[0] || '');
    return S.auth.accounts.some((a) => {
        const ik = brandKey(a.issuer || '');
        if (ik.length < 3) return false;
        return nk === ik || hb === ik || (nk.length >= 4 && (nk.includes(ik) || ik.includes(nk))) || (hb.length >= 4 && (hb.includes(ik) || ik.includes(hb)));
    });
}

// 'moved' (you ticked it), 'auto' (codes found in PassKeeper), 'none' (this site has no 2-step), or 'todo'
function twofaStatus(c) {
    if (c.twofa === 'none') return 'none';
    if (c.twofa === 'moved') return 'moved';
    return hasCodes(c) ? 'auto' : 'todo';
}

function renderAuthTab() {
    const todo = S.creds.filter((c) => twofaStatus(c) === 'todo').length;
    document.querySelectorAll('#authTabs [data-v]').forEach((b) => {
        b.classList.toggle('on', b.dataset.v === S.authTab);
        if (b.dataset.v === 'codes') b.textContent = `My codes${S.auth.accounts.length ? ' (' + S.auth.accounts.length + ')' : ''}`;
        else b.textContent = todo ? `Move my accounts (${todo} to do)` : 'Move my accounts';
    });
    $('authCodes').hidden = S.authTab !== 'codes';
    $('authMove').hidden = S.authTab !== 'move';
    $('actAuth').hidden = S.view !== 'auth';
}

function moveRowHtml({ c, i, st }) {
    const name = displayName(c);
    const lu = loginUrlFor(c);
    const sec = securityUrlFor(c);
    const badge = st === 'todo' ? '' : st === 'none' ? '<span class="b">Not using 2-step</span>'
        : `<span class="b ok">${st === 'auto' ? 'Codes are in PassKeeper' : 'Moved'}</span>`;
    const actions = st === 'todo'
        ? (lu ? `<button class="primary sm" data-act="mv-open" data-i="${i}" title="Open ${esc(hostOf(sec || lu))} and copy your password">Open security page${icon('external')}</button>` : '')
          + `<button class="ghost sm" data-act="mv-done" data-i="${i}">Mark as moved</button><button class="linkbtn" data-act="mv-none" data-i="${i}">No 2-step</button>`
        : st === 'auto' ? '' : `<button class="linkbtn" data-act="mv-undo" data-i="${i}">Undo</button>`;
    const note = st === 'todo' && lu && !sec ? '<small class="mv-note">Opens the login page. Then look in the site’s settings for “two-step” or “authenticator app”.</small>' : '';
    return `<article class="mv-row"><div class="mv-main">${avatar(name)}<div class="grow"><h4>${esc(name)}</h4><p>${esc(hostOf(lu) || 'No website saved')}</p>${note}</div></div>
        <div class="mv-actions">${badge}${actions}</div></article>`;
}

function renderMove() {
    const rows = S.creds.map((c, i) => ({ c, i, st: twofaStatus(c) }));
    const n = { todo: 0, moved: 0, none: 0 };
    rows.forEach((r) => { n[r.st === 'auto' ? 'moved' : r.st]++; });
    const relevant = n.todo + n.moved;
    const pct = relevant ? Math.round(100 * n.moved / relevant) : 0;
    const f = S.mvFilter;
    const shown = rows.filter((r) => (f === 'todo' ? r.st === 'todo' : f === 'moved' ? (r.st === 'moved' || r.st === 'auto') : r.st === 'none'))
        .sort((x, y) => (y.c.favorite ? 1 : 0) - (x.c.favorite ? 1 : 0) || displayName(x.c).localeCompare(displayName(y.c)));
    const empty = !S.creds.length ? ['Nothing to move yet', 'Add your accounts to the Vault first, and they will show up here as a checklist.']
        : f === 'todo' ? ['All done', 'Every account is either moved or marked as not using 2-step.']
        : f === 'moved' ? ['Nothing moved yet', 'Accounts you move will be listed here.'] : ['Nothing here', 'Accounts you mark as not using 2-step will be listed here.'];

    $('authMove').innerHTML = `
        <div class="panel mv-intro">
            <h2>Move your accounts from Microsoft Authenticator</h2>
            <p class="sub">Microsoft&rsquo;s app can&rsquo;t export your codes, so each account is set up again, from this computer. Your phone is only needed to read a code when a site asks you to sign in.</p>
            <ol class="mv-steps">
                <li><span class="step-n">1</span><div><b>Open its security page</b><p>We copy your password. Paste it to sign in.</p></div></li>
                <li><span class="step-n">2</span><div><b>Choose &ldquo;authenticator app&rdquo;</b><p>On Microsoft sites pick &ldquo;a different authenticator app&rdquo;. A QR code appears.</p></div></li>
                <li><span class="step-n">3</span><div><b>Scan it here</b><p>Press the button below, then type the 6-digit code to confirm.</p></div></li>
            </ol>
            <div class="mv-progress"><div class="mv-bar" aria-hidden="true"><b style="width:${pct}%"></b></div><span>${n.moved} of ${relevant} moved</span></div>
            <div class="mv-cta"><button class="primary" data-act="auth-open-add">${icon('search')}Scan a QR code now</button>
                <span class="hint">Keep the Microsoft app on your phone until everything works. While a QR code is showing you can scan it with your phone too, so both show the same codes.</span></div>
        </div>
        <div class="chips mv-filters">${[['todo', 'To do', n.todo], ['moved', 'Moved', n.moved], ['none', 'Not using 2-step', n.none]]
            .map(([k, l, c]) => `<button class="chip ${f === k ? 'on' : ''}" data-act="mv-filter" data-f="${k}">${l}<small>${c}</small></button>`).join('')}</div>
        <div class="mv-list">${shown.length ? shown.map(moveRowHtml).join('')
            : `<div class="panel empty"><div class="empty-ic">${icon('check')}</div><h3>${empty[0]}</h3><p>${empty[1]}</p></div>`}</div>`;
}

async function setTwofa(i, value) {
    const c = S.creds[i];
    if (!c) return;
    const before = c.twofa;
    if (value) c.twofa = value; else delete c.twofa;
    const res = await api.saveCredentials(S.creds); // saved directly: this does not change any password, so breach results stay valid
    if (!res.ok) { if (before) c.twofa = before; else delete c.twofa; return toast('Could not save: ' + res.error); }
    renderMove();
    renderAuthTab();
}

function authCardHtml(a) {
    const c = S.auth.codes[a.id];
    const name = a.issuer || a.account || 'Account';
    return `<article class="acard" data-id="${esc(a.id)}">
        <div class="acard-top">${avatar(name)}
            <div class="grow"><h3>${esc(name)}</h3><p>${esc(a.issuer ? a.account : '')}</p></div>
            <button class="icon" data-act="auth-edit" data-id="${esc(a.id)}" title="Edit or remove" aria-label="Edit or remove ${esc(name)}">${icon('gear')}</button></div>
        <button class="code" data-act="auth-copy" data-id="${esc(a.id)}" title="Click to copy this code" aria-label="Copy code for ${esc(name)}">${c ? formatCode(c.code) : '••• •••'}</button>
        <div class="acard-foot">
            <svg class="ring" viewBox="0 0 36 36" aria-hidden="true"><circle class="rt" cx="18" cy="18" r="15"/><circle class="rv" cx="18" cy="18" r="15"/></svg>
            <span class="left"></span><span class="hint grow">Click the code to copy it</span>
        </div></article>`;
}

function renderAuth() {
    const list = S.auth.accounts;
    $('authGrid').innerHTML = list.length ? list.map(authCardHtml).join('')
        : `<div class="empty panel" style="grid-column:1/-1"><div class="empty-ic">${icon('clock')}</div><h3>Keep all your 2-step codes in one place</h3>
            <p>Add the accounts you use with an authenticator app. PassKeeper shows the changing 6-digit codes here, encrypted in your vault.</p>
            <div class="empty-actions"><button class="primary" data-act="auth-open-add">${icon('plus')}Add your first account</button></div></div>`;
    tickAuth();
}

// Runs a few times a second while the tab is open: moves the countdown rings and asks for new codes when they expire
function tickAuth() {
    if (S.view !== 'auth' || $('app').hidden) return stopAuthTicker();
    const now = Date.now();
    let expired = false;
    for (const a of S.auth.accounts) {
        const c = S.auth.codes[a.id];
        const card = c && document.querySelector(`.acard[data-id="${CSS.escape(a.id)}"]`);
        if (!card) continue;
        if (now >= c.validUntil) expired = true;
        const left = Math.max(0, (c.validUntil - now) / 1000);
        card.querySelector('.rv').style.strokeDashoffset = String(RING * (1 - left / c.period));
        card.querySelector('.left').textContent = Math.ceil(left) + 's';
        card.classList.toggle('low', left <= 5);
    }
    if (expired && !S.auth.fetching) {
        S.auth.fetching = true;
        refreshCodes().then(() => { if (S.view === 'auth') document.querySelectorAll('.acard').forEach((card) => {
            const c = S.auth.codes[card.dataset.id];
            if (c) card.querySelector('.code').textContent = formatCode(c.code);
        }); }).catch(console.error).finally(() => { S.auth.fetching = false; });
    }
}
function startAuthTicker() { stopAuthTicker(); S.auth.timer = setInterval(tickAuth, 250); }
function stopAuthTicker() { clearInterval(S.auth.timer); S.auth.timer = null; }

function openAuthDlg() { $('authDlg').hidden = false; setTimeout(() => $('aIssuer').focus(), 60); }
function closeAuthDlg() {
    $('authDlg').hidden = true;
    ['aIssuer', 'aAccount', 'aSecret'].forEach((id) => { $(id).value = ''; });
}

async function afterAdded(r) {
    closeAuthDlg();
    await loadAuth();
    toast(r.added ? `Added ${r.names.join(', ')}` + (r.skipped ? ` (${r.skipped} already there)` : '') : 'That account was already added.');
}

async function addAuth() {
    const secret = $('aSecret').value.trim();
    const issuer = $('aIssuer').value.trim(), account = $('aAccount').value.trim();
    if (!secret) return toast('Enter the setup key.');
    if (!/^otpauth/i.test(secret) && !issuer && !account) return toast('Give the account a name, such as Microsoft.');
    const r = await api.totpAdd({ issuer, account, secret });
    if (!r.ok) return toast(r.error);
    await afterAdded(r);
}

async function scanQr(source) {
    const btn = $('scanScreenBtn');
    btn.disabled = true;
    try {
        if (source === 'screen') toast('Looking for a QR code on your screen…');
        const r = await api.totpScan(source);
        if (!r.ok) return toast(r.error || 'Could not scan.');
        if (r.cancelled) return;
        await afterAdded(r);
    } finally {
        btn.disabled = false;
    }
}

function openAuthEdit(id) {
    const a = S.auth.accounts.find((x) => x.id === id);
    if (!a) return;
    S.auth.editing = id;
    $('eIssuer').value = a.issuer;
    $('eAccount').value = a.account;
    $('eKey').hidden = true;
    $('eKey').textContent = '';
    $('authEdit').hidden = false;
}
function closeAuthEdit() {
    $('authEdit').hidden = true;
    $('eKey').textContent = '';
    S.auth.editing = '';
}

async function saveAuthEdit() {
    const r = await api.totpUpdate({ id: S.auth.editing, issuer: $('eIssuer').value, account: $('eAccount').value });
    if (!r.ok) return toast(r.error);
    closeAuthEdit();
    await loadAuth();
    toast('Saved');
}

async function deleteAuth() {
    const a = S.auth.accounts.find((x) => x.id === S.auth.editing);
    if (!a) return;
    if (!confirm(`Remove ${a.issuer || a.account || 'this account'}?\n\nOnly do this if you can still sign in to that website another way (a backup code, or another device). Once removed, these codes cannot be recovered from PassKeeper.`)) return;
    const r = await api.totpRemove(a.id);
    if (!r.ok) return toast(r.error);
    closeAuthEdit();
    await loadAuth();
    toast('Removed');
}

/* =====================================================================
   HEALTH, GENERATOR, SETTINGS
   ===================================================================== */
async function runAudit() {
    if (!S.creds.length) return toast('Add some passwords first.');
    if (S.scanning) return;
    const rev = S.rev;
    S.scanning = true;
    renderHealth();
    try {
        const res = await api.audit();
        if (!res.ok) return toast(res.error || 'The breach check failed.');
        if (rev !== S.rev) return; // items changed while checking: these results no longer line up
        S.audit = res.results;
        S.auditAt = new Date();
        S.auditFailed = res.results.filter((r) => r.error).length;
    } finally {
        S.scanning = false;
        render();
    }
}

const HEALTH_FILTERS = {
    all: 'Passwords that need attention',
    breached: 'Compromised passwords',
    reused: 'Reused passwords',
    weak: 'Weak passwords'
};

function renderHealth() {
    const an = analyze();
    const n = S.creds.length;
    setRing('hScoreBox', 'hArc', 'hScoreNum', score(an), n);

    const count = { breached: an.filter((a) => a.breached).length, reused: an.filter((a) => a.reused).length, weak: an.filter((a) => a.weak).length };
    const flagged = an.filter((a) => a.breached || a.reused || a.weak);
    const checked = !!S.audit;

    // --- top card: the verdict, the scan button and when it last ran ---
    $('hTitle').textContent = !n ? 'No passwords to check'
        : flagged.length ? `${flagged.length} of ${n} password${n === 1 ? '' : 's'} need${flagged.length === 1 ? 's' : ''} attention`
        : checked && !S.auditFailed ? 'Your passwords look good' : 'No weak or reused passwords';
    $('hSub').textContent = !n ? 'Add some passwords to see how healthy your vault is.'
        : S.scanning ? `Checking ${n} password${n === 1 ? '' : 's'} against known data breaches\u2026`
        : checked ? 'Checked for weak, reused and breached passwords.'
        : 'Weak and reused passwords are checked automatically. Run a breach check to see if any have leaked online.';
    const status = $('hStatus');
    status.className = 'hint' + (S.auditFailed ? ' warn' : '');
    status.textContent = S.scanning ? '' : S.auditFailed ? `Could not check ${S.auditFailed} password${S.auditFailed === 1 ? '' : 's'}. You may be offline.`
        : S.auditAt ? 'Last checked ' + S.auditAt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : 'Breach check not run yet';
    $('auditLabel').textContent = S.scanning ? 'Checking\u2026' : checked ? 'Check again' : 'Check for breaches';
    $('auditBtn').disabled = S.scanning || !n;
    $('auditBar').hidden = !S.scanning;

    // --- three summary tiles, each one filters the list below ---
    const tiles = [
        ['breached', 'Compromised', 'alert', 'red', checked ? count.breached : null, checked ? 'Found in data breaches' : 'Not checked yet'],
        ['reused', 'Reused', 'repeat', 'amber', count.reused, 'Same password on several accounts'],
        ['weak', 'Weak', 'unlock', 'amber', count.weak, 'Short or easy to guess']
    ];
    $('hTiles').innerHTML = tiles.map(([k, label, ic, tone, num, desc]) => {
        const t = num === null ? 'idle' : num ? tone : 'ok';
        return `<button class="tile ${t} ${S.hFilter === k ? 'on' : ''}" data-act="h-filter" data-f="${k}" aria-pressed="${S.hFilter === k}">
            <span class="tile-ic">${icon(num === 0 ? 'check' : ic)}</span>
            <span class="tile-body"><span class="tile-label">${label}</span><b>${num === null ? '\u2013' : num}</b><small>${desc}</small></span></button>`;
    }).join('');

    // --- the list: one card per password with what is wrong and what to do ---
    const filter = S.hFilter;
    const rows = flagged.filter((a) => filter === 'all' || a[filter])
        .sort((x, y) => (x.breached ? 0 : x.reused ? 1 : 2) - (y.breached ? 0 : y.reused ? 1 : 2));
    let html = '';
    if (n && (rows.length || filter !== 'all')) html += `<div class="hlist-head"><h3>${HEALTH_FILTERS[filter]}</h3><span class="hint">${rows.length}</span></div>`;
    if (!n) {
        html = '';
    } else if (filter === 'breached' && !checked) {
        html += `<div class="panel empty"><div class="empty-ic">${icon('shield')}</div><h3>Breach check not run yet</h3><p>Run a check to find out whether any of your passwords have leaked online.</p></div>`;
    } else if (!rows.length) {
        html += `<div class="panel empty"><div class="empty-ic">${icon('check')}</div><h3>${filter === 'all' ? 'No problems found' : 'None found'}</h3><p>${filter === 'all' ? 'None of your passwords are weak, reused or breached.' : 'Nothing to fix here.'}</p></div>`;
    } else {
        html += rows.map((a) => {
            const c = S.creds[a.i];
            const shown = S.revealed.has(a.i);
            return `<article class="hrow">
                <div class="hrow-head">${avatar(displayName(c))}
                    <div class="grow"><h4>${esc(displayName(c))}</h4><p>${esc(c.username || 'No username')}</p></div>
                    <div class="hrow-pass"><code class="${shown ? '' : 'masked'}">${shown ? esc(c.password) : '\u2022'.repeat(10)}</code>
                        <button class="icon" data-act="h-reveal" data-i="${a.i}" title="${shown ? 'Hide' : 'Show'} password" aria-label="${shown ? 'Hide' : 'Show'} password">${icon(shown ? 'eyeoff' : 'eye')}</button>
                        <button class="icon" data-act="copy-pass" data-i="${a.i}" title="Copy password" aria-label="Copy password">${icon('copy')}</button></div>
                    <button class="primary" data-act="change-flow" data-i="${a.i}">Change password</button>
                </div>
                ${issueListHtml(issuesFor(a))}
            </article>`;
        }).join('');
    }
    $('hList').innerHTML = html;
}

async function genNew() {
    const r = await api.generate({ length: G.length, lower: G.lower, upper: G.upper, digits: G.digits, symbols: G.symbols });
    if (!r.ok) return toast(r.error);
    G.value = r.password;
    $('gOut').textContent = G.value;
    meter('gMeterBar', 'gMeterLabel', G.value);
}

function renderToggles() {
    $('gToggles').innerHTML = [['lower', 'abc'], ['upper', 'ABC'], ['digits', '123'], ['symbols', '#$%']]
        .map(([k, l]) => `<button class="chip ${G[k] ? 'on' : ''}" data-act="gen-toggle" data-k="${k}">${l}</button>`).join('');
}

async function refreshStatus() {
    const st = await api.status();
    if (st.ok) S.status = st;
}

function renderSettings() {
    const st = S.status || {};
    $('sName').value = S.profile.name;
    $('sLock').value = String(S.settings.autoLockMinutes);
    $('pinState').textContent = !st.pinSupported ? 'PIN unlock needs your computer\u2019s secure keychain, which is not available here.'
        : st.pinEnabled ? `PIN unlock is on (${st.pinLength} digits). Five wrong tries switch it off.`
        : 'PIN unlock is off. Set a PIN to unlock with a keypad instead of typing your password.';
    $('savePinBtn').textContent = st.pinEnabled ? 'Change PIN' : 'Set PIN';
    $('removePinBtn').hidden = !st.pinEnabled;
    $('sClip').value = String(S.settings.clipboardClearSeconds ?? 30);
    $('swCopy').setAttribute('aria-checked', String(S.settings.copyOnOpen !== false));
    $('swResume').setAttribute('aria-checked', String(S.settings.resumeAfterLock !== false));
    $('swAt').setAttribute('aria-checked', String(S.settings.autotype !== false));
    $('swAtAsk').setAttribute('aria-checked', String(S.settings.autotypeAsk !== false));
    $('swAtEnter').setAttribute('aria-checked', String(S.settings.autotypeEnter === true));
    $('sAtKey').value = S.settings.autotypeKey || 'Ctrl+Shift+Space';
    renderAutotypeStatus();
    $('copyRow').hidden = usesWindow(); // only relevant when sites open in your browser
    renderThemeSeg();
    renderOpenSeg();
    api.vaultInfo().then((r) => { if (r.ok) $('vaultPath').textContent = r.path; });
}

function renderAutotypeStatus() {
    const st = S.autotype || {};
    const el = $('atStatus');
    el.className = st.error && S.settings.autotype !== false ? 'bad-text' : '';
    el.textContent = S.settings.autotype === false ? 'Off.'
        : st.error ? st.error
        : st.registered && st.key !== st.wanted ? `On. ${st.wanted} is used by another program, so PassKeeper uses ${st.key}. Press ${st.key} in any window.`
        : st.registered ? `On. Press ${st.key} in any window.` : 'Starting…';
}

function renderOpenSeg() {
    document.querySelectorAll('#openSeg [data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === (usesWindow() ? 'window' : 'browser')));
}

function renderThemeSeg() {
    const cur = getTheme();
    document.querySelectorAll('#themeSeg [data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === cur));
}

async function saveSetting(patch, message) {
    const r = await api.saveSettings(patch);
    if (!r.ok) { toast(r.error); return false; }
    Object.assign(S.settings, patch);
    if (r.autotype) S.autotype = r.autotype; // whether the auto-type shortcut could be registered
    if (message) toast(message);
    return true;
}

async function exportCsv() {
    if (!confirm('This saves ALL your passwords to a file in plain, readable text, with no protection.\n\nOnly do this to move them to another password manager, and delete the file straight afterwards.\n\nContinue?')) return;
    const r = await api.exportCsv();
    if (!r.ok) return toast(r.error || 'Export failed.');
    if (!r.cancelled) toast(`Exported ${r.count} item${r.count === 1 ? '' : 's'}. Delete the file when you are done.`);
}

async function backupVault() {
    const r = await api.backupVault();
    if (!r.ok) return toast(r.error || 'Backup failed.');
    if (!r.cancelled) toast('Backup saved. It is still encrypted with your account password.');
}

async function eraseVault() {
    const pw = $('sErase').value;
    if (!pw) return toast('Type your account password to confirm.');
    if (!confirm('Erase this vault?\n\nEvery saved item and your profile will be permanently deleted from this computer. This cannot be undone.')) return;
    const r = await api.eraseVault(pw);
    if (!r.ok) return toast(r.error || 'Could not erase the vault.');
    $('sErase').value = '';
    await goLock('Your vault was erased. You can create a new profile.', true);
}

async function saveName() {
    const r = await api.renameProfile($('sName').value);
    if (!r.ok) return toast(r.error);
    S.profile.name = $('sName').value.trim();
    await refreshStatus();
    renderHeader();
    toast('Name saved');
}

async function savePin() {
    const pin = $('sPin').value.trim();
    if (!/^\d{4,8}$/.test(pin)) return toast('A PIN must be 4 to 8 digits.');
    const r = await api.setPin(pin);
    if (!r.ok) return toast(r.error);
    $('sPin').value = '';
    await refreshStatus();
    renderSettings();
    toast('PIN saved');
}

async function removePin() {
    const r = await api.removePin();
    if (!r.ok) return toast(r.error);
    await refreshStatus();
    renderSettings();
    toast('PIN removed');
}

async function changePass() {
    const oldPassword = $('sOld').value, newPassword = $('sNew').value;
    if (newPassword.length < 10) return toast('Use at least 10 characters.');
    if (newPassword !== $('sNew2').value) return toast('The new passwords do not match.');
    const r = await api.changePassword({ oldPassword, newPassword });
    if (!r.ok) return toast(r.error);
    ['sOld', 'sNew', 'sNew2'].forEach((id) => { $(id).value = ''; });
    toast('Password changed');
}

/* =====================================================================
   EVENTS
   ===================================================================== */
const actions = {
    'wiz-next': wizNext,
    'wiz-back': () => wizGo(Math.max(1, S.wizard - 1)),
    'wiz-skip': () => finishCreate(false),
    'wiz-finish': () => finishCreate(true),
    'pin-key': (el) => pinPress(el.dataset.key),
    'use-pass': () => showPanel('pass'),
    'use-pin': () => showPanel('pin'),
    'sign-in': submitPassword,
    nav: (el) => go(el.dataset.view),
    lock: () => goLock(),
    new: () => openDrawer(-1),
    open: (el) => openDrawer(parseInt(el.dataset.i, 10)),
    'copy-user': (el) => copyCred(parseInt(el.dataset.i, 10), 'username'),
    'copy-pass': (el) => copyCred(parseInt(el.dataset.i, 10), 'password'),
    filter: (el) => { S.filter = el.dataset.f; renderVault(); },
    'auth-tab': (el) => { S.authTab = el.dataset.v; renderAuthTab(); },
    'mv-filter': (el) => { S.mvFilter = el.dataset.f; renderMove(); },
    'mv-open': (el) => { // open the site's two-step settings in the browser, with the password copied to sign in
        const i = parseInt(el.dataset.i, 10);
        const c = S.creds[i];
        return signIn(i, c && (securityUrlFor(c) || loginUrlFor(c)));
    },
    'mv-done': (el) => setTwofa(parseInt(el.dataset.i, 10), 'moved'),
    'mv-none': (el) => setTwofa(parseInt(el.dataset.i, 10), 'none'),
    'mv-undo': (el) => setTwofa(parseInt(el.dataset.i, 10), ''),
    'auth-open-add': openAuthDlg,
    'close-auth': closeAuthDlg,
    'auth-add': addAuth,
    'auth-scan-screen': () => scanQr('screen'),
    'auth-scan-file': () => scanQr('file'),
    'auth-copy': (el) => {
        const c = S.auth.codes[el.dataset.id];
        return c ? copyText(c.code, true, 'Code') : null;
    },
    'auth-edit': (el) => openAuthEdit(el.dataset.id),
    'close-auth-edit': closeAuthEdit,
    'auth-save': saveAuthEdit,
    'auth-delete': deleteAuth,
    'auth-showkey': async () => {
        const r = await api.totpSecret(S.auth.editing);
        if (!r.ok) return toast(r.error);
        $('eKey').textContent = r.secret;
        $('eKey').hidden = false;
    },
    import: openImport,
    'close-import': closeImport,
    'import-csv': importCsv,
    'import-spass': importSpass,
    'change-flow': (el) => startChange(parseInt(el.dataset.i, 10)),
    'close-change': closeChange,
    'cg-open': () => signIn(CG.i),
    'cg-eye': () => { CG.shown = !CG.shown; renderChange(); },
    'cg-new': newChangePassword,
    'cg-copy': () => copyText(CG.pw, true),
    'cg-save': saveChange,
    'hist-show': (el) => {
        const n = parseInt(el.dataset.n, 10);
        if (S.histShown.has(n)) S.histShown.delete(n); else S.histShown.add(n);
        renderHistory(S.creds[S.editing]);
    },
    'hist-copy': (el) => copyText(((S.creds[S.editing] || {}).history || [])[parseInt(el.dataset.n, 10)]?.password, true),
    'close-drawer': () => closeDrawer(),
    'save-item': saveItem,
    'delete-item': deleteItem,
    'toggle-pass': () => { const f = $('dPass'); if (f.type === 'password') scramble(f); else f.type = 'password'; },
    'gen-drawer': async () => {
        const r = await api.generate({ length: 20 });
        if (!r.ok) return toast(r.error);
        $('dPass').value = r.password;
        scramble($('dPass'));
        updateDrawerLive();
    },
    'copy-d-pass': () => copyText($('dPass').value, true),
    'copy-d-user': () => copyText($('dUser').value, false, 'Username'),
    'open-site': openSite,
    'login-site': openSite,
    'toggle-card': () => { S.cardShown = !S.cardShown; updateCredit(); },
    'run-audit': runAudit,
    'h-filter': (el) => { S.hFilter = S.hFilter === el.dataset.f ? 'all' : el.dataset.f; renderHealth(); },
    'h-reveal': (el) => {
        const i = parseInt(el.dataset.i, 10);
        if (S.revealed.has(i)) S.revealed.delete(i); else S.revealed.add(i);
        renderHealth();
    },
    'gen-new': genNew,
    'gen-copy': () => copyText(G.value, true),
    'gen-use': () => { const v = G.value; openDrawer(-1); $('dPass').value = v; updateDrawerLive(); },
    'gen-toggle': (el) => {
        const k = el.dataset.k;
        const on = ['lower', 'upper', 'digits', 'symbols'].filter((x) => G[x]);
        if (G[k] && on.length === 1) return; // keep at least one kind selected
        G[k] = !G[k];
        renderToggles();
        genNew();
    },
    login: (el) => signIn(parseInt(el.dataset.i, 10)),
    fav: (el) => toggleFav(parseInt(el.dataset.i, 10)),
    'd-fav': () => { S.editFav = !S.editFav; renderDrawerStar(); },
    palette: openPalette,
    'close-palette': closePalette,
    'pal-pick': (el) => palettePick(parseInt(el.dataset.i, 10)),
    'set-theme': (el) => setTheme(el.dataset.v),
    'set-open': async (el) => {
        if (await saveSetting({ openIn: el.dataset.v }, el.dataset.v === 'window' ? 'Sites will open in a PassKeeper window' : 'Sites will open in your browser')) renderSettings();
    },
    'toggle-at': async () => { if (await saveSetting({ autotype: S.settings.autotype === false })) renderSettings(); },
    'toggle-at-ask': async () => { if (await saveSetting({ autotypeAsk: S.settings.autotypeAsk === false })) renderSettings(); },
    'toggle-at-enter': async () => { if (await saveSetting({ autotypeEnter: S.settings.autotypeEnter !== true })) renderSettings(); },
    'toggle-resume': async () => {
        const on = S.settings.resumeAfterLock === false;
        if (await saveSetting({ resumeAfterLock: on }, on ? 'You will return to where you left off after unlocking' : 'Unlocking will start fresh')) renderSettings();
    },
    'toggle-copy': async () => {
        const on = S.settings.copyOnOpen === false;
        if (await saveSetting({ copyOnOpen: on }, on ? 'Password is copied when you open a site' : 'Password is no longer copied')) renderSettings();
    },
    'export-csv': exportCsv,
    'backup-vault': backupVault,
    'show-vault': () => api.revealVault(),
    'erase-vault': eraseVault,
    'save-name': saveName,
    'save-pin': savePin,
    'remove-pin': removePin,
    'change-pass': changePass,
    'toast-close': () => $('toast').classList.remove('show')
};

document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const fn = actions[el.dataset.act];
    if (fn) Promise.resolve(fn(el, e)).catch(reportError);
});

const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '');

document.addEventListener('keydown', (e) => {
    if (!$('lock').hidden) {
        if (!$('panelPin').hidden && !typing(e)) {
            if (/^\d$/.test(e.key)) pinPress(e.key);
            else if (e.key === 'Backspace') pinPress('back');
        }
        if (e.key === 'Enter') {
            const id = e.target && e.target.id;
            if (id === 'cpName' || id === 'cpPass' || id === 'cpPass2') wizNext();
            else if (id === 'cpPin') finishCreate(true).catch(reportError);
            else if (id === 'lpPass') submitPassword().catch(reportError);
        }
        return;
    }
    if (!$('changeDlg').hidden || !$('importDlg').hidden || !$('authDlg').hidden || !$('authEdit').hidden) { // a dialog is open: Esc closes it
        if (e.key === 'Escape') { closeChange(); closeImport(); closeAuthDlg(); closeAuthEdit(); }
        else if (e.key === 'Enter' && e.target.id === 'spassPw') importSpass().catch(reportError);
        else if (e.key === 'Enter' && e.target.id === 'aSecret') addAuth().catch(reportError);
        return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { // Quick launch from anywhere
        e.preventDefault();
        if ($('palette').hidden) openPalette(); else closePalette();
        return;
    }
    if (!$('palette').hidden) { // keyboard control while Quick launch is open
        if (e.key === 'Escape') closePalette();
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            P.sel = (P.sel + (e.key === 'ArrowDown' ? 1 : -1) + P.rows.length) % Math.max(1, P.rows.length);
            renderPalette();
        } else if (e.key === 'Enter' && P.rows[P.sel]) { e.preventDefault(); palettePick(P.rows[P.sel].i); }
        return;
    }
    if (e.key === 'Escape') closeDrawer();
    else if (e.key === '/' && !typing(e)) { e.preventDefault(); go('vault'); $('search').focus(); }
    else if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('item')) openDrawer(parseInt(e.target.dataset.i, 10));
});

['pointerdown', 'keydown', 'pointermove'].forEach((ev) =>
    document.addEventListener(ev, () => { if (!$('app').hidden && Date.now() - lastArm > 1000) armIdle(); }, { passive: true }));

window.addEventListener('error', (e) => reportError(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => reportError(e.reason));

/* =====================================================================
   START
   ===================================================================== */
async function init() {
    if (!api) throw new Error('The secure bridge (preload.js) did not load. Make sure preload.js is in the same folder as main.js.');
    api.onLocked(() => { if (!$('app').hidden) goLock('Locked because your computer locked.'); });
    api.onNotice((message) => { if ($('app').hidden) showMsg(message, 'info'); else toast(message); }); // e.g. "unlock first" after pressing the auto-type shortcut
    api.onActivity(() => { if (!$('app').hidden) armIdle(); });                                        // auto-type counts as using PassKeeper
    const st = await api.status();
    if (!st.ok) { showPanel('pass'); return showMsg(st.error || 'Could not read your vault file.'); }
    S.status = st;
    route();
}

document.querySelectorAll('[data-ic]').forEach((el) => el.insertAdjacentHTML('afterbegin', icon(el.dataset.ic)));
buildKeypad();
renderToggles();

$('search').addEventListener('input', () => { S.query = $('search').value; renderGrid(); });
$('palInput').addEventListener('input', () => { P.sel = 0; renderPalette(); });
$('palList').addEventListener('pointermove', (e) => { // hovering with the mouse moves the highlight too
    const row = e.target.closest('.pal-item');
    if (row && Number(row.dataset.n) !== P.sel) { P.sel = Number(row.dataset.n); $('palList').querySelectorAll('.pal-item').forEach((b, n) => b.classList.toggle('sel', n === P.sel)); }
});
$('sAtKey').addEventListener('change', async () => {
    if (await saveSetting({ autotypeKey: $('sAtKey').value })) {
        renderSettings();
        const st = S.autotype || {};
        toast(st.error ? st.error : st.key !== st.wanted ? `${st.wanted} is taken, so PassKeeper uses ${st.key}` : `Shortcut is now ${st.key}`);
    }
});
$('sClip').addEventListener('change', () => saveSetting({ clipboardClearSeconds: parseInt($('sClip').value, 10) }, 'Clipboard setting saved'));
$('cpPass').addEventListener('input', () => meter('cpMeterBar', 'cpMeterLabel', $('cpPass').value));
$('dPass').addEventListener('input', updateDrawerLive);
$('dCard').addEventListener('input', updateCredit);
$('gLen').addEventListener('input', () => { G.length = parseInt($('gLen').value, 10); $('gLenVal').textContent = G.length; genNew(); });
$('sLock').addEventListener('change', async () => {
    const minutes = parseInt($('sLock').value, 10);
    const r = await api.saveSettings({ autoLockMinutes: minutes });
    if (!r.ok) return toast(r.error);
    S.settings.autoLockMinutes = minutes;
    armIdle();
    toast('Auto-lock updated');
});

window.__pkBooted = true; // lets main.js confirm this script started
init().catch(reportError);
})();
