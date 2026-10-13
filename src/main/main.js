const { app, BrowserWindow, ipcMain, dialog, clipboard, safeStorage, powerMonitor, shell, desktopCapturer, screen, nativeImage, globalShortcut, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const jsQR = require('jsqr');
const VaultStore = require('./vault-store');
const RENDERER = path.join(__dirname, '..', 'renderer');
const { parseCSV, toCSV } = require('../shared/csv');
const { parseSpass } = require('../shared/spass');
const { auditCredentials } = require('../shared/audit');
const { generatePassword } = require('../shared/generator');
const { totp, parseOtpInput } = require('../shared/totp');
const { Helper, chooserItems, accountFor, stepsFor } = require('./autotype');

let mainWindow;
const pageErrors = []; // errors reported by the page, shown in the startup popup if the interface fails

const store = new VaultStore(path.join(app.getPath('userData'), 'vault.enc'), safeStorage);
const legacyVaultPath = path.join(app.getPath('userData'), 'vault.json'); // very old plaintext format

// --- ONE-TIME MIGRATION FROM THE OLD PLAINTEXT vault.json ---
function readLegacyVault() {
    if (!fs.existsSync(legacyVaultPath)) return { exists: false, credentials: [] };
    try {
        const parsed = JSON.parse(fs.readFileSync(legacyVaultPath, 'utf8'));
        if (Array.isArray(parsed)) return { exists: true, credentials: parsed };
    } catch (e) {
        console.error('Could not read legacy vault.json, leaving it untouched:', e);
    }
    return { exists: true, credentials: null };
}

function wipeLegacyVault() {
    try {
        const size = fs.statSync(legacyVaultPath).size;
        fs.writeFileSync(legacyVaultPath, Buffer.alloc(size)); // best effort overwrite, then delete
        fs.unlinkSync(legacyVaultPath);
    } catch (e) {
        console.error('Could not remove legacy vault.json, please delete it manually:', e);
    }
}

function lockNow(notifyWindow) {
    store.lock();
    if (notifyWindow && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('vault-locked');
}

// If the interface can't start, say exactly why instead of showing a dead screen
function selfCheck() {
    setTimeout(async () => {
        try {
            const r = await mainWindow.webContents.executeJavaScript(
                '({ booted: window.__pkBooted === true, api: typeof window.api })');
            if (!r.booted || r.api !== 'object') {
                dialog.showErrorBox(
                    'PassKeeper\u2019s interface did not start',
                    `Interface script started: ${r.booted}\nSecure bridge (preload.js): ${r.api}\n\n` +
                    (pageErrors.length ? `Error reported by the page:\n${pageErrors.slice(-3).join('\n')}\n\n` : '') +
                    'Check that index.html and preload.js are in the same folder as main.js.\n' +
                    'If that is right, send this whole message to your assistant.');
            }
        } catch (e) {
            console.error('Self-check failed:', e.message);
        }
    }, 1500);
}

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1320,
        height: 860,
        minWidth: 980,
        minHeight: 640,
        backgroundColor: '#f4f6f9',
        autoHideMenuBar: true,
        title: 'PassKeeper',
        webPreferences: {
            preload: path.join(__dirname, '..', 'preload', 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true
        }
    });

    const wc = mainWindow.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (event) => event.preventDefault());
    wc.on('did-finish-load', () => { store.lock(); selfCheck(); }); // a reload always returns to the lock screen
    wc.on('console-message', (event, level, message) => { // signature differs between Electron versions
        const text = event && typeof event.message === 'string' ? event.message : message;
        const lvl = event && event.level !== undefined ? event.level : level;
        if (text && (lvl === 'error' || lvl === 3)) pageErrors.push(String(text).slice(0, 300));
    });
    wc.on('preload-error', (event, preloadPath, error) => {
        dialog.showErrorBox('PassKeeper could not load preload.js', `${preloadPath}\n\n${error && error.message}`);
    });
    wc.on('did-fail-load', (event, code, description, url, isMainFrame) => {
        if (code === -3 || isMainFrame === false) return;
        dialog.showErrorBox('PassKeeper could not load its page', `${description} (${code})\n${url}`);
    });

    mainWindow.loadFile(path.join(RENDERER, 'index.html'));
}

