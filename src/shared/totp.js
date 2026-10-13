"use strict";
// Two-step codes: standard TOTP (RFC 6238), plus reading otpauth:// links and Google Authenticator exports
const crypto = require('crypto');

// ---------- Authenticator (2-step codes, standard TOTP: RFC 6238) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(text) {
    const clean = String(text).toUpperCase().replace(/[\s-]+/g, '').replace(/=+$/, '');
    if (!clean || /[^A-Z2-7]/.test(clean)) throw new Error('That setup key is not valid. It should be letters and numbers only, like JBSWY3DPEHPK3PXP.');
    let bits = 0, value = 0;
    const out = [];
    for (const ch of clean) {
        value = (value << 5) | B32.indexOf(ch);
        bits += 5;
        if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    }
    return Buffer.from(out);
}

function base32Encode(buf) {
    let bits = 0, value = 0, out = '';
    for (const byte of buf) {
        value = (value << 8) | byte;
        bits += 8;
        while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
    }
    if (bits > 0) out += B32[(value << (5 - bits)) & 31];
    return out;
}

const ALGORITHMS = { SHA1: 'sha1', SHA256: 'sha256', SHA512: 'sha512' };

// One code for one account at a moment in time. Returns { code, validUntil (ms), period (s) }.
function totp(account, nowMs = Date.now()) {
    const period = account.period || 30;
    const digits = account.digits || 6;
    const counter = Math.floor(nowMs / 1000 / period);
    const msg = Buffer.alloc(8);
    msg.writeBigUInt64BE(BigInt(counter));
    const hmac = crypto.createHmac(ALGORITHMS[account.algorithm] || 'sha1', base32Decode(account.secret)).update(msg).digest();
    const offset = hmac[hmac.length - 1] & 15;
    const bin = ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
    return { code: String(bin % 10 ** digits).padStart(digits, '0'), validUntil: (counter + 1) * period * 1000, period };
}

function checkedAccount({ issuer, account, secret, algorithm, digits, period }) {
    const key = base32Decode(secret); // throws a friendly error if it is not a valid key
    if (key.length < 10) throw new Error('That setup key is too short to be real. Check that you copied all of it.');
    const alg = String(algorithm || 'SHA1').toUpperCase();
    if (!ALGORITHMS[alg]) throw new Error(`This account uses ${alg}, which is not supported.`);
    const d = Number(digits || 6);
    const p = Number(period || 30);
    if (![6, 7, 8].includes(d)) throw new Error('This account uses an unusual code length that is not supported.');
    if (!Number.isInteger(p) || p < 10 || p > 120) throw new Error('This account uses an unusual refresh time that is not supported.');
    return { issuer: String(issuer || '').trim().slice(0, 60), account: String(account || '').trim().slice(0, 100), secret: base32Encode(key), algorithm: alg, digits: d, period: p };
}

// Reads one "otpauth://totp/Issuer:account?secret=...&issuer=..." link
function parseOtpauth(uri) {
    let u;
    try { u = new URL(uri); } catch (e) { throw new Error('That is not a valid 2-step setup link.'); }
    if (u.protocol !== 'otpauth:') throw new Error('That is not a 2-step setup link (it should start with otpauth://).');
    if (u.hostname.toLowerCase() === 'hotp') throw new Error('Counter-based (HOTP) accounts are not supported. Only time-based codes are.');
    if (u.hostname.toLowerCase() !== 'totp') throw new Error('That is not a time-based 2-step account.');
    const label = decodeURIComponent(u.pathname.replace(/^\//, ''));
    const [labelIssuer, labelAccount] = label.includes(':') ? [label.slice(0, label.indexOf(':')), label.slice(label.indexOf(':') + 1)] : ['', label];
    const q = u.searchParams;
    if (!q.get('secret')) throw new Error('That link has no setup key in it.');
    return checkedAccount({
        issuer: q.get('issuer') || labelIssuer, account: labelAccount.trim(), secret: q.get('secret'),
        algorithm: q.get('algorithm'), digits: q.get('digits'), period: q.get('period')
    });
}

// Google Authenticator's "Export accounts" QR: otpauth-migration://offline?data=<base64 protobuf>
// A tiny protobuf reader: only the few field types the export uses
function readProto(buf) {
    const fields = [];
    let pos = 0;
    const varint = () => { let r = 0n, shift = 0n; for (;;) { const b = buf[pos++]; r |= BigInt(b & 127) << shift; if (!(b & 128)) return Number(r); shift += 7n; } };
    while (pos < buf.length) {
        const tag = varint();
        const field = tag >> 3, wire = tag & 7;
        if (wire === 0) fields.push({ field, value: varint() });
        else if (wire === 2) { const len = varint(); fields.push({ field, bytes: buf.subarray(pos, pos + len) }); pos += len; }
        else throw new Error('That export could not be read.');
    }
    return fields;
}

function parseMigration(uri) {
    const data = new URL(uri).searchParams.get('data');
    if (!data) throw new Error('That export link has no data in it.');
    const accounts = [];
    let counterBased = 0;
    for (const f of readProto(Buffer.from(data.replace(/ /g, '+'), 'base64'))) {
        if (f.field !== 1 || !f.bytes) continue;
        const p = { secret: null, name: '', issuer: '', algorithm: 1, digits: 1, type: 2 };
        for (const x of readProto(f.bytes)) {
            if (x.field === 1) p.secret = x.bytes;
            else if (x.field === 2) p.name = x.bytes.toString('utf8');
            else if (x.field === 3) p.issuer = x.bytes.toString('utf8');
            else if (x.field === 4) p.algorithm = x.value;
            else if (x.field === 5) p.digits = x.value;
            else if (x.field === 6) p.type = x.value;
        }
        if (p.type !== 2 || !p.secret) { counterBased++; continue; } // only time-based accounts
        const colon = p.name.indexOf(':');
        accounts.push(checkedAccount({
            issuer: p.issuer || (colon >= 0 ? p.name.slice(0, colon) : ''),
            account: (colon >= 0 ? p.name.slice(colon + 1) : p.name).trim(),
            secret: base32Encode(p.secret),
            algorithm: { 1: 'SHA1', 2: 'SHA256', 3: 'SHA512' }[p.algorithm] || 'SHA1',
            digits: p.digits === 2 ? 8 : 6
        }));
    }
    if (!accounts.length) throw new Error(counterBased ? 'That export only has counter-based accounts, which are not supported.' : 'No accounts were found in that export.');
    return accounts;
}

// Accepts whatever the user gives us: a setup key + names, an otpauth:// link, or text read from a QR code.
// Always returns a list of validated accounts.
function parseOtpInput(input) {
    const text = String((input && (input.uri || input.secret)) || '').trim();
    if (/^otpauth-migration:/i.test(text)) return parseMigration(text);
    if (/^otpauth:/i.test(text)) return [parseOtpauth(text)];
    if (!input || !input.secret) throw new Error('Enter the setup key.');
    return [checkedAccount({ issuer: input.issuer, account: input.account, secret: input.secret })];
}

module.exports = { totp, parseOtpInput, parseOtpauth, parseMigration, base32Encode, base32Decode, checkedAccount };
