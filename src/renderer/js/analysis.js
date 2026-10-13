// Password health: which saved passwords are weak, reused, old or breached. Pure functions (no page access).
import { displayName, typeOf } from './sites.js';

const YEAR_DAYS = 365;

const strengthOf = (pw) => globalThis.PKStrength.assess(pw);

// Age in days of a password, from when it was last changed or first saved. null when unknown (older items have no date).
export function ageDays(c, now = Date.now()) {
    const t = Date.parse(c.changed_at || c.createdAt || '');
    return Number.isFinite(t) ? Math.floor((now - t) / 86400000) : null;
}

// One entry per saved item, in the same order. Only logins with a password are judged.
export function analyze(creds, audit = null, now = Date.now()) {
    const groups = new Map(); // password -> indexes of every login using it
    creds.forEach((c, i) => {
        if (typeOf(c) !== 'login' || !c.password) return;
        if (!groups.has(c.password)) groups.set(c.password, []);
        groups.get(c.password).push(i);
    });
    return creds.map((c, i) => {
        const type = typeOf(c);
        const base = { i, type, weak: false, weakWhy: '', reused: false, sharedWith: [], breached: false, breachCount: 0, old: false, ageDays: null, card: type === 'card' || !!c.card };
        if (type !== 'login' || !c.password) return base;
        const pw = c.password;
        const same = groups.get(pw) || [];
        const s = strengthOf(pw);
        const b = audit ? audit[i] : null;
        const age = ageDays(c, now);
        return {
            ...base,
            weak: s.weak, weakWhy: s.weak ? s.reasons[0] : '',
            reused: same.length > 1,
            sharedWith: same.filter((j) => j !== i).map((j) => displayName(creds[j])),
            breached: !!(b && b.breachCount > 0), breachCount: b ? b.breachCount : 0,
            old: age !== null && age > YEAR_DAYS, ageDays: age
        };
    });
}

// What is wrong with one password, in plain words (most serious first). Used by the health page and the item drawer.
export function issuesFor(a) {
    const out = [];
    if (a.breached) out.push({ tone: 'red', ic: 'alert', title: `Seen ${a.breachCount.toLocaleString()} times in data breaches`, detail: 'Attackers already know this password. Change it on the website now, and anywhere else you used it.' });
    if (a.reused) {
        const names = a.sharedWith.length > 3 ? a.sharedWith.slice(0, 3).join(', ') + ` and ${a.sharedWith.length - 3} more` : a.sharedWith.join(', ');
        out.push({ tone: 'amber', ic: 'repeat', title: `Reused on ${a.sharedWith.length + 1} accounts`, detail: `Also used for ${names}. If one of these sites is hacked, the others are at risk.` });
    }
    if (a.weak) out.push({ tone: 'amber', ic: 'unlock', title: 'Weak password', detail: a.weakWhy });
    if (a.old) {
        const years = Math.floor(a.ageDays / YEAR_DAYS);
        out.push({ tone: 'amber', ic: 'clock', title: `Not changed in over ${years === 1 ? 'a year' : years + ' years'}`, detail: 'The longer a password has been in use, the more chances it has had to leak. Consider changing it.' });
    }
    return out;
}

export function score(an) {
    const logins = an.filter((a) => a.type === 'login');
    if (!logins.length) return 100;
    const penalty = logins.reduce((s, a) => s + (a.breached ? 1 : a.weak ? 0.8 : a.reused ? 0.6 : a.old ? 0.25 : 0), 0);
    return Math.max(0, Math.round(100 * (1 - penalty / logins.length)));
}
