"use strict";
// The encrypted vault. Everything secret lives in one file; nothing is ever written to disk in readable form.
//
//   password --scrypt--> KEK --unwraps--> DEK (random 256-bit key) --AES-256-GCM--> your data
//   PIN      --scrypt--> + OS keychain ---> the same DEK        (optional, 5 tries)
//   recovery key --scrypt--> ---------------> the same DEK        (optional, for a forgotten password)
//
// Because the data key (DEK) never changes, changing the password or the PIN only re-wraps it: nothing is re-encrypted.
const crypto = require('crypto');
const fs = require('fs');
const { promisify } = require('util');
const { base32Encode } = require('../shared/totp');

const { SHOWCASE_CODE } = require('./demo');
const scrypt = promisify(crypto.scrypt);

const VERSION = 2;
const PW_KDF = { N: 2 ** 17, r: 8, p: 1 };        // account password: slow on purpose
const PIN_KDF = { N: 2 ** 15, r: 8, p: 1 };       // PIN: also sealed by the OS keychain, plus a 5-try limit
const RECOVERY_KDF = { N: 2 ** 15, r: 8, p: 1 };  // the recovery key is 160 bits of randomness, so a lighter KDF is plenty
const MAX_N = 2 ** 20;
const MAXMEM = 512 * 1024 * 1024;
const MIN_PASSWORD = 10;
const MAX_PIN_FAILURES = 5;
const TRASH_DAYS = 30;     // deleted items can be restored for this long
const LOG_LIMIT = 300;     // security-activity entries kept (newest first)

const AUTO_LOCK_CHOICES = [0, 1, 5, 15, 30, 60];
const CLIPBOARD_CHOICES = [0, 15, 30, 60, 120];   // seconds before a copied password is wiped (0 = never)
const OPEN_CHOICES = ['browser', 'window'];       // where "Open login" goes
const AUTOTYPE_KEYS = ['Ctrl+Shift+Space', 'Ctrl+Alt+A', 'Ctrl+Shift+L', 'Ctrl+Alt+Space', 'Ctrl+Alt+Z']; // the first free one is used

const bool = (v) => !!v;
const oneOf = (list, cast = (v) => v) => (v) => {
    const x = cast(v);
    if (!list.includes(x)) throw new Error('Invalid setting value.');
    return x;
};
// Every setting: its default and how a new value is checked. Unknown keys are ignored.
const SETTINGS = {
    autoLockMinutes: { def: 5, check: oneOf(AUTO_LOCK_CHOICES, Number) },
    clipboardClearSeconds: { def: 30, check: oneOf(CLIPBOARD_CHOICES, Number) },
    openIn: { def: 'browser', check: oneOf(OPEN_CHOICES) },
    copyOnOpen: { def: true, check: bool },
    resumeAfterLock: { def: true, check: bool },
    autotype: { def: true, check: bool },
    autotypeKey: { def: AUTOTYPE_KEYS[0], check: oneOf(AUTOTYPE_KEYS) },
    autotypeAsk: { def: true, check: bool },
    autotypeEnter: { def: false, check: bool },
    requireReauth: { def: true, check: bool },       // ask for the password again before sensitive actions
    blockScreenshots: { def: false, check: bool },   // hide PassKeeper from screenshots and screen sharing
    lockOnMinimize: { def: false, check: bool },
    closeToTray: { def: true, check: bool },         // closing the window locks the vault and keeps PassKeeper in the tray
    openAtLogin: { def: false, check: bool },
    autoBackup: { def: true, check: bool },
    siteIcons: { def: false, check: bool },          // downloads site logos (reveals which sites you use), so off by default
    onboardingDone: { def: false, check: bool }      // the "getting started" checklist was dismissed
};
const DEFAULT_SETTINGS = Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, v.def]));

const toBytes = (s) => Buffer.from(String(s).normalize('NFKC'), 'utf8');
const derive = (secret, saltHex, k) =>
    scrypt(toBytes(secret), Buffer.from(saltHex, 'hex'), 32, { N: k.N, r: k.r, p: k.p, maxmem: MAXMEM });

function seal(key, plain, aad) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(Buffer.from(aad));
    const data = Buffer.concat([c.update(plain), c.final()]);
    return { iv: iv.toString('hex'), tag: c.getAuthTag().toString('hex'), data: data.toString('hex') };
}

