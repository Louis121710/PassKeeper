"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const { assess } = require('../src/shared/strength');

test('common passwords are weak, even with "improvements"', () => {
    for (const pw of ['123456', 'password', 'Password123!', 'P@ssw0rd', 'qwerty', 'letmein1', 'Netflix1', 'summer2024', 'abc123', 'iloveyou']) {
        const r = assess(pw);
        assert.equal(r.weak, true, pw + ' should be weak');
        assert.ok(r.reasons.length > 0, pw + ' should say why');
    }
});

test('patterns, repeats and short passwords are weak, with a reason', () => {
    assert.match(assess('aaaaaaaaaa').reasons[0], /repeated/);
    assert.match(assess('abcabcabc').reasons[0], /repeated/);
    assert.equal(assess('12345678901').weak, true);
    assert.match(assess('Xk9#').reasons.join(' '), /Only 4 characters/);
    assert.equal(assess('qwertyuiop').weak, true);
});

test('long random passwords and passphrases are strong', () => {
    for (const pw of ['Xk9#mPq2$vLz81aB', 'kR7#vN2$xQ9!mL4&wE8@', 'correct horse battery staple', 'MyDogRex2019']) {
        const r = assess(pw);
        assert.equal(r.weak, false, pw + ' should not be weak');
        assert.ok(r.score >= 3, pw + ' score ' + r.score);
    }
});

test('scores are 0 to 4 and have labels', () => {
    for (const pw of ['', 'a', 'password', 'Tr0ub4dor&3', 'kR7#vN2$xQ9!mL4&wE8@']) {
        const r = assess(pw);
        assert.ok(r.score >= 0 && r.score <= 4);
        assert.ok(['Very weak', 'Weak', 'Okay', 'Strong', 'Excellent'].includes(r.label));
    }
    assert.equal(assess('').weak, false); // an empty password is "no password", not "a weak one"
});
