"use strict";
// Renders docs/social-preview.png (1280x640): the image GitHub shows when the repository is shared.
//   npm run social-preview
// It lays the picture out as a page inside the real app (so it uses the bundled Geist fonts) and screenshots it.
const fs = require('fs');
const path = require('path');
const { launch, sleep, ROOT } = require('./e2e/lib');

const OUT = path.join(ROOT, 'docs', 'social-preview.png');
const shot = fs.readFileSync(path.join(ROOT, 'docs', 'screenshots', '02-vault.png')).toString('base64');

const LOGO = '<svg viewBox="0 0 512 512" width="88" height="88"><polygon points="56,0 456,0 512,56 512,456 456,512 56,512 0,456 0,56" fill="#2447ff"/><polygon points="256,64 408,116 408,268 256,448" fill="#cfdcff"/><polygon points="256,64 104,116 104,268 256,448" fill="#fff"/><polygon points="256,184 304,232 256,280 208,232" fill="#2447ff"/><polygon points="236,270 276,270 288,350 224,350" fill="#2447ff"/></svg>';

const html = `
<div style="position:fixed;inset:0;overflow:hidden;font-family:Geist,sans-serif;color:#fff;
    background:radial-gradient(900px 560px at 0 0,rgba(36,71,255,.42),transparent 62%),
               linear-gradient(rgba(255,255,255,.045) 1px,transparent 1px) 0 0/48px 48px,
               linear-gradient(90deg,rgba(255,255,255,.045) 1px,transparent 1px) 0 0/48px 48px,#0a0f1e">
  <div style="position:absolute;left:72px;top:72px">${LOGO}</div>
  <div style="position:absolute;left:72px;top:190px;width:520px">
    <div style="font-size:76px;font-weight:600;letter-spacing:-.035em;line-height:1">PassKeeper</div>
    <div style="margin-top:20px;font-size:27px;line-height:1.35;color:#aab5d0">A local-first, encrypted password manager for Windows.</div>
    <div style="margin-top:34px;display:flex;flex-wrap:wrap;gap:10px;font:500 14px 'Geist Mono',monospace;letter-spacing:.06em;text-transform:uppercase">
      <span style="padding:8px 12px;border:1px solid rgba(255,255,255,.22);color:#dfe6ff">AES-256-GCM</span>
      <span style="padding:8px 12px;border:1px solid rgba(255,255,255,.22);color:#dfe6ff">2-step codes</span>
      <span style="padding:8px 12px;border:1px solid rgba(255,255,255,.22);color:#dfe6ff">Auto-type</span>
      <span style="padding:8px 12px;border:1px solid rgba(255,255,255,.22);color:#dfe6ff">No server</span>
    </div>
  </div>
  <div style="position:absolute;left:72px;bottom:44px;font:500 17px 'Geist Mono',monospace;color:#6f7ca3;letter-spacing:.04em">github.com/Louis121710/PassKeeper</div>
  <img alt="" src="data:image/png;base64,${shot}" style="position:absolute;left:660px;top:78px;width:800px;border:1px solid rgba(255,255,255,.25);box-shadow:0 30px 80px rgba(0,0,0,.6)">
</div>`;

(async () => {
    const app = await launch({ width: 1280, height: 640 });
    try {
        await app.eval(`(() => { document.getElementById('lock').hidden = true; document.getElementById('app').hidden = true; const w = document.createElement('div'); w.id = 'social'; w.style.cssText = 'position:fixed;inset:0;z-index:9999'; w.innerHTML = ${JSON.stringify(html)}; document.body.appendChild(w); return 1; })()`);
        await sleep(1200);   // let the image and fonts settle
        await app.screenshot(OUT);
        console.log('saved', path.relative(ROOT, OUT));
    } finally {
        app.stop();
    }
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
