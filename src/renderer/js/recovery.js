// The recovery key: showing it, and getting it onto paper or into a file. It is never stored in readable form by PassKeeper.
import { api, $, S, esc, toast, dateLabel } from './core.js';
import { openModal, closeModal, withPassword } from './ui.js';

let shownKey = '';

async function copyKey() {
    const r = await api.copy(shownKey, true);
    toast(r.ok ? 'Recovery key copied. Paste it somewhere safe.' : r.error, r.ok ? r.seconds : 0);
}

// A clean page: big key, plain instructions. The rest of the app is hidden while printing (see style.css).
function printKey() {
    $('printSheet').innerHTML = `<h1>PassKeeper recovery key</h1>
        <p>Profile: <b>${esc(S.profile.name || (S.status && S.status.profileName) || '')}</b> &nbsp;&middot;&nbsp; Created: ${esc(dateLabel(new Date().toISOString()))}</p>
        <div class="print-key">${esc(shownKey)}</div>
        <ol>
            <li>Keep this page somewhere safe and private, away from the computer (a drawer, a safe).</li>
            <li>If you forget your PassKeeper password, choose <b>Forgot your password?</b> on the sign-in screen and type this key.</li>
            <li>Anyone with this key and access to your vault file can open your vault. Do not photograph it or store it in an email.</li>
            <li>Creating a new recovery key in Settings makes this one stop working.</li>
        </ol>`;
    window.print();
}

async function saveKey() {
    const text = `PassKeeper recovery key\r\nProfile: ${S.profile.name || ''}\r\n\r\n${shownKey}\r\n\r\nIf you forget your password, choose "Forgot your password?" on the sign-in screen and type this key.\r\nKeep this file somewhere safe. Anyone with it and your vault file can open your vault.\r\n`;
    const r = await api.saveText({ name: 'passkeeper-recovery-key.txt', text });
    if (!r.ok) return toast(r.error || 'Could not save the file.');
    if (!r.cancelled) toast('Saved. Keep that file somewhere safe, not on this computer’s desktop.');
}

export const keyActions = {
    'key-copy': copyKey,
    'key-print': printKey,
    'key-save': saveKey
};

// Which key the buttons act on: the wizard's, or the one from Settings
export function setShownKey(key) { shownKey = key; }

/* ---------- from Settings: make (or replace) the recovery key ---------- */
export async function makeRecovery() {
    const replacing = S.recoveryEnabled;
    const out = await withPassword({
        title: replacing ? 'Replace your recovery key?' : 'Create a recovery key',
        message: replacing ? 'Your old recovery key will stop working. Enter your account password to continue.' : 'Enter your account password to create a recovery key.',
        confirmLabel: 'Create key', always: true,
        run: (pw) => api.createRecoveryKey(pw)
    });
    if (!out) return;
    S.recoveryEnabled = true;
    shownKey = out.key;
    $('setKey').textContent = out.key;
    $('setSaved').checked = false;
    $('setKeyDone').disabled = true;
    openModal('keyDlg', { focus: 'setSaved' });
}

export function closeKeyDlg() {
    shownKey = '';
    $('setKey').textContent = '';
    closeModal('keyDlg');
    toast('Recovery key saved.');
}
