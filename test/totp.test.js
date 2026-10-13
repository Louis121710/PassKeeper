"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const { totp, parseOtpInput, base32Encode, base32Decode } = require('../src/shared/totp');

const ascii = (s) => base32Encode(Buffer.from(s, 'ascii'));
const K1 = ascii('12345678901234567890');
const K256 = ascii('12345678901234567890123456789012');
const K512 = ascii('1234567890123456789012345678901234567890123456789012345678901234');

test('RFC 6238 test vectors (SHA-1, SHA-256, SHA-512)', () => {
    assert.equal(totp({ secret: K1, algorithm: 'SHA1', digits: 8 }, 59000).code, '94287082');
    assert.equal(totp({ secret: K256, algorithm: 'SHA256', digits: 8 }, 59000).code, '46119246');
    assert.equal(totp({ secret: K512, algorithm: 'SHA512', digits: 8 }, 59000).code, '90693936');
    assert.equal(totp({ secret: K1, algorithm: 'SHA1', digits: 8 }, 1111111109000).code, '07081804');
    assert.equal(totp({ secret: K1, algorithm: 'SHA1', digits: 8 }, 20000000000000).code, '65353130');
});

test('codes are zero-padded, and valid until the next period boundary', () => {
    const t = totp({ secret: 'JBSWY3DPEHPK3PXP' }, 1700000010000); // exactly on a boundary
    assert.match(t.code, /^\d{6}$/);
    assert.equal(t.validUntil, 1700000040000);
    assert.equal(totp({ secret: 'JBSWY3DPEHPK3PXP' }, 1700000039999).validUntil, 1700000040000);
});

test('base32 round-trips and tolerates spaces, dashes and lower case', () => {
    const bytes = Buffer.from('hello world, this is a test');
    assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
    assert.deepEqual(base32Decode('jbsw y3dp-ehpk 3pxp'), base32Decode('JBSWY3DPEHPK3PXP'));
    assert.throws(() => base32Decode('not base32!!'), /not valid/);
});

test('reads otpauth:// links', () => {
    const [a] = parseOtpInput({ uri: 'otpauth://totp/GitHub:louis%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&digits=8&period=60&algorithm=SHA256' });
    assert.deepEqual({ ...a }, { issuer: 'GitHub', account: 'louis@example.com', secret: 'JBSWY3DPEHPK3PXP', algorithm: 'SHA256', digits: 8, period: 60 });
    const [b] = parseOtpInput({ uri: 'otpauth://totp/OnlyLabel?secret=JBSWY3DPEHPK3PXP' });
    assert.equal(b.account, 'OnlyLabel');
    assert.equal(b.issuer, '');
});

test('typed setup keys are cleaned up', () => {
    const [a] = parseOtpInput({ issuer: 'Microsoft', account: 'me@outlook.com', secret: 'jbsw-y3dp ehpk 3pxp' });
    assert.equal(a.secret, 'JBSWY3DPEHPK3PXP');
    assert.equal(a.digits, 6);
    assert.equal(a.period, 30);
});

test('bad input gives friendly errors', () => {
    assert.throws(() => parseOtpInput({}), /Enter the setup key/);
    assert.throws(() => parseOtpInput({ secret: 'hello!!' }), /not valid/);
    assert.throws(() => parseOtpInput({ secret: 'JBSWY3DP' }), /too short/);
    assert.throws(() => parseOtpInput({ uri: 'otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP&counter=1' }), /HOTP/);
    assert.throws(() => parseOtpInput({ uri: 'otpauth://totp/x' }), /no setup key/);
    assert.throws(() => parseOtpInput({ uri: 'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=12' }), /code length/);
});

// Google Authenticator "Export accounts": otpauth-migration://offline?data=<base64 protobuf>
const varint = (n) => { const o = []; while (n > 127) { o.push((n & 127) | 128); n = Math.floor(n / 128); } o.push(n); return Buffer.from(o); };
const lenField = (f, buf) => Buffer.concat([varint((f << 3) | 2), varint(buf.length), buf]);
const intField = (f, v) => Buffer.concat([varint(f << 3), varint(v)]);
const otp = (secret, name, issuer, alg, digits, type) =>
    Buffer.concat([lenField(1, secret), lenField(2, Buffer.from(name)), lenField(3, Buffer.from(issuer)), intField(4, alg), intField(5, digits), intField(6, type)]);

test('reads a Google Authenticator export and skips counter-based accounts', () => {
    const payload = Buffer.concat([
        lenField(1, otp(Buffer.from('12345678901234567890'), 'Dropbox:louis@example.com', '', 1, 1, 2)),
        lenField(1, otp(Buffer.from('abcdefghijabcdefghij'), 'amazon-account', 'Amazon', 2, 2, 2)),
        lenField(1, otp(Buffer.from('zzzzzzzzzzzzzzzzzzzz'), 'counter-thing', 'X', 1, 1, 1)),
        intField(2, 1), intField(3, 1), intField(4, 0)
    ]);
    const list = parseOtpInput({ uri: 'otpauth-migration://offline?data=' + encodeURIComponent(payload.toString('base64')) });
    assert.deepEqual(list.map((x) => [x.issuer, x.account, x.algorithm, x.digits]), [
        ['Dropbox', 'louis@example.com', 'SHA1', 6],
        ['Amazon', 'amazon-account', 'SHA256', 8]
    ]);
});
