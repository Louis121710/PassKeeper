// The Authenticator tab: 2-step codes, adding accounts (QR, picture, setup key), and the "Move my accounts" checklist.
// The app computes the codes. This page only receives the code showing right now, never the secret key.
import { api, $, S, hooks, esc, icon, avatar, toast } from './core.js';
import { confirmBox, openModal, closeModal, withPassword } from './ui.js';
import { loginUrlFor, displayName, hostOf, typeOf, securityUrlFor, matchesAccount } from './sites.js';
import { persistQuiet, copyText, signIn } from './vault.js';

const RING = 94.25; // circumference of the countdown ring

const formatCode = (code) => { const half = Math.ceil(code.length / 2); return code.slice(0, half) + ' ' + code.slice(half); };

export async function refreshCodes() {
    if (!S.auth.accounts.length) { S.auth.codes = {}; return; }
    const r = await api.totpCodes();
    if (r.ok) S.auth.codes = r.codes;
}

export async function loadAuth() {
    const r = await api.totpList();
    if (r.ok) S.auth.accounts = r.accounts;
    await refreshCodes();
    renderAuth();
    renderMove();
    renderAuthTab();
    hooks.renderHeader();
}

/* ---------- the code cards ---------- */
function authCardHtml(a) {
    const c = S.auth.codes[a.id];
    const name = a.issuer || a.account || 'Account';
    return `<article class="acard" data-id="${esc(a.id)}">
        <div class="acard-top">${avatar(name)}
            <div class="grow"><h3>${esc(name)}</h3><p>${esc(a.issuer ? a.account : '')}</p></div>
            <button class="icon" data-act="auth-edit" data-id="${esc(a.id)}" title="Edit or remove" aria-label="Edit or remove ${esc(name)}">${icon('gear')}</button></div>
        <button class="code" data-act="auth-copy" data-id="${esc(a.id)}" title="Click to copy this code" aria-label="Copy code for ${esc(name)}">${c ? formatCode(c.code) : '••• •••'}</button>
        <div class="acard-foot">
            <svg class="ring" viewBox="0 0 36 36" aria-hidden="true"><circle class="rt" cx="18" cy="18" r="15"/><circle class="rv" cx="18" cy="18" r="15"/></svg>
            <span class="left"></span><span class="hint grow">Click the code to copy it</span>
        </div></article>`;
}

export function renderAuth() {
    const list = S.auth.accounts;
    $('authGrid').innerHTML = list.length ? list.map(authCardHtml).join('')
        : `<div class="empty panel" style="grid-column:1/-1"><div class="empty-ic">${icon('clock')}</div><h3>Keep all your 2-step codes in one place</h3>
            <p>Add the accounts you use with an authenticator app. PassKeeper shows the changing 6-digit codes here, encrypted in your vault.</p>
            <div class="empty-actions"><button class="primary" data-act="auth-open-add">${icon('plus')}Add your first account</button></div></div>`;
    tickAuth();
}

// Runs a few times a second while the tab is open: moves the countdown rings and asks for new codes when they expire
export function tickAuth() {
    if (S.view !== 'auth' || $('app').hidden) return stopAuthTicker();
    const now = Date.now();
    let expired = false;
    for (const a of S.auth.accounts) {
        const c = S.auth.codes[a.id];
        const card = c && document.querySelector(`.acard[data-id="${CSS.escape(a.id)}"]`);
        if (!card) continue;
        if (now >= c.validUntil) expired = true;
        const left = Math.max(0, (c.validUntil - now) / 1000);
        card.querySelector('.rv').style.strokeDashoffset = String(RING * (1 - left / c.period));
        card.querySelector('.left').textContent = Math.ceil(left) + 's';
        card.classList.toggle('low', left <= 5);
    }
    if (expired && !S.auth.fetching) {
        S.auth.fetching = true;
        refreshCodes().then(() => {
            if (S.view !== 'auth') return;
            document.querySelectorAll('.acard').forEach((card) => {
                const c = S.auth.codes[card.dataset.id];
                if (c) card.querySelector('.code').textContent = formatCode(c.code);
            });
        }).catch(console.error).finally(() => { S.auth.fetching = false; });
    }
}
export function startAuthTicker() { stopAuthTicker(); S.auth.timer = setInterval(tickAuth, 250); }
export function stopAuthTicker() { clearInterval(S.auth.timer); S.auth.timer = null; }

export const copyAuthCode = (id) => { const c = S.auth.codes[id]; return c ? copyText(c.code, true, 'Code') : null; };

/* ---------- add an account ---------- */
export function openAuthDlg() { openModal('authDlg', { onClose: closeAuthDlg, focus: 'aIssuer' }); }
export function closeAuthDlg() {
    ['aIssuer', 'aAccount', 'aSecret'].forEach((id) => { $(id).value = ''; });
    closeModal('authDlg');
}

