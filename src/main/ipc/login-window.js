"use strict";
// The optional private window that opens a website and fills in the login ("PassKeeper window" in Settings).
const { BrowserWindow, shell } = require('electron');
const { handle } = require('../ipc');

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

module.exports = function registerLoginWindow(ctx) {
    handle('open-login', async (arg) => {
        const opts = typeof arg === 'string' ? { url: arg } : (arg || {});
        let parsed;
        try { parsed = new URL(opts.url); } catch (e) { throw new Error('The website saved for this item is not a valid address. Open the item and fix the website.'); }
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Only http(s) addresses can be opened.');

        const loginWindow = new BrowserWindow({
            width: 1280, height: 800, backgroundColor: '#f4f6f9', autoHideMenuBar: true, title: `Opening ${parsed.hostname}`,
            webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, partition: 'login-window', devTools: ctx.devTools }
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
            const cred = ctx.store.getAll()[opts.index];
            const host = cred && hostOf(cred.url || '');
            if (host && cred.password) startAutofill(loginWindow, host, cred.username || '', cred.password);
        }

        const closed = new Promise((resolve) => loginWindow.on('closed', () => resolve({ windowClosed: true })));
        loginWindow.loadURL(splashPage(parsed.hostname))
            .then(() => loginWindow.isDestroyed() || loginWindow.loadURL(parsed.href))
            .catch((err) => console.error('Login page failed to load:', err.message));
        return closed;
    });
};
