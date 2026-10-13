"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const VaultStore = require('../src/main/vault-store');

// A stand-in for the operating system keychain (Electron's safeStorage), so the PIN features can be tested anywhere
const fakeSafe = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from('ENC:' + s),
    decryptString: (b) => b.toString().replace(/^ENC:/, '')
};

function tempVault(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return { dir, file: path.join(dir, 'vault.enc'), make: () => new VaultStore(path.join(dir, 'vault.enc'), fakeSafe) };
}

const PW = 'correct horse battery';

test('creates a vault, locks it, and unlocks it with the right password only', async (t) => {
    const { make, file } = tempVault(t);
    const s = make();
    await s.createProfile({ name: 'Tester', password: PW, credentials: [{ site_name: 'A', password: 'secret-1' }] });
    assert.equal(s.isUnlocked(), true);
    s.lock();
    assert.equal(s.isUnlocked(), false);
    assert.throws(() => s.getAll(), /locked/i);

    const again = make();
    assert.equal(await again.unlockPassword('wrong password!!'), false);
    assert.equal(again.isUnlocked(), false);
    assert.equal(await again.unlockPassword(PW), true);
    assert.equal(again.getAll()[0].password, 'secret-1');
    assert.ok(fs.existsSync(file));
});

test('nothing readable is ever written to disk', async (t) => {
    const { make, file } = tempVault(t);
    const s = make();
    await s.createProfile({ name: 'Tester', password: PW, credentials: [{ site_name: 'Bank', username: 'visible-name', password: 'hunter2-unique-marker' }] });
    s.setAuthenticators([{ id: '1', issuer: 'X', account: 'a', secret: 'JBSWY3DPEHPK3PXP' }]);
    const raw = fs.readFileSync(file, 'utf8');
    for (const secret of ['hunter2-unique-marker', 'visible-name', 'Bank', 'JBSWY3DPEHPK3PXP', PW]) {
        assert.equal(raw.includes(secret), false, `"${secret}" leaked into the file`);
    }
});

test('a tampered vault is detected, not silently accepted', async (t) => {
    const { make, file } = tempVault(t);
    const s = make();
    await s.createProfile({ name: 'T', password: PW, credentials: [{ site_name: 'A', password: 'x' }] });
    s.lock();
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    json.box.data = json.box.data.slice(0, -2) + (json.box.data.endsWith('00') ? '11' : '00'); // flip a byte of the encrypted data
    fs.writeFileSync(file, JSON.stringify(json));
    await assert.rejects(() => make().unlockPassword(PW), /corrupted/i);
});

test('rejects short passwords and a second profile', async (t) => {
    const { make } = tempVault(t);
    await assert.rejects(() => make().createProfile({ name: 'T', password: 'short' }), /at least 10/);
    const s = make();
    await s.createProfile({ name: 'T', password: PW });
    await assert.rejects(() => make().createProfile({ name: 'T2', password: PW }), /already exists/);
});

test('changing the password keeps all data and invalidates the old password', async (t) => {
    const { make } = tempVault(t);
    const s = make();
    await s.createProfile({ name: 'T', password: PW, credentials: [{ site_name: 'A', password: 'p' }] });
    await assert.rejects(() => s.changePassword('not the password', 'another long password'), /not correct/);
    await s.changePassword(PW, 'another long password');
    s.lock();
    const again = make();
    assert.equal(await again.unlockPassword(PW), false);
    assert.equal(await again.unlockPassword('another long password'), true);
    assert.equal(again.getAll().length, 1);
});

test('PIN unlock works, counts failures, and switches itself off after five wrong tries', async (t) => {
    const { make } = tempVault(t);
    const s = make();
    await s.createProfile({ name: 'T', password: PW, pin: '4821' });
    s.lock();
    assert.equal(make().status().pinEnabled, true);

    const bad = make();
    for (let i = 1; i <= 4; i++) {
        const r = await bad.unlockPin('0000');
        assert.equal(r.ok, false);
        assert.equal(r.remaining, 5 - i);
    }
    const good = await make().unlockPin('4821'); // a correct PIN resets the counter
    assert.equal(good.ok, true);

    const s2 = make();
    for (let i = 0; i < 5; i++) await s2.unlockPin('9999');
    const last = await s2.unlockPin('4821'); // even the right PIN no longer works: PIN is off
    assert.equal(last.ok, false);
    assert.equal(make().status().pinEnabled, false);
    assert.equal(await make().unlockPassword(PW), true); // the password always still works
});

test('recovery key: unlocks without the password and can set a new one', async (t) => {
    const { make } = tempVault(t);
    const s = make();
    await s.createProfile({ name: 'T', password: PW, credentials: [{ site_name: 'A', password: 'precious' }] });
    assert.equal(s.hasRecovery(), false);
    const key = await s.createRecoveryKey();
    assert.match(key, /^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/);
    assert.equal(s.hasRecovery(), true);
    s.lock();

    assert.equal(make().status().recoveryEnabled, true);
    assert.equal(await make().unlockRecovery('AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH'), false); // wrong key
    assert.equal(await make().unlockRecovery('nonsense'), false);

    // typed sloppily (lower case, spaces) is fine
    const sloppy = key.toLowerCase().replace(/-/g, ' ');
    const r = make();
    assert.equal(await r.resetPasswordWithRecovery(sloppy, 'a brand new password'), true);
    assert.equal(r.getAll()[0].password, 'precious');
    r.lock();
    assert.equal(await make().unlockPassword(PW), false);                       // the forgotten password is gone
    assert.equal(await make().unlockPassword('a brand new password'), true);    // the new one works
    assert.equal(await make().unlockRecovery(key), true);                       // and the recovery key still works
});