async function afterAdded(r) {
    closeAuthDlg();
    await loadAuth();
    toast(r.added ? `Added ${r.names.join(', ')}` + (r.skipped ? ` (${r.skipped} already there)` : '') : 'That account was already added.');
}

export async function addAuth() {
    const secret = $('aSecret').value.trim();
    const issuer = $('aIssuer').value.trim(), account = $('aAccount').value.trim();
    if (!secret) return toast('Enter the setup key.');
    if (!/^otpauth/i.test(secret) && !issuer && !account) return toast('Give the account a name, such as Microsoft.');
    const r = await api.totpAdd({ issuer, account, secret });
    if (!r.ok) return toast(r.error);
    await afterAdded(r);
}

export async function scanQr(source) {
    const btn = $('scanScreenBtn');
    btn.disabled = true;
    try {
        if (source === 'screen') toast('Looking for a QR code on your screen…');
        const r = await api.totpScan(source);
        if (!r.ok) return toast(r.error || 'Could not scan.');
        if (r.cancelled) return;
        await afterAdded(r);
    } finally {
        btn.disabled = false;
    }
}

/* ---------- edit, show the setup key, remove ---------- */
export function openAuthEdit(id) {
    const a = S.auth.accounts.find((x) => x.id === id);
    if (!a) return;
    S.auth.editing = id;
    $('eIssuer').value = a.issuer;
    $('eAccount').value = a.account;
    $('eKey').hidden = true;
    $('eKey').textContent = '';
    openModal('authEdit', { onClose: closeAuthEdit, focus: 'eIssuer' });
}
export function closeAuthEdit() {
    $('eKey').textContent = '';
    S.auth.editing = '';
    closeModal('authEdit');
}

export async function saveAuthEdit() {
    const r = await api.totpUpdate({ id: S.auth.editing, issuer: $('eIssuer').value, account: $('eAccount').value });
    if (!r.ok) return toast(r.error);
    closeAuthEdit();
    await loadAuth();
    toast('Saved');
}

export async function showAuthKey() {
    const id = S.auth.editing;
    const out = await withPassword({
        title: 'Show the setup key', message: 'The setup key lets anyone make the same codes. Enter your account password to see it.',
        confirmLabel: 'Show key', run: (pw) => api.totpSecret({ id, password: pw })
    });
    if (!out) return;
    $('eKey').textContent = out.secret;
    $('eKey').hidden = false;
}

export async function deleteAuth() {
    const a = S.auth.accounts.find((x) => x.id === S.auth.editing);
    if (!a) return;
    const ok = await confirmBox({
        title: `Remove ${a.issuer || a.account || 'this account'}?`,
        message: 'Only do this if you can still sign in to that website another way (a backup code, or another device).\n\nOnce removed, these codes cannot be recovered from PassKeeper.',
        confirmLabel: 'Remove', danger: true
    });
    if (!ok) return;
    const r = await api.totpRemove(a.id);
    if (!r.ok) return toast(r.error);
    closeAuthEdit();
    await loadAuth();
    toast('Removed');
}

/* ---------- "Move my accounts": a checklist for re-adding your 2-step codes here, site by site ---------- */
// 'moved' (you ticked it), 'auto' (codes found in PassKeeper), 'none' (this site has no 2-step), or 'todo'
function twofaStatus(c) {
    if (c.twofa === 'none') return 'none';
    if (c.twofa === 'moved') return 'moved';
    return matchesAccount(c, S.auth.accounts) ? 'auto' : 'todo';
}

const logins = () => S.creds.map((c, i) => ({ c, i })).filter(({ c }) => typeOf(c) === 'login');

export function renderAuthTab() {
    const todo = logins().filter(({ c }) => twofaStatus(c) === 'todo').length;
    document.querySelectorAll('#authTabs [data-v]').forEach((b) => {
        b.classList.toggle('on', b.dataset.v === S.authTab);
        if (b.dataset.v === 'codes') b.textContent = `My codes${S.auth.accounts.length ? ' (' + S.auth.accounts.length + ')' : ''}`;
        else b.textContent = todo ? `Move my accounts (${todo} to do)` : 'Move my accounts';
    });
    $('authCodes').hidden = S.authTab !== 'codes';
    $('authMove').hidden = S.authTab !== 'move';
    $('actAuth').hidden = S.view !== 'auth';
}

