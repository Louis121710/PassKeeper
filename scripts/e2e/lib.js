"use strict";
// Tiny end-to-end harness: starts the real app in demo mode (a throwaway profile full of invented accounts) and drives
// its window over the Chrome DevTools Protocol. No test framework and no extra dependencies (Node 22 has WebSocket).
const { spawn, execFileSync } = require('child_process');
const http = require('http');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const getJson = (url) => new Promise((resolve, reject) => {
    http.get(url, (res) => { let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on('error', reject);
});

function connect(wsUrl) {
    return new Promise((resolve) => {
        const ws = new WebSocket(wsUrl);
        let id = 0;
        const pending = new Map();
        const listeners = [];
        ws.onmessage = (m) => {
            const d = JSON.parse(m.data);
            if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method) listeners.forEach((fn) => fn(d));
        };
        ws.onopen = () => {
            const call = (method, params = {}, timeout = 20000) => new Promise((res, rej) => {
                const i = ++id;
                const timer = setTimeout(() => { pending.delete(i); rej(new Error(`CDP ${method} timed out`)); }, timeout);
                pending.set(i, (d) => { clearTimeout(timer); d.error ? rej(new Error(d.error.message)) : res(d.result); });
                ws.send(JSON.stringify({ id: i, method, params }));
            });
            resolve({
                call,
                on: (fn) => listeners.push(fn),
                eval: async (expression) => {
                    const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
                    if (r.exceptionDetails) throw new Error('page error: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
                    return r.result.value;
                },
                close: () => { try { ws.close(); } catch (e) { /* already closed */ } }
            });
        };
    });
}

let nextPort = 9500 + Math.floor(Math.random() * 300);

// Starts the app (demo mode unless asked otherwise). Returns helpers for the page, plus stop().
// inspect: also open the Node inspector, so a test can reach the main process (stub native dialogs, check the tray). Source builds only:
// packaged builds switch the inspector off on purpose.
async function launch({ args = ['--demo'], width = 1280, height = 800, inspect = false } = {}) {
    const port = nextPort++;
    const inspectPort = inspect ? nextPort++ : 0;
    if (inspect) args = [...args, `--inspect=${inspectPort}`];
    // PK_EXE=dist/win-unpacked/PassKeeper.exe runs the same checks against a packaged build
    const exe = process.env.PK_EXE ? path.resolve(ROOT, process.env.PK_EXE) : null;
    const proc = exe
        ? spawn(exe, [...args, `--remote-debugging-port=${port}`], { cwd: ROOT, stdio: 'ignore' })
        : spawn(require(path.join(ROOT, 'node_modules', 'electron')), ['.', ...args, `--remote-debugging-port=${port}`], { cwd: ROOT, stdio: 'ignore' });
    let target = null;
    for (let i = 0; i < 60 && !target; i++) {
        await sleep(500);
        try { target = (await getJson(`http://127.0.0.1:${port}/json`)).find((t) => t.type === 'page' && t.url.endsWith('index.html')); } catch (e) { /* not up yet */ }
    }
    if (!target) { proc.kill(); throw new Error('The app did not start'); }
    const page = await connect(target.webSocketDebuggerUrl);
    const errors = [];
    await page.call('Runtime.enable');
    page.on((d) => {
        if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception ? d.params.exceptionDetails.exception.description : d.params.exceptionDetails.text);
        if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value || a.description).join(' '));
    });
    // a fixed viewport makes screenshots and layout checks repeatable
    await page.call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await sleep(800);
    let main = null;
    if (inspect) {
        for (let i = 0; i < 30 && !main; i++) {
            try { main = await connect((await getJson(`http://127.0.0.1:${inspectPort}/json`))[0].webSocketDebuggerUrl); } catch (e) { await sleep(300); }
        }
        if (!main) throw new Error('Could not reach the main process inspector');
    }
    const userDataArg = args.find((a) => a.startsWith('--user-data-dir='));
    const app = {
        port, page, errors, sleep, proc,
        userData: userDataArg ? userDataArg.slice('--user-data-dir='.length) : null,
        // run code in the main process (needs inspect: true)
        mainEval: (code) => main.eval(`(async () => { const electron = process.mainModule.require('electron'); return (${code}); })()`),
        // native file dialogs cannot be clicked by a script, so replace them: the next Open / Save dialog answers with these paths
        stubDialogs: ({ open = null, save = null } = {}) => app.mainEval(`(() => { const { dialog } = electron; dialog.showOpenDialog = async () => ({ canceled: ${JSON.stringify(!open)}, filePaths: ${JSON.stringify(open ? [open] : [])} }); dialog.showSaveDialog = async () => ({ canceled: ${JSON.stringify(!save)}, filePath: ${JSON.stringify(save)} }); return 1; })()`),
        reload: async () => { await page.call('Page.reload'); await sleep(2500); },
        eval: (code) => page.eval(code),
        click: async (selector) => {
            const r = await page.eval(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return false; e.click(); return true; })()`);
            if (!r) throw new Error('No element: ' + selector);
        },
        setValue: (id, value) => page.eval(`(() => { const e = document.getElementById(${JSON.stringify(id)}); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`),
        visible: (selector) => page.eval(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); return !!e && !e.hidden && getComputedStyle(e).display !== 'none'; })()`),
        text: (selector) => page.eval(`(document.querySelector(${JSON.stringify(selector)}) || {}).innerText || ''`),
        key: (key, modifiers = 0) => page.call('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, modifiers }).then(() => page.call('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, modifiers })),
        screenshot: async (file) => { const r = await page.call('Page.captureScreenshot', { format: 'png' }); require('fs').writeFileSync(file, Buffer.from(r.data, 'base64')); },
        // the demo password is pre-filled on the lock screen
        signIn: async () => { await app.click('#signInBtn'); await sleep(2500); },
        stop: () => { page.close(); if (main) main.close(); try { execFileSync('taskkill', ['/F', '/T', '/PID', String(proc.pid)], { stdio: 'ignore' }); } catch (e) { /* already gone */ } }
    };
    return app;
}

// Collects PASS / FAIL lines and sets the exit code
function reporter() {
    const results = [];
    return {
        check(name, ok, detail) {
            results.push(!!ok);
            console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  ' + JSON.stringify(detail)}`);
        },
        finish() {
            const failed = results.filter((r) => !r).length;
            console.log(`\n${results.length - failed} passed, ${failed} failed`);
            process.exit(failed ? 1 : 0);
        }
    };
}

module.exports = { launch, sleep, connect, reporter, ROOT };
