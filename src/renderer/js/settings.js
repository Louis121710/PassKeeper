// The Settings page: appearance, security, backups, vault location, security activity, and About.
import { api, $, S, hooks, esc, toast, plural, timeLabel, getTheme, saveSetting } from './core.js';
import { confirmBox, openModal, closeModal, withPassword } from './ui.js';
import { goLock, refreshStatus } from './lock.js';

const SWITCHES = [ // [element, setting, default]
    ['swIcons', 'siteIcons', false], ['swCopy', 'copyOnOpen', true], ['swAt', 'autotype', true], ['swAtAsk', 'autotypeAsk', true],
    ['swAtEnter', 'autotypeEnter', false], ['swReauth', 'requireReauth', true], ['swBlock', 'blockScreenshots', false], ['swMin', 'lockOnMinimize', false],
    ['swResume', 'resumeAfterLock', true], ['swTray', 'closeToTray', true], ['swStartup', 'openAtLogin', false], ['swAutoBackup', 'autoBackup', true]
];

const sizeLabel = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const usesWindow = () => S.settings.openIn === 'window';

export function renderSettings() {
    const st = S.status || {};
    $('sName').value = S.profile.name;
    $('sLock').value = String(S.settings.autoLockMinutes);
    $('pinState').textContent = !st.pinSupported ? 'PIN unlock needs your computer’s secure keychain, which is not available here.'
        : st.pinEnabled ? `PIN unlock is on (${st.pinLength} digits). Five wrong tries switch it off.`
        : 'PIN unlock is off. Set a PIN to unlock with a keypad instead of typing your password.';
    $('savePinBtn').textContent = st.pinEnabled ? 'Change PIN' : 'Set PIN';
    $('removePinBtn').hidden = !st.pinEnabled;
    $('recState').textContent = S.recoveryEnabled
        ? 'A recovery key is set. It is the only way back in if you forget your password. Making a new one replaces the old one.'
        : 'No recovery key yet. Without one, a forgotten password means the vault can never be opened again. Create one now.';
    $('recBtn').lastChild.textContent = S.recoveryEnabled ? 'Replace recovery key' : 'Create recovery key';
    $('sClip').value = String(S.settings.clipboardClearSeconds ?? 30);
    for (const [id, key, def] of SWITCHES) $(id).setAttribute('aria-checked', String(S.settings[key] === undefined ? def : !!S.settings[key]));
    $('sAtKey').value = S.settings.autotypeKey || 'Ctrl+Shift+Space';
    $('copyRow').hidden = usesWindow(); // only relevant when sites open in your browser
    const packaged = !!(S.appInfo && S.appInfo.packaged);
    $('swStartup').disabled = !packaged;
    $('startupNote').textContent = packaged ? 'Starts quietly in the tray, locked.' : 'Available in the installed app. You are running from source.';
    renderAutotypeStatus();
    renderThemeSeg();
    renderOpenSeg();
    renderAbout();
    loadBackups();
    loadVaultInfo();
    loadLog();
}

export function renderAutotypeStatus() {
    const st = S.autotype || {};
    const el = $('atStatus');
    el.className = st.error && S.settings.autotype !== false ? 'bad-text' : '';
    el.textContent = S.settings.autotype === false ? 'Off.'
        : st.error ? st.error
        : st.registered && st.key !== st.wanted ? `On. ${st.wanted} is used by another program, so PassKeeper uses ${st.key}. Press ${st.key} in any window.`
        : st.registered ? `On. Press ${st.key} in any window.` : 'Starting…';
    const keys = (st.key || 'Ctrl+Shift+Space').split('+').map((k) => `<kbd>${esc(k)}</kbd>`).join(' ');
    $('atKeyHelp').innerHTML = keys;
}