function unseal(key, box, aad) {
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'hex'));
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(Buffer.from(box.tag, 'hex'));
    return Buffer.concat([d.update(Buffer.from(box.data, 'hex')), d.final()]);
}

// The settings bound to each sealed box, so tampering with them is detected
const aadWrap = (k) => `passkeeper|v2|wrap|${k.N}|${k.r}|${k.p}|${k.salt}`;
const aadPin = (k) => `passkeeper|v2|pin|${k.N}|${k.r}|${k.p}|${k.salt}`;
const aadRecovery = (k) => `passkeeper|v2|recovery|${k.N}|${k.r}|${k.p}|${k.salt}`;
const AAD_DATA = 'passkeeper|v2|data';

function validKdf(k) {
    return !!k && Number.isInteger(k.N) && k.N >= 2 ** 14 && k.N <= MAX_N && (k.N & (k.N - 1)) === 0 &&
        Number.isInteger(k.r) && k.r >= 1 && k.r <= 16 && Number.isInteger(k.p) && k.p >= 1 && k.p <= 4 &&
        typeof k.salt === 'string' && /^[0-9a-f]{8,}$/.test(k.salt);
}

function checkPassword(pw) {
    if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) {
        throw new Error(`Your account password must be at least ${MIN_PASSWORD} characters.`);
    }
}
function checkPin(pin) {
    if (!/^\d{4,8}$/.test(String(pin))) throw new Error('A PIN must be 4 to 8 digits.');
    if (String(pin) === SHOWCASE_CODE) throw new Error('1111 is reserved: typing it on the lock screen opens the demo. Choose a different PIN.');
}
function cleanName(name) {
    const n = String(name || '').trim();
    if (!n || n.length > 40) throw new Error('Profile name must be 1 to 40 characters.');
    return n;
}

