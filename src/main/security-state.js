"use strict";
// Protection against someone sitting at the keyboard guessing your password.
// After a few wrong passwords PassKeeper makes the person wait, longer each time. The counter is kept in a small file
// next to the vault so closing and reopening the app does not reset it, and it never contains a password or any other secret.
// (The password hash itself is already slow to compute; this adds a second layer against guessing at the keyboard.)
const fs = require('fs');

const FREE_TRIES = 4;                 // wrong passwords allowed with no delay
const DELAYS = [30, 60, 300, 900];    // seconds to wait after the 5th, 6th, 7th, 8th+ wrong password

class SecurityState {
    constructor(file, now = () => Date.now()) {
        this.file = file;
        this.now = now;
        this.s = { failures: 0, lockedUntil: 0, failedSinceSuccess: 0, lastFailureAt: 0 };
        try { this.s = { ...this.s, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch (e) { /* first run, or unreadable: start clean */ }
    }

    _save() {
        try { fs.writeFileSync(this.file, JSON.stringify(this.s), { mode: 0o600 }); } catch (e) { /* not fatal */ }
    }

    // May a password be tried right now?
    check() {
        const wait = Math.ceil((this.s.lockedUntil - this.now()) / 1000);
        return wait > 0 ? { allowed: false, retryInSeconds: wait } : { allowed: true };
    }

    // Record a wrong password. Returns how long the next attempt has to wait (0 = no wait).
    fail() {
        this.s.failures += 1;
        this.s.failedSinceSuccess += 1;
        this.s.lastFailureAt = this.now();
        let wait = 0;
        if (this.s.failures > FREE_TRIES) {
            wait = DELAYS[Math.min(this.s.failures - FREE_TRIES - 1, DELAYS.length - 1)];
            this.s.lockedUntil = this.now() + wait * 1000;
        }
        this._save();
        return wait;
    }

    // A wrong PIN or similar attempt that has its own limit: counted for the "failed sign-in attempts" notice, but adds no delay
    note() {
        this.s.failedSinceSuccess += 1;
        this.s.lastFailureAt = this.now();
        this._save();
    }

    // A correct password: clears the delay and returns how many wrong tries happened since the last good sign-in
    success() {
        const failed = this.s.failedSinceSuccess;
        const when = this.s.lastFailureAt;
        this.s = { failures: 0, lockedUntil: 0, failedSinceSuccess: 0, lastFailureAt: 0 };
        this._save();
        return { failed, when };
    }
}

module.exports = SecurityState;
module.exports.FREE_TRIES = FREE_TRIES;
