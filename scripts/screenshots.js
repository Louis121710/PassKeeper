"use strict";
// Regenerates the README screenshots from the demo vault (invented data only).
//   npm run screenshots
const fs = require('fs');
const path = require('path');
const { launch, sleep, ROOT } = require('./e2e/lib');

const OUT = path.join(ROOT, 'docs', 'screenshots');

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const app = await launch();
    const shot = async (name) => { await sleep(700); await app.screenshot(path.join(OUT, name + '.png')); console.log('saved', name); };
    const view = async (v) => { await app.click(`[data-view="${v}"]`); await sleep(400); };
    try {
        await shot('01-lock');
        await app.signIn();
        await app.eval(`(() => { const b = document.querySelector('#onboard [data-act="dismiss-onboard"]'); if (b) b.click(); return 1; })()`);
        await shot('02-vault');
        await app.click('#grid .item');
        await shot('03-item');
        await app.key('Escape');
        await view('auth');
        await shot('04-authenticator');
        await view('health');
        await app.click('#auditBtn');
        await sleep(9000);   // the breach check talks to Have I Been Pwned
        await shot('05-health');
        await view('gen');
        await shot('06-generator');
        await view('settings');
        await shot('07-settings');
        // dark theme and quick launch
        await view('vault');
        await app.eval(`document.documentElement.setAttribute('data-theme', 'dark')`);
        await shot('08-dark');
        await app.key('k', 2);   // Ctrl+K
        await sleep(300);
        await shot('09-quick-launch');
    } finally {
        app.stop();
    }
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
