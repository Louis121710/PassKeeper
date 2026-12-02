// The lock screen: sign-in, the first-run wizard, the recovery key, restore, and locking / unlocking.
import { api, $, S, hooks, sleep, icon, hue, initial, showMsg, toast, plural, esc } from './core.js';
import { dialog, confirmBox, closeAllModals } from './ui.js';
import { setShownKey } from './recovery.js';

/* ---------- identity circle and keypad ---------- */
export function setDoorAvatar(name) {
    const av = $('doorAv');
    if (name) av.textContent = initial(name); else av.innerHTML = icon('lock');
    av.style.setProperty('--h', name ? hue(name) : 220);
}

export function bad() {
    const c = $('lockCard');
    c.classList.add('shake');
    setTimeout(() => c.classList.remove('shake'), 450);
}

export function buildKeypad() {
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'];
    $('keypad').innerHTML = keys.map((k) => k === '' ? '<span></span>'
        : k === 'back' ? `<button data-act="pin-key" data-key="back" aria-label="Delete">${icon('backspace')}</button>`
        : `<button data-act="pin-key" data-key="${k}">${k}</button>`).join('');
}

/* ---------- panels ---------- */
const PANELS = { create: 'panelCreate', pin: 'panelPin', pass: 'panelPass', recover: 'panelRecover', missing: 'panelMissing' };

export function showPanel(name) {
    for (const [key, id] of Object.entries(PANELS)) $(id).hidden = key !== name;
    showMsg('');
    const st = S.status || {};
    if (name === 'pin') {
        S.pinBuf = '';
        S.pinLen = st.pinLength || 4;
        $('pinTitle').textContent = `Welcome back, ${st.profileName}`;
        $('pinDots').innerHTML = '<i></i>'.repeat(S.pinLen);
    } else if (name === 'pass') {
        $('passTitle').textContent = `Welcome back, ${st.profileName}`;
        $('usePinLink').hidden = !st.pinEnabled;
        if (S.demo || st.demo) $('lpPass').value = (S.demo || st.demo).password;   // the demo password is not a secret: fill it in
        setTimeout(() => $('lpPass').focus(), 50);
    } else if (name === 'recover') {
        setTimeout(() => $('rKey').focus(), 50);
    } else if (name === 'create') {
        wizGo(1);
    }
}

export function route() {
    const st = S.status;
    const demo = S.demo || st.demo;
    $('demoBanner').hidden = !demo;
    $('demoStrip').hidden = !demo;
    $('importSample').hidden = !demo;
    $('demoBtn').hidden = !!demo;
    document.querySelectorAll('[data-act="open-demo"]').forEach((b) => { b.hidden = !!demo; });
    if (demo) document.title = 'PassKeeper (demo)';
    if (demo) $('demoBanner').innerHTML = `<b>Demo mode</b> with invented accounts. Sign in with the password <code>${esc(demo.password)}</code>.`;
    if (st.locationMissing) {
        $('missingText').textContent = `PassKeeper expected your vault at ${st.vaultPath}, but there is nothing there. The folder may be on a drive that is not connected, or the file was moved.`;
        setDoorAvatar('');
        return showPanel('missing');
    }
    if (!st.exists) { setDoorAvatar(''); return showPanel('create'); }
    setDoorAvatar(st.profileName);
    showPanel(st.pinEnabled ? 'pin' : 'pass');
    // opened with the demo code: sign in by itself, so the demo just appears
    if (demo && demo.auto && !S.demoAutoDone) { S.demoAutoDone = true; setTimeout(submitPassword, 500); }
    $('forgotLink').hidden = false;
    if (st.wait && !st.wait.allowed) startWait(st.wait.retryInSeconds);
}

export async function refreshStatus() {
    const st = await api.status();
    if (st.ok) S.status = st;
    return st;
}

/* ---------- "too many wrong passwords" countdown ---------- */
export function startWait(seconds) {
    clearInterval(S.waitTimer);
    const until = Date.now() + seconds * 1000;
    const tick = () => {
        const left = Math.ceil((until - Date.now()) / 1000);
        const done = left <= 0;
        $('signInBtn').disabled = !done;
        $('lpPass').disabled = !done;
        if (done) {
            clearInterval(S.waitTimer);
            S.waitTimer = null;
            showMsg('You can try again now.', 'info');
            $('lpPass').focus();
        } else {
            const label = left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : `${left} second${left === 1 ? '' : 's'}`;
            showMsg(`Too many wrong passwords. Try again in ${label}.`);
        }
    };
    tick();
    S.waitTimer = setInterval(tick, 500);
}

/* ---------- create-profile wizard (name, password, PIN, recovery key) ---------- */
export function wizGo(n) {
    S.wizard = n;
    [1, 2, 3, 4].forEach((i) => { $('wz' + i).hidden = i !== n; });
    document.querySelectorAll('#wzDots i').forEach((d, i) => d.classList.toggle('on', i < n));
    // restore / use-a-file / demo only make sense before a profile exists, not in the middle of creating one
    document.querySelectorAll('#panelCreate > .link').forEach((l) => { l.hidden = n !== 1; });
    showMsg('');
    setTimeout(() => { const f = $(['', 'cpName', 'cpPass', 'cpPin'][n]); if (f) f.focus(); }, 50);
}