export function renderOpenSeg() {
    document.querySelectorAll('#openSeg [data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === (usesWindow() ? 'window' : 'browser')));
}

export function renderThemeSeg() {
    const cur = getTheme();
    document.querySelectorAll('#themeSeg [data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === cur));
}

/* ---------- switches and selects ---------- */
export async function toggleBool(el) {
    const key = el.dataset.k;
    const def = el.dataset.default === 'true';
    const cur = S.settings[key] === undefined ? def : !!S.settings[key];
    if (await saveSetting({ [key]: !cur })) renderSettings();
    if (key === 'siteIcons') hooks.render();
}

export async function toggleReauth() {
    const turningOff = S.settings.requireReauth !== false;
    if (!turningOff) { if (await saveSetting({ requireReauth: true }, 'Sensitive actions will ask for your password again')) renderSettings(); return; }
    const out = await withPassword({
        title: 'Switch off the password check?', message: 'Exporting passwords and showing 2-step keys will no longer ask for your password. Enter your account password to switch this off.',
        confirmLabel: 'Switch off', always: true, run: async (pw) => { const r = await api.saveSettings({ requireReauth: false }, pw); return r; }
    });
    if (out) { S.settings.requireReauth = false; renderSettings(); toast('Password check switched off'); }
}

export async function setOpen(v) {
    if (await saveSetting({ openIn: v }, v === 'window' ? 'Sites will open in a PassKeeper window' : 'Sites will open in your browser')) renderSettings();
}

/* ---------- account ---------- */
export async function saveName() {
    const r = await api.renameProfile($('sName').value);
    if (!r.ok) return toast(r.error);
    S.profile.name = $('sName').value.trim();
    await refreshStatus();
    hooks.renderHeader();
    toast('Name saved');
}

export async function savePin() {
    const pin = $('sPin').value.trim();
    if (!/^\d{4,8}$/.test(pin)) return toast('A PIN must be 4 to 8 digits.');
    const r = await api.setPin(pin);
    if (!r.ok) return toast(r.error);
    $('sPin').value = '';
    await refreshStatus();
    renderSettings();
    toast('PIN saved');
}

export async function removePin() {
    const r = await api.removePin();
    if (!r.ok) return toast(r.error);
    await refreshStatus();
    renderSettings();
    toast('PIN removed');
}

export async function changePass() {
    const oldPassword = $('sOld').value, newPassword = $('sNew').value;
    if (newPassword.length < 10) return toast('Use at least 10 characters.');
    if (newPassword !== $('sNew2').value) return toast('The new passwords do not match.');
    const r = await api.changePassword({ oldPassword, newPassword });
    if (!r.ok) return toast(r.error);
    ['sOld', 'sNew', 'sNew2'].forEach((id) => { $(id).value = ''; });
    toast('Password changed');
    loadLog();
}

/* ---------- export, erase ---------- */
export async function exportCsv() {
    const warning = 'This saves ALL your logins to a file in plain, readable text, with no protection. Only do this to move them to another password manager, and delete the file straight afterwards.';
    let out;
    if (S.settings.requireReauth !== false) {
        out = await withPassword({ title: 'Export your passwords', message: warning + '\n\nEnter your account password to continue.', confirmLabel: 'Export…', run: (pw) => api.exportCsv(pw) });
    } else {
        if (!(await confirmBox({ title: 'Export your passwords?', message: warning, confirmLabel: 'Export…' }))) return;
        out = await api.exportCsv();
        if (!out.ok) return toast(out.error || 'Export failed.');
    }
    if (out && !out.cancelled) { toast(`Exported ${plural(out.count, 'login')}. Delete the file when you are done.`); loadLog(); }
}

export async function eraseVault() {
    const pw = $('sErase').value;
    if (!pw) return toast('Type your account password to confirm.');
    const ok = await confirmBox({
        title: 'Erase this vault?', message: 'Every saved item and your profile will be permanently deleted from this computer. This cannot be undone.',
        confirmLabel: 'Erase everything', danger: true
    });
    if (!ok) return;
    const r = await api.eraseVault(pw);
    if (!r.ok) return toast(r.error || 'Could not erase the vault.');
    $('sErase').value = '';
    await goLock('Your vault was erased. You can create a new profile.', true);
}

/* ---------- backups and restore ---------- */
async function loadBackups() {
    const r = await api.listBackups();
    if (!r.ok) return;
    $('backupDir').textContent = r.dir;
    $('backupList').innerHTML = r.backups.length
        ? r.backups.slice(0, 5).map((b) => `<div class="backup-row"><span>${esc(timeLabel(new Date(b.time).toISOString()))}</span><span class="hint">${sizeLabel(b.size)}</span><button class="ghost sm" data-act="restore-this" data-path="${esc(b.path)}">Restore</button></div>`).join('')
        : '<p class="hint">No automatic backups yet. One is made each day while PassKeeper is unlocked.</p>';
}

export async function backupNow() {
    const r = await api.backupNow();
    if (!r.ok) return toast(r.error);
    toast('Backup made');
    loadBackups();
    loadLog();
}

export async function backupVault() {
    const r = await api.backupVault();
    if (!r.ok) return toast(r.error || 'Backup failed.');
    if (!r.cancelled) { toast('Copy saved. It is still encrypted with your account password.'); loadLog(); }
}

export async function chooseBackupDir() {
    const r = await api.chooseBackupDir();
    if (!r.ok) return toast(r.error);
    if (!r.cancelled) { toast('Backups will go to that folder'); loadBackups(); }
}

export async function openRestore() {
    const r = await api.listBackups();
    $('restoreList').innerHTML = r.ok && r.backups.length
        ? r.backups.map((b) => `<div class="backup-row"><span>${esc(timeLabel(new Date(b.time).toISOString()))}</span><span class="hint">${sizeLabel(b.size)}</span><button class="ghost sm" data-act="restore-this" data-path="${esc(b.path)}">Restore</button></div>`).join('')
        : '<p class="hint">There are no automatic backups yet. Use “Choose another file” to pick a backup you saved.</p>';
    openModal('restoreDlg', { onClose: closeRestore });
}
export function closeRestore() { closeModal('restoreDlg'); }

// path: a backup from the list, or nothing to pick a file
export async function restoreBackup(path) {
    const ok = await confirmBox({
        title: 'Restore this backup?',
        message: 'Your current vault is replaced with the backup. It is kept next to it as vault.enc.before-restore, just in case.\n\nPassKeeper will lock, and you will sign in with the password the backup had.',
        confirmLabel: 'Restore', danger: true
    });
    if (!ok) return;
    const r = await api.restoreBackup(path);
    if (!r.ok) return toast(r.error || 'Could not restore that backup.');
    if (r.cancelled) return;
    closeRestore();
    await goLock(`Restored the backup for “${r.profileName}”. Sign in with the password it had.`, true);
}

/* ---------- where the vault lives ---------- */
async function loadVaultInfo() {
    const r = await api.vaultInfo();
    if (!r.ok) return;
    $('vaultPath').textContent = r.path;
    $('defaultVaultBtn').hidden = !r.custom;
}

export async function moveVault() {
    const out = await withPassword({
        title: 'Move your vault', message: 'You will choose a folder next. A backup is made first. PassKeeper locks afterwards and keeps using the vault in its new place.',
        confirmLabel: 'Choose folder…', always: true, run: (pw) => api.moveVault(pw)
    });
    if (!out || out.cancelled) return;
    await goLock('Your vault was moved. Sign in to continue.', true);
}

export async function useVaultFile() {
    const ok = await confirmBox({
        title: 'Use a different vault?', message: 'PassKeeper will lock and use the vault file you choose instead. Your current vault file is not changed or deleted.',
        confirmLabel: 'Choose a vault…'
    });
    if (!ok) return;
    const r = await api.useVaultFile();
    if (!r.ok) return toast(r.error);
    if (r.cancelled) return;
    await goLock(`Now using the vault for “${r.profileName}”. Sign in to open it.`, true);
}

export async function useDefaultVault() {
    const ok = await confirmBox({ title: 'Go back to the normal location?', message: 'PassKeeper copies your vault back to its normal folder (if there is not one there already), locks, and uses it from there. The copy in your other folder is left in place.', confirmLabel: 'Go back' });
    if (!ok) return;
    const r = await api.useDefaultVault();
    if (!r.ok) return toast(r.error);
    await goLock('Back to the normal location. Sign in to continue.', true);
}

/* ---------- security activity ---------- */
const LOG_LABELS = {
    unlock: 'Signed in', 'failed-attempts': 'Wrong password attempts', 'profile-created': 'Profile created', 'password-changed': 'Password changed',
    'password-reset': 'Password reset', 'recovery-key-created': 'Recovery key created', 'pin-set': 'PIN set', 'pin-removed': 'PIN removed',
    export: 'Exported passwords', backup: 'Backup', import: 'Imported passwords', 'vault-moved': 'Vault moved', 'auto-type': 'Auto-type used',
    'breach-check': 'Breach check run', '2step-added': '2-step account added', '2step-removed': '2-step account removed', '2step-key-shown': '2-step setup key shown', setting: 'Setting changed'
};

export async function loadLog() {
    const r = await api.securityLog();
    if (!r.ok) return;
    $('logList').innerHTML = r.log.length
        ? r.log.slice(0, 40).map((e) => `<div class="log-row"><span class="log-time">${esc(timeLabel(e.t))}</span><b>${esc(LOG_LABELS[e.e] || e.e)}</b><span class="hint">${esc(e.d)}</span></div>`).join('')
        : '<p class="hint">Nothing recorded yet.</p>';
}

/* ---------- about and updates ---------- */
export function renderAbout() {
    const i = S.appInfo;
    $('aboutInfo').innerHTML = i ? `<div class="about-grid"><span>Version</span><b>${esc(i.version)}${i.packaged ? '' : ' (from source)'}</b>
        <span>Electron</span><b>${esc(i.electron)}</b><span>Chromium</span><b>${esc(i.chrome)}</b><span>Node.js</span><b>${esc(i.node)}</b>
        <span>System</span><b>${esc(i.platform)}</b><span>License</span><b>${esc(i.license || '–')}</b></div>
        <p class="hint">Your passwords are encrypted on this computer with AES-256-GCM. PassKeeper has no account, no server and no tracking.</p>` : '';
}

export async function checkUpdates() {
    $('updateMsg').textContent = 'Checking…';
    const r = await api.checkUpdates();
    if (!r.ok) { $('updateMsg').textContent = 'Could not check: ' + r.error; return; }
    if (r.unknown) $('updateMsg').textContent = 'Update checks are not set up for this copy of PassKeeper.';
    else if (r.noReleases) $('updateMsg').textContent = `You have version ${r.current}. No releases have been published yet.`;
    else if (r.upToDate) $('updateMsg').textContent = `You are up to date (version ${r.current}).`;
    else $('updateMsg').innerHTML = `Version ${esc(r.latest)} is available (you have ${esc(r.current)}). <button class="linkbtn" data-act="open-url" data-url="${esc(r.url)}">Open the download page</button>`;
}

export async function openRepo() {
    const raw = (S.appInfo && S.appInfo.repo) || '';
    const m = /github\.com[/:]([^/]+)\/([^/.]+)/i.exec(raw);
    if (!m) return toast('No project page is set for this copy of PassKeeper.');
    await api.openExternal(`https://github.com/${m[1]}/${m[2]}`);
}
