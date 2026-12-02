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

// ---- the demo code: typing 1111 on a REAL lock screen opens an isolated demo and leaves the real vault locked
const { execFileSync } = require('child_process');
const os = require('os');
const fs = require('fs');
const path = require('path');

const showcaseProcesses = () => {
    try {
        return execFileSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match '--showcase' -and $_.CommandLine -notmatch '--type=' } | ForEach-Object { $_.ProcessId }"], { encoding: 'utf8' }).split(/\s+/).filter(Boolean);
    } catch (e) { return []; }
};

// Does the app that was started with this data folder have a visible window right now? Asked of Windows itself: a page's
// document.visibilityState is unreliable (it reads 'hidden' for a window that is visible but covered by other programs).
const hasVisibleWindow = (userDataDir) => {
    try {
        const script = `$d = '${userDataDir.replace(/'/g, "''")}'; $any = $false; Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*$d*" -and $_.CommandLine -notmatch '--type=' } | ForEach-Object { $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; if ($p -and $p.MainWindowHandle -ne 0) { $any = $true } }; $any`;
        return execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim() === 'True';
    } catch (e) { return false; }
};

async function showcaseFlow() {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-showcase-'));
    const app = await launch({ args: [`--user-data-dir=${userData}`] });
    let spawned = [];
    try {
        const before = new Set(showcaseProcesses());
        await app.eval(`api.createProfile({ name: 'Owner', password: 'a-long-test-password-1' }).then(() => 1)`);
        await app.page.call('Page.reload'); await sleep(2500);
        check('a real vault shows the normal lock screen (no demo banner)', (await app.visible('#panelPass')) && !(await app.visible('#demoBanner')));

        await app.setValue('lpPass', 'definitely-wrong-password'); await app.click('#signInBtn'); await sleep(1500);
        check('a wrong password is still just a wrong password', (await app.text('#authMsg')).length > 0 && !(await app.text('#authMsg')).includes('demo'), await app.text('#authMsg'));

        await app.setValue('lpPass', '1111'); await app.click('#signInBtn');
        for (let i = 0; i < 20 && !spawned.length; i++) { await sleep(500); spawned = showcaseProcesses().filter((p) => !before.has(p)); }
        check('typing 1111 starts a separate demo process', spawned.length === 1, spawned);
        check('the real window steps aside', hasVisibleWindow(userData) === false);
        check('the real vault is still locked and the field was cleared', !(await app.visible('#app')) && (await app.eval(`document.getElementById('lpPass').value === ''`)));
        check('1111 did not count as a wrong password', (await app.eval(`api.status().then(s => s.wait.allowed)`)) === true);

        for (const pid of spawned) { try { execFileSync('taskkill', ['/F', '/T', '/PID', pid], { stdio: 'ignore' }); } catch (e) { /* gone */ } }
        let back = false;
        for (let i = 0; i < 20 && !back; i++) { await sleep(500); back = hasVisibleWindow(userData); }
        check('closing the demo brings the real (still locked) window back', back && (await app.visible('#lock')) && !(await app.visible('#app')));
    } catch (e) {
        check('the demo-code flow completed', false, String(e && e.message || e));
    } finally {
        for (const pid of showcaseProcesses()) { try { execFileSync('taskkill', ['/F', '/T', '/PID', pid], { stdio: 'ignore' }); } catch (e) { /* gone */ } }
        app.stop();
    }
}

// ---- the same code on the PIN keypad (a real profile that has a 4-digit PIN)
async function showcasePin() {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-showcase-pin-'));
    const app = await launch({ args: [`--user-data-dir=${userData}`] });
    try {
        const before = new Set(showcaseProcesses());
        await app.eval(`api.createProfile({ name: 'Owner', password: 'a-long-test-password-1', pin: '2468' }).then(() => 1)`);
        await app.page.call('Page.reload'); await sleep(2500);
        check('a profile with a PIN shows the keypad', await app.visible('#panelPin'));
        for (const k of ['1', '1', '1', '1']) { await app.click(`[data-act="pin-key"][data-key="${k}"]`); await sleep(120); }
        let spawned = [];
        for (let i = 0; i < 20 && !spawned.length; i++) { await sleep(500); spawned = showcaseProcesses().filter((p) => !before.has(p)); }
        check('typing 1 1 1 1 on the keypad opens the demo too', spawned.length === 1, spawned);
        check('the real vault is still locked after the keypad code', !(await app.visible('#app')));
        for (const pid of spawned) { try { execFileSync('taskkill', ['/F', '/T', '/PID', pid], { stdio: 'ignore' }); } catch (e) { /* gone */ } }
    } catch (e) {
        check('the keypad flow completed', false, String(e && e.message || e));
    } finally {
        for (const pid of showcaseProcesses()) { try { execFileSync('taskkill', ['/F', '/T', '/PID', pid], { stdio: 'ignore' }); } catch (e) { /* gone */ } }
        app.stop();
    }
}

// ---- a demo opened with the code signs itself in, and the sample import works
async function showcaseDemo() {
    const app = await launch({ args: ['--demo', '--showcase'] });
    try {
        for (let i = 0; i < 20 && !(await app.visible('#app')); i++) await sleep(500);
        check('a demo opened by the code signs itself in', (await app.visible('#app')) && (await app.visible('#demoStrip')));
        const before = await app.eval(`document.querySelectorAll('#grid .item').length`);
        await app.click('.top-actions [data-act="import"]'); await sleep(400);
        check('the demo import dialog offers sample files', await app.visible('#importSample'));
        await app.click('[data-act="import-sample"][data-v="bitwarden"]'); await sleep(1500);
        check('importing the sample Bitwarden file works and adds 2-step accounts', /Bitwarden/.test(await app.text('#dlg')) && /2-step/.test(await app.text('#dlg')), await app.text('#dlg'));
        await app.click('#dlgOk'); await sleep(500);
        check('the imported items appear in the vault', (await app.eval(`document.querySelectorAll('#grid .item').length`)) > before);
        check('no errors were logged to the console (showcase demo)', app.errors.length === 0, app.errors);
    } catch (e) {
        check('the showcase demo completed', false, String(e && e.message || e));
    } finally {
        app.stop();
    }
}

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
    await showcaseFlow();
    await showcasePin();
    await showcaseDemo();
    const failed = results.filter((r) => !r).length;
    console.log(`\n${results.length - failed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
})();