app.whenReady().then(() => {
    createWindow();
    applyAutotype({}); // the shortcut works from the start (before unlocking it just brings PassKeeper forward)
    powerMonitor.on('lock-screen', () => lockNow(true)); // lock when the computer locks or sleeps
    powerMonitor.on('suspend', () => lockNow(true));
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', () => {
    store.lock();
    if (process.platform !== 'darwin') app.quit();
});
app.on('before-quit', () => store.lock());
app.on('will-quit', () => { globalShortcut.unregisterAll(); helper.stop(); });

// Every handler answers { ok: true, ... } or { ok: false, error } so the page never has to guess
function handle(channel, fn) {
    ipcMain.handle(channel, async (event, ...args) => {
        try {
            return { ok: true, ...(await fn(...args)) };
        } catch (error) {
            console.error(`[${channel}]`, error.message);
            return { ok: false, error: error.message };
        }
    });
}

// --- PROFILE / SIGN-IN ---
handle('status', () => store.status());

handle('create-profile', async ({ name, password, pin } = {}) => {
    const legacy = readLegacyVault();
    await store.createProfile({ name, password, pin, credentials: legacy.credentials || [] });
    // only after the encrypted vault is written AND verified do we remove the plaintext copy
    if (legacy.exists && legacy.credentials !== null) wipeLegacyVault();
    return {};
});

handle('unlock-password', async (password) => {
    const ok = await store.unlockPassword(password);
    return ok ? {} : { ok: false, wrong: true };
});

handle('unlock-pin', (pin) => store.unlockPin(pin));

handle('lock', () => { store.lock(); return {}; });

// --- DATA (only works while unlocked) ---
handle('get-data', () => {
    const settings = store.getSettings();
    return { profile: store.getProfile(), credentials: store.getAll(), settings, autotype: applyAutotype(settings) };
});

handle('save-credentials', (list) => { store.setAll(list); return {}; });
handle('save-settings', (patch) => { store.setSettings(patch); return { autotype: applyAutotype(store.getSettings()) }; });
handle('autotype-status', () => ({ autotype: autotypeStatus }));
handle('set-pin', async (pin) => { await store.setPin(pin); return {}; });
handle('remove-pin', () => { store.removePin(); return {}; });
handle('change-password', async ({ oldPassword, newPassword } = {}) => {
    await store.changePassword(oldPassword, newPassword);
    return {};
});
handle('rename-profile', (name) => { store.rename(name); return {}; });

