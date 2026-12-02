"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const VaultStore = require('../src/main/vault-store');
const { seedDemo, DEMO_PASSWORD } = require('../src/main/demo');
const { pathToFileURL } = require('url');

globalThis.PKStrength = require('../src/shared/strength');

test('the demo vault opens with the published password and shows off every feature', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-demo-test-'));
    try {
        const store = new VaultStore(path.join(dir, 'vault.enc'), { isEncryptionAvailable: () => false });
        await seedDemo(store);
        await store.unlockPassword(DEMO_PASSWORD);
        assert.equal(store.isUnlocked(), true);
        const { analyze } = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'js', 'analysis.js')).href);

        const creds = store.getAll();
        const types = new Set(creds.map((c) => c.type));
        for (const t of ['login', 'note', 'card', 'identity']) assert.ok(types.has(t), `demo has a ${t}`);
        assert.ok(creds.some((c) => c.favorite), 'has favourites');
        assert.ok(creds.some((c) => (c.tags || []).length), 'has tags');
        assert.ok(store.getTrash().length >= 1, 'has something in the trash');
        assert.ok(store.getAuthenticators().length >= 3, 'has 2-step accounts');
        assert.ok(store.getLog().length >= 3, 'has security activity');

        // the health page should have something to say in every category except "breached" (which needs the network)
        const an = analyze(creds, creds.map(() => null), Date.now());
        assert.ok(an.some((a) => a.weak), 'a weak password');
        assert.ok(an.some((a) => a.reused), 'a reused password');
        assert.ok(an.some((a) => a.old), 'an old password');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('the bundled sample exports are recognised and import cleanly', () => {
    const { parseExport } = require('../src/shared/importers');
    const read = (n) => fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'demo-files', n), 'utf8');

    const chrome = parseExport(read('chrome-export.csv'));
    assert.equal(chrome.source, 'Chrome / Google');
    assert.equal(chrome.items.length, 5);
    assert.ok(chrome.items.every((i) => i.password && i.username));

    const bw = parseExport(read('bitwarden-export.csv'));
    assert.equal(bw.source, 'Bitwarden');
    assert.equal(bw.items.filter((i) => i.type === 'login').length, 3);
    assert.equal(bw.items.filter((i) => i.type === 'note').length, 1);
    assert.equal(bw.accounts.length, 2, 'two 2-step keys come across');
    assert.equal(bw.problems.length, 0);
});

test('the demo code can never be a real PIN, so it can never shadow one', async () => {
    const { SHOWCASE_CODE } = require('../src/main/demo');
    assert.equal(SHOWCASE_CODE, '1111');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-pin-test-'));
    try {
        const store = new VaultStore(path.join(dir, 'vault.enc'), { isEncryptionAvailable: () => false });
        await assert.rejects(() => store.createProfile({ name: 'T', password: 'a-long-test-password', pin: '1111' }), /reserved/);
        await store.createProfile({ name: 'T', password: 'a-long-test-password' });
        await assert.rejects(() => store.setPin('1111'), /reserved/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
