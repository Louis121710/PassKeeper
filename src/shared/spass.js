"use strict";
// Samsung Pass (.spass) export reader
const crypto = require('crypto');

// ---------- Samsung Pass (.spass) import ----------
// A .spass file is base64 of: 20-byte salt + 16-byte IV + AES-256-CBC data. The key is made from the password
// the user chose when exporting (PBKDF2-SHA256). Inside are tables separated by "next_table"; each table has a
// header line and then one line per entry, with every field separated by ";" and base64-encoded.
function decodeField(s) {
    if (s === '') return '';
    const text = Buffer.from(s, 'base64').toString('utf8');
    const roundTrips = Buffer.from(text, 'utf8').toString('base64').replace(/=+$/, '') === s.replace(/=+$/, '');
    return roundTrips && !/[\u0000-\u0008\u000e-\u001f�]/.test(text) ? text : s; // not base64: keep it as it is
}

function readSpassTables(plain) {
    const items = [];
    for (const chunk of plain.split('next_table')) {
        const lines = chunk.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (lines.length < 2) continue;
        const header = lines[0].split(';').map((h) => decodeField(h).toLowerCase());
        const find = (...tests) => { for (const t of tests) { const i = header.findIndex((h) => t.test(h)); if (i >= 0) return i; } return -1; };
        const url = find(/^origin_url$/, /^url$/, /url/);
        const user = find(/^username_value$/, /user/);
        const pass = find(/^password_value$/, /password/);
        if (url < 0 || user < 0 || pass < 0) continue; // some other table (cards, notes...)
        const title = find(/^title$/, /^name$/, /^app_name$/, /title/);
        for (const line of lines.slice(1)) {
            const cells = line.split(';').map(decodeField);
            const rawUrl = (cells[url] || '').trim();
            const isWeb = /^https?:\/\//i.test(rawUrl);
            items.push({
                site_name: ((title >= 0 ? cells[title] : '') || (isWeb ? '' : rawUrl)).trim(),
                url: isWeb ? rawUrl : '', // app logins have no website
                username: (cells[user] || '').trim(),
                password: cells[pass] || ''
            });
        }
    }
    return items;
}

function parseSpass(fileText, password) {
    const raw = Buffer.from(String(fileText).replace(/\s+/g, ''), 'base64');
    if (raw.length < 36 + 16 || (raw.length - 36) % 16 !== 0) throw new Error('That does not look like a Samsung Pass export file (.spass).');
    const salt = raw.subarray(0, 20), iv = raw.subarray(20, 36), data = raw.subarray(36);
    for (const iterations of [70000, 10000, 100000, 1000]) {
        try {
            const key = crypto.pbkdf2Sync(Buffer.from(String(password), 'utf8'), salt, iterations, 32, 'sha256');
            const d = crypto.createDecipheriv('aes-256-cbc', key, iv);
            const plain = Buffer.concat([d.update(data), d.final()]).toString('utf8');
            const items = readSpassTables(plain);
            if (items.length) return items;
        } catch (e) { /* wrong key for this setting: try the next one */ }
    }
    throw new Error('Could not open the file. Check the password you chose when you exported it from Samsung Pass. If it is right, this may be a newer Samsung format that is not supported yet.');
}

module.exports = { parseSpass };
