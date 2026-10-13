"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const SecurityState = require('../src/main/security-state');

function setup(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-sec-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const clock = { t: 1_000_000 };
    return { file: path.join(dir, 'security.json'), clock, now: () => clock.t };
}

test('the first four wrong passwords cost nothing, then the waits grow', (t) => {
    const { file, clock, now } = setup(t);
    const s = new SecurityState(file, now);
    for (let i = 1; i <= 4; i++) { assert.equal(s.fail(), 0); assert.equal(s.check().allowed, true); }
    assert.equal(s.fail(), 30);
    assert.deepEqual(s.check(), { allowed: false, retryInSeconds: 30 });
    clock.t += 31_000;
    assert.equal(s.check().allowed, true);
    assert.equal(s.fail(), 60);
    clock.t += 61_000;
    assert.equal(s.fail(), 300);
    clock.t += 301_000;
    assert.equal(s.fail(), 900);
    clock.t += 901_000;
    assert.equal(s.fail(), 900);   // never longer than 15 minutes
});

test('closing and reopening the app does not reset the wait', (t) => {
    const { file, now } = setup(t);
    const a = new SecurityState(file, now);
    for (let i = 0; i < 5; i++) a.fail();
    const b = new SecurityState(file, now); // a "restart"
    assert.equal(b.check().allowed, false);
});

test('a correct password clears the wait and reports the failed tries once', (t) => {
    const { file, now } = setup(t);
    const s = new SecurityState(file, now);
    for (let i = 0; i < 3; i++) s.fail();
    const r = s.success();
    assert.equal(r.failed, 3);
    assert.equal(s.check().allowed, true);
    assert.equal(s.success().failed, 0);  // reported only once
});

test('the file holds counters only, never a password', (t) => {
    const { file, now } = setup(t);
    const s = new SecurityState(file, now);
    s.fail();
    const keys = Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))).sort();
    assert.deepEqual(keys, ['failedSinceSuccess', 'failures', 'lastFailureAt', 'lockedUntil']);
});

test('a damaged state file does not lock anyone out', (t) => {
    const { file, now } = setup(t);
    fs.writeFileSync(file, '{ not json');
    assert.equal(new SecurityState(file, now).check().allowed, true);
});
