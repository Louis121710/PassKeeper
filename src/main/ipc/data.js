"use strict";
// Import, export, backup/restore, clipboard, and the small utility handlers.
const fs = require('fs');
const path = require('path');
const { app, dialog, clipboard, shell, net } = require('electron');
const { handle } = require('../ipc');
const { toCSV } = require('../../shared/csv');
const { parseSpass } = require('../../shared/spass');
const { parseExport } = require('../../shared/importers');
const { auditCredentials } = require('../../shared/audit');
const { generatePassword } = require('../../shared/generator');
const { makeBackup, listBackups, checkVaultFile, restoreBackup } = require('../backup');

const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
const readImport = (file) => {
    if (fs.statSync(file).size > MAX_IMPORT_BYTES) throw new Error('That file is too large to be a password export.');
    return fs.readFileSync(file, 'utf8');
};

// What makes two items "the same", so importing twice never creates duplicates
const identity = (c) => c.type === 'note' ? `n|${c.site_name}|${c.notes}`
    : c.type === 'card' ? `c|${c.site_name}|${c.card_number}`
    : c.type === 'identity' ? `i|${c.site_name}|${c.id_email}`
    : `l|${c.url}|${c.username}|${c.password}`;

module.exports = function registerDataIpc(ctx) {
    const { store, config } = ctx;

    // Adds imported items to the vault, skipping ones that are already there
    function mergeItems(items) {
        const list = store.getAll();
        const seen = new Set(list.map(identity));
        let count = 0, skipped = 0;
        for (const raw of items) {
            const item = { ...raw };
            if ((item.type || 'login') === 'login') {
                if (!item.password && !item.username) continue;
                item.site_name = item.site_name || item.url || 'Imported entry';
            }
            const key = identity(item);
            if (seen.has(key)) { skipped++; continue; }
            seen.add(key);
            list.push({ ...item, createdAt: new Date().toISOString() });
            count++;
        }
        store.setAll(list);
        return { count, skipped };
    }

    const pick = async (title, filters) => {
        const { canceled, filePaths } = await dialog.showOpenDialog(ctx.window(), { title, filters, properties: ['openFile'] });
        return canceled || !filePaths.length ? null : filePaths[0];
    };

    // ----- import -----
    // Any export from Bitwarden, LastPass, 1Password, Dashlane, Chrome / Edge / Google, or a generic CSV
    handle('import-file', async () => {
        store.getAll(); // throws if locked
        const file = await pick('Choose your password export', [{ name: 'Password exports', extensions: ['csv', 'json'] }, { name: 'All files', extensions: ['*'] }]);
        if (!file) return { ok: false, message: 'Cancelled' };
        const parsed = parseExport(readImport(file));
        const result = mergeItems(parsed.items);
        const accounts = parsed.accounts.length ? ctx.addAccounts(parsed.accounts) : { added: 0, skipped: 0 };
        ctx.log('import', `${result.count} from ${parsed.source}`);
        return { ...result, source: parsed.source, accountsAdded: accounts.added, problems: parsed.problems.slice(0, 5) };
    });

    // Demo only: imports one of the bundled sample exports, so the importers can be tried without a file of your own
    handle('import-demo-sample', (which) => {
        if (!ctx.demo) throw new Error('Sample files are only available in the demo.');
        const files = { chrome: 'chrome-export.csv', bitwarden: 'bitwarden-export.csv' };
        if (!files[which]) throw new Error('Unknown sample file.');
        store.getAll(); // throws if locked
        const parsed = parseExport(readImport(path.join(__dirname, '..', 'demo-files', files[which])));
        const result = mergeItems(parsed.items);
        const accounts = parsed.accounts.length ? ctx.addAccounts(parsed.accounts) : { added: 0, skipped: 0 };
        ctx.log('import', `${result.count} from ${parsed.source} (sample)`);
        return { ...result, source: parsed.source, accountsAdded: accounts.added, problems: parsed.problems.slice(0, 5) };
    });

    handle('import-spass', async (password) => {
        store.getAll(); // throws if locked
        if (typeof password !== 'string' || !password) throw new Error('Type the password you chose when you exported from Samsung Pass.');
        const file = await pick('Select your Samsung Pass export', [{ name: 'Samsung Pass export', extensions: ['spass'] }, { name: 'All files', extensions: ['*'] }]);
        if (!file) return { ok: false, message: 'Cancelled' };
        const items = parseSpass(readImport(file), password).map((i) => ({ type: 'login', ...i, notes: '', tags: [], favorite: false, phone: '', location: '', card: '', security_keys: '' }));
        const result = mergeItems(items);
        ctx.log('import', `${result.count} from Samsung Pass`);
        return { ...result, source: 'Samsung Pass' };
    });

    // ----- export (readable passwords, so the password is asked for again) -----
    handle('export-csv', async (password) => {
        await ctx.verify(password);
        const logins = store.getAll().filter((c) => !c.type || c.type === 'login');
        const { canceled, filePath } = await dialog.showSaveDialog(ctx.window(), {
            title: 'Export passwords', defaultPath: 'passkeeper-export.csv', filters: [{ name: 'CSV Files', extensions: ['csv'] }]
        });
        if (canceled || !filePath) return { cancelled: true };
        fs.writeFileSync(filePath, toCSV(logins), { mode: 0o600 });
        ctx.log('export', `${logins.length} logins to a CSV file`);
        return { count: logins.length, path: filePath };
    });

    // ----- backups -----
    handle('backup-vault', async () => { // a copy saved wherever the user chooses
        store.getAll();
        const stamp = new Date().toISOString().slice(0, 10);
        const { canceled, filePath } = await dialog.showSaveDialog(ctx.window(), {
            title: 'Back up your encrypted vault', defaultPath: `passkeeper-backup-${stamp}.enc`, filters: [{ name: 'PassKeeper backup', extensions: ['enc'] }]
        });
        if (canceled || !filePath) return { cancelled: true };
        fs.copyFileSync(store.filePath, filePath); // still encrypted: it needs your account password to open
        ctx.log('backup', 'saved a copy by hand');
        return { path: filePath };
    });

    handle('backup-now', () => {
        store.getAll();
        const p = makeBackup(store.filePath, config.backupDir, { minAgeHours: 0 });
        ctx.log('backup', 'made one now');
        return { path: p };
    });

    handle('list-backups', () => ({
        dir: config.backupDir,
        backups: listBackups(config.backupDir).map(({ file, path: p, size, time }) => ({ file, path: p, size, time }))
    }));

    handle('choose-backup-dir', async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(ctx.window(), { title: 'Choose a folder for automatic backups', properties: ['openDirectory', 'createDirectory'] });
        if (canceled || !filePaths.length) return { cancelled: true };
        config.set({ backupDir: filePaths[0] });
        return { dir: filePaths[0] };
    });
    handle('reset-backup-dir', () => { config.set({ backupDir: null }); return { dir: config.backupDir }; });

    // Works whether or not the vault is unlocked, so it can also be used on a new computer or after a problem
    handle('restore-backup', async (given) => {
        let file = given;
        if (file) {
            if (path.dirname(path.resolve(file)) !== path.resolve(config.backupDir)) throw new Error('That backup is not in the backup folder.');
        } else {
            file = await pick('Choose a backup to restore', [{ name: 'PassKeeper backup', extensions: ['enc'] }]);
            if (!file) return { cancelled: true };
        }
        const info = checkVaultFile(file);
        ctx.lockNow(false);
        restoreBackup(file, store.filePath);
        ctx.afterLock();
        return { profileName: info.profileName };
    });

    ctx.autoBackup = (reason, force = false) => {
        try {
            if (!force && !store.getSettings().autoBackup) return;
            if (makeBackup(store.filePath, config.backupDir, { minAgeHours: force ? 0 : 24 })) ctx.log('backup', `automatic (${reason})`);
        } catch (e) { console.error('Automatic backup failed:', e.message); }
    };

    // ----- breach check, generator, clipboard -----
    handle('audit', async () => { const results = await auditCredentials(store.getAll()); ctx.log('breach-check'); return { results }; });
    handle('generate', (options) => ({ password: generatePassword(options) }));

    // Secrets are wiped from the clipboard after the time chosen in Settings (and when the vault locks), if still there
    handle('copy', (text, isSecret) => {
        if (typeof text !== 'string') throw new Error('Nothing to copy.');
        clipboard.writeText(text);
        let seconds = 0;
        if (isSecret) {
            ctx.secretOnClipboard = text;
            seconds = store.getSettings().clipboardClearSeconds;
            // only wipe it if it is still the most recent secret (a newer copy has its own timer)
            if (seconds > 0) setTimeout(() => { if (ctx.secretOnClipboard === text) ctx.clearSecretClipboard(); }, seconds * 1000);
        }
        return { seconds };
    });

    // Saves a small text file where the user chooses (used for the recovery key)
    handle('save-text', async ({ name, text } = {}) => {
        const { canceled, filePath } = await dialog.showSaveDialog(ctx.window(), { title: 'Save file', defaultPath: String(name || 'passkeeper.txt'), filters: [{ name: 'Text file', extensions: ['txt'] }] });
        if (canceled || !filePath) return { cancelled: true };
        fs.writeFileSync(filePath, String(text || ''), { mode: 0o600 });
        return { path: filePath };
    });

    // ----- small utilities -----
    handle('open-external', (url) => { // the computer's normal browser
        const u = new URL(url);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http(s) addresses can be opened.');
        shell.openExternal(u.href);
        return {};
    });

    handle('reveal-vault', () => { shell.showItemInFolder(store.filePath); return {}; });
    handle('reveal-backups', () => { fs.mkdirSync(config.backupDir, { recursive: true }); shell.openPath(config.backupDir); return {}; });

    // Site logos. Off by default: asking for them tells a third party which sites you use. Kept in memory only (never on disk).
    const icons = new Map();
    handle('site-icon', async (host) => {
        if (!store.getSettings().siteIcons) return { icon: null };
        host = String(host || '').toLowerCase();
        if (!/^[a-z0-9][a-z0-9.-]{2,98}$/.test(host) || !host.includes('.')) return { icon: null };
        if (icons.has(host)) return { icon: icons.get(host) };
        let icon = null;
        try {
            const res = await net.fetch(`https://icons.duckduckgo.com/ip3/${host}.ico`, { signal: AbortSignal.timeout(8000) });
            const type = res.headers.get('content-type') || '';
            const buf = Buffer.from(await res.arrayBuffer());
            if (res.ok && /^image\//.test(type) && buf.length > 80 && buf.length < 100 * 1024) icon = `data:${type};base64,${buf.toString('base64')}`;
        } catch (e) { /* offline or blocked: show the letter instead */ }
        icons.set(host, icon);
        return { icon };
    });

    // Starts a second copy of PassKeeper in demo mode: invented accounts in a throwaway profile, so people can try every feature
    handle('open-demo', () => {
        ctx.launchDemo();
        return {};
    });

    handle('app-info', () => {
        const pkg = require('../../../package.json');
        return {
            name: 'PassKeeper', version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node,
            platform: `${process.platform} ${process.arch}`, packaged: app.isPackaged, repo: (pkg.repository && (pkg.repository.url || pkg.repository)) || '', license: pkg.license || ''
        };
    });

    // Asks GitHub whether a newer release exists. Nothing is downloaded or installed: the user is pointed at the release page.
    handle('check-updates', async () => {
        const pkg = require('../../../package.json');
        const m = /github\.com[/:]([^/]+)\/([^/.]+)/i.exec((pkg.repository && (pkg.repository.url || pkg.repository)) || '');
        if (!m || m[1] === 'OWNER') return { unknown: true };   // no real repository URL set yet
        const res = await net.fetch(`https://api.github.com/repos/${m[1]}/${m[2]}/releases/latest`, { headers: { 'User-Agent': 'PassKeeper', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10000) });
        if (res.status === 404) return { current: app.getVersion(), noReleases: true };
        if (!res.ok) throw new Error(`GitHub answered with status ${res.status}.`);
        const rel = await res.json();
        const latest = String(rel.tag_name || '').replace(/^v/i, '');
        const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
        return { current: app.getVersion(), latest, url: rel.html_url, upToDate: !newer(latest, app.getVersion()) };
    });
};
