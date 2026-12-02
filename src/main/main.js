"use strict";
// PassKeeper: entry point of the main process. Builds the shared context and starts the modules.
const path = require('path');
const fs = require('fs');
const os = require('os');
const { app, safeStorage, powerMonitor, clipboard, Notification } = require('electron');

const IS_DEMO = process.argv.includes('--demo');
const IS_SHOWCASE = IS_DEMO && process.argv.includes('--showcase');   // opened by the demo code: signs itself in
// Demo mode uses a throwaway folder so a real vault is never touched. It is removed again when the demo closes.
const DEMO_DIR = IS_DEMO ? fs.mkdtempSync(path.join(os.tmpdir(), 'passkeeper-demo-')) : null;
if (IS_DEMO) {
    app.setPath('userData', DEMO_DIR);
    // sweep demo folders left behind by an earlier crash or forced close
    try {
        for (const name of fs.readdirSync(os.tmpdir())) {
            const p = path.join(os.tmpdir(), name);
            if (name.startsWith('passkeeper-demo-') && p !== DEMO_DIR && Date.now() - fs.statSync(p).mtimeMs > 24 * 3600 * 1000) fs.rmSync(p, { recursive: true, force: true });
        }
    } catch (e) { /* best effort */ }
}

const Config = require('./config');
const VaultStore = require('./vault-store');
const SecurityState = require('./security-state');
const { seedDemo, DEMO_PASSWORD } = require('./demo');

// Only one PassKeeper at a time per data folder (a second launch just brings the first one forward)
const gotLock = IS_DEMO || app.requestSingleInstanceLock();
if (!gotLock) {
    app.quit();
} else {
    start();
}