// --- OPEN A WEBSITE (isolated, in-memory session) AND FILL IN THE LOGIN ---
const hostOf = (u) => {
    try { return new URL(/^https?:\/\//i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; }
};

// Runs inside the website, in Electron's isolated world, so the site's own scripts can't see or tamper with it.
// It only fills on https pages whose address belongs to the saved website, and only into empty boxes.
function fillScript(host, username, password, wantUser, wantPass) {
    return `(() => {
        const host = ${JSON.stringify(host)};
        const here = location.hostname.replace(/^www\\./, '').toLowerCase();
        if (location.protocol !== 'https:' || !(here === host || here.endsWith('.' + host))) return { skipped: true };
        const shown = (el) => {
            const r = el.getBoundingClientRect(), s = getComputedStyle(el);
            return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.disabled && !el.readOnly;
        };
        const put = (el, value) => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value); // works with React/Vue pages
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        };
        const inputs = [...document.querySelectorAll('input')].filter(shown);
        const pass = inputs.find((i) => i.type === 'password');
        const looksLikeUser = (i) => ['text', 'email', 'tel', ''].includes(i.type) &&
            !/search|captcha|otp|code|zip|postal/i.test(i.name + ' ' + i.id + ' ' + i.placeholder) &&
            (/user|email|login|account|phone|id/i.test(i.name + ' ' + i.id + ' ' + (i.autocomplete || '') + ' ' + i.placeholder) || i.type === 'email' || pass);
        let user = inputs.find((i) => i !== pass && looksLikeUser(i) && (!pass || (i.compareDocumentPosition(pass) & Node.DOCUMENT_POSITION_FOLLOWING)));
        const out = { user: false, pass: false };
        if (${wantUser} && user && !user.value) { put(user, ${JSON.stringify(username)}); out.user = true; }
        if (${wantPass} && pass && !pass.value) { put(pass, ${JSON.stringify(password)}); out.pass = true; }
        return out;
    })()`;
}

// Keeps looking for the login boxes for a while: many sites show them late, or the password box on a second step.
function startAutofill(win, host, username, password) {
    const done = { user: !username, pass: false };
    const started = Date.now();
    const timer = setInterval(async () => {
        if (win.isDestroyed() || done.pass || Date.now() - started > 60000) return clearInterval(timer);
        try {
            const r = await win.webContents.executeJavaScriptInIsolatedWorld(1001, [{ code: fillScript(host, username, password, !done.user, true) }]);
            if (r && r.user) done.user = true;
            if (r && r.pass) done.pass = true;
        } catch (e) { /* page is loading or navigating: try again on the next tick */ }
    }, 600);
    win.on('closed', () => clearInterval(timer));
}

// Small pages shown inside the website window, so it is never just a blank white screen.
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PAGE_STYLE = 'body{margin:0;height:100vh;display:grid;place-items:center;font:15px "Segoe UI",system-ui,sans-serif;color:#586172;background:#f4f6f9}' +
    '.box{max-width:480px;padding:0 24px;text-align:center}h1{margin:0 0 8px;font-size:20px;color:#161b22}p{margin:0 0 10px;line-height:1.5}' +
    'a.btn{display:inline-block;margin-top:10px;padding:9px 16px;border-radius:8px;background:#2a5bd7;color:#fff;font-weight:600;text-decoration:none}' +
    '.s{width:28px;height:28px;margin:0 auto 14px;border:3px solid #d3d9e2;border-top-color:#2a5bd7;border-radius:50%;animation:r .9s linear infinite}@keyframes r{to{transform:rotate(360deg)}}' +
    'small{display:block;margin-top:16px;color:#8892a2;word-break:break-all}';
const htmlUrl = (body, title) => 'data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><meta charset="utf-8"><title>${escHtml(title)}</title><style>${PAGE_STYLE}</style><div class="box">${body}</div>`);
const splashPage = (host) => htmlUrl(`<div class="s"></div><p>Opening ${escHtml(host)}…</p>`, `Opening ${host}`);

const LOAD_ERRORS = {
    ERR_NAME_NOT_RESOLVED: 'That website address could not be found. Check the website saved for this item, and your internet connection.',
    ERR_INTERNET_DISCONNECTED: 'You do not seem to be connected to the internet.',
    ERR_CONNECTION_TIMED_OUT: 'The website took too long to answer.',
    ERR_CONNECTION_REFUSED: 'The website refused the connection.',
    ERR_CONNECTION_RESET: 'The connection to the website was cut off.',
    ERR_TOO_MANY_REDIRECTS: 'The website kept redirecting. It may not work in this window.',
    ERR_BLOCKED_BY_RESPONSE: 'The website does not allow itself to be opened here.'
};
function errorPage(url, errorName) {
    const why = /^ERR_CERT|ERR_SSL/.test(errorName) ? 'The website’s security certificate is not trusted, so PassKeeper will not open it.' : (LOAD_ERRORS[errorName] || 'The page could not be loaded.');
    return htmlUrl(`<h1>Could not open this page</h1><p>${escHtml(why)}</p>` +
        `<a class="btn" href="passkeeper-open:${encodeURIComponent(url)}">Open in my normal browser</a><small>${escHtml(url)}<br>${escHtml(errorName)}</small>`, 'Could not open this page');
}

handle('open-login', async (arg) => {
    const opts = typeof arg === 'string' ? { url: arg } : (arg || {});
    let parsed;
    try { parsed = new URL(opts.url); } catch (e) { throw new Error('The website saved for this item is not a valid address. Open the item and fix the website.'); }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('Only http(s) addresses can be opened.');
    }

    const loginWindow = new BrowserWindow({
        width: 1280,
        height: 800,
        backgroundColor: '#f4f6f9',
        autoHideMenuBar: true,
        title: `Opening ${parsed.hostname}`,
        webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, partition: 'login-window' }
    });
    loginWindow.webContents.session.setPermissionRequestHandler((wc, permission, callback) => callback(false));
    const wc = loginWindow.webContents;
    wc.on('did-fail-load', (event, code, description, failedUrl, isMainFrame) => {
        if (!isMainFrame || code === -3 || failedUrl.startsWith('data:')) return; // -3 = the page redirected, not a failure
        loginWindow.loadURL(errorPage(parsed.href, description)).catch(() => {});
    });
    wc.on('will-navigate', (event, navUrl) => { // the "Open in my normal browser" button on the error page
        if (!navUrl.startsWith('passkeeper-open:')) return;
        event.preventDefault();
        const target = decodeURIComponent(navUrl.slice('passkeeper-open:'.length));
        if (/^https?:\/\//i.test(target)) shell.openExternal(target);
    });

    // The password is looked up here from the saved item. The page of the app never sends it, and never receives it.
    if (Number.isInteger(opts.index)) {
        const cred = store.getAll()[opts.index];
        const host = cred && hostOf(cred.url || '');
        if (host && cred.password) startAutofill(loginWindow, host, cred.username || '', cred.password);
    }

    const closed = new Promise((resolve) => loginWindow.on('closed', () => resolve({ windowClosed: true })));
    loginWindow.loadURL(splashPage(parsed.hostname))
        .then(() => loginWindow.isDestroyed() || loginWindow.loadURL(parsed.href))
        .catch((err) => console.error('Login page failed to load:', err.message));
    return closed;
});

// Open an address in the computer's normal browser (for sites that do not work in the private window)
handle('open-external', (url) => {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http(s) addresses can be opened.');
    shell.openExternal(u.href);
    return {};
});

// --- AUTHENTICATOR (2-step codes) ---
// The secret keys stay in this process. The page only ever sees account names and the code that is showing right now.
const publicAccount = ({ secret, ...rest }) => rest;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function addAccounts(entries) {
    const list = store.getAuthenticators();
    let added = 0, skipped = 0;
    const names = [];
    for (const e of entries) {
        if (list.some((a) => a.secret === e.secret)) { skipped++; continue; } // already added
        list.push({ id: crypto.randomUUID(), ...e, addedAt: new Date().toISOString() });
        names.push(e.issuer || e.account || 'Account');
        added++;
    }
    store.setAuthenticators(list);
    return { added, skipped, names };
}

handle('totp-list', () => ({ accounts: store.getAuthenticators().map(publicAccount) }));

handle('totp-codes', () => {
    const now = Date.now();
    const codes = {};
    for (const a of store.getAuthenticators()) codes[a.id] = totp(a, now);
    return { codes, now };
});

handle('totp-add', (input) => addAccounts(parseOtpInput(input)));

handle('totp-update', ({ id, issuer, account } = {}) => {
    const list = store.getAuthenticators();
    const a = list.find((x) => x.id === id);
    if (!a) throw new Error('That account no longer exists.');
    a.issuer = String(issuer || '').trim().slice(0, 60);
    a.account = String(account || '').trim().slice(0, 100);
    store.setAuthenticators(list);
    return {};
});

handle('totp-remove', (id) => {
    const list = store.getAuthenticators();
    if (!list.some((x) => x.id === id)) throw new Error('That account no longer exists.');
    store.setAuthenticators(list.filter((x) => x.id !== id));
    return {};
});

handle('totp-secret', (id) => { // on request only, so the setup key can be moved to another app
    const a = store.getAuthenticators().find((x) => x.id === id);
    if (!a) throw new Error('That account no longer exists.');
    return { secret: a.secret.replace(/(.{4})/g, '$1 ').trim() };
});

// Reads a QR code out of a picture (jsQR wants RGBA pixels; Electron gives BGRA)
function decodeQr(image) {
    const { width, height } = image.getSize();
    if (!width || !height) return null;
    const bgra = image.toBitmap();
    const rgba = new Uint8ClampedArray(bgra.length);
    for (let i = 0; i < bgra.length; i += 4) { rgba[i] = bgra[i + 2]; rgba[i + 1] = bgra[i + 1]; rgba[i + 2] = bgra[i]; rgba[i + 3] = 255; }
    const hit = jsQR(rgba, width, height, { inversionAttempts: 'attemptBoth' });
    return hit ? hit.data : null;
}

async function screenshots() {
    const size = screen.getAllDisplays().reduce((m, d) => ({
        width: Math.max(m.width, Math.round(d.size.width * d.scaleFactor)),
        height: Math.max(m.height, Math.round(d.size.height * d.scaleFactor))
    }), { width: 1, height: 1 });
    return (await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })).map((s) => s.thumbnail);
}