export function wizNext() {
    if (S.wizard === 1) {
        const name = $('cpName').value.trim();
        if (!name) return showMsg('Give your profile a name.');
        setDoorAvatar(name);
        wizGo(2);
    } else if (S.wizard === 2) {
        const p1 = $('cpPass').value;
        if (p1.length < 10) return showMsg('Use at least 10 characters.');
        if (p1 !== $('cpPass2').value) return showMsg('The two passwords do not match.');
        wizGo(3);
    }
}

export async function finishCreate(withPin) {
    const name = $('cpName').value.trim();
    const password = $('cpPass').value;
    const pin = withPin ? $('cpPin').value.trim() : '';
    if (withPin) {
        if (!/^\d{4,8}$/.test(pin)) return showMsg('A PIN must be 4 to 8 digits.');
        if (!S.status.pinSupported) return showMsg('PIN unlock needs your computer’s secure keychain, which is not available here. You can skip it.');
    }
    S.busy = true;
    showMsg('Building your vault…', 'info');
    const res = await api.createProfile({ name, password, pin: pin || undefined });
    if (!res.ok) { S.busy = false; return showMsg(res.error || 'Could not create your profile.'); }
    const rk = await api.createRecoveryKey();
    S.busy = false;
    ['cpPass', 'cpPass2', 'cpPin'].forEach((id) => { $(id).value = ''; });
    if (!rk.ok) return enter(); // should not happen; the key can be made later in Settings
    S.wizKey = rk.key;
    setShownKey(rk.key);
    $('wzKey').textContent = rk.key;
    $('wzSaved').checked = false;
    $('wzDone').disabled = true;
    wizGo(4);
    showMsg('');
}

/* ---------- PIN and password sign-in ---------- */
export function pinPress(k) {
    if (S.busy) return;
    if (k === 'back') S.pinBuf = S.pinBuf.slice(0, -1);
    else if (/^\d$/.test(k) && S.pinBuf.length < S.pinLen) S.pinBuf += k;
    document.querySelectorAll('#pinDots i').forEach((d, i) => d.classList.toggle('on', i < S.pinBuf.length));
    if (S.pinBuf.length === S.pinLen) submitPin();
}

async function submitPin() {
    S.busy = true;
    const res = await api.unlockPin(S.pinBuf);
    S.busy = false;
    if (res.ok) return enter();

    S.pinBuf = '';
    if (res.showcase) { document.querySelectorAll('#pinDots i').forEach((d) => d.classList.remove('on')); return showMsg('Opening the demo…', 'info'); }
    document.querySelectorAll('#pinDots i').forEach((d) => d.classList.remove('on'));
    bad();
    if (res.locked || res.unavailable) {
        S.status.pinEnabled = false;
        showPanel('pass');
        showMsg(res.locked ? 'Too many wrong PINs. PIN unlock is switched off. Sign in with your password.' : 'PIN unlock is not available right now. Sign in with your password.');
    } else if (res.error) {
        showMsg(res.error);
    } else {
        showMsg(`Wrong PIN. ${plural(res.remaining, 'attempt')} left.`);
    }
}

export async function submitPassword() {
    if (S.busy) return;
    const pw = $('lpPass').value;
    if (!pw) return showMsg('Enter your account password.');
    S.busy = true;
    showMsg('Unlocking…', 'info');
    const res = await api.unlockPassword(pw);
    S.busy = false;
    if (res.ok) { $('lpPass').value = ''; return enter(); }
    if (res.showcase) { $('lpPass').value = ''; return showMsg('Opening the demo…', 'info'); }
    bad();
    if (res.tooMany) return startWait(res.retryInSeconds);
    $('lpPass').select();
    if (res.retryInSeconds) startWait(res.retryInSeconds);
    else showMsg(res.error || 'That password is not correct.');
}

/* ---------- forgot the password ---------- */
export async function forgot() {
    if (S.status && S.status.recoveryEnabled) return showPanel('recover');
    const r = await dialog({
        title: 'No recovery key was set up',
        html: 'Without a recovery key a forgotten password can’t be reset, because your vault is encrypted with it.<br><br>If you have a <b>backup</b> from a time you remember the password for, you can restore it.',
        confirmLabel: 'Restore a backup…', cancelLabel: 'Close'
    });
    if (r.ok) await restoreFromLock();
}

