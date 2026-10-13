"use strict";
// Password strength: a plain-language assessment that goes beyond "has a symbol".
// It knows common passwords (including "Password123!"-style variations), keyboard walks, sequences and repeats.
// Works in Node (require) and in the page (window.PKStrength), so the app and the tests share one implementation.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PKStrength = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    // A compact list of the passwords people choose most often (lowercase). Anything built on one of these is weak,
    // however many digits or symbols are added to it.
    const COMMON = new Set(('123456 password 12345678 qwerty 123456789 12345 1234 111111 1234567 dragon 123123 baseball abc123 football monkey letmein ' +
        '696969 shadow master 666666 qwertyuiop 123321 mustang 1234567890 michael 654321 superman 1qaz2wsx 7777777 121212 000000 qazwsx 123qwe killer ' +
        'trustno1 jordan jennifer zxcvbnm asdfgh hunter buster soccer harley batman andrew tigger sunshine iloveyou 2000 charlie robert thomas hockey ' +
        'ranger daniel starwars 112233 george computer michelle jessica pepper 1111 zxcvbn 555555 11111111 131313 freedom 777777 pass maggie 159753 ' +
        'aaaaaa ginger princess joshua cheese amanda summer love ashley nicole chelsea biteme matthew access yankees 987654321 dallas austin thunder ' +
        'taylor matrix welcome admin login passw0rd password1 password123 qwerty123 qwerty1 abc12345 letmein1 monkey1 dragon1 master1 welcome1 ' +
        'football1 baseball1 sunshine1 princess1 lovely whatever 1q2w3e4r 1q2w3e zaq12wsx changeme default guest test test123 root toor secret flower ' +
        'hello hello123 shadow1 freedom1 internet service qwe123 qweasd asdfghjkl 1qazxsw2 q1w2e3r4 pokemon liverpool arsenal chelsea1 cookie banana ' +
        'orange purple london canada mother father family friend friends google facebook youtube netflix amazon microsoft apple samsung nintendo ' +
        'minecraft fortnite roblox ubisoft steam spotify iloveu iloveyou2 lovers babygirl angel angels forever blessed jesus jesus1 princess2 diamond ' +
        'rainbow butterfly starlight password! passw0rd1 p@ssword p@ssw0rd pa55word pa55w0rd letmein! trustno1! welcome123 admin123 administrator ' +
        'user username 0987654321 1029384756 qwertyui asdfasdf zxcvzxcv azerty azertyuiop motdepasse contrasena senha').split(/\s+/));

    const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i', '|': 'i' };
    const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890', 'abcdefghijklmnopqrstuvwxyz'];

    function unleet(s) { return s.replace(/[013457@$!|]/g, (c) => LEET[c]); }

    // "Password123!" -> "password": drop trailing digits/symbols and undo common substitutions
    function baseWord(pw) {
        return unleet(pw.toLowerCase().replace(/[^a-z0-9@$!|]+$/g, '').replace(/[0-9!@$._-]+$/g, ''));
    }

    function isCommon(pw) {
        const lower = pw.toLowerCase();
        if (COMMON.has(lower)) return true;
        const stripped = lower.replace(/[0-9!@#$%^&*._-]+$/g, '');
        if (stripped.length >= 4 && COMMON.has(stripped)) return true;
        const base = baseWord(pw);
        return base.length >= 4 && COMMON.has(base) || COMMON.has(unleet(lower));
    }

    // Keyboard rows and alphabet/number runs: "qwerty", "asdf1234", "abcdef", "987654"
    function patternShare(pw) {
        const lower = pw.toLowerCase();
        let covered = 0;
        for (let i = 0; i < lower.length;) {
            let best = 0;
            for (const row of ROWS) {
                for (const seq of [row, [...row].reverse().join('')]) {
                    for (let len = Math.min(lower.length - i, 12); len >= 3 && len > best; len--) {
                        if (seq.includes(lower.slice(i, i + len))) { best = len; break; }
                    }
                }
            }
            if (best >= 3) { covered += best; i += best; } else i++;
        }
        return lower.length ? covered / lower.length : 0;
    }

    function repeats(pw) {
        if (/^(.)\1+$/.test(pw)) return true;                  // aaaaaaaa
        const m = /^(.{1,4})\1{2,}$/.exec(pw);                  // abcabcabc
        return !!m;
    }

    function bitsOf(pw) {
        let pool = 0;
        if (/[a-z]/.test(pw)) pool += 26;
        if (/[A-Z]/.test(pw)) pool += 26;
        if (/\d/.test(pw)) pool += 10;
        if (/[^A-Za-z0-9]/.test(pw)) pool += 32;
        const distinct = new Set(pw).size;
        return Math.min(pw.length, distinct * 2) * Math.log2(pool || 1); // many repeated characters add little
    }

    // Returns { score 0-4, label, bits, weak, reasons: [plain sentences] }
    function assess(pw) {
        pw = String(pw || '');
        const reasons = [];
        if (!pw) return { score: 0, label: 'Very weak', bits: 0, weak: false, reasons };
        const bits = bitsOf(pw);
        let cap = 4;

        if (isCommon(pw)) { reasons.push('This is a very common password, or a small change to one. Attackers try these first.'); cap = 0; }
        if (repeats(pw)) { reasons.push('It is just a repeated character or group of characters.'); cap = Math.min(cap, 0); }
        if (/^\d+$/.test(pw)) { reasons.push('It is only numbers.'); cap = Math.min(cap, 1); }
        else if (/^[a-zA-Z]+$/.test(pw) && pw.length < 12) { reasons.push('It is only letters. Add numbers, symbols or more length.'); cap = Math.min(cap, 1); }
        if (patternShare(pw) >= 0.6 && pw.length <= 20) { reasons.push('It follows a keyboard or alphabet pattern, such as qwerty or 123456.'); cap = Math.min(cap, 1); }
        if (pw.length < 8) { reasons.push(`Only ${pw.length} character${pw.length === 1 ? '' : 's'} long. Use at least 12.`); cap = Math.min(cap, 1); }
        else if (pw.length < 10 && !reasons.length) { reasons.push('A little short. Passwords of 12 or more characters are much harder to crack.'); cap = Math.min(cap, 2); }

        let score = bits < 28 ? 0 : bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
        score = Math.min(score, cap);
        if (!reasons.length && score < 2) {
            const missing = [];
            if (!/[a-z]/.test(pw)) missing.push('lowercase letters');
            if (!/[A-Z]/.test(pw)) missing.push('uppercase letters');
            if (!/\d/.test(pw)) missing.push('numbers');
            if (!/[^A-Za-z0-9]/.test(pw)) missing.push('symbols');
            reasons.push(missing.length ? `Easy to guess. Try adding ${missing.length > 1 ? missing.slice(0, -1).join(', ') + ' and ' + missing[missing.length - 1] : missing[0]}.` : 'Easy to guess. Make it longer and less predictable.');
        }
        return { score, label: ['Very weak', 'Weak', 'Okay', 'Strong', 'Excellent'][score], bits: Math.round(bits), weak: score < 2, reasons };
    }

    return { assess, isCommon };
});