// source: 'screen' (look for a QR code on screen, nothing is saved or sent) or 'file' (a picture of one)
handle('totp-scan', async (source) => {
    store.getAuthenticators(); // throws if locked
    let text = null;
    if (source === 'file') {
        const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
            title: 'Choose a picture of the QR code',
            filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp'] }],
            properties: ['openFile']
        });
        if (canceled || filePaths.length === 0) return { cancelled: true };
        const image = nativeImage.createFromPath(filePaths[0]);
        if (image.isEmpty()) throw new Error('That file is not a picture PassKeeper can read.');
        text = decodeQr(image);
    } else {
        mainWindow.minimize(); // step aside so the QR code behind PassKeeper is visible
        await pause(700);
        let shots = [];
        try { shots = await screenshots(); } finally { mainWindow.restore(); mainWindow.focus(); }
        for (const s of shots) { text = decodeQr(s); if (text) break; }
    }
    if (!text) throw new Error(source === 'file' ? 'No QR code was found in that picture.' : 'No QR code was found on your screen. Make sure the whole code is showing, then try again.');
    if (!/^otpauth(-migration)?:/i.test(text)) throw new Error('That QR code is not a 2-step setup code.');
    return addAccounts(parseOtpInput({ uri: text }));
});

// --- AUTO-TYPE: type a login into any window (browser, game launcher, desktop app) with a global shortcut ---
// Flow: shortcut -> note which window you are in -> show a small picker (matching accounts first) -> type into that window.
// Passwords are read here from the unlocked vault and sent straight to the helper. The picker never sees them.
const helper = new Helper();
const AUTOTYPE_MODES = ['login', 'password', 'username', 'code'];
let autotypeCfg = { autotype: true, autotypeKey: VaultStore.AUTOTYPE_KEYS[0], autotypeAsk: true, autotypeEnter: false };
let autotypeStatus = { registered: false, key: '', wanted: '', error: '' };
let chooserWin = null;
let pendingChoice = null; // { items, target, resolve }
let autotypeBusy = false;

