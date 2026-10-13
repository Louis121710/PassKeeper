const crypto = require('crypto');
const fs = require('fs');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

const VERSION = 2;
const PW_KDF = { N: 2 ** 17, r: 8, p: 1 };   // account password: slow on purpose
const PIN_KDF = { N: 2 ** 15, r: 8, p: 1 };  // PIN: also sealed by the OS keychain + 5-try limit
const MAX_N = 2 ** 20;
const MAXMEM = 512 * 1024 * 1024;
const MIN_PASSWORD = 10;
const MAX_PIN_FAILURES = 5;
const AUTO_LOCK_CHOICES = [0, 1, 5, 15, 30, 60];
const CLIPBOARD_CHOICES = [0, 15, 30, 60, 120]; // seconds before a copied password is wiped (0 = never)
const OPEN_CHOICES = ['browser', 'window']; // where "Open login" goes: your normal browser, or PassKeeper's own window with auto-fill
const AUTOTYPE_KEYS = ['Ctrl+Shift+Space', 'Ctrl+Alt+A', 'Ctrl+Shift+L', 'Ctrl+Alt+Space', 'Ctrl+Alt+Z']; // global shortcuts offered for auto-type (the first free one is used)
const DEFAULT_SETTINGS = {
    autoLockMinutes: 5, clipboardClearSeconds: 30, openIn: 'browser', copyOnOpen: true, resumeAfterLock: true,
    autotype: true, autotypeKey: AUTOTYPE_KEYS[0], autotypeAsk: true, autotypeEnter: false
};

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

// Settings that are bound to each sealed box, so tampering is detected
const aadWrap = (k) => `passkeeper|v2|wrap|${k.N}|${k.r}|${k.p}|${k.salt}`;
const aadPin = (k) => `passkeeper|v2|pin|${k.N}|${k.r}|${k.p}|${k.salt}`;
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
}
function cleanName(name) {
    const n = String(name || '').trim();
    if (!n || n.length > 40) throw new Error('Profile name must be 1 to 40 characters.');
    return n;
}
function normalizeData(d) {
    return {
        credentials: Array.isArray(d && d.credentials) ? d.credentials : [],
        authenticators: Array.isArray(d && d.authenticators) ? d.authenticators : [], // 2-step code accounts (secrets stay inside the app)
        settings: { ...DEFAULT_SETTINGS, ...((d && d.settings) || {}) }
    };
}

class VaultStore {
    constructor(filePath, safeStorage) {
        this.filePath = filePath;
        this.safe = safeStorage;
        this.dek = null;   // the random key that encrypts your data (only in memory while unlocked)
        this.meta = null;  // everything in the file except the encrypted data
        this.data = null;  // decrypted { credentials, settings } (only in memory while unlocked)
    }

