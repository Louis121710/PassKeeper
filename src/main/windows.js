"use strict";
// The main window, the tray icon, and the Electron hardening that applies to every window.
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, Tray, Menu, nativeImage, dialog, session } = require('electron');

const ROOT = path.join(__dirname, '..', '..');
const RENDERER = path.join(__dirname, '..', 'renderer');
const asset = (name) => path.join(ROOT, 'assets', name);

// Rules for every window and web page in the app
function hardenElectron() {
    // No web page may ask for the camera, microphone, location, notifications and so on
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    app.on('web-contents-created', (event, contents) => {
        contents.on('will-attach-webview', (e) => e.preventDefault());   // no embedded <webview> tags
    });
}

module.exports = function registerWindows(ctx) {
    const { store } = ctx;
    const pageErrors = []; // errors reported by the page, shown in the startup popup if the interface fails
    let win = null;
    let tray = null;
    let toldAboutTray = false;
    const startHidden = process.argv.includes('--hidden');

    ctx.window = () => win;
    ctx.send = (channel, ...args) => { if (win && !win.isDestroyed()) win.webContents.send(channel, ...args); };
    ctx.showWindow = () => {
        if (!win || win.isDestroyed()) return;
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
    };

    // If the interface can't start, say exactly why instead of showing a dead screen
    function selfCheck() {
        setTimeout(async () => {
            try {
                const r = await win.webContents.executeJavaScript('({ booted: window.__pkBooted === true, api: typeof window.api })');
                if (!r.booted || r.api !== 'object') {
                    dialog.showErrorBox('PassKeeper’s interface did not start',
                        `Interface script started: ${r.booted}\nSecure bridge (preload): ${r.api}\n\n` +
                        (pageErrors.length ? `Error reported by the page:\n${pageErrors.slice(-3).join('\n')}\n\n` : '') +
                        'Please report this on the project page and include this whole message.');
                }
            } catch (e) {
                console.error('Self-check failed:', e.message);
            }
        }, 1500);
    }

    function create() {
        const icon = nativeImage.createFromPath(asset('icon.png'));
        win = new BrowserWindow({
            width: 1320, height: 860, minWidth: 980, minHeight: 640,
            backgroundColor: '#f4f6f9', autoHideMenuBar: true, title: 'PassKeeper', show: !startHidden,
            ...(icon.isEmpty() ? {} : { icon }),
            webPreferences: {
                preload: path.join(__dirname, '..', 'preload', 'preload.js'),
                nodeIntegration: false, contextIsolation: true, sandbox: true,
                devTools: ctx.devTools, webSecurity: true, allowRunningInsecureContent: false
            }
        });
        if (ctx.contentProtection) win.setContentProtection(true);

        const wc = win.webContents;
        wc.setWindowOpenHandler(() => ({ action: 'deny' }));
        wc.on('will-navigate', (event) => event.preventDefault());
        wc.on('did-finish-load', () => { store.lock(); selfCheck(); }); // a reload always returns to the lock screen
        wc.on('console-message', (event, level, message) => { // the signature differs between Electron versions
            const text = event && typeof event.message === 'string' ? event.message : message;
            const lvl = event && event.level !== undefined ? event.level : level;
            if (text && (lvl === 'error' || lvl === 3)) pageErrors.push(String(text).slice(0, 300));
        });
        wc.on('preload-error', (event, preloadPath, error) => dialog.showErrorBox('PassKeeper could not load its secure bridge', `${preloadPath}\n\n${error && error.message}`));
        wc.on('did-fail-load', (event, code, description, url, isMainFrame) => {
            if (code === -3 || isMainFrame === false) return;
            dialog.showErrorBox('PassKeeper could not load its page', `${description} (${code})\n${url}`);
        });

        // Closing the window locks the vault and keeps PassKeeper running in the tray (so the auto-type shortcut keeps working)
        win.on('close', (event) => {
            if (ctx.isQuitting || !tray || !ctx.prefs.closeToTray) return;
            event.preventDefault();
            ctx.lockNow(true);
            win.hide();
            if (!toldAboutTray) {
                toldAboutTray = true;
                ctx.say('PassKeeper is still running in the tray. The vault is locked. Right-click the tray icon to quit.');
            }
        });
        win.on('minimize', () => { if (ctx.prefs.lockOnMinimize && store.isUnlocked()) ctx.lockNow(true); });

        win.loadFile(path.join(RENDERER, 'index.html'));
        return win;
    }

    function createTray() {
        const image = nativeImage.createFromPath(asset('tray.png'));
        if (image.isEmpty()) return; // no icon file: skip the tray (and then closing the window simply quits)
        tray = new Tray(image);
        tray.setToolTip('PassKeeper');
        const menu = Menu.buildFromTemplate([
            { label: 'Open PassKeeper', click: () => ctx.showWindow() },
            { label: 'Lock now', click: () => ctx.lockNow(true) },
            { type: 'separator' },
            { label: 'Quit PassKeeper', click: () => { ctx.isQuitting = true; app.quit(); } }
        ]);
        tray.setContextMenu(menu);
        tray.on('click', () => ctx.showWindow());
    }

    // Applies the settings that affect windows. The few that matter before unlocking are remembered in ctx.prefs.
    ctx.applySettings = (settings) => {
        ctx.prefs = { closeToTray: settings.closeToTray !== false, lockOnMinimize: !!settings.lockOnMinimize };
        ctx.contentProtection = !!settings.blockScreenshots;
        for (const w of BrowserWindow.getAllWindows()) { try { w.setContentProtection(ctx.contentProtection); } catch (e) { /* ignore */ } }
        if (app.isPackaged && !ctx.demo) app.setLoginItemSettings({ openAtLogin: !!settings.openAtLogin, args: ['--hidden'] });
        ctx.autotype.apply(settings);
    };
    ctx.prefs = { closeToTray: true, lockOnMinimize: false };

    ctx.windows = { create, createTray, hardenElectron, hasTray: () => !!tray, hasIcon: () => fs.existsSync(asset('icon.png')) };
};
