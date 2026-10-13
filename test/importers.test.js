"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseExport } = require('../src/shared/importers');

test('Chrome / Google Password Manager CSV', () => {
    const r = parseExport('name,url,username,password,note\nGitHub,https://github.com/login,louisv,pw1,\nNetflix,https://netflix.com,n@x.com,pw2,family plan\n');
    assert.equal(r.source, 'Chrome / Google');
    assert.equal(r.items.length, 2);
    assert.deepEqual([r.items[0].site_name, r.items[0].url, r.items[0].username, r.items[0].password], ['GitHub', 'https://github.com/login', 'louisv', 'pw1']);
    assert.equal(r.items[1].notes, 'family plan');
    assert.equal(r.accounts.length, 0);
});

test('Bitwarden CSV (with 2-step keys, folders and favorites)', () => {
    const csv = 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n' +
        'Work,1,login,Slack,,,0,https://slack.com,me@work.io,s3cret,JBSWY3DPEHPK3PXP\n' +
        ',0,note,Wi-Fi code,router password is on the fridge,,0,,,,\n';
    const r = parseExport(csv);
    assert.equal(r.source, 'Bitwarden');
    assert.equal(r.items.length, 2);
    assert.equal(r.items[0].favorite, true);
    assert.deepEqual(r.items[0].tags, ['Work']);
    assert.equal(r.items[1].type, 'note');
    assert.equal(r.items[1].notes, 'router password is on the fridge');
    assert.equal(r.accounts.length, 1);
    assert.deepEqual([r.accounts[0].issuer, r.accounts[0].account, r.accounts[0].secret], ['Slack', 'me@work.io', 'JBSWY3DPEHPK3PXP']);
});

test('Bitwarden JSON: logins, notes, cards, identities and otpauth links', () => {
    const json = JSON.stringify({
        encrypted: false, folders: [{ id: 'f1', name: 'Family' }],
        items: [
            { type: 1, name: 'Amazon', folderId: 'f1', favorite: true, login: { username: 'me', password: 'pw', uris: [{ uri: 'https://amazon.com' }], totp: 'otpauth://totp/Amazon:me?secret=JBSWY3DPEHPK3PXP&issuer=Amazon' } },
            { type: 2, name: 'Alarm code', notes: '4821' },
            { type: 3, name: 'Visa', card: { cardholderName: 'L V', number: '4111111111111111', expMonth: '12', expYear: '2028', code: '123' } },
            { type: 4, name: 'Me', identity: { firstName: 'Louis', lastName: 'V', email: 'l@x.com', phone: '555', address1: '1 Main St', city: 'Town' } }
        ]
    });
    const r = parseExport(json);
    assert.deepEqual(r.items.map((x) => x.type), ['login', 'note', 'card', 'identity']);
    assert.deepEqual(r.items[0].tags, ['Family']);
    assert.equal(r.items[2].card_number, '4111111111111111');
    assert.equal(r.items[2].card_exp, '12/2028');
    assert.equal(r.items[3].id_name, 'Louis V');
    assert.equal(r.accounts[0].issuer, 'Amazon');
});

test('an encrypted Bitwarden export explains what to do', () => {
    assert.throws(() => parseExport(JSON.stringify({ encrypted: true, items: [] })), /unencrypted/);
});

test('LastPass CSV (secure notes use http://sn)', () => {
    const r = parseExport('url,username,password,totp,extra,name,grouping,fav\nhttps://paypal.com,me,pw,,,PayPal,Finance,1\nhttp://sn,,,,my secret note,Diary,,0\n');
    assert.equal(r.source, 'LastPass');
    assert.deepEqual(r.items.map((x) => x.type), ['login', 'note']);
    assert.equal(r.items[0].favorite, true);
    assert.deepEqual(r.items[0].tags, ['Finance']);
    assert.equal(r.items[1].notes, 'my secret note');
});

test('1Password and Dashlane style CSVs', () => {
    const op = parseExport('Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\nGitHub,https://github.com,me,pw,otpauth://totp/GitHub:me?secret=JBSWY3DPEHPK3PXP&issuer=GitHub,true,false,dev,\n');
    assert.equal(op.source, '1Password');
    assert.equal(op.items[0].favorite, true);
    assert.equal(op.accounts.length, 1);
    const dl = parseExport('username,username2,username3,title,password,note,url,category,otpSecret\nme,,,Steam,pw,,https://store.steampowered.com,Games,JBSWY3DPEHPK3PXP\n');
    assert.equal(dl.source, 'Dashlane');
    assert.equal(dl.accounts[0].secret, 'JBSWY3DPEHPK3PXP');
});

test('a bad 2-step key is reported but does not stop the import', () => {
    const r = parseExport('name,url,username,password,totp\nA,a.com,u,p,not-a-key!!\nB,b.com,u2,p2,\n');
    assert.equal(r.items.length, 2);
    assert.equal(r.accounts.length, 0);
    assert.equal(r.problems.length, 1);
});

test('files that are not password exports are refused with a helpful message', () => {
    assert.throws(() => parseExport('just,some,numbers\n1,2,3\n'), /does not look like a password export/);
    assert.throws(() => parseExport('{"hello": "world"}'), /not a format PassKeeper knows/);
    assert.throws(() => parseExport('{ broken'), /could not be read/);
    assert.throws(() => parseExport('name,url\n'), /no entries/);
});

test('empty rows are skipped', () => {
    const r = parseExport('name,url,username,password\nA,a.com,u,p\n,,,\n');
    assert.equal(r.items.length, 1);
});
