"use strict";
// Small non-secret app settings that must be known BEFORE the vault is unlocked (so they cannot live inside it):
// where the vault file is, and where automatic backups go. Contains no passwords or personal data.
const fs = require('fs');
const path = require('path');

class Config {
    constructor(dir) {
        this.dir = dir;
        this.file = path.join(dir, 'config.json');
        this.values = {};
        try { this.values = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { /* first run */ }
    }

    get vaultPath() { return this.values.vaultPath || path.join(this.dir, 'vault.enc'); }
    get backupDir() { return this.values.backupDir || path.join(this.dir, 'backups'); }
    get isCustomVaultPath() { return !!this.values.vaultPath; }

    set(patch) {
        this.values = { ...this.values, ...patch };
        for (const k of Object.keys(this.values)) if (this.values[k] === null || this.values[k] === '') delete this.values[k];
        fs.mkdirSync(this.dir, { recursive: true });
        fs.writeFileSync(this.file, JSON.stringify(this.values, null, 2), { mode: 0o600 });
    }
}

module.exports = Config;
