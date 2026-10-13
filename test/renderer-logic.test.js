"use strict";
// Tests for the interface's pure logic (src/renderer/js/sites.js and analysis.js). Those files are browser modules,
// so they are loaded with a dynamic import() here.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

globalThis.PKStrength = require('../src/shared/strength'); // in the app this comes from a <script> tag

const load = (name) => import(pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'js', name)).href);

test('loginUrlFor: ordinary, odd and missing addresses', async () => {
    const { loginUrlFor } = await load('sites.js');
    const url = (c) => loginUrlFor({ type: 'login', ...c });
    assert.equal(url({ url: 'github.com' }), 'https://github.com/');
    assert.equal(url({ url: ' www.facebook.com/login ' }), 'https://www.facebook.com/login');
    assert.equal(url({ url: 'facebook' }), 'https://facebook.com/');                                    // typed without ".com"
    assert.equal(url({ url: 'android://hash@com.facebook.katana/' }), 'https://www.facebook.com/login'); // a phone-app login
    assert.equal(url({ url: '', site_name: 'Facebook' }), 'https://www.facebook.com/login');            // no address, well-known name
    assert.equal(url({ url: 'android://hash@com.randomcorp.coolapp/' }), 'https://www.randomcorp.com/'); // unknown app: best guess
    assert.equal(url({ url: '', site_name: 'Totally unknown' }), '');
    assert.equal(loginUrlFor({ type: 'note', url: 'github.com' }), '');                                  // only logins have a login page
});

test('displayName and the list subtitle', async () => {
    const { displayName, itemSubtitle } = await load('sites.js');
    assert.equal(displayName({ site_name: 'GitHub' }), 'GitHub');
    assert.equal(displayName({ site_name: 'https://x.y', url: 'accounts.example.com' }), 'Example');
    assert.equal(displayName({ site_name: 'login', url: 'netflix.com' }), 'Netflix');
    assert.equal(displayName({}), 'Untitled');
    assert.equal(itemSubtitle({ type: 'card', card_number: '4111 1111 1111 1234' }), 'Card · •••• 1234');
    assert.equal(itemSubtitle({ type: 'note' }), 'Secure note');
    assert.equal(itemSubtitle({ type: 'login', url: 'https://www.github.com/login' }), 'github.com');
});

test('matchesAccount links a login to its 2-step account by name', async () => {
    const { matchesAccount } = await load('sites.js');
    const accounts = [{ issuer: 'GitHub', id: 1 }, { issuer: 'Microsoft', id: 2 }, { issuer: 'X', id: 3 }];
    assert.equal(matchesAccount({ type: 'login', site_name: 'GitHub', url: 'github.com' }, accounts).id, 1);
    assert.equal(matchesAccount({ type: 'login', site_name: 'Outlook', url: 'login.microsoftonline.com' }, accounts).id, 2);
    assert.equal(matchesAccount({ type: 'login', site_name: 'Netflix', url: 'netflix.com' }, accounts), undefined);
    assert.equal(matchesAccount({ type: 'login', site_name: 'Extreme', url: 'x.com' }, accounts), undefined); // an issuer under 3 letters never matches
});

test('securityUrlFor knows popular sites and stays quiet about others', async () => {
    const { securityUrlFor } = await load('sites.js');
    assert.match(securityUrlFor({ type: 'login', site_name: 'GitHub', url: 'github.com' }), /github\.com\/settings\/security/);
    assert.match(securityUrlFor({ type: 'login', site_name: 'Facebook', url: 'android://h@com.facebook.katana/' }), /facebook/);
    assert.equal(securityUrlFor({ type: 'login', site_name: 'Some small site', url: 'smallsite.example' }), '');
});

test('analyze: weak, reused, old and breached are found; non-logins are ignored', async () => {
    const { analyze, issuesFor, score } = await load('analysis.js');
    const now = Date.parse('2026-06-01');
    const old = new Date(now - 800 * 86400000).toISOString();
    const creds = [
        { type: 'login', site_name: 'A', password: 'Xk9#mPq2$vLz81aB', createdAt: new Date(now - 5 * 86400000).toISOString() },
        { type: 'login', site_name: 'B', password: 'password123' },
        { type: 'login', site_name: 'C', password: 'Shared!Pass#2468xyz' },
        { type: 'login', site_name: 'D', password: 'Shared!Pass#2468xyz' },
        { type: 'login', site_name: 'E', password: 'Old!Pass#13579abc', createdAt: old },
        { type: 'note', site_name: 'N', notes: 'password123' },
        { type: 'card', site_name: 'K', card_number: '4111' }
    ];
    const an = analyze(creds, [null, null, null, null, { breachCount: 42 }, null, null], now);
    assert.equal(an.length, creds.length);
    assert.equal(an[0].weak || an[0].reused || an[0].old, false);
    assert.equal(an[1].weak, true);
    assert.equal(an[2].reused && an[3].reused, true);
    assert.deepEqual(an[2].sharedWith, ['D']);
    assert.equal(an[4].old, true);
    assert.equal(an[4].breached, true);
    assert.equal(an[5].weak, false);   // a note that happens to say "password123" is not judged
    assert.equal(an[6].card, true);
    assert.ok(issuesFor(an[4]).some((x) => /breaches/.test(x.title)));
    assert.ok(issuesFor(an[1]).some((x) => x.title === 'Weak password'));
    assert.ok(score(an) < 100 && score(an) >= 0);
    assert.equal(score([]), 100);
    assert.equal(score(analyze([{ type: 'note', site_name: 'x' }])), 100);
});

test('ageDays is unknown for items without a date', async () => {
    const { ageDays } = await load('analysis.js');
    assert.equal(ageDays({}), null);
    assert.equal(ageDays({ createdAt: new Date(Date.now() - 3 * 86400000).toISOString() }), 3);
    assert.equal(ageDays({ createdAt: '2000-01-01', changed_at: new Date().toISOString() }), 0); // a change resets the age
});
