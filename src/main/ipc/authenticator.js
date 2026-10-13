"use strict";
// 2-step codes. The secret keys stay in this process. The page only ever sees account names and the code showing right now.
const crypto = require('crypto');
const jsQR = require('jsqr');
const { dialog, desktopCapturer, screen, nativeImage } = require('electron');
const { handle, pause } = require('../ipc');
const { totp, parseOtpInput } = require('../../shared/totp');

const publicAccount = ({ secret, ...rest }) => rest;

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

module.exports = function registerAuthenticatorIpc(ctx) {
    const { store } = ctx;

    // Adds accounts, skipping any whose secret is already saved. Also used by the importers.
    ctx.addAccounts = (entries) => {
        const list = store.getAuthenticators();
        let added = 0, skipped = 0;
        const names = [];
        for (const e of entries) {
            if (list.some((a) => a.secret === e.secret)) { skipped++; continue; }
            list.push({ id: crypto.randomUUID(), ...e, addedAt: new Date().toISOString() });
            names.push(e.issuer || e.account || 'Account');
            added++;
        }
        store.setAuthenticators(list);
        if (added) ctx.log('2step-added', `${added} account${added === 1 ? '' : 's'}`);
        return { added, skipped, names };
    };

    handle('totp-list', () => ({ accounts: store.getAuthenticators().map(publicAccount) }));

    handle('totp-codes', () => {
        const now = Date.now();
        const codes = {};
        for (const a of store.getAuthenticators()) codes[a.id] = totp(a, now);
        return { codes, now };
    });

    handle('totp-add', (input) => ctx.addAccounts(parseOtpInput(input)));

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
        const a = list.find((x) => x.id === id);
        if (!a) throw new Error('That account no longer exists.');
        store.setAuthenticators(list.filter((x) => x.id !== id));
        ctx.log('2step-removed', a.issuer || a.account);
        return {};
    });

    // The setup key lets someone else make the same codes, so it is only shown after the password is asked for again
    handle('totp-secret', async ({ id, password } = {}) => {
        await ctx.verify(password);
        const a = store.getAuthenticators().find((x) => x.id === id);
        if (!a) throw new Error('That account no longer exists.');
        ctx.log('2step-key-shown', a.issuer || a.account);
        return { secret: a.secret.replace(/(.{4})/g, '$1 ').trim() };
    });

    // source: 'screen' (look for a QR code on screen; nothing is saved or sent) or 'file' (a picture of one)
    handle('totp-scan', async (source) => {
        store.getAuthenticators(); // throws if locked
        const win = ctx.window();
        let text = null;
        if (source === 'file') {
            const { canceled, filePaths } = await dialog.showOpenDialog(win, {
                title: 'Choose a picture of the QR code', filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp'] }], properties: ['openFile']
            });
            if (canceled || filePaths.length === 0) return { cancelled: true };
            const image = nativeImage.createFromPath(filePaths[0]);
            if (image.isEmpty()) throw new Error('That file is not a picture PassKeeper can read.');
            text = decodeQr(image);
        } else {
            win.minimize(); // step aside so the QR code behind PassKeeper is visible
            await pause(700);
            let shots = [];
            try { shots = await screenshots(); } finally { win.restore(); win.focus(); }
            for (const s of shots) { text = decodeQr(s); if (text) break; }
        }
        if (!text) throw new Error(source === 'file' ? 'No QR code was found in that picture.' : 'No QR code was found on your screen. Make sure the whole code is showing, then try again.');
        if (!/^otpauth(-migration)?:/i.test(text)) throw new Error('That QR code is not a 2-step setup code.');
        return ctx.addAccounts(parseOtpInput({ uri: text }));
    });
};