function applyAutotype(settings) {
    autotypeCfg = {
        autotype: settings.autotype !== undefined ? !!settings.autotype : autotypeCfg.autotype,
        autotypeKey: settings.autotypeKey || autotypeCfg.autotypeKey,
        autotypeAsk: settings.autotypeAsk !== undefined ? !!settings.autotypeAsk : autotypeCfg.autotypeAsk,
        autotypeEnter: settings.autotypeEnter !== undefined ? !!settings.autotypeEnter : autotypeCfg.autotypeEnter
    };
    if (autotypeStatus.key) { try { globalShortcut.unregister(autotypeStatus.key); } catch (e) { /* was not registered */ } }
    autotypeStatus = { registered: false, key: '', wanted: autotypeCfg.autotypeKey, error: '' };
    if (process.platform !== 'win32') { autotypeStatus.error = 'Auto-type works on Windows only.'; return autotypeStatus; }
    if (!autotypeCfg.autotype) return autotypeStatus;
    // Another program may already own the chosen shortcut (the Claude app uses Ctrl+Alt+Space, for example): then use the next free one
    const order = [autotypeCfg.autotypeKey, ...VaultStore.AUTOTYPE_KEYS.filter((k) => k !== autotypeCfg.autotypeKey)];
    for (const key of order) {
        let ok = false;
        try { ok = globalShortcut.register(key, () => onAutotypeKey().catch((e) => console.error('Auto-type failed:', e.message))); } catch (e) { ok = false; }
        if (ok) { autotypeStatus.registered = true; autotypeStatus.key = key; break; }
    }
    if (!autotypeStatus.registered) autotypeStatus.error = 'Every offered shortcut is already used by another program, so auto-type cannot start.';
    else helper.start().catch((e) => console.error('Auto-type helper could not start:', e.message)); // warm it up so the shortcut feels instant
    return autotypeStatus;
}

function say(message) { // a Windows notification: visible even when PassKeeper is not the window in front
    try { if (Notification.isSupported()) new Notification({ title: 'PassKeeper', body: message, silent: true }).show(); } catch (e) { /* ignore */ }
}

const isOwnWindow = (hwnd) => BrowserWindow.getAllWindows().some((w) => {
    try { return Number(w.getNativeWindowHandle().readBigUInt64LE(0)) === Number(hwnd); } catch (e) { return false; }
});

