"use strict";
// Regression suite 2 of 2: account safety and data handling, in a REAL (not demo) profile in a throwaway folder.
//   npm run test:e2e:regression
// Recovery key, wrong-password handling, password re-confirmation dialogs, export, showing a 2-step key, import,
// backup and restore, moving the vault and moving it back, the security log, help, the tray, and the sign-in throttle.
//
// Native file dialogs can't be clicked by a script, so they are replaced from the main process. That needs the Node
// inspector, which packaged builds switch off on purpose, so this suite runs against the source build only.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { launch, sleep, reporter, ROOT } = require('./lib');

const { check, finish } = reporter();
const PW = 'testpassword123';
const NEWPW = 'brand-new-password-9';
const SAMPLE = path.join(ROOT, 'src', 'main', 'demo-files', 'bitwarden-export.csv');

(async () => {
    if (process.env.PK_EXE) { console.log('This suite needs the source build (it uses the Node inspector). Unset PK_EXE.'); process.exit(2); }
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-reg-account-'));
    const userData = path.join(tmp, 'profile');
    const app = await launch({ args: [`--user-data-dir=${userData}`], inspect: true });
    const text = (sel) => app.text(sel);
    const vis = (sel) => app.visible(sel);
    const signInWith = async (pw) => { await app.setValue('lpPass', pw); await app.click('#signInBtn'); await sleep(2300); };
    const dialogPassword = async (pw) => { await app.setValue('dlgInput', pw); await app.click('#dlgOk'); await sleep(1800); };
    const view = async (v) => { await app.click(`[data-view="${v}"]`); await sleep(450); };
    const items = () => app.eval(`api.getData().then((d) => d.credentials.map((c) => c.site_name))`);

    try {
        // ---------- set up a profile with a recovery key and a few items, then lock
        await app.eval(`api.createProfile({ name: 'Tester', password: '${PW}' }).then(() => 1)`);
        const key = await app.eval(`api.createRecoveryKey().then((r) => r.key)`);
        await app.eval(`api.saveCredentials(${JSON.stringify([
            { type: 'login', site_name: 'GitHub', url: 'github.com', username: 'louisv', password: 'Xk9#mPq2$vLz81aB' },
            { type: 'login', site_name: 'Netflix', url: 'netflix.com', username: 'me', password: 'nf-password-1' }])}).then(() => 1)`);
        await app.reload();
        check('a locked vault shows the sign-in screen', await vis('#panelPass'));

        // ---------- recovery
        await app.click('#forgotLink'); await sleep(300);
        check('"Forgot your password?" opens the recovery panel', await vis('#panelRecover'));
        await app.setValue('rKey', 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH'); await app.setValue('rPass', NEWPW); await app.setValue('rPass2', NEWPW);
        await app.click('[data-act="recover-go"]'); await sleep(2000);
        check('a wrong recovery key is refused with a clear message', /not correct/i.test(await text('#authMsg')), await text('#authMsg'));
        const sloppy = key.toLowerCase().replace(/-/g, ' ');   // typed in lower case, with spaces instead of dashes
        await app.setValue('rKey', sloppy);
        await app.click('[data-act="recover-go"]'); await sleep(3500);
        check('the right recovery key (typed sloppily) opens the vault', await vis('#app'));
        check('the data survived the recovery', (await items()).join() === 'GitHub,Netflix');

        // ---------- wrong passwords, then the right one: the failed attempts are reported once
        await app.click('[data-act="lock"]'); await sleep(900);
        check('locking shows the sign-in screen', await vis('#lock'));
        await signInWith(PW);
        check('the forgotten password no longer works', (await vis('#lock')) && (await text('#authMsg')).length > 0, await text('#authMsg'));
        await signInWith('another-wrong-password');
        await signInWith(NEWPW);
        check('the new password works', await vis('#app'));
        const notice = await text('#secNotice');
        check('after signing in, a notice reports the failed attempts', /wrong password attempt/i.test(notice), notice);

        // ---------- re-confirmation dialogs: export
        await view('settings');
        await app.click('[data-act="export-csv"]'); await sleep(400);
        check('Export asks for the password in an in-app dialog', (await vis('#dlg')) && (await vis('#dlgInput')));
        await dialogPassword('definitely-wrong');
        check('a wrong password stays in the dialog and shows the error', (await vis('#dlg')) && (await text('#dlgErr')).length > 0, await text('#dlgErr'));
        const exportFile = path.join(tmp, 'export.csv');
        await app.stubDialogs({ save: exportFile });
        await dialogPassword(NEWPW);
        const csv = fs.existsSync(exportFile) ? fs.readFileSync(exportFile, 'utf8') : '';
        check('the right password exports the file with the logins in it', !(await vis('#dlg')) && /GitHub/.test(csv) && /Xk9#mPq2\$vLz81aB/.test(csv), csv.slice(0, 120));

        // ---------- showing a 2-step setup key
        await app.eval(`api.totpAdd({ issuer: 'Ubisoft', account: 'player-one', secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ' }).then((r) => r.ok)`);
        await app.reload(); await signInWith(NEWPW);
        await view('auth');
        await app.click('#authGrid [data-act="auth-edit"]'); await sleep(400);
        await app.click('[data-act="auth-showkey"]'); await sleep(400);
        check('showing a 2-step setup key asks for the password', (await vis('#dlg')) && (await vis('#dlgInput')));
        await dialogPassword(NEWPW);
        check('...then shows the key', /^[A-Z2-7]{16,}$/.test((await text('#eKey')).replace(/\s|-/g, '')), await text('#eKey'));
        await app.key('Escape'); await sleep(300);

        // ---------- the password check can be switched off and on
        await view('settings');
        await app.click('#swReauth'); await sleep(400);
        check('switching the password check OFF needs the password', (await vis('#dlg')) && (await vis('#dlgInput')));
        await dialogPassword(NEWPW);
        check('...and then it is off', (await app.eval(`document.getElementById('swReauth').getAttribute('aria-checked')`)) === 'false');
        await app.click('#swReauth'); await sleep(900);
        check('switching it back ON is immediate (no dialog)', !(await vis('#dlg')) && (await app.eval(`document.getElementById('swReauth').getAttribute('aria-checked')`)) === 'true');

        // ---------- import (a Bitwarden export with 2-step keys)
        await view('vault');
        const before = (await items()).length;
        await app.stubDialogs({ open: SAMPLE });
        await app.click('.top-actions [data-act="import"]'); await sleep(400);
        await app.click('[data-act="import-file"]'); await sleep(1800);
        const summary = await text('#dlg');
        check('the import summary names the source, the items and the 2-step accounts', /bitwarden/i.test(summary) && /2-step/i.test(summary), summary);
        await app.click('#dlgOk'); await sleep(500);
        check('the imported items are in the vault', (await items()).length === before + 4 && (await items()).includes('Slack'));
        check('the 2-step keys came across into the Authenticator', (await app.eval(`api.totpList().then((r) => r.accounts.length)`)) === 3);

        // ---------- backups and restore
        await view('settings');
        await app.click('[data-act="backup-now"]'); await sleep(900);
        check('a manual backup exists and is listed in Settings', (await app.eval(`api.listBackups().then((r) => r.backups.length)`)) >= 1 && (await app.eval(`document.querySelectorAll('#backupList .backup-row').length`)) >= 1);
        const sizeBefore = (await items()).length;
        await app.eval(`api.getData().then((d) => api.saveCredentials([...d.credentials, { type: 'login', site_name: 'After backup', url: 'x.example', username: 'u', password: 'p-after-backup-1' }])).then(() => 1)`);
        await app.reload(); await signInWith(NEWPW); await view('settings');
        check('a change after the backup is saved', (await items()).includes('After backup'));
        await app.click('#backupList [data-act="restore-this"]'); await sleep(500);
        check('restoring asks first, in an in-app dialog', (await vis('#dlg')) && /restore this backup/i.test(await text('#dlg')));
        await app.click('#dlgOk'); await sleep(2500);
        check('after restoring, the lock screen asks for the backup\'s password', await vis('#lock'));
        await signInWith(NEWPW);
        const afterRestore = await items();
        check('the backup\'s data is back and the later change is gone', afterRestore.length === sizeBefore && !afterRestore.includes('After backup'), afterRestore);

        // ---------- moving the vault, and moving it back
        await view('settings');
        const movedTo = path.join(tmp, 'synced-folder');
        fs.mkdirSync(movedTo);
        await app.stubDialogs({ open: movedTo });
        await app.click('[data-act="move-vault"]'); await sleep(400);
        await dialogPassword(NEWPW);
        await sleep(1200);
        check('moving the vault locks PassKeeper and the file is in the new folder', (await vis('#lock')) && fs.existsSync(path.join(movedTo, 'vault.enc')));
        await signInWith(NEWPW); await view('settings');
        check('Settings shows the new location', (await text('#vaultPath')).includes('synced-folder'), await text('#vaultPath'));
        check('"Back to the normal location" is offered', await vis('[data-act="use-default-vault"]'));
        await app.click('[data-act="use-default-vault"]'); await sleep(400);
        await app.click('#dlgOk'); await sleep(2000);
        await signInWith(NEWPW); await view('settings');
        check('going back copies the vault home and it opens with the data', !(await text('#vaultPath')).includes('synced-folder') && (await items()).includes('Slack'), await text('#vaultPath'));

        // ---------- security activity, help, site logos
        const log = await text('#logList');
        check('Security activity lists sign-ins, the export, the backup, the import and the move', ['Signed in', 'Exported passwords', 'Backup', 'Imported passwords', 'Vault moved'].every((w) => log.includes(w)), log.slice(0, 300));
        await app.key('?'); await sleep(400);
        check('"?" opens the help dialog', await vis('#helpDlg'));
        await app.key('Escape'); await sleep(300);
        check('Esc closes it', !(await vis('#helpDlg')));
        check('site logos are off by default', (await app.eval(`api.getData().then((d) => d.settings.siteIcons === false)`)));
        await app.click('#swIcons'); await sleep(800);
        check('switching logos on is saved', (await app.eval(`api.getData().then((d) => d.settings.siteIcons === true)`)));

        // ---------- closing the window keeps PassKeeper in the tray, locked; launching again brings it back
        await app.mainEval(`(() => { electron.BrowserWindow.getAllWindows().find((w) => w.getTitle().startsWith('PassKeeper')).close(); return 1; })()`);
        await sleep(1200);
        const hidden = await app.mainEval(`electron.BrowserWindow.getAllWindows().find((w) => w.getTitle().startsWith('PassKeeper')).isVisible() === false`);
        check('closing the window hides it (PassKeeper stays in the tray)', hidden === true);
        check('...and locks the vault', (await app.eval(`api.getData().then((r) => r.ok === false)`)) === true);
        // a second launch with the same data folder must bring the first window back instead of starting another PassKeeper
        spawn(require(path.join(ROOT, 'node_modules', 'electron')), ['.', `--user-data-dir=${userData}`], { cwd: ROOT, stdio: 'ignore' });
        await sleep(5000);
        const shown = await app.mainEval(`electron.BrowserWindow.getAllWindows().find((w) => w.getTitle().startsWith('PassKeeper')).isVisible()`);
        check('launching PassKeeper again brings the window back', shown === true);

        // ---------- the sign-in throttle: five wrong passwords, and the wait survives a reload
        for (let i = 0; i < 5; i++) await signInWith('wrong-password-' + i);
        check('after five wrong passwords PassKeeper makes you wait', /wait|try again/i.test(await text('#authMsg')) || (await app.eval(`api.status().then((s) => s.wait && s.wait.allowed === false)`)), await text('#authMsg'));
        await app.reload();
        check('...and the wait survives a reload (it is not just on screen)', (await app.eval(`api.status().then((s) => s.wait && s.wait.allowed === false)`)) === true);
        check('no unexpected errors were logged to the console', app.errors.filter((e) => !/401|403|Failed to load resource/.test(e)).length === 0, app.errors);
    } catch (e) {
        check('the run completed', false, String(e && e.message || e));
    } finally {
        app.stop();
        // the second launch (if it started) is a separate process on the same throwaway folder: stop only that
        try { require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${path.basename(tmp)}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`], { stdio: 'ignore' }); } catch (e) { /* none */ }
        await sleep(1500);
        try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* in use: the OS clears the temp folder */ }
    }
    finish();
})();
