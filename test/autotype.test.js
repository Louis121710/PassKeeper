"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const { chooserItems, stepsFor, accountFor, displayNameOf } = require('../src/main/autotype');

const creds = [
    { type: 'login', site_name: 'Ubisoft', url: 'https://account.ubisoft.com/login', username: 'player1', password: 'x' },
    { type: 'login', site_name: 'GitHub', url: 'github.com', username: 'louisv', password: 'x', favorite: true },
    { type: 'login', site_name: 'Facebook', url: 'android://hash@com.facebook.katana/', username: 'a@b.c', password: 'x' },
    { type: 'login', site_name: 'Login', url: '', username: 'generic', password: 'x' },
    { type: 'login', site_name: 'Netflix', url: 'netflix.com', username: 'n', password: 'x' },
    { type: 'note', site_name: 'Ubisoft notes', notes: 'secret' },
    { type: 'card', site_name: 'Ubisoft card', card_number: '4111' }
];
const accounts = [{ issuer: 'GitHub' }, { issuer: 'Ubisoft' }];
const top = (win) => chooserItems(creds, win, accounts).map((x) => `${x.name}:${x.score}`);

test('a desktop launcher is matched by its program name', () => {
    assert.equal(top({ title: 'Ubisoft Connect', process: 'UbisoftConnect' })[0], 'Ubisoft:2');
});

test('a browser tab is matched by the site name in the title, best of all by the web address', () => {
    assert.equal(top({ title: 'Sign in to GitHub · GitHub - Google Chrome', process: 'chrome' })[0], 'GitHub:2');
    assert.equal(top({ title: 'account.ubisoft.com/login - Brave', process: 'brave' })[0], 'Ubisoft:3');
});

test('a phone-app login is matched by the app\'s site name', () => {
    assert.equal(top({ title: 'Facebook - Log in or sign up — Mozilla Firefox', process: 'firefox' })[0], 'Facebook:2');
});

test('a generic word like "Login" never matches by accident, and unrelated windows match nothing', () => {
    assert.ok(top({ title: 'Login - Microsoft Edge', process: 'msedge' }).every((x) => x.endsWith(':0')));
    assert.ok(top({ title: 'Untitled - Notepad', process: 'notepad' }).every((x) => x.endsWith(':0')));
});

test('notes and cards are never offered for typing', () => {
    const names = chooserItems(creds, { title: 'Ubisoft', process: '' }, accounts).map((x) => x.name);
    assert.equal(names.includes('Ubisoft notes'), false);
    assert.equal(names.includes('Ubisoft card'), false);
});

test('items with 2-step codes are flagged, and favorites come before the rest on a tie', () => {
    const items = chooserItems(creds, { title: 'nothing', process: '' }, accounts);
    assert.equal(items[0].name, 'GitHub');                                   // favorite first
    assert.equal(items.find((x) => x.name === 'GitHub').hasCode, true);
    assert.equal(items.find((x) => x.name === 'Netflix').hasCode, false);
    assert.ok(accountFor(creds[0], accounts));
});

test('what gets typed for each mode', () => {
    const c = { username: 'me', password: 'pw' };
    assert.deepEqual(stepsFor('login', c, '', false), [{ text: 'me' }, { key: 'tab' }, { text: 'pw' }]);
    assert.deepEqual(stepsFor('login', c, '', true), [{ text: 'me' }, { key: 'tab' }, { text: 'pw' }, { key: 'enter' }]);
    assert.deepEqual(stepsFor('password', c, '', false), [{ text: 'pw' }]);
    assert.deepEqual(stepsFor('username', c, '', true), [{ text: 'me' }]);       // Enter is never added after just a username
    assert.deepEqual(stepsFor('code', c, '123456', false), [{ text: '123456' }]);
    assert.deepEqual(stepsFor('login', { password: 'pw' }, '', false), [{ text: 'pw' }]); // no username: no Tab either
});

test('displayNameOf mirrors the interface', () => {
    assert.equal(displayNameOf({ site_name: 'GitHub' }), 'GitHub');
    assert.equal(displayNameOf({ site_name: 'login', url: 'netflix.com' }), 'Netflix');
    assert.equal(displayNameOf({ site_name: '', url: 'android://x@com.spotify.music/' }), 'Spotify');
});
