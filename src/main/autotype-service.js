"use strict";
// AUTO-TYPE: type a login into any window (browser, game launcher, desktop app) with a global shortcut.
// Flow: shortcut -> note which window you are in -> show a small picker (matching accounts first) -> type into that window.
// Passwords are read here from the unlocked vault and sent straight to the helper. The picker never sees them.
const path = require('path');
const { BrowserWindow, ipcMain, globalShortcut, Notification } = require('electron');
const { handle, pause } = require('./ipc');
const VaultStore = require('./vault-store');
const { Helper, chooserItems, accountFor, stepsFor } = require('./autotype');
const { totp } = require('../shared/totp');

const RENDERER = path.join(__dirname, '..', 'renderer');
const MODES = ['login', 'password', 'username', 'code'];

module.exports = function registerAutotype(ctx) {
    const { store } = ctx;
    const helper = new Helper();
    let cfg = { autotype: true, autotypeKey: VaultStore.AUTOTYPE_KEYS[0], autotypeAsk: true, autotypeEnter: false };
    let status = { registered: false, key: '', wanted: '', error: '' };
    let chooserWin = null;
    let pending = null; // { items, target, resolve }
    let busy = false;

    function apply(settings = {}) {
        cfg = {
            autotype: settings.autotype !== undefined ? !!settings.autotype : cfg.autotype,
            autotypeKey: settings.autotypeKey || cfg.autotypeKey,
            autotypeAsk: settings.autotypeAsk !== undefined ? !!settings.autotypeAsk : cfg.autotypeAsk,
            autotypeEnter: settings.autotypeEnter !== undefined ? !!settings.autotypeEnter : cfg.autotypeEnter
        };
        if (status.key) { try { globalShortcut.unregister(status.key); } catch (e) { /* was not registered */ } }
        status = { registered: false, key: '', wanted: cfg.autotypeKey, error: '' };
        if (process.platform !== 'win32') { status.error = 'Auto-type works on Windows only.'; return status; }
        if (!cfg.autotype) return status;
        // Another program may already own the chosen shortcut (the Claude app uses Ctrl+Alt+Space, for example): then use the next free one
        const order = [cfg.autotypeKey, ...VaultStore.AUTOTYPE_KEYS.filter((k) => k !== cfg.autotypeKey)];
        for (const key of order) {
            let ok = false;
            try { ok = globalShortcut.register(key, () => onKey().catch((e) => console.error('Auto-type failed:', e.message))); } catch (e) { ok = false; }
            if (ok) { status.registered = true; status.key = key; break; }
        }
        if (!status.registered) status.error = 'Every offered shortcut is already used by another program, so auto-type cannot start.';
        else helper.start().catch((e) => console.error('Auto-type helper could not start:', e.message)); // warm it up so the shortcut feels instant
        return status;
    }

    const isOwnWindow = (hwnd) => BrowserWindow.getAllWindows().some((w) => {
        try { return Number(w.getNativeWindowHandle().readBigUInt64LE(0)) === Number(hwnd); } catch (e) { return false; }
    });

    async function onKey() {
        if (chooserWin && !chooserWin.isDestroyed()) { chooserWin.close(); return; } // pressing it again cancels
        if (busy) return;
        busy = true;
        try {
            const target = await helper.call('foreground'); // look at the window BEFORE showing anything of ours
            if (!target.ok || isOwnWindow(target.hwnd)) return;

            if (!store.isUnlocked()) { // nothing to type yet: bring PassKeeper forward so it can be unlocked
                ctx.showWindow();
                ctx.send('notice', 'Unlock PassKeeper, then press the shortcut again in the window you want to sign in to.');
                return;
            }
            const creds = store.getAll();
            const items = chooserItems(creds, target, store.getAuthenticators().map((a) => ({ issuer: a.issuer })));
            if (!items.length) return ctx.say('Your vault has no logins yet.');
            const best = items[0];
            const clearBest = best.score > 0 && (items.length === 1 || best.score > items[1].score);
            if (!cfg.autotypeAsk && clearBest) return await typeNow(best.i, 'login', target); // "do not ask" and one clear match
            await showChooser(items, target);
        } finally {
            busy = false;
        }
    }

    function showChooser(items, target) {
        return new Promise((resolve) => {
            const win = new BrowserWindow({
                width: 580, height: 470, frame: false, resizable: false, minimizable: false, maximizable: false,
                alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: '#ffffff',
                webPreferences: { preload: path.join(__dirname, '..', 'preload', 'chooser-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, devTools: ctx.devTools }
            });
            if (ctx.contentProtection) win.setContentProtection(true);
            chooserWin = win;
            pending = { items, target, resolve };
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
                const p = pending;
                pending = null;
                if (p) p.resolve(); // cancelled
            });
            win.loadFile(path.join(RENDERER, 'chooser.html'));
        });
    }

    async function typeNow(index, mode, target) {
        try {
            const c = store.getAll()[index]; // throws if the vault locked in the meantime
            if (!c || !MODES.includes(mode)) return;
            let code = '';
            if (mode === 'code') {
                const account = accountFor(c, store.getAuthenticators());
                if (!account) return ctx.say('There are no 2-step codes saved for this account.');
                code = totp(account).code;
            }
            const res = await helper.call('type', { hwnd: target.hwnd, steps: stepsFor(mode, c, code, cfg.autotypeEnter) });
            if (!res.ok) ctx.say(res.reason === 'focus' ? 'Could not go back to that window, so nothing was typed.' : 'Auto-type did not work.');
            else {
                ctx.send('activity'); // counts as using PassKeeper (restarts the auto-lock timer)
                ctx.log('auto-type', `${mode} for ${c.site_name || 'an item'}`);
            }
        } catch (e) {
            ctx.say(e.message === 'Vault is locked.' ? 'PassKeeper locked before it could type.' : 'Auto-type did not work.');
        }
    }

    const fromChooser = (event) => chooserWin && !chooserWin.isDestroyed() && event.sender === chooserWin.webContents && pending;

    ipcMain.handle('chooser-data', (event) => {
        const p = fromChooser(event);
        return p ? { items: p.items, title: p.target.title, process: p.target.process, enterAfter: cfg.autotypeEnter } : null;
    });
    ipcMain.handle('chooser-pick', async (event, { i, mode } = {}) => {
        const p = fromChooser(event);
        if (!p || !p.items.some((x) => x.i === i)) return;
        pending = null; // so closing the picker does not count as cancelling
        chooserWin.close();
        await pause(150); // let Windows hand the focus back
        await typeNow(i, mode, p.target);
        p.resolve();
    });
    ipcMain.handle('chooser-cancel', (event) => { if (fromChooser(event)) chooserWin.close(); });
    handle('autotype-status', () => ({ autotype: status }));

    ctx.autotype = {
        apply,
        status: () => status,
        stop: () => { try { globalShortcut.unregisterAll(); } catch (e) { /* ignore */ } helper.stop(); },
        protectChooser: (on) => { if (chooserWin && !chooserWin.isDestroyed()) chooserWin.setContentProtection(on); }
    };
    // so a Windows notification can be shown from anywhere
    ctx.say = ctx.say || ((message) => { try { if (Notification.isSupported()) new Notification({ title: 'PassKeeper', body: message, silent: true }).show(); } catch (e) { /* ignore */ } });
};
