"use strict";
// One-time migration from the very old plaintext vault.json (before the vault was encrypted)
const fs = require('fs');
const path = require('path');

module.exports = function legacy(dir) {
    const file = path.join(dir, 'vault.json');
    return {
        path: file,
        read() {
            if (!fs.existsSync(file)) return { exists: false, credentials: [] };
            try {
                const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
                if (Array.isArray(parsed)) return { exists: true, credentials: parsed };
            } catch (e) {
                console.error('Could not read legacy vault.json, leaving it untouched:', e);
            }
            return { exists: true, credentials: null };
        },
        wipe() {
            try {
                const size = fs.statSync(file).size;
                fs.writeFileSync(file, Buffer.alloc(size)); // best effort overwrite, then delete
                fs.unlinkSync(file);
            } catch (e) {
                console.error('Could not remove legacy vault.json, please delete it manually:', e);
            }
        }
    };
};