    // ---------- file helpers ----------
    exists() { return fs.existsSync(this.filePath); }
    _read() { return JSON.parse(fs.readFileSync(this.filePath, 'utf8')); }
    _writeFile(obj) {
        const tmp = this.filePath + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 });
        fs.renameSync(tmp, this.filePath); // atomic swap: a crash can't leave a half-written vault
    }
    _save() {
        this._need();
        this._writeFile({ ...this.meta, box: seal(this.dek, Buffer.from(JSON.stringify(this.data)), AAD_DATA) });
    }
    _need() { if (!this.dek) throw new Error('Vault is locked.'); }
    pinSupported() {
        try { return !!this.safe && this.safe.isEncryptionAvailable(); } catch (e) { return false; }
    }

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
            pinSupported: this.pinSupported()
        };
    }

    // ---------- create / unlock / lock ----------
    async createProfile({ name, password, pin, credentials = [] }) {
        if (this.exists()) throw new Error('A profile already exists on this computer.');
        name = cleanName(name);
        checkPassword(password);
        if (pin) {
            checkPin(pin);
            if (!this.pinSupported()) throw new Error('PIN unlock needs the computer\u2019s secure keychain, which is not available here.');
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
            pin: null
        };
        kek.fill(0);
        this.data = normalizeData({ credentials });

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
        if (!this.pinSupported()) throw new Error('PIN unlock needs the computer\u2019s secure keychain, which is not available here.');
        await this._storePin(String(pin));
    }
    removePin() { this._need(); this.meta.pin = null; this._save(); }

    // ---------- account ----------
    async changePassword(oldPassword, newPassword) {
        this._need();
        checkPassword(newPassword);
        const oldKek = await derive(oldPassword, this.meta.kdf.salt, this.meta.kdf);
        try { unseal(oldKek, this.meta.wrap, aadWrap(this.meta.kdf)); }
        catch (e) { throw new Error('Your current password is not correct.'); }
        finally { oldKek.fill(0); }

        const kdf = { ...PW_KDF, salt: crypto.randomBytes(16).toString('hex') };
        const kek = await derive(newPassword, kdf.salt, kdf);
        this.meta.kdf = kdf;
        this.meta.wrap = seal(kek, this.dek, aadWrap(kdf));
        kek.fill(0);
        this._save(); // your data and PIN keep working: only the key wrapper changed
    }
    // Permanently deletes the vault file. Only works while unlocked AND with the correct account password.
    async erase(password) {
        this._need();
        const kek = await derive(password, this.meta.kdf.salt, this.meta.kdf);
        try { unseal(kek, this.meta.wrap, aadWrap(this.meta.kdf)); }
        catch (e) { throw new Error('That password is not correct.'); }
        finally { kek.fill(0); }
        this.lock();
        for (const f of [this.filePath, this.filePath + '.tmp', this.filePath + '.v1.bak']) {
            try { fs.unlinkSync(f); } catch (e) { /* not there */ }
        }
    }
    rename(name) { this._need(); this.meta.profile.name = cleanName(name); this._save(); }
    getProfile() { this._need(); return { ...this.meta.profile }; }

    // ---------- data ----------
    getAll() { this._need(); return this.data.credentials; }
    setAll(list) {
        this._need();
        if (!Array.isArray(list) || !list.every((x) => x && typeof x === 'object')) throw new Error('Invalid credentials list.');
        this.data.credentials = list;
        this._save();
    }
    getAuthenticators() { this._need(); return this.data.authenticators; }
    setAuthenticators(list) {
        this._need();
        if (!Array.isArray(list) || !list.every((x) => x && typeof x === 'object' && typeof x.secret === 'string')) throw new Error('Invalid accounts list.');
        this.data.authenticators = list;
        this._save();
    }
    getSettings() { this._need(); return { ...this.data.settings }; }
    setSettings(patch) {
        this._need();
        const next = { ...this.data.settings };
        if (patch && 'autoLockMinutes' in patch) {
            const m = Number(patch.autoLockMinutes);
            if (!AUTO_LOCK_CHOICES.includes(m)) throw new Error('Invalid auto-lock value.');
            next.autoLockMinutes = m;
        }
        if (patch && 'clipboardClearSeconds' in patch) {
            const s = Number(patch.clipboardClearSeconds);
            if (!CLIPBOARD_CHOICES.includes(s)) throw new Error('Invalid clipboard setting.');
            next.clipboardClearSeconds = s;
        }
        if (patch && 'openIn' in patch) {
            if (!OPEN_CHOICES.includes(patch.openIn)) throw new Error('Invalid setting.');
            next.openIn = patch.openIn;
        }
        if (patch && 'copyOnOpen' in patch) next.copyOnOpen = !!patch.copyOnOpen;
        if (patch && 'resumeAfterLock' in patch) next.resumeAfterLock = !!patch.resumeAfterLock;
        if (patch && 'autotype' in patch) next.autotype = !!patch.autotype;
        if (patch && 'autotypeAsk' in patch) next.autotypeAsk = !!patch.autotypeAsk;
        if (patch && 'autotypeEnter' in patch) next.autotypeEnter = !!patch.autotypeEnter;
        if (patch && 'autotypeKey' in patch) {
            if (!AUTOTYPE_KEYS.includes(patch.autotypeKey)) throw new Error('Invalid shortcut.');
            next.autotypeKey = patch.autotypeKey;
        }
        this.data.settings = next;
        this._save();
    }
}

module.exports = VaultStore;
module.exports.AUTOTYPE_KEYS = AUTOTYPE_KEYS;
module.exports.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
