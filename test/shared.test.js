"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { parseCSV, toCSV } = require('../src/shared/csv');
const { parseSpass } = require('../src/shared/spass');
const { generatePassword } = require('../src/shared/generator');

test('CSV: quotes, commas, newlines and a byte-order mark', () => {
    const rows = parseCSV('﻿name,note\r\n"A ""quoted"", name","line1\nline2"\r\nplain,x\r\n');
    assert.deepEqual(rows, [['name', 'note'], ['A "quoted", name', 'line1\nline2'], ['plain', 'x']]);
});

test('CSV export is read back identically', () => {
    const creds = [{ site_name: 'A "q", b', url: 'a.com', username: 'u', password: 'p,1;"x"', phone: '123', card: '4111 | 12/28 | 1', security_keys: 'k1\nk2' }];
    const rows = parseCSV(toCSV(creds));
    assert.deepEqual(rows[0], ['name', 'url', 'username', 'password', 'note']);
    assert.deepEqual(rows[1].slice(0, 4), ['A "q", b', 'a.com', 'u', 'p,1;"x"']);
    assert.match(rows[1][4], /Phone: 123/);
    assert.match(rows[1][4], /Recovery keys: k1 k2/);
});

// Samsung Pass (.spass): base64( salt20 + iv16 + AES-256-CBC ), key = PBKDF2-SHA256(password)
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
function makeSpass(password, rows, iterations = 70000) {
    const plain = 'info\nnext_table' + [['origin_url', 'username_value', 'password_value', 'title'].map(b64).join(';'), ...rows.map((r) => r.map(b64).join(';'))].join('\n');
    const salt = crypto.randomBytes(20), iv = crypto.randomBytes(16);
    const key = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), salt, iterations, 32, 'sha256');
    const c = crypto.createCipheriv('aes-256-cbc', key, iv);
    return Buffer.concat([salt, iv, c.update(Buffer.from(plain, 'utf8')), c.final()]).toString('base64');
}

test('Samsung Pass: reads entries, keeps awkward characters, treats app logins as site-less', () => {
    const file = makeSpass('Export#Pass1', [
        ['https://www.netflix.com/login', 'louis@example.com', 'p;ss,w0rd é', 'Netflix'],
        ['androidapp://com.spotify.music', 'louis@spot.com', 'SpotPw!99', 'Spotify']
    ]);
    const items = parseSpass(file, 'Export#Pass1');
    assert.equal(items.length, 2);
    assert.deepEqual(items[0], { site_name: 'Netflix', url: 'https://www.netflix.com/login', username: 'louis@example.com', password: 'p;ss,w0rd é' });
    assert.equal(items[1].url, '');
    assert.equal(items[1].site_name, 'Spotify');
});

test('Samsung Pass: a wrong password or a non-.spass file gives a clear error', () => {
    const file = makeSpass('right-password', [['https://a.com', 'u', 'p', 'A']]);
    assert.throws(() => parseSpass(file, 'wrong-password'), /Could not open the file/);
    assert.throws(() => parseSpass('hello, not a spass file', 'x'), /does not look like a Samsung Pass/);
});

test('generator: honours length and character sets, and uses every selected kind', () => {
    for (let i = 0; i < 50; i++) {
        const pw = generatePassword({ length: 24, lower: true, upper: true, digits: true, symbols: true });
        assert.equal(pw.length, 24);
        assert.match(pw, /[a-z]/); assert.match(pw, /[A-Z]/); assert.match(pw, /\d/); assert.match(pw, /[^A-Za-z0-9]/);
    }
    assert.match(generatePassword({ length: 30, lower: true, upper: false, digits: false, symbols: false }), /^[a-z]{30}$/);
    assert.equal(generatePassword({ length: 3 }).length, 8);     // clamped to a safe minimum
    assert.equal(generatePassword({ length: 500 }).length, 64);  // and a maximum
    assert.match(generatePassword({ lower: false, upper: false, digits: false, symbols: false }), /^[A-Za-z0-9]+$/); // never an empty alphabet
});

test('generator: two passwords are never the same', () => {
    const seen = new Set();
    for (let i = 0; i < 200; i++) seen.add(generatePassword({ length: 20 }));
    assert.equal(seen.size, 200);
});