test('creating a new recovery key invalidates the old one', async (t) => {
    const { make } = tempVault(t);
    const s = make();
    await s.createProfile({ name: 'T', password: PW });
    const first = await s.createRecoveryKey();
    const second = await s.createRecoveryKey();
    assert.notEqual(first, second);
    s.lock();
    assert.equal(await make().unlockRecovery(first), false);
    assert.equal(await make().unlockRecovery(second), true);
});

test('verifyPassword is exact', async (t) => {
    const { make } = tempVault(t);
    const s = make();
    await s.createProfile({ name: 'T', password: PW });
    assert.equal(await s.verifyPassword(PW), true);
    assert.equal(await s.verifyPassword(PW + ' '), false);
    assert.equal(await s.verifyPassword(''), false);
});

test('settings are validated and unknown keys are ignored', async (t) => {
    const { make } = tempVault(t);
    const s = make();
    await s.createProfile({ name: 'T', password: PW });
    assert.equal(s.getSettings().requireReauth, true);   // safe defaults
    assert.equal(s.getSettings().siteIcons, false);      // privacy-sensitive features are opt-in
    s.setSettings({ autoLockMinutes: '15', clipboardClearSeconds: 60, openIn: 'window', blockScreenshots: 1 });
    const got = s.getSettings();
    assert.equal(got.autoLockMinutes, 15);
    assert.equal(got.clipboardClearSeconds, 60);
    assert.equal(got.openIn, 'window');
    assert.equal(got.blockScreenshots, true);
    assert.throws(() => s.setSettings({ autoLockMinutes: 7 }), /Invalid/);
    assert.throws(() => s.setSettings({ autotypeKey: 'Ctrl+Q' }), /Invalid/);
    assert.throws(() => s.setSettings({ openIn: 'somewhere' }), /Invalid/);
    s.setSettings({ notARealSetting: 'x' });
    assert.equal('notARealSetting' in s.getSettings(), false);
});

test('trash keeps recent deletions and drops ones older than 30 days', async (t) => {
    const { make } = tempVault(t);
    const s = make();
    await s.createProfile({ name: 'T', password: PW });
    const day = 24 * 3600 * 1000;
    s.setAllWithTrash([], [
        { item: { site_name: 'recent' }, deletedAt: new Date(Date.now() - 2 * day).toISOString() },
        { item: { site_name: 'ancient' }, deletedAt: new Date(Date.now() - 45 * day).toISOString() }
    ]);
    s.lock();
    const again = make();
    await again.unlockPassword(PW);
    assert.deepEqual(again.getTrash().map((x) => x.item.site_name), ['recent']);
    assert.throws(() => again.setAllWithTrash([], [{ nope: true }]), /Invalid trash/);
});

test('security log is newest-first and capped', async (t) => {
    const { make } = tempVault(t);
    const s = make();
    await s.createProfile({ name: 'T', password: PW });
    s.addLog('first');
    s.addLog('second', 'detail');
    assert.deepEqual(s.getLog().slice(0, 2).map((x) => x.e), ['second', 'first']);
    for (let i = 0; i < 320; i++) s.data.log.unshift({ t: 'x', e: 'filler', d: '' });
    s.addLog('after-flood');
    assert.ok(s.getLog().length <= 300);
    assert.equal(s.getLog()[0].e, 'after-flood');
});

test('refuses to overwrite a vault file that was changed elsewhere (e.g. synced from another computer)', async (t) => {
    const { make, file } = tempVault(t);
    const s = make();
    await s.createProfile({ name: 'T', password: PW, credentials: [{ site_name: 'A', password: 'p' }] });
    s.setAll([{ site_name: 'A', password: 'p' }, { site_name: 'B', password: 'q' }]); // fine: nothing else touched the file

    // another computer writes a newer version
    const future = new Date(Date.now() + 60000);
    fs.writeFileSync(file, fs.readFileSync(file));
    fs.utimesSync(file, future, future);
    assert.throws(() => s.setAll([]), /changed by another computer/);

    s.lock();
    const fresh = make();
    assert.equal(await fresh.unlockPassword(PW), true);   // locking and unlocking loads the latest version...
    fresh.setAll([{ site_name: 'C', password: 'r' }]);    // ...and saving works again
});

test('erase deletes the vault only with the right password', async (t) => {
    const { make, file } = tempVault(t);
    const s = make();
    await s.createProfile({ name: 'T', password: PW });
    await assert.rejects(() => s.erase('wrong password!!'), /not correct/);
    assert.ok(fs.existsSync(file));
    await s.erase(PW);
    assert.equal(fs.existsSync(file), false);
    assert.equal(s.isUnlocked(), false);
});