export async function submitRecover() {
    const key = $('rKey').value.trim();
    const p1 = $('rPass').value;
    if (!key) return showMsg('Enter your recovery key.');
    if (p1.length < 10) return showMsg('Use at least 10 characters for the new password.');
    if (p1 !== $('rPass2').value) return showMsg('The two passwords do not match.');
    S.busy = true;
    showMsg('Checking your recovery key…', 'info');
    const res = await api.recoverVault({ key, newPassword: p1 });
    S.busy = false;
    if (!res.ok) { bad(); return showMsg(res.error); }
    ['rKey', 'rPass', 'rPass2'].forEach((id) => { $(id).value = ''; });
    await enter();
    toast('Welcome back. Your new password is set.');
}

/* ---------- restore / other vault location (from the lock screen) ---------- */
export async function restoreFromLock() {
    const ok = await confirmBox({
        title: 'Restore from a backup?',
        message: 'You will pick a PassKeeper backup file (.enc). It replaces the vault on this computer. If there is a vault here now, it is kept next to it as vault.enc.before-restore.\n\nYou will sign in with the password the backup had.',
        confirmLabel: 'Choose a backup…'
    });
    if (!ok) return;
    const r = await api.restoreBackup();
    if (!r.ok) return showMsg(r.error || 'Could not restore that file.');
    if (r.cancelled) return;
    await refreshStatus();
    route();
    showMsg(`Restored the vault for “${r.profileName}”. Sign in with the password it had.`, 'info');
}

export async function useVaultFileFromLock() {
    const r = await api.useVaultFile();
    if (!r.ok) return showMsg(r.error || 'That is not a PassKeeper vault.');
    if (r.cancelled) return;
    await refreshStatus();
    route();
    showMsg(`Using the vault for “${r.profileName}”. Sign in to open it.`, 'info');
}

export async function useDefaultFromLock() {
    const ok = await confirmBox({ title: 'Use the normal location?', message: 'PassKeeper will look for (or create) a vault in its normal folder instead. Nothing is deleted from the old location.', confirmLabel: 'Use normal location' });
    if (!ok) return;
    const r = await api.useDefaultVault();
    if (!r.ok) return showMsg(r.error);
    await refreshStatus();
    route();
}

/* ---------- entering and leaving the vault ---------- */
export async function enter() {
    const d = await api.getData();
    if (!d.ok) return showMsg(d.error || 'Could not open the vault.');
    S.profile = d.profile;
    S.creds = d.credentials;
    S.trash = d.trash || [];
    S.settings = d.settings;
    S.autotype = d.autotype;
    S.recoveryEnabled = !!d.recoveryEnabled;
    S.demo = d.demo || null;
    S.secNotice = d.securityNotice || null;
    const resume = S.resume; // where you were when it locked, if anywhere
    S.resume = null;
    S.audit = null; S.auditAt = null; S.auditFailed = 0; S.hFilter = 'all'; S.revealed.clear();
    S.filter = 'all'; S.tag = ''; S.query = ''; $('search').value = '';
    await refreshStatus();
    if (!S.appInfo) { const info = await api.appInfo(); if (info.ok) S.appInfo = info; }
    const accounts = await api.totpList();
    if (accounts.ok) S.auth.accounts = accounts.accounts;

    $('lock').classList.add('leaving');
    await sleep(250);
    $('lock').hidden = true;
    $('lock').classList.remove('leaving');
    $('app').hidden = false;
    if (resume && S.settings.resumeAfterLock !== false) hooks.applyResume(resume);
    else { hooks.go('vault'); document.querySelector('main').scrollTop = 0; }
    armIdle();
}

// What you were doing when the vault locked: the page, filters, search, scroll position, and any item or password change you had
// open, unsaved typing included. Kept in memory only (never written to disk) and used once, right after you unlock.
export function captureResume() {
    if (S.settings.resumeAfterLock === false || $('app').hidden) return null;
    return {
        view: S.view, filter: S.filter, tag: S.tag, query: S.query, hFilter: S.hFilter, authTab: S.authTab, mvFilter: S.mvFilter,
        scroll: document.querySelector('main').scrollTop,
        audit: S.audit ? { results: S.audit, at: S.auditAt, failed: S.auditFailed, count: S.creds.length } : null,
        drawer: hooks.captureDrawer(), change: hooks.captureChange()
    };
}

let idleTimer;
let lastArm = 0;

export async function goLock(message, forget) {
    clearTimeout(idleTimer);
    if (!$('app').hidden) S.resume = forget ? null : captureResume(); // (already locked: keep what was captured the first time)
    try { await api.lock(); } catch (e) { console.error(e); }
    S.creds = []; S.trash = []; S.audit = null; S.auditFailed = 0; S.auditAt = null; S.revealed.clear();
    closeAllModals();
    hooks.clearScreen();
    $('app').hidden = true;
    $('lock').hidden = false;
    $('lpPass').value = '';
    await refreshStatus();
    route();
    if (message) showMsg(message, 'info');
}

export function armIdle() {
    lastArm = Date.now();
    clearTimeout(idleTimer);
    const m = S.settings.autoLockMinutes;
    if (!m || $('app').hidden) return;
    idleTimer = setTimeout(() => goLock('Locked after inactivity.'), m * 60000);
}
export const sinceArm = () => Date.now() - lastArm;