async function onAutotypeKey() {
    if (chooserWin && !chooserWin.isDestroyed()) { chooserWin.close(); return; } // pressing it again cancels
    if (autotypeBusy) return;
    autotypeBusy = true;
    try {
        const target = await helper.call('foreground'); // look at the window BEFORE showing anything of ours
        if (!target.ok || isOwnWindow(target.hwnd)) return;

        if (!store.isUnlocked()) { // nothing to type yet: bring PassKeeper forward so it can be unlocked
            if (mainWindow && !mainWindow.isDestroyed()) {
                if (mainWindow.isMinimized()) mainWindow.restore();
                mainWindow.show(); mainWindow.focus();
                mainWindow.webContents.send('notice', 'Unlock PassKeeper, then press the shortcut again in the window you want to sign in to.');
            }
            return;
        }
        const creds = store.getAll();
        if (!creds.length) return say('Your vault has no items yet.');
        const items = chooserItems(creds, target, store.getAuthenticators().map((a) => ({ issuer: a.issuer })));
        const best = items[0];
        const clearBest = best.score > 0 && (items.length === 1 || best.score > items[1].score);
        if (!autotypeCfg.autotypeAsk && clearBest) return await typeNow(best.i, 'login', target); // "do not ask" and one clear match
        await showChooser(items, target);
    } finally {
        autotypeBusy = false;
    }
}

function showChooser(items, target) {
    return new Promise((resolve) => {
        const win = new BrowserWindow({
            width: 580, height: 470, frame: false, resizable: false, minimizable: false, maximizable: false,
            alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: '#ffffff',
            webPreferences: { preload: path.join(__dirname, '..', 'preload', 'chooser-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
        });
        chooserWin = win;
        pendingChoice = { items, target, resolve };
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        win.webContents.on('will-navigate', (event) => event.preventDefault());
        win.once('ready-to-show', () => { win.center(); win.show(); win.focus(); });
        // Clicking anywhere else cancels. The first moments are ignored (the window is still taking focus), but if it already
        // had focus and lost it again during that time, it closes as soon as that grace period is over.
        let armed = false, hadFocus = false;
        win.on('focus', () => { hadFocus = true; });
        setTimeout(() => { armed = true; if (hadFocus && !win.isDestroyed() && !win.isFocused()) win.close(); }, 600);
        win.on('blur', () => { if (armed && !win.isDestroyed()) win.close(); });
        win.on('closed', () => {
            chooserWin = null;
            const p = pendingChoice;
            pendingChoice = null;
            if (p) p.resolve(); // cancelled
        });
        win.loadFile(path.join(RENDERER, 'chooser.html'));
    });
}

async function typeNow(index, mode, target) {
    try {
        const c = store.getAll()[index]; // throws if the vault locked in the meantime
        if (!c || !AUTOTYPE_MODES.includes(mode)) return;
        let code = '';
        if (mode === 'code') {
            const account = accountFor(c, store.getAuthenticators());
            if (!account) return say('There are no 2-step codes saved for this account.');
            code = totp(account).code;
        }
        const res = await helper.call('type', { hwnd: target.hwnd, steps: stepsFor(mode, c, code, autotypeCfg.autotypeEnter) });
        if (!res.ok) say(res.reason === 'focus' ? 'Could not go back to that window, so nothing was typed.' : 'Auto-type did not work.');
        else if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('activity'); // counts as using PassKeeper (restarts the auto-lock timer)
    } catch (e) {
        say(e.message === 'Vault is locked.' ? 'PassKeeper locked before it could type.' : 'Auto-type did not work.');
    }
}

const fromChooser = (event) => chooserWin && !chooserWin.isDestroyed() && event.sender === chooserWin.webContents && pendingChoice;

ipcMain.handle('chooser-data', (event) => {
    const p = fromChooser(event);
    return p ? { items: p.items, title: p.target.title, process: p.target.process, enterAfter: autotypeCfg.autotypeEnter } : null;
});
ipcMain.handle('chooser-pick', async (event, { i, mode } = {}) => {
    const p = fromChooser(event);
    if (!p || !p.items.some((x) => x.i === i)) return;
    pendingChoice = null; // so closing the picker does not count as cancelling
    chooserWin.close();
    await pause(150); // let Windows hand the focus back
    await typeNow(i, mode, p.target);
    p.resolve();
});
ipcMain.handle('chooser-cancel', (event) => { if (fromChooser(event)) chooserWin.close(); });

// --- EXPORT / BACKUP / DATA LOCATION ---
handle('export-csv', async () => {
    const credentials = store.getAll(); // throws if locked
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: 'Export passwords',
        defaultPath: 'passkeeper-export.csv',
        filters: [{ name: 'CSV Files', extensions: ['csv'] }]
    });
    if (canceled || !filePath) return { cancelled: true };
    fs.writeFileSync(filePath, toCSV(credentials), { mode: 0o600 });
    return { count: credentials.length, path: filePath };
});

