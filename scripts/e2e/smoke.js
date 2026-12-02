"use strict";
// End-to-end smoke test: launches the real app in demo mode and uses it like a person would.
//   npm run test:e2e
// It opens a window for about a minute and never touches a real vault. Needs Windows (the app's tray and auto-type are Windows features).
const { launch, sleep } = require('./lib');

const results = [];
const check = (name, ok, detail) => {
    results.push(ok);
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  ' + JSON.stringify(detail)}`);
};

(async () => {
    const app = await launch();
    try {
        // ---- boot
        check('the interface script loaded under the strict CSP', await app.eval('window.__pkBooted === true'));
        check('the bundled fonts load (Geist and Geist Mono)', await app.eval(`Promise.all([document.fonts.load('600 14px Geist'), document.fonts.load('500 12px "Geist Mono"')]).then(() => document.fonts.check('14px Geist') && document.fonts.check('12px "Geist Mono"'))`));
        check('the lock screen shows the demo banner and a pre-filled password', (await app.visible('#demoBanner')) && (await app.eval(`document.getElementById('lpPass').value.length > 8`)));

        // ---- sign in and visit every page
        await app.signIn();
        check('signing in opens the app with the demo strip', (await app.visible('#app')) && (await app.visible('#demoStrip')));
        check('the vault lists the demo items', (await app.eval(`document.querySelectorAll('#grid .item').length`)) >= 12);
        for (const [view, title] of [['auth', 'Authenticator'], ['health', 'Vault health'], ['gen', 'Password generator'], ['settings', 'Settings'], ['vault', 'Vault']]) {
            await app.click(`[data-view="${view}"]`); await sleep(350);
            check(`the ${title} page opens`, (await app.text('#pageTitle')).trim() === title, await app.text('#pageTitle'));
        }
        await app.click('[data-view="auth"]'); await sleep(300);
        check('the Authenticator shows 6-digit codes', /\d{3}\s?\d{3}/.test(await app.text('#authGrid')));
        await app.click('[data-view="vault"]'); await sleep(300);

        // ---- the item drawer, the quick launcher and dialogs
        await app.click('#grid .item'); await sleep(500);
        check('clicking an item opens the drawer', await app.visible('#drawer'));
        await app.key('Escape'); await sleep(400);
        check('Esc closes the drawer', !(await app.visible('#drawer')));
        await app.key('k', 2); await sleep(400);
        check('Ctrl+K opens quick launch', await app.visible('#palette'));
        await app.key('Escape'); await sleep(300);
        await app.click('.top-actions [data-act="new"]'); await sleep(400);
        check('"New item" opens an empty drawer', (await app.visible('#drawer')) && (await app.eval(`document.getElementById('dName').value === ''`)));
        await app.key('Escape'); await sleep(300);
        await app.click('[data-act="help"]'); await sleep(300);
        check('Help opens in an in-app dialog', await app.visible('#helpDlg'));
        await app.key('Escape'); await sleep(300);

        // ---- layout holds at a narrower window, in both themes
        for (const theme of ['light', 'dark']) {
            await app.eval(`document.documentElement.setAttribute('data-theme', '${theme}')`);
            await app.page.call('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });
            await sleep(300);
            const overflow = await app.eval(`document.querySelector('main').scrollWidth - document.querySelector('main').clientWidth`);
            check(`no horizontal scrolling at 1000px wide (${theme})`, overflow <= 1, overflow);
            await app.page.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
        }

        // ---- locking
        await app.click('[data-act="lock"]'); await sleep(900);
        check('locking returns to the sign-in screen', (await app.visible('#lock')) && !(await app.visible('#app')));

        check('no errors were logged to the console', app.errors.length === 0, app.errors);
    } catch (e) {
        check('the run completed', false, String(e && e.message || e));
    } finally {
        app.stop();
    }
    const failed = results.filter((r) => !r).length;
    console.log(`\n${results.length - failed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
})();
