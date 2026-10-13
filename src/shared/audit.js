"use strict";
// Breach audit against Have I Been Pwned (k-anonymity: only 5 characters of each hash leave the computer)
const crypto = require('crypto');

// ---------- Breach audit ----------
// Only the first 5 characters of each password's SHA-1 hash ever leave this
// computer (k-anonymity). The full password and full hash are never sent.
async function fetchRange(prefix, cache) {
    if (!cache.has(prefix)) {
        cache.set(prefix, (async () => {
            const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
                headers: { 'Add-Padding': 'true' },
                signal: AbortSignal.timeout(10000)
            });
            if (!res.ok) throw new Error(`Breach service responded with ${res.status}`);
            return res.text();
        })());
    }
    return cache.get(prefix);
}

async function pwnedCount(password, cache) {
    const sha1 = crypto.createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
    const body = await fetchRange(sha1.slice(0, 5), cache);
    const suffix = sha1.slice(5);
    for (const line of body.split('\n')) {
        const [hash, count] = line.trim().split(':');
        if (hash === suffix) return parseInt(count, 10) || 0;
    }
    return 0;
}

// Returns one result per credential. Passwords never leave the main process.
async function auditCredentials(credentials) {
    const cache = new Map();
    const usage = new Map();
    credentials.forEach(c => {
        if (c.password) usage.set(c.password, (usage.get(c.password) || 0) + 1);
    });

    const results = credentials.map((c, index) => ({
        index,
        breachCount: 0,
        reused: !!c.password && usage.get(c.password) > 1,
        weak: !!c.password && c.password.length < 8,
        error: false
    }));

    // Check each unique password once, four at a time
    const unique = [...usage.keys()];
    const counts = new Map();
    let cursor = 0;
    async function worker() {
        while (cursor < unique.length) {
            const pw = unique[cursor++];
            try { counts.set(pw, await pwnedCount(pw, cache)); }
            catch (e) { counts.set(pw, -1); }
        }
    }
    await Promise.all(Array.from({ length: 4 }, worker));

    results.forEach((r, i) => {
        const pw = credentials[i].password;
        if (!pw) return;
        const n = counts.get(pw);
        if (n === -1) r.error = true;
        else r.breachCount = n;
    });
    return results;
}

module.exports = { auditCredentials };