function moveRowHtml({ c, i, st }) {
    const name = displayName(c);
    const lu = loginUrlFor(c);
    const sec = securityUrlFor(c);
    const badge = st === 'todo' ? '' : st === 'none' ? '<span class="b">Not using 2-step</span>'
        : `<span class="b ok">${st === 'auto' ? 'Codes are in PassKeeper' : 'Moved'}</span>`;
    const actions = st === 'todo'
        ? (lu ? `<button class="primary sm" data-act="mv-open" data-i="${i}" title="Open ${esc(hostOf(sec || lu))} and copy your password">Open security page${icon('external')}</button>` : '')
          + `<button class="ghost sm" data-act="mv-done" data-i="${i}">Mark as moved</button><button class="linkbtn" data-act="mv-none" data-i="${i}">No 2-step</button>`
        : st === 'auto' ? '' : `<button class="linkbtn" data-act="mv-undo" data-i="${i}">Undo</button>`;
    const note = st === 'todo' && lu && !sec ? '<small class="mv-note">Opens the login page. Then look in the site’s settings for “two-step” or “authenticator app”.</small>' : '';
    return `<article class="mv-row"><div class="mv-main">${avatar(name)}<div class="grow"><h4>${esc(name)}</h4><p>${esc(hostOf(lu) || 'No website saved')}</p>${note}</div></div>
        <div class="mv-actions">${badge}${actions}</div></article>`;
}

export function renderMove() {
    const rows = logins().map(({ c, i }) => ({ c, i, st: twofaStatus(c) }));
    const n = { todo: 0, moved: 0, none: 0 };
    rows.forEach((r) => { n[r.st === 'auto' ? 'moved' : r.st]++; });
    const relevant = n.todo + n.moved;
    const pct = relevant ? Math.round(100 * n.moved / relevant) : 0;
    const f = S.mvFilter;
    const shown = rows.filter((r) => (f === 'todo' ? r.st === 'todo' : f === 'moved' ? (r.st === 'moved' || r.st === 'auto') : r.st === 'none'))
        .sort((x, y) => (y.c.favorite ? 1 : 0) - (x.c.favorite ? 1 : 0) || displayName(x.c).localeCompare(displayName(y.c)));
    const empty = !rows.length ? ['Nothing to move yet', 'Add your accounts to the Vault first, and they will show up here as a checklist.']
        : f === 'todo' ? ['All done', 'Every account is either moved or marked as not using 2-step.']
        : f === 'moved' ? ['Nothing moved yet', 'Accounts you move will be listed here.'] : ['Nothing here', 'Accounts you mark as not using 2-step will be listed here.'];

    $('authMove').innerHTML = `
        <div class="panel mv-intro">
            <h2>Move your accounts from Microsoft Authenticator</h2>
            <p class="sub">Microsoft&rsquo;s app can&rsquo;t export your codes, so each account is set up again, from this computer. Your phone is only needed to read a code when a site asks you to sign in.</p>
            <ol class="mv-steps">
                <li><span class="step-n">1</span><div><b>Open its security page</b><p>We copy your password. Paste it to sign in.</p></div></li>
                <li><span class="step-n">2</span><div><b>Choose &ldquo;authenticator app&rdquo;</b><p>On Microsoft sites pick &ldquo;a different authenticator app&rdquo;. A QR code appears.</p></div></li>
                <li><span class="step-n">3</span><div><b>Scan it here</b><p>Press the button below, then type the 6-digit code to confirm.</p></div></li>
            </ol>
            <div class="mv-progress"><div class="mv-bar" aria-hidden="true"><b style="width:${pct}%"></b></div><span>${n.moved} of ${relevant} moved</span></div>
            <div class="mv-cta"><button class="primary" data-act="auth-open-add">${icon('search')}Scan a QR code now</button>
                <span class="hint">Keep the Microsoft app on your phone until everything works. While a QR code is showing you can scan it with your phone too, so both show the same codes.</span></div>
        </div>
        <div class="chips mv-filters">${[['todo', 'To do', n.todo], ['moved', 'Moved', n.moved], ['none', 'Not using 2-step', n.none]]
            .map(([k, l, c]) => `<button class="chip ${f === k ? 'on' : ''}" data-act="mv-filter" data-f="${k}">${l}<small>${c}</small></button>`).join('')}</div>
        <div class="mv-list">${shown.length ? shown.map(moveRowHtml).join('')
            : `<div class="panel empty"><div class="empty-ic">${icon('check')}</div><h3>${empty[0]}</h3><p>${empty[1]}</p></div>`}</div>`;
}

export async function setTwofa(i, value) {
    const c = S.creds[i];
    if (!c) return;
    const before = c.twofa;
    if (value) c.twofa = value; else delete c.twofa;
    if (!(await persistQuiet())) { if (before) c.twofa = before; else delete c.twofa; return; }
    renderMove();
    renderAuthTab();
}

// Open the site's two-step settings in the browser, with the password copied to sign in
export function openSecurityPage(i) {
    const c = S.creds[i];
    return signIn(i, c && (securityUrlFor(c) || loginUrlFor(c)));
}
