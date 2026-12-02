"use strict";
// Regression suite 1 of 2: the first run and everyday vault use, in a REAL (not demo) profile in a throwaway folder.
//   npm run test:e2e:regression
// First-run wizard and recovery key, onboarding, the four item types, tags, search, trash and undo, and every page opening.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launch, sleep, reporter } = require('./lib');

const { check, finish } = reporter();

(async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-reg-vault-'));
    const app = await launch({ args: [`--user-data-dir=${userData}`] });
    try {
        // ---------- boot
        const boot = await app.eval(`({ booted: window.__pkBooted === true, api: typeof window.api, strength: typeof window.PKStrength, create: !document.getElementById('panelCreate').hidden })`);
        check('boots: interface script, secure bridge, strength module, create panel', boot.booted && boot.api === 'object' && boot.strength === 'object' && boot.create, boot);

        // ---------- first-run wizard
        await app.setValue('cpName', 'Tester');
        await app.click('#wz1 [data-act="wiz-next"]'); await sleep(300);
        await app.setValue('cpPass', 'short'); await app.setValue('cpPass2', 'short');
        await app.click('#wz2 [data-act="wiz-next"]'); await sleep(300);
        check('a too-short password is refused with a message', (await app.visible('#wz2')) && (await app.text('#authMsg')).length > 0, await app.text('#authMsg'));
        await app.setValue('cpPass', 'testpassword123'); await app.setValue('cpPass2', 'different-password-1');
        await app.click('#wz2 [data-act="wiz-next"]'); await sleep(300);
        check('mismatched passwords are refused', (await app.visible('#wz2')) && (await app.text('#authMsg')).length > 0, await app.text('#authMsg'));
        await app.setValue('cpPass2', 'testpassword123');
        await app.click('#wz2 [data-act="wiz-next"]'); await sleep(300);
        check('the wizard reaches the PIN step', await app.visible('#wz3'));
        await app.click('#wz3 [data-act="wiz-skip"]'); await sleep(2500);
        check('the wizard shows the recovery key step', await app.visible('#wz4'));
        const key = (await app.text('#wzKey')).trim();
        check('the recovery key looks right (8 groups of 4)', /^([A-Z2-7]{4}-){7}[A-Z2-7]{4}$/.test(key), key);
        check('"Open my vault" stays locked until the key is confirmed saved', await app.eval(`document.getElementById('wzDone').disabled`));
        check('the restore / demo links are hidden on this step', await app.eval(`[...document.querySelectorAll('#panelCreate > .link')].every((l) => l.hidden)`));
        await app.eval(`(() => { const c = document.getElementById('wzSaved'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
        check('...and unlocks once the box is ticked', !(await app.eval(`document.getElementById('wzDone').disabled`)));
        await app.click('#wzDone'); await sleep(1500);
        check('the vault opens after the wizard', await app.visible('#app'));
        const ob = await app.eval(`({ text: document.getElementById('onboard').innerText, done: document.querySelectorAll('#onboard .ob.done').length })`);
        check('the onboarding checklist is shown with the recovery-key step done', /getting started/i.test(ob.text) && ob.done === 1, ob);

        // ---------- the four item types, through the drawer
        const addItem = async (type, fields) => {
            await app.click('.top-actions [data-act="new"]'); await sleep(300);
            if (type !== 'login') { await app.click(`#dType [data-v="${type}"]`); await sleep(150); }
            for (const [id, v] of Object.entries(fields)) await app.setValue(id, v);
            await app.click('.d-foot [data-act="save-item"]'); await sleep(700);
        };
        await addItem('login', { dName: 'GitHub', dUrl: 'github.com', dUser: 'louisv', dPass: 'Xk9#mPq2$vLz81aB', dTags: 'Work, Dev' });
        await addItem('login', { dName: 'Netflix', dUrl: 'netflix.com', dUser: 'me', dPass: 'password1', dTags: 'Home' });
        await addItem('note', { dName: 'Wi-Fi at home', dNotes: 'DemoNet / correct-horse-battery', dTags: 'Home' });
        await addItem('card', { dName: 'Everyday card', dCardHolder: 'A DEMO', dCardNum: '4111 1111 1111 1111', dCardExp: '12/29', dCardCvv: '123' });
        await addItem('identity', { dName: 'Personal details', dIdName: 'Alex Demo', dIdEmail: 'demo@example.com', dIdPhone: '555' });
        const saved = await app.eval(`api.getData().then((d) => d.credentials.map((c) => [c.type, c.site_name, (c.tags || []).join('|')]))`);
        check('five items are saved with the right types and tags', JSON.stringify(saved) === JSON.stringify([['login', 'GitHub', 'Work|Dev'], ['login', 'Netflix', 'Home'], ['note', 'Wi-Fi at home', 'Home'], ['card', 'Everyday card', ''], ['identity', 'Personal details', '']]), saved);
        check('the list shows all five rows', (await app.eval(`document.querySelectorAll('#grid .item').length`)) === 5);
        const chips = await app.text('#chips');
        check('type filters appear (Notes, Cards, Identities, Trash)', /notes/i.test(chips) && /cards/i.test(chips) && /identities/i.test(chips) && /trash/i.test(chips), chips);

        // ---------- tags, search, strength
        await app.click('#tagChips [data-t="Home"]'); await sleep(300);
        check('the tag filter "Home" shows Netflix and the Wi-Fi note only', (await app.eval(`[...document.querySelectorAll('#grid .item h3')].map((x) => x.textContent).join('|')`)) === 'Netflix|Wi-Fi at home');
        await app.click('#tagChips [data-t="Home"]'); await sleep(200);
        await app.setValue('search', 'correct-horse'); await sleep(300);
        check('search finds a note by its text', (await app.eval(`document.querySelectorAll('#grid .item').length`)) === 1);
        await app.setValue('search', 'DEV'); await sleep(300);
        check('search finds an item by its tag, ignoring case', (await app.eval(`document.querySelectorAll('#grid .item').length`)) === 1);
        await app.setValue('search', ''); await sleep(200);
        check('"password1" is flagged weak', /weak/i.test(await app.text('#grid')));

        // ---------- the drawer
        await app.click('#grid .item'); await sleep(400);
        check('clicking an item opens its drawer with the saved values', (await app.visible('#drawer')) && (await app.eval(`document.getElementById('dName').value === 'GitHub' && document.getElementById('dUser').value === 'louisv'`)));
        await app.key('Escape'); await sleep(300);
        check('Esc closes the drawer', !(await app.visible('#drawer')));

        // ---------- trash and undo
        await app.click('#grid .item[data-i="1"]'); await sleep(400);
        await app.click('#dDelete'); await sleep(700);
        check('deleting moves an item to the trash and offers Undo', (await app.eval(`document.querySelectorAll('#grid .item').length`)) === 4 && (await app.visible('#toast .toast-btn')));
        await app.click('#toast .toast-btn'); await sleep(700);
        check('Undo brings it back', (await app.eval(`document.querySelectorAll('#grid .item').length`)) === 5);

        await app.click('#grid .item[data-i="1"]'); await sleep(400);
        await app.click('#dDelete'); await sleep(700);
        await app.click('#chips [data-f="trash"]'); await sleep(400);
        const trashText = await app.text('#grid');
        check('the trash view lists the deleted item with the days left', /deleted/i.test(trashText) && /30 days left/i.test(trashText), trashText);
        await app.click('#grid [data-act="trash-restore"]'); await sleep(600);
        check('restoring from the trash works', (await app.eval(`api.getData().then((d) => d.credentials.length + ':' + d.trash.length)`)) === '5:0');

        await app.click('#chips [data-f="all"]'); await sleep(400);
        await app.click('#grid .item[data-i="4"]'); await sleep(300); await app.click('#dDelete'); await sleep(600);
        await app.click('#chips [data-f="trash"]'); await sleep(300);
        await app.click('#grid [data-act="trash-delete"]'); await sleep(400);
        check('"Delete forever" asks in an in-app dialog', (await app.visible('#dlg')) && /permanently/i.test(await app.text('#dlgMsg')));
        await app.click('#dlgOk'); await sleep(600);
        check('...and then removes it for good', (await app.eval(`api.getData().then((d) => d.credentials.length + ':' + d.trash.length)`)) === '4:0');

        // ---------- every page opens, and nothing logged an error
        await app.click('#chips [data-f="all"]'); await sleep(300);
        for (const [view, title] of [['auth', 'Authenticator'], ['health', 'Vault health'], ['gen', 'Password generator'], ['settings', 'Settings'], ['vault', 'Vault']]) {
            await app.click(`[data-view="${view}"]`); await sleep(450);
            check(`the ${title} page opens`, (await app.text('#pageTitle')).trim() === title);
        }
        check('no errors were logged to the console', app.errors.length === 0, app.errors);
    } catch (e) {
        check('the run completed', false, String(e && e.message || e));
    } finally {
        app.stop();
        await sleep(1500);   // let Chromium release its files before the folder is removed
        try { fs.rmSync(userData, { recursive: true, force: true }); } catch (e) { /* still in use: the OS clears the temp folder */ }
    }
    finish();
})();