// Recovery keys look like ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ23-4567 (32 characters = 160 bits)
function newRecoveryKey() {
    return base32Encode(crypto.randomBytes(20)).match(/.{4}/g).join('-');
}
function normalizeRecoveryKey(key) {
    const k = String(key || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
    return k.length === 32 ? k : '';
}

function normalizeData(d) {
    const cutoff = Date.now() - TRASH_DAYS * 24 * 3600 * 1000;
    const arr = (x) => (Array.isArray(x) ? x : []);
    return {
        credentials: arr(d && d.credentials),
        authenticators: arr(d && d.authenticators),                  // 2-step code accounts (their secrets never leave the app process)
        trash: arr(d && d.trash).filter((t) => t && t.item && Date.parse(t.deletedAt) > cutoff), // deleted items, restorable for 30 days
        log: arr(d && d.log).slice(0, LOG_LIMIT),                    // security activity
        settings: { ...DEFAULT_SETTINGS, ...((d && d.settings) || {}) }
    };
}

class VaultStore {
    constructor(filePath, safeStorage) {
        this.filePath = filePath;
        this.safe = safeStorage;
        this.dek = null;    // the random key that encrypts your data (only in memory while unlocked)
        this.meta = null;   // everything in the file except the encrypted data
        this.data = null;   // the decrypted data (only in memory while unlocked)
        this._mtime = 0;    // when the file was last changed by us, to notice changes made elsewhere (e.g. another computer via OneDrive)
    }

    // ---------- file helpers ----------
    exists() { return fs.existsSync(this.filePath); }
    _read() { return JSON.parse(fs.readFileSync(this.filePath, 'utf8')); }
    _stamp() { try { this._mtime = fs.statSync(this.filePath).mtimeMs; } catch (e) { this._mtime = 0; } }
    _writeFile(obj) {
        const tmp = this.filePath + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 });
        fs.renameSync(tmp, this.filePath); // atomic swap: a crash can't leave a half-written vault
        this._stamp();
    }
    _save() {
        this._need();
        // If another computer or program changed the file after we opened it, saving would silently throw its changes away
        if (this._mtime && fs.existsSync(this.filePath) && Math.abs(fs.statSync(this.filePath).mtimeMs - this._mtime) > 2) {
            throw new Error('The vault file was changed by another computer or program. To protect those changes, lock PassKeeper and unlock it again to load the latest version.');
        }
        this._writeFile({ ...this.meta, box: seal(this.dek, Buffer.from(JSON.stringify(this.data)), AAD_DATA) });
    }
    _need() { if (!this.dek) throw new Error('Vault is locked.'); }
    pinSupported() {
        try { return !!this.safe && this.safe.isEncryptionAvailable(); } catch (e) { return false; }
    }
    // Point at a different vault file (after moving it, or choosing one from a synced folder). Locks first.
    setFilePath(p) { this.lock(); this.filePath = p; }

    // What the lock screen may know before anyone has signed in
    status() {
        if (!this.exists()) return { exists: false, pinSupported: this.pinSupported() };
        const f = this._read();
        const pin = f.v === VERSION && f.pin ? f.pin : null;
        return {
            exists: true,
            profileName: f.v === VERSION ? f.profile.name : 'My Vault',
            pinEnabled: !!pin,
            pinLength: pin ? pin.len : 0,
            pinSupported: this.pinSupported(),
            recoveryEnabled: f.v === VERSION && !!f.recovery
        };
    }

    // ---------- create / unlock / lock ----------
    async createProfile({ name, password, pin, credentials = [] }) {
        if (this.exists()) throw new Error('A profile already exists on this computer.');
        name = cleanName(name);
        checkPassword(password);
        if (pin) {
            checkPin(pin);
            if (!this.pinSupported()) throw new Error('PIN unlock needs the computer’s secure keychain, which is not available here.');
        }

        const kdf = { ...PW_KDF, salt: crypto.randomBytes(16).toString('hex') };
        const kek = await derive(password, kdf.salt, kdf);
        const dek = crypto.randomBytes(32);

        this.dek = dek;
        this.meta = {
            v: VERSION,
            profile: { name, createdAt: new Date().toISOString() },
            kdf,
            wrap: seal(kek, dek, aadWrap(kdf)),
            pin: null,
            recovery: null
        };
        kek.fill(0);
        this.data = normalizeData({ credentials });
        this._mtime = 0;

        try {
            this._save();
            if (pin) await this._storePin(pin);
            // prove the file can be opened before we trust it (or delete any old plaintext copy)
            const check = JSON.parse(unseal(this.dek, this._read().box, AAD_DATA).toString('utf8'));
            if (check.credentials.length !== credentials.length) throw new Error('Vault verification failed.');
        } catch (err) {
            this.lock();
            try { fs.unlinkSync(this.filePath); } catch (e) { /* ignore */ }
            throw err;
        }
    }

    // Returns true / false (wrong password)
    async unlockPassword(password) {
        if (!this.exists() || typeof password !== 'string') return false;
        const f = this._read();
        if (f.v === 1) return this._unlockLegacy(f, password);
        if (f.v !== VERSION || !validKdf(f.kdf)) throw new Error('Vault file is corrupted or unsupported.');

        const kek = await derive(password, f.kdf.salt, f.kdf);
        let dek;
        try { dek = unseal(kek, f.wrap, aadWrap(f.kdf)); }
        catch (e) { return false; }
        finally { kek.fill(0); }

        this._open(f, dek);
        if (this.meta.pin && this.meta.pin.failures) { this.meta.pin.failures = 0; this._save(); }
        return true;
    }

    // Returns { ok:true } or { ok:false, remaining?, locked?, unavailable? }
    async unlockPin(pin) {
        if (!this.exists()) return { ok: false, unavailable: true };
        const f = this._read();
        if (f.v !== VERSION || !f.pin) return { ok: false, unavailable: true };
        const p = f.pin;

        if (p.failures >= MAX_PIN_FAILURES) { f.pin = null; this._writeFile(f); return { ok: false, locked: true, remaining: 0 }; }
        p.failures += 1;            // count the attempt BEFORE checking it, so it can't be skipped
        this._writeFile(f);

        let sealed;
        try { sealed = JSON.parse(this.safe.decryptString(Buffer.from(p.blob, 'base64'))); }
        catch (e) { // keychain can't open it (different user or reset keychain): PIN can't be used
            f.pin = null; this._writeFile(f);
            return { ok: false, unavailable: true };
        }

        let dek = null;
        try {
            const kek = await derive(String(pin), p.salt, p);
            try { dek = unseal(kek, sealed, aadPin(p)); } finally { kek.fill(0); }
        } catch (e) { dek = null; }

        if (!dek) {
            const remaining = MAX_PIN_FAILURES - p.failures;
            if (remaining <= 0) { f.pin = null; this._writeFile(f); return { ok: false, locked: true, remaining: 0 }; }
            return { ok: false, remaining };
        }

        p.failures = 0;
        this._open(f, dek);
        this._save();
        return { ok: true };
    }

    _open(f, dek) {
        let data;
        try { data = JSON.parse(unseal(dek, f.box, AAD_DATA).toString('utf8')); }
        catch (e) { dek.fill(0); throw new Error('Vault data is corrupted.'); }
        const { box, ...meta } = f;
        this.dek = dek;
        this.meta = meta;
        this.data = normalizeData(data);
        this._stamp();
    }

    lock() {
        if (this.dek) this.dek.fill(0);
        this.dek = null;
        this.meta = null;
        this.data = null;
    }

    isUnlocked() { return this.dek !== null; }

    // Old (version 1) vaults used the password directly as the key. Upgrade them in place.
    async _unlockLegacy(f, password) {
        if (!validKdf({ N: f.N, r: f.r, p: f.p, salt: f.salt })) throw new Error('Vault file is corrupted or unsupported.');
        const key = await derive(password, f.salt, f);
        let list;
        try {
            const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(f.iv, 'hex'));
            d.setAAD(Buffer.from(`passkeeper|v1|scrypt|${f.N}|${f.r}|${f.p}|${f.salt}`));
            d.setAuthTag(Buffer.from(f.tag, 'hex'));
            list = JSON.parse(Buffer.concat([d.update(Buffer.from(f.data, 'hex')), d.final()]).toString('utf8'));
        } catch (e) { return false; }
        finally { key.fill(0); }

        const backup = this.filePath + '.v1.bak';
        fs.copyFileSync(this.filePath, backup);
        fs.unlinkSync(this.filePath);
        try {
            await this.createProfile({ name: 'My Vault', password, credentials: Array.isArray(list) ? list : [] });
        } catch (err) {
            fs.copyFileSync(backup, this.filePath); // put the old vault back untouched
            throw err;
        }
        fs.unlinkSync(backup);
        return true;
    }

    // ---------- PIN ----------
    async _storePin(pin) {
        const params = { ...PIN_KDF, salt: crypto.randomBytes(16).toString('hex') };
        const kek = await derive(pin, params.salt, params);
        const sealed = seal(kek, this.dek, aadPin(params));
        kek.fill(0);
        // second layer: the operating system's keychain (Windows DPAPI / macOS Keychain / libsecret)
        const blob = this.safe.encryptString(JSON.stringify(sealed)).toString('base64');
        this.meta.pin = { len: String(pin).length, ...params, failures: 0, blob };
        this._save();
    }
    async setPin(pin) {
        this._need();
        checkPin(pin);
        if (!this.pinSupported()) throw new Error('PIN unlock needs the computer’s secure keychain, which is not available here.');
        await this._storePin(String(pin));
    }
    removePin() { this._need(); this.meta.pin = null; this._save(); }

    // ---------- account ----------
    // True if this is the account password. Used before sensitive actions, even though the vault is already unlocked.
    async verifyPassword(password) {
        this._need();
        if (typeof password !== 'string' || !password) return false;
        const kek = await derive(password, this.meta.kdf.salt, this.meta.kdf);
        try { unseal(kek, this.meta.wrap, aadWrap(this.meta.kdf)); return true; }
        catch (e) { return false; }
        finally { kek.fill(0); }
    }

    async _rewrapPassword(newPassword) {
        const kdf = { ...PW_KDF, salt: crypto.randomBytes(16).toString('hex') };
        const kek = await derive(newPassword, kdf.salt, kdf);
        this.meta.kdf = kdf;
        this.meta.wrap = seal(kek, this.dek, aadWrap(kdf));
        kek.fill(0);
    }

    async changePassword(oldPassword, newPassword) {
        this._need();
        checkPassword(newPassword);
        if (!(await this.verifyPassword(oldPassword))) throw new Error('Your current password is not correct.');
        await this._rewrapPassword(newPassword);
        this._save(); // your data, PIN and recovery key keep working: only the key wrapper changed
    }

    // Permanently deletes the vault file. Only works while unlocked AND with the correct account password.
    async erase(password) {
        this._need();
        if (!(await this.verifyPassword(password))) throw new Error('That password is not correct.');
        this.lock();
        for (const f of [this.filePath, this.filePath + '.tmp', this.filePath + '.v1.bak']) {
            try { fs.unlinkSync(f); } catch (e) { /* not there */ }
        }
    }
    rename(name) { this._need(); this.meta.profile.name = cleanName(name); this._save(); }
    getProfile() { this._need(); return { ...this.meta.profile }; }

    // ---------- recovery key ----------
    // Makes (or replaces) the recovery key and returns it. It is shown to the user once and never stored in readable form.
    async createRecoveryKey() {
        this._need();
        const key = newRecoveryKey();
        const kdf = { ...RECOVERY_KDF, salt: crypto.randomBytes(16).toString('hex') };
        const kek = await derive(normalizeRecoveryKey(key), kdf.salt, kdf);
        this.meta.recovery = { ...kdf, wrap: seal(kek, this.dek, aadRecovery(kdf)) };
        kek.fill(0);
        this._save();
        return key;
    }
    hasRecovery() { this._need(); return !!this.meta.recovery; }

    // Unlock with the recovery key instead of the password. Returns true / false.
    async unlockRecovery(key) {
        if (!this.exists()) return false;
        const f = this._read();
        const norm = normalizeRecoveryKey(key);
        if (f.v !== VERSION || !f.recovery || !norm || !validKdf(f.recovery)) return false;
        const kek = await derive(norm, f.recovery.salt, f.recovery);
        let dek;
        try { dek = unseal(kek, f.recovery.wrap, aadRecovery(f.recovery)); }
        catch (e) { return false; }
        finally { kek.fill(0); }
        this._open(f, dek);
        return true;
    }

    // Forgot the password: prove you have the recovery key and choose a new password. Returns true / false.
    async resetPasswordWithRecovery(key, newPassword) {
        checkPassword(newPassword);
        if (!(await this.unlockRecovery(key))) return false;
        await this._rewrapPassword(newPassword);
        this._save();
        return true;
    }

    // ---------- data ----------
    getAll() { this._need(); return this.data.credentials; }
    setAll(list) {
        this._need();
        if (!Array.isArray(list) || !list.every((x) => x && typeof x === 'object')) throw new Error('Invalid credentials list.');
        this.data.credentials = list;
        this._save();
    }
    // Saves items and the trash together, in one write, so deleting an item and putting it in the trash is never half-done
    setAllWithTrash(list, trash) {
        this._need();
        if (!Array.isArray(list) || !list.every((x) => x && typeof x === 'object')) throw new Error('Invalid credentials list.');
        if (!Array.isArray(trash) || !trash.every((t) => t && typeof t === 'object' && t.item && typeof t.deletedAt === 'string')) throw new Error('Invalid trash.');
        this.data.credentials = list;
        this.data.trash = trash;
        this._save();
    }
    getTrash() { this._need(); return this.data.trash; }

    getAuthenticators() { this._need(); return this.data.authenticators; }
    setAuthenticators(list) {
        this._need();
        if (!Array.isArray(list) || !list.every((x) => x && typeof x === 'object' && typeof x.secret === 'string')) throw new Error('Invalid accounts list.');
        this.data.authenticators = list;
        this._save();
    }

    // ---------- security activity (kept inside the encrypted data) ----------
    addLog(event, detail = '') {
        this._need();
        this.data.log.unshift({ t: new Date().toISOString(), e: String(event).slice(0, 40), d: String(detail).slice(0, 120) });
        this.data.log.length = Math.min(this.data.log.length, LOG_LIMIT);
        this._save();
    }
    getLog() { this._need(); return this.data.log.slice(); }

    // ---------- settings ----------
    getSettings() { this._need(); return { ...this.data.settings }; }
    setSettings(patch) {
        this._need();
        const next = { ...this.data.settings };
        for (const [key, rule] of Object.entries(SETTINGS)) {
            if (patch && key in patch) next[key] = rule.check(patch[key]);
        }
        this.data.settings = next;
        this._save();
    }
}

module.exports = VaultStore;
module.exports.AUTOTYPE_KEYS = AUTOTYPE_KEYS;
module.exports.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
module.exports.TRASH_DAYS = TRASH_DAYS;
module.exports.normalizeRecoveryKey = normalizeRecoveryKey;