// Chromium may still hold files open while quitting, so if the folder cannot be removed yet, a tiny detached helper retries after we exit
function removeDemoFolder() {
    try { fs.rmSync(DEMO_DIR, { recursive: true, force: true }); return; } catch (e) { /* still in use */ }
    try {
        // ping is only a portable "wait a few seconds"; the quotes keep a path with spaces in one piece
        const cmd = `"ping -n 6 127.0.0.1 >nul & rmdir /s /q "${DEMO_DIR}""`;
        require('child_process').spawn('cmd.exe', ['/d', '/s', '/c', cmd], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref();
    } catch (err) { /* the OS clears the temp folder eventually */ }
}

function start() {
    const userData = app.getPath('userData');
    const config = new Config(userData);
    const store = new VaultStore(config.vaultPath, safeStorage);
    const security = new SecurityState(path.join(userData, 'security.json'));
    const fmt = (s) => (s >= 60 ? `${Math.ceil(s / 60)} minute${Math.ceil(s / 60) === 1 ? '' : 's'}` : `${s} second${s === 1 ? '' : 's'}`);

    const ctx = {
        store, config, security,
        devTools: !app.isPackaged,            // developer tools are switched off in the installed app
        demo: IS_DEMO ? { password: DEMO_PASSWORD, auto: IS_SHOWCASE } : null,
        freshProfile: false,                  // true right after the profile is created, until the first lock
        pendingNotice: null,                  // "N wrong password attempts" shown once after the next successful sign-in
        secretOnClipboard: '',
        contentProtection: false,
        isQuitting: false,
        legacy: require('./legacy')(userData),

        // Starts PassKeeper in demo mode as a separate process with its own throwaway profile, so nothing it does can touch the real vault.
        // showcase = opened from the lock screen with the demo code: the real window steps aside and comes back when the demo closes.
        launchDemo({ showcase = false } = {}) {
            if (IS_DEMO) throw new Error('This already is the demo.');
            if (ctx.showcaseChild) return;
            const args = [...(app.isPackaged ? [] : [app.getAppPath()]), '--demo', ...(showcase ? ['--showcase'] : [])];
            const child = require('child_process').spawn(process.execPath, args, { stdio: 'ignore', detached: !showcase });
            child.on('error', () => { ctx.showcaseChild = null; ctx.say('The demo could not be started.'); });
            if (!showcase) { child.unref(); return; }
            ctx.showcaseChild = child;
            ctx.autotype.stop();                         // let the demo have the auto-type shortcut
            const win = ctx.window();
            if (win && !win.isDestroyed()) win.hide();
            child.on('exit', () => {
                ctx.showcaseChild = null;
                ctx.autotype.apply({});
                if (!ctx.isQuitting) ctx.showWindow();
            });
        },

        // A Windows notification: visible even when PassKeeper is not the window in front
        say(message) { try { if (Notification.isSupported()) new Notification({ title: 'PassKeeper', body: message, silent: true }).show(); } catch (e) { /* ignore */ } },

        // The security log lives inside the encrypted vault, so it can only be written while unlocked
        log(event, detail) { try { if (store.isUnlocked()) store.addLog(event, detail); } catch (e) { console.error('Could not write the security log:', e.message); } },

        // Ask for the account password again before a sensitive action. Wrong tries count towards the same delay as the lock screen.
        async verify(password, always = false) {
            if (!always && !store.getSettings().requireReauth) return;
            const gate = security.check();
            if (!gate.allowed) throw new Error(`Too many wrong passwords. Try again in ${fmt(gate.retryInSeconds)}.`);
            if (!(await store.verifyPassword(password))) {
                const wait = security.fail();
                throw new Error(wait ? `That password is not correct. Wait ${fmt(wait)} before trying again.` : 'That password is not correct.');
            }
        },

        afterUnlock(method) {
            const info = security.success();
            ctx.log('unlock', method);
            if (info.failed) {
                ctx.pendingNotice = info;
                ctx.log('failed-attempts', `${info.failed} wrong attempt${info.failed === 1 ? '' : 's'} before this sign-in`);
            }
        },

        clearSecretClipboard() {
            try { if (ctx.secretOnClipboard && clipboard.readText() === ctx.secretOnClipboard) clipboard.clear(); } catch (e) { /* ignore */ }
            ctx.secretOnClipboard = '';
        },
        lockNow(notifyWindow) {
            store.lock();
            ctx.freshProfile = false;
            ctx.clearSecretClipboard();
            if (notifyWindow) ctx.send('vault-locked');
        },
        afterLock() { ctx.clearSecretClipboard(); }
    };

    // Modules add their own handlers and helpers to the context (the order matters a little: windows first, then the rest)
    require('./windows')(ctx);
    require('./autotype-service')(ctx);
    require('./ipc/vault')(ctx);
    require('./ipc/authenticator')(ctx);
    require('./ipc/data')(ctx);
    require('./ipc/login-window')(ctx);

    app.on('second-instance', () => ctx.showWindow());

    app.whenReady().then(async () => {
        ctx.windows.hardenElectron();
        if (IS_DEMO) await seedDemo(store);
        ctx.windows.create();
        if (!IS_DEMO) ctx.windows.createTray();   // the demo has no tray: closing its window ends it (and deletes its profile)
        ctx.autotype.apply({}); // the shortcut works from the start (before unlocking it just brings PassKeeper forward)
        powerMonitor.on('lock-screen', () => ctx.lockNow(true)); // lock when the computer locks or sleeps
        powerMonitor.on('suspend', () => ctx.lockNow(true));
        setInterval(() => { if (store.isUnlocked()) ctx.autoBackup('scheduled'); }, 6 * 3600 * 1000);
        app.on('activate', () => ctx.showWindow());
    });

    app.on('window-all-closed', () => {
        ctx.lockNow(false);
        if (!ctx.windows.hasTray() || ctx.isQuitting) app.quit();
    });
    app.on('before-quit', () => { ctx.isQuitting = true; ctx.lockNow(false); });
    app.on('will-quit', () => ctx.autotype.stop());
    if (IS_DEMO) app.on('quit', removeDemoFolder);

}
