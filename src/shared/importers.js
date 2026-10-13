"use strict";
// Import from other password managers. Works out the format from the file itself, so people can simply pick their export.
//   Bitwarden (JSON or CSV), LastPass (CSV), 1Password (CSV), Dashlane (CSV), Chrome / Edge / Google Password Manager (CSV),
//   and any other CSV that has columns like name / url / username / password.
const { parseCSV } = require('./csv');
const { parseOtpauth, checkedAccount } = require('./totp');

// Column names that different managers use for the same thing (compared in lower case)
const COLUMNS = {
    title: ['name', 'title', 'site', 'site_name', 'account', 'label'],
    url: ['url', 'login_uri', 'website', 'web site', 'uri', 'origin_url', 'login url'],
    username: ['username', 'login_username', 'user name', 'user', 'login', 'email', 'login_email'],
    password: ['password', 'login_password', 'pass'],
    notes: ['note', 'notes', 'extra', 'comments', 'comment'],
    totp: ['totp', 'login_totp', 'otpauth', 'otp', 'otpsecret', 'otp_secret', 'otp url', 'one-time password', 'totp secret'],
    folder: ['folder', 'grouping', 'category', 'tags', 'group'],
    favorite: ['favorite', 'fav', 'favourite'],
    type: ['type']
};

function sourceOfHeader(h) {
    const has = (x) => h.includes(x);
    if (has('login_uri') && has('login_username')) return 'Bitwarden';
    if (has('grouping') && has('extra')) return 'LastPass';
    if (has('otpsecret') || (has('username2') && has('category'))) return 'Dashlane';
    if (has('otpauth') || (has('title') && (has('archived') || has('favorite')))) return '1Password';
    if (has('name') && has('url') && has('username') && has('password')) return 'Chrome / Google';
    return 'CSV file';
}

const truthy = (v) => /^(1|true|yes|y)$/i.test(String(v || '').trim());

function loginItem(f) {
    return {
        type: 'login', site_name: f.title || '', url: f.url || '', username: f.username || '', password: f.password || '',
        notes: f.notes || '', tags: f.tags || [], favorite: !!f.favorite, phone: '', location: '', card: '', security_keys: ''
    };
}
const noteItem = (f) => ({ type: 'note', site_name: f.title || 'Secure note', notes: f.notes || '', tags: f.tags || [], favorite: !!f.favorite });

// Turns a one-time-password value (an otpauth:// link or a bare secret key) into an authenticator account, or throws
function otpFrom(value, issuer, account) {
    const v = String(value).trim();
    if (/^otpauth:/i.test(v)) {
        const a = parseOtpauth(v);
        return { ...a, issuer: a.issuer || issuer || '', account: a.account || account || '' };
    }
    return checkedAccount({ issuer: issuer || '', account: account || '', secret: v });
}

function parseCsvExport(text) {
    const rows = parseCSV(text);
    if (rows.length < 2) throw new Error('That file has no entries.');
    const header = rows[0].map((h) => h.trim().toLowerCase());
    const source = sourceOfHeader(header);
    const col = {};
    for (const [key, names] of Object.entries(COLUMNS)) {
        const idx = names.map((n) => header.indexOf(n)).find((i) => i >= 0);
        col[key] = idx === undefined ? -1 : idx;
    }
    if (col.password < 0 && col.url < 0 && col.notes < 0) {
        throw new Error('This CSV file has no password, address or note columns, so it does not look like a password export.');
    }
    const items = [], accounts = [], problems = [];
    rows.slice(1).forEach((r, n) => {
        const get = (k) => (col[k] >= 0 ? (r[col[k]] || '').trim() : '');
        const f = {
            title: get('title'), url: get('url'), username: get('username'), notes: get('notes'),
            password: col.password >= 0 ? (r[col.password] || '') : '', favorite: truthy(get('favorite')),
            tags: get('folder') ? get('folder').split(/[,;]/).map((x) => x.trim()).filter(Boolean) : []
        };
        const type = get('type').toLowerCase();
        const isNote = type === 'note' || type === 'secure note' || type === 'securenote' || (source === 'LastPass' && f.url === 'http://sn');
        if (isNote) { items.push(noteItem(f)); return; }
        if (!f.username && !f.password && !f.url && !f.title) return; // an empty row
        items.push(loginItem(f));
        const totp = get('totp');
        if (totp) {
            try { accounts.push(otpFrom(totp, f.title || f.url, f.username)); }
            catch (e) { problems.push(`Row ${n + 2}: could not read its 2-step key (${e.message})`); }
        }
    });
    return { source, items, accounts, problems };
}

function parseBitwardenJson(data) {
    if (data.encrypted) throw new Error('This Bitwarden export is encrypted. In Bitwarden choose Export vault, then pick the unencrypted .json or .csv format.');
    const folders = new Map((data.folders || []).map((f) => [f.id, f.name]));
    const items = [], accounts = [], problems = [];
    for (const it of data.items || []) {
        const tags = it.folderId && folders.get(it.folderId) ? [folders.get(it.folderId)] : [];
        const base = { title: it.name || '', notes: it.notes || '', tags, favorite: !!it.favorite };
        if (it.type === 1 && it.login) {
            const l = it.login;
            items.push(loginItem({ ...base, url: (l.uris && l.uris[0] && l.uris[0].uri) || '', username: l.username || '', password: l.password || '' }));
            if (l.totp) {
                try { accounts.push(otpFrom(l.totp, base.title, l.username)); }
                catch (e) { problems.push(`${base.title || 'An item'}: could not read its 2-step key (${e.message})`); }
            }
        } else if (it.type === 2) {
            items.push(noteItem(base));
        } else if (it.type === 3 && it.card) {
            const c = it.card;
            items.push({
                type: 'card', site_name: base.title || 'Card', card_holder: c.cardholderName || '', card_number: c.number || '',
                card_exp: [c.expMonth, c.expYear].filter(Boolean).join('/'), card_cvv: c.code || '', notes: base.notes, tags, favorite: base.favorite
            });
        } else if (it.type === 4 && it.identity) {
            const i = it.identity;
            items.push({
                type: 'identity', site_name: base.title || 'Identity', id_name: [i.firstName, i.middleName, i.lastName].filter(Boolean).join(' '),
                id_email: i.email || '', id_phone: i.phone || '',
                id_address: [i.address1, i.address2, i.city, i.state, i.postalCode, i.country].filter(Boolean).join(', '), notes: base.notes, tags, favorite: base.favorite
            });
        }
    }
    return { source: 'Bitwarden', items, accounts, problems };
}

// text: the contents of the file. Returns { source, items, accounts, problems }.
function parseExport(text) {
    const t = String(text).replace(/^﻿/, '');
    if (/^\s*[{[]/.test(t)) {
        let data;
        try { data = JSON.parse(t); } catch (e) { throw new Error('That file looks like JSON but could not be read.'); }
        if (data && Array.isArray(data.items)) return parseBitwardenJson(data);
        throw new Error('That JSON file is not a format PassKeeper knows. Bitwarden JSON and most managers’ CSV exports are supported.');
    }
    return parseCsvExport(t);
}

module.exports = { parseExport, sourceOfHeader };
