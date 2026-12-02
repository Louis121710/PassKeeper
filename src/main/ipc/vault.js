"use strict";
// Sign-in, account and vault handlers.
const fs = require('fs');
const path = require('path');
const { dialog } = require('electron');
const { handle } = require('../ipc');
const { checkVaultFile } = require('../backup');
const { SHOWCASE_CODE } = require('../demo');

const fmtWait = (s) => (s >= 60 ? `${Math.ceil(s / 60)} minute${Math.ceil(s / 60) === 1 ? '' : 's'}` : `${s} second${s === 1 ? '' : 's'}`);

module.exports = function registerVaultIpc(ctx) {
    const { store, security, config } = ctx;

    // ----- who is allowed to sign in -----
    handle('status', () => ({
        ...store.status(),
        locationMissing: config.isCustomVaultPath && !store.exists(), // the vault was moved (e.g. to a synced folder) and is not there now
        vaultPath: store.filePath,
        demo: ctx.demo,
        wait: security.check()                                       // are we in a "too many wrong passwords" delay?
    }));

    handle('create-profile', async ({ name, password, pin } = {}) => {
        const legacy = ctx.legacy.read();
        await store.createProfile({ name, password, pin, credentials: legacy.credentials || [] });
        // only after the encrypted vault is written AND verified do we remove the plaintext copy
        if (legacy.exists && legacy.credentials !== null) ctx.legacy.wipe();
        ctx.freshProfile = true; // lets the sign-up wizard create the first recovery key without asking for the password again
        ctx.log('profile-created');
        return {};
    });

    // The demo code opens the demo (a separate process with invented data). It unlocks nothing and does not count as a wrong password.
    const showcase = () => { ctx.launchDemo({ showcase: true }); return { ok: false, showcase: true }; };

    handle('unlock-password', async (password) => {
        if (!ctx.demo && password === SHOWCASE_CODE) return showcase();
        const gate = security.check();
        if (!gate.allowed) return { ok: false, tooMany: true, retryInSeconds: gate.retryInSeconds, error: `Too many wrong passwords. Try again in ${fmtWait(gate.retryInSeconds)}.` };
        const ok = await store.unlockPassword(password);
        if (!ok) {
            const wait = security.fail();
            return { ok: false, wrong: true, retryInSeconds: wait };
        }
        ctx.afterUnlock('password');
        return {};
    });

    handle('unlock-pin', async (pin) => {
        if (!ctx.demo && String(pin) === SHOWCASE_CODE) return showcase();
        const res = await store.unlockPin(pin);
        if (res.ok) ctx.afterUnlock('PIN');
        else if (!res.unavailable) security.note();
        return res;
    });

    // Forgot the password: the recovery key opens the vault and a new password is chosen in the same step
    handle('recover-vault', async ({ key, newPassword } = {}) => {
        const gate = security.check();
        if (!gate.allowed) throw new Error(`Too many wrong tries. Try again in ${fmtWait(gate.retryInSeconds)}.`);
        const ok = await store.resetPasswordWithRecovery(key, newPassword);
        if (!ok) {
            security.fail();
            throw new Error('That recovery key is not correct. Check it against your saved copy: it has 8 groups of 4 letters and numbers.');
        }
        ctx.afterUnlock('recovery key');
        ctx.log('password-reset', 'with the recovery key');
        return {};
    });

    handle('lock', () => { ctx.lockNow(false); return {}; });

    // ----- data (only works while unlocked) -----
    handle('get-data', () => {
        const settings = store.getSettings();
        ctx.applySettings(settings);
        const securityNotice = ctx.pendingNotice;
        ctx.pendingNotice = null;
        ctx.autoBackup('unlock');
        return {
            profile: store.getProfile(), credentials: store.getAll(), trash: store.getTrash(), settings,
            autotype: ctx.autotype.status(), recoveryEnabled: store.hasRecovery(), securityNotice, demo: ctx.demo
        };
    });

    handle('save-credentials', (list) => { store.setAll(list); return {}; });
    handle('save-all', ({ credentials, trash } = {}) => { store.setAllWithTrash(credentials, trash); return {}; });

    handle('save-settings', async (patch, password) => {
        if (patch && patch.requireReauth === false && store.getSettings().requireReauth) await ctx.verify(password, true); // switching the safety check off needs the password
        store.setSettings(patch);
        const settings = store.getSettings();
        ctx.applySettings(settings);
        for (const k of ['requireReauth', 'blockScreenshots', 'autoBackup', 'closeToTray']) if (patch && k in patch) ctx.log('setting', `${k} = ${settings[k]}`);
        return { autotype: ctx.autotype.status() };
    });

    handle('set-pin', async (pin) => { await store.setPin(pin); ctx.log('pin-set'); return {}; });
    handle('remove-pin', () => { store.removePin(); ctx.log('pin-removed'); return {}; });
    handle('change-password', async ({ oldPassword, newPassword } = {}) => {
        await ctx.verify(oldPassword, true);
        await store.changePassword(oldPassword, newPassword);
        ctx.log('password-changed');
        return {};
    });
    handle('rename-profile', (name) => { store.rename(name); return {}; });

    // ----- recovery key -----
    handle('create-recovery-key', async (password) => {
        if (!ctx.freshProfile) await ctx.verify(password, true);
        const key = await store.createRecoveryKey();
        ctx.freshProfile = false;
        ctx.log('recovery-key-created');
        return { key };
    });

    // ----- security activity -----
    handle('security-log', () => ({ log: store.getLog() }));

    // ----- where the vault lives -----
    handle('vault-info', () => ({ path: store.filePath, custom: config.isCustomVaultPath, backupDir: config.backupDir }));

    // Move the vault to another folder (for example one that OneDrive or Google Drive keeps in sync across computers)
    handle('move-vault', async (password) => {
        await ctx.verify(password, true);
        const { canceled, filePaths } = await dialog.showOpenDialog(ctx.window(), { title: 'Choose a folder for your vault', properties: ['openDirectory', 'createDirectory'] });
        if (canceled || !filePaths.length) return { cancelled: true };
        const dest = path.join(filePaths[0], 'vault.enc');
        if (fs.existsSync(dest)) throw new Error('A vault file already exists in that folder. Choose a different folder, or use "Use a vault from another folder" instead.');
        ctx.autoBackup('before-move', true);
        ctx.log('vault-moved', dest);   // written first so the copy carries the entry
        fs.copyFileSync(store.filePath, dest);
        const old = store.filePath;
        store.setFilePath(dest);   // locks the vault
        config.set({ vaultPath: dest });
        try { fs.unlinkSync(old); } catch (e) { /* the old copy could not be removed: harmless, it is encrypted */ }
        ctx.afterLock();
        return { path: dest };
    });

    // Point PassKeeper at a vault that already exists somewhere else (a synced folder, a USB stick, a new computer)
    handle('use-vault-file', async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(ctx.window(), {
            title: 'Choose your vault file', filters: [{ name: 'PassKeeper vault', extensions: ['enc'] }], properties: ['openFile']
        });
        if (canceled || !filePaths.length) return { cancelled: true };
        const info = checkVaultFile(filePaths[0]);
        store.setFilePath(filePaths[0]);
        config.set({ vaultPath: filePaths[0] });
        ctx.afterLock();
        return { path: filePaths[0], profileName: info.profileName };
    });

    // Go back to the normal location. If the vault is somewhere else and there is none in the normal place yet, it is copied there first.
    handle('use-default-vault', () => {
        const home = path.join(config.dir, 'vault.enc');
        if (home !== store.filePath && store.exists() && !fs.existsSync(home)) fs.copyFileSync(store.filePath, home);
        store.setFilePath(home);
        config.set({ vaultPath: null });
        ctx.afterLock();
        return {};
    });

    handle('erase-vault', async (password) => {
        await ctx.verify(password, true);
        await store.erase(password);
        if (fs.existsSync(ctx.legacy.path)) ctx.legacy.wipe();
        ctx.afterLock();
        return {};
    });
};