handle('backup-vault', async () => {
    store.getAll(); // throws if locked
    const stamp = new Date().toISOString().slice(0, 10);
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: 'Back up your encrypted vault',
        defaultPath: `passkeeper-backup-${stamp}.enc`,
        filters: [{ name: 'PassKeeper backup', extensions: ['enc'] }]
    });
    if (canceled || !filePath) return { cancelled: true };
    fs.copyFileSync(store.filePath, filePath); // still encrypted: it needs your account password to open
    return { path: filePath };
});

handle('vault-info', () => ({ path: store.filePath }));
handle('reveal-vault', () => { shell.showItemInFolder(store.filePath); return {}; });

handle('erase-vault', async (password) => {
    await store.erase(password);
    if (fs.existsSync(legacyVaultPath)) wipeLegacyVault();
    return {};
});

// --- CHROME CSV IMPORT ---
handle('import-chrome', async () => {
    const credentials = store.getAll(); // throws if locked

    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
        title: 'Select Chrome Passwords Export CSV',
        filters: [{ name: 'CSV Files', extensions: ['csv'] }],
        properties: ['openFile']
    });
    if (canceled || filePaths.length === 0) return { ok: false, message: 'Cancelled' };

    const rows = parseCSV(fs.readFileSync(filePaths[0], 'utf8'));
    if (rows.length < 2) return { ok: false, message: 'That CSV file has no entries.' };

    const header = rows[0].map((h) => h.trim().toLowerCase());
    let col = { name: header.indexOf('name'), url: header.indexOf('url'), username: header.indexOf('username'), password: header.indexOf('password') };
    if (col.url < 0 || col.username < 0 || col.password < 0) col = { name: 0, url: 1, username: 2, password: 3 };

    const items = rows.slice(1).map((r) => ({
        site_name: ((col.name >= 0 ? r[col.name] : '') || '').trim(),
        url: (r[col.url] || '').trim(),
        username: (r[col.username] || '').trim(),
        password: r[col.password] || ''
    }));
    return mergeImported(credentials, items);
});

// --- SAMSUNG PASS (.spass) IMPORT ---
handle('import-spass', async (password) => {
    const credentials = store.getAll(); // throws if locked
    if (typeof password !== 'string' || !password) throw new Error('Type the password you chose when you exported from Samsung Pass.');

    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
        title: 'Select your Samsung Pass export',
        filters: [{ name: 'Samsung Pass export', extensions: ['spass'] }, { name: 'All files', extensions: ['*'] }],
        properties: ['openFile']
    });
    if (canceled || filePaths.length === 0) return { ok: false, message: 'Cancelled' };

    const items = parseSpass(fs.readFileSync(filePaths[0], 'utf8'), password); // throws a readable error if the password or file is wrong
    return mergeImported(credentials, items);
});

// Adds imported items to the vault, skipping ones that are already there (same site, username and password).
function mergeImported(credentials, items) {
    const seen = new Set(credentials.map((c) => `${c.url}|${c.username}|${c.password}`));
    let count = 0;
    let skipped = 0;
    for (const { site_name, url, username, password } of items) {
        if (!username || !password) continue;
        const key = `${url}|${username}|${password}`;
        if (seen.has(key)) { skipped++; continue; }
        seen.add(key);
        credentials.push({ site_name: site_name || url || 'Imported Entry', url, username, password, phone: '', location: '', card: '', security_keys: '' });
        count++;
    }
    store.setAll(credentials);
    return { count, skipped };
}

// --- BREACH AUDIT (passwords are read here, never re-sent to the page) ---
handle('audit', async () => ({ results: await auditCredentials(store.getAll()) }));

// --- GENERATOR ---
handle('generate', (options) => ({ password: generatePassword(options) }));

// --- CLIPBOARD (secrets are cleared after the time chosen in Settings, if still there) ---
handle('copy', (text, isSecret) => {
    if (typeof text !== 'string') throw new Error('Nothing to copy.');
    clipboard.writeText(text);
    let seconds = 0;
    if (isSecret) {
        seconds = store.getSettings().clipboardClearSeconds;
        if (seconds > 0) setTimeout(() => { if (clipboard.readText() === text) clipboard.clear(); }, seconds * 1000);
    }
    return { seconds };
});
