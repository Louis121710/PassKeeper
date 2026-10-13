"use strict";
// Cryptographically secure password generator
const crypto = require('crypto');

// ---------- Password generator (cryptographically secure) ----------
// options: { length, lower, upper, digits, symbols } (a plain number also works as the length)
function generatePassword(options) {
    const o = typeof options === 'number' ? { length: options } : (options || {});
    const len = Math.min(64, Math.max(8, parseInt(o.length, 10) || 20));
    let sets = [];
    if (o.lower !== false) sets.push('abcdefghijklmnopqrstuvwxyz');
    if (o.upper !== false) sets.push('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    if (o.digits !== false) sets.push('0123456789');
    if (o.symbols !== false) sets.push('!@#$%^&*()-_=+');
    if (sets.length === 0) sets = ['abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '0123456789'];

    const all = sets.join('');
    const chars = sets.map(s => s[crypto.randomInt(s.length)]); // at least one of each chosen kind
    while (chars.length < len) chars.push(all[crypto.randomInt(all.length)]);
    for (let i = chars.length - 1; i > 0; i--) { // Fisher-Yates shuffle
        const j = crypto.randomInt(i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
}

module.exports = { generatePassword };
