"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeBackup, listBackups, checkVaultFile, restoreBackup } = require('../src/main/backup');
const VaultStore = require('../src/main/vault-store');

const fakeSafe = { isEncryptionAvailable: () => false };

async function realVault(dir, name = 'vault.enc', creds = [{ site_name: 'A', password: 'p' }]) {
    const s = new VaultStore(path.join(dir, name), fakeSafe);
    await s.createProfile({ name: 'T', password: 'correct horse battery', credentials: creds });
    s.lock();
    return path.join(dir, name);
}
const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-bak-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test('makes a backup, but not more than one a day', async (t) => {
    const dir = tmp(t);
    const vault = await realVault(dir);
    const backups = path.join(dir, 'backups');
    const when = new Date(2026, 0, 1, 10, 0, 0);
    const first = makeBackup(vault, backups, { now: when });
    assert.ok(first && fs.existsSync(first));
    fs.utimesSync(first, when, when);   // the test pretends to run on that date, so the file must carry it too
    assert.equal(makeBackup(vault, backups, { now: new Date(2026, 0, 1, 12, 0, 0) }), null);   // too soon
    assert.ok(makeBackup(vault, backups, { now: new Date(2026, 0, 3, 12, 0, 0) }));            // days later
    assert.equal(listBackups(backups).length, 2);
});

test('keeps only the newest backups', async (t) => {
    const dir = tmp(t);
    const vault = await realVault(dir);
    const backups = path.join(dir, 'backups');
    for (let i = 0; i < 6; i++) {
        const when = new Date(2026, 0, 1 + i, 9, 0, 0);
        const p = makeBackup(vault, backups, { keep: 3, minAgeHours: 0, now: when });
        fs.utimesSync(p, when, when); // pretend each was made on its own day
    }
    assert.equal(listBackups(backups).length, 3);
});

test('a backup is byte-for-byte the encrypted vault and restores to a working vault', async (t) => {
    const dir = tmp(t);
    const vault = await realVault(dir, 'vault.enc', [{ site_name: 'Keep me', password: 'precious' }]);
    const backup = makeBackup(vault, path.join(dir, 'b'), {});
    assert.deepEqual(fs.readFileSync(backup), fs.readFileSync(vault));

    // the vault is later damaged / replaced
    const other = await realVault(tmp(t), 'x.enc', [{ site_name: 'Other', password: 'zzz' }]);
    fs.copyFileSync(other, vault);

    restoreBackup(backup, vault);
    assert.ok(fs.existsSync(vault + '.before-restore'));          // the replaced vault is kept, just in case
    const s = new VaultStore(vault, fakeSafe);
    assert.equal(await s.unlockPassword('correct horse battery'), true);
    assert.equal(s.getAll()[0].site_name, 'Keep me');
});

test('refuses files that are not PassKeeper vaults', (t) => {
    const dir = tmp(t);
    const junk = path.join(dir, 'junk.enc');
    fs.writeFileSync(junk, 'hello');
    assert.throws(() => checkVaultFile(junk), /not a PassKeeper vault/);
    fs.writeFileSync(junk, JSON.stringify({ v: 1, data: 'x' }));
    assert.throws(() => checkVaultFile(junk), /not a PassKeeper vault/);
    assert.throws(() => restoreBackup(junk, path.join(dir, 'vault.enc')), /not a PassKeeper vault/);
    assert.equal(fs.existsSync(path.join(dir, 'vault.enc')), false);   // nothing was overwritten
});
