// Auto-type: type your login into ANY window (a browser, a game launcher, a desktop app).
// This file has two jobs: (1) run the small Windows helper (autotype.ps1) that reads the active window and types keys,
// (2) work out which of your saved items match the window you were in. main.js decides when to use them.
const { spawn } = require('child_process');
const path = require('path');

// In the installed app the script sits outside the packed archive (a PowerShell script must be a real file on disk)
const SCRIPT = path.join(__dirname, 'autotype.ps1').replace('app.asar', 'app.asar.unpacked');

/* ---------------------------------------------------------------- the helper process */
class Helper {
    constructor() { this.proc = null; this.nextId = 1; this.pending = new Map(); this.buf = ''; this.ready = null; }

    // Starts the helper once and keeps it running, so the shortcut reacts instantly
    start() {
        if (this.ready) return this.ready;
        this.ready = new Promise((resolve, reject) => {
            const timer = setTimeout(() => { reject(new Error('The auto-type helper did not start.')); this.stop(); }, 25000);
            const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT],
                { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
            this.proc = ps;
            ps.stdout.setEncoding('utf8');
            ps.stdout.on('data', (chunk) => {
                this.buf += chunk;
                let nl;
                while ((nl = this.buf.indexOf('\n')) >= 0) {
                    const line = this.buf.slice(0, nl).trim();
                    this.buf = this.buf.slice(nl + 1);
                    if (line) this._onLine(line, () => { clearTimeout(timer); resolve(); });
                }
            });
            ps.on('error', (e) => { clearTimeout(timer); this._reset(e); reject(e); });
            ps.on('exit', () => this._reset(new Error('The auto-type helper stopped.')));
        });
        this.ready.catch(() => {}); // callers handle the error; this only stops an "unhandled rejection" warning
        return this.ready;
    }

    _onLine(line, onReady) {
        let msg;
        try { msg = JSON.parse(line); } catch (e) { return; }
        if (msg.ready) return onReady();
        const p = this.pending.get(msg.id);
        if (p) { this.pending.delete(msg.id); clearTimeout(p.timer); p.resolve(msg); }
    }

    _reset(err) {
        this.proc = null;
        this.ready = null;
        this.buf = '';
        for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(err); }
        this.pending.clear();
    }

    async call(action, payload = {}, timeoutMs = 20000) {
        await this.start();
        return new Promise((resolve, reject) => {
            const id = this.nextId++;
            const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('Auto-type took too long.')); }, timeoutMs);
            this.pending.set(id, { resolve, reject, timer });
            this.proc.stdin.write(JSON.stringify({ id, action, ...payload }) + '\n'); // secrets travel over this pipe only
        });
    }

    stop() {
        const ps = this.proc;
        this._reset(new Error('stopped'));
        if (ps) { try { ps.stdin.end(); ps.kill(); } catch (e) { /* already gone */ } }
    }
}

/* ---------------------------------------------------------------- matching */
const brand = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// words too general to identify a site: a window that says "Login" must not match every item called "Login"
const TOO_GENERAL = new Set(['login', 'signin', 'signup', 'account', 'accounts', 'home', 'portal', 'auth', 'mail', 'email', 'app', 'web', 'online', 'www', 'sign', 'password', 'untitled']);

function hostOfUrl(url) {
    try { return new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; }
}

// The short name of the site: github.com -> "github"; an app login (android://...@com.facebook.katana/) -> "facebook"
function hostBrand(url) {
    const u = String(url || '').trim();
    const app = /^android(?:app)?:\/\/(?:.*@)?([a-z0-9_.]+)/i.exec(u);
    if (app) return (app[1].split('.')[1] || '').toLowerCase();
    if (!u || /^[a-z][a-z0-9+.-]*:\/\//i.test(u) && !/^https?:/i.test(u)) return '';
    const parts = hostOfUrl(u).split('.');
    return parts.length >= 2 ? parts[parts.length - 2] : (parts[0] || '');
}

function displayNameOf(c) {
    const generic = ['sign up', 'signup', 'account', 'login', 'signin', 'register', 'home', 'portal', 'auth'];
    const n = String(c.site_name || '').trim();
    if (n && !generic.includes(n.toLowerCase()) && !n.startsWith('http')) return n;
    const b = hostBrand(c.url);
    return b ? b.charAt(0).toUpperCase() + b.slice(1) : (n || 'Untitled');
}

function keysFor(c) {
    const keys = new Set();
    for (const k of [brand(c.site_name), brand(hostBrand(c.url))]) if (k.length >= 3 && !TOO_GENERAL.has(k)) keys.add(k);
    return [...keys];
}

// How well does each item fit the window the user was in? 3 = its web address is in the title, 2 = its name is in the
// title or the program name (e.g. "Ubisoft Connect"), 0 = no sign of it.
function rank(creds, win) {
    const title = brand(win.title), rawTitle = String(win.title || '').toLowerCase(), program = brand(win.process);
    return creds.map((c, i) => {
        let score = 0;
        for (const k of keysFor(c)) if (title.includes(k) || program.includes(k)) score = Math.max(score, 2);
        const host = hostOfUrl(c.url);
        if (host && host.includes('.') && rawTitle.includes(host)) score = 3;
        return { i, c, score };
    });
}

// The authenticator account (2-step codes) that belongs to an item, if any
function accountFor(c, accounts) {
    const keys = keysFor(c);
    return (accounts || []).find((a) => {
        const k = brand(a.issuer);
        return k.length >= 3 && keys.some((x) => x.includes(k) || k.includes(x));
    });
}

// What the chooser window shows: names and usernames only, never passwords
function chooserItems(creds, win, accounts) {
    return rank(creds, win)
        .filter(({ c }) => !c.type || c.type === 'login') // notes, cards and identities have nothing to type into a login box
        .map(({ i, c, score }) => ({ i, name: displayNameOf(c), username: c.username || '', host: hostOfUrl(c.url), favorite: !!c.favorite, score, hasCode: !!accountFor(c, accounts) }))
        .sort((a, b) => b.score - a.score || Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
}

// What to type for each mode
function stepsFor(mode, c, code, pressEnter) {
    const steps = [];
    if (mode === 'username') { steps.push({ text: c.username || '' }); return steps; }
    if (mode === 'password') steps.push({ text: c.password || '' });
    else if (mode === 'code') steps.push({ text: code || '' });
    else { // 'login': username, Tab, password
        if (c.username) { steps.push({ text: c.username }); steps.push({ key: 'tab' }); }
        steps.push({ text: c.password || '' });
    }
    if (pressEnter) steps.push({ key: 'enter' });
    return steps;
}

module.exports = { Helper, rank, chooserItems, accountFor, stepsFor, displayNameOf };
