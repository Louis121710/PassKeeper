"use strict";
// Backups and restore. A backup is just a copy of the encrypted vault file: it is as safe as the vault itself
// and can only be opened with the account password (or the recovery key).
const fs = require('fs');
const path = require('path');

const PATTERN = /^vault-\d{8}-\d{6}\.enc$/;

function stamp(d = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// Newest first: [{ file, path, size, time }]
function listBackups(dir) {
    try {
        return fs.readdirSync(dir).filter((f) => PATTERN.test(f)).map((f) => {
            const p = path.join(dir, f);
            const st = fs.statSync(p);
            return { file: f, path: p, size: st.size, time: st.mtimeMs };
        }).sort((a, b) => b.time - a.time);
    } catch (e) { return []; }
}

// Copies the vault into dir unless a backup newer than minAgeHours already exists. Keeps only the newest `keep`.
function makeBackup(vaultFile, dir, { keep = 10, minAgeHours = 24, now = new Date() } = {}) {
    if (!fs.existsSync(vaultFile)) return null;
    fs.mkdirSync(dir, { recursive: true });
    const existing = listBackups(dir);
    if (minAgeHours > 0 && existing[0] && now.getTime() - existing[0].time < minAgeHours * 3600 * 1000) return null;
    const dest = path.join(dir, `vault-${stamp(now)}.enc`);
    fs.copyFileSync(vaultFile, dest);
    for (const old of listBackups(dir).slice(keep)) { try { fs.unlinkSync(old.path); } catch (e) { /* ignore */ } }
    return dest;
}

// Is this file really a PassKeeper vault (without needing the password)? Throws a readable error if not.
function checkVaultFile(file) {
    let json;
    try { json = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) { throw new Error('That file is not a PassKeeper vault or backup.'); }
    const ok = json && json.v === 2 && json.profile && json.kdf && json.wrap && json.box && typeof json.box.data === 'string';
    if (!ok) throw new Error('That file is not a PassKeeper vault or backup (or it is from a much older version).');
    return { profileName: json.profile.name, createdAt: json.profile.createdAt };
}

// Replaces the vault with a backup. The vault being replaced is kept next to it as vault.enc.before-restore, just in case.
function restoreBackup(backupFile, vaultFile) {
    checkVaultFile(backupFile);
    fs.mkdirSync(path.dirname(vaultFile), { recursive: true });
    if (fs.existsSync(vaultFile)) fs.copyFileSync(vaultFile, vaultFile + '.before-restore');
    const tmp = vaultFile + '.tmp';
    fs.copyFileSync(backupFile, tmp);
    fs.renameSync(tmp, vaultFile);
}

module.exports = { listBackups, makeBackup, checkVaultFile, restoreBackup, stamp };
