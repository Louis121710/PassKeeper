// PassKeeper interface: starts everything and connects the pieces (the shell, the click and keyboard actions).
import { api, $, S, G, hooks, plural, initial, hue, toast, showMsg, meter, runToastAction, closeToast, reportError, fillIcons, saveSetting, setTheme, applyTheme, getTheme } from './core.js';
import { dialogOpen, submitDialog, finishDialog, escapeTop, trapTab, modalOpen, openModal, closeModal } from './ui.js';
import * as lock from './lock.js';
import * as vault from './vault.js';
import * as auth from './auth.js';
import * as health from './health.js';
import * as settings from './settings.js';
import * as recovery from './recovery.js';

/* =====================================================================
   THE SHELL: pages, header, remembering where you were
   ===================================================================== */
const VIEWS = ['vault', 'auth', 'health', 'gen', 'settings'];

function renderHeader() {
    const n = S.creds.length;
    const na = S.auth.accounts.length;
    $('pageTitle').textContent = { vault: 'Vault', auth: 'Authenticator', health: 'Vault health', gen: 'Password generator', settings: 'Settings' }[S.view];
    $('pageSub').textContent = {
        vault: S.filter === 'trash' ? `${plural(S.trash.length, 'deleted item')}` : plural(n, 'item'),
        auth: na ? `${plural(na, 'account')} · 2-step codes` : 'Your 2-step codes',
        health: 'Weak, reused, old and breached passwords',
        gen: 'Create strong, random passwords',
        settings: 'Appearance, security and your data'
    }[S.view];
    $('sideName').textContent = S.profile.name;
    $('sideAv').textContent = initial(S.profile.name);
    $('sideAv').style.setProperty('--h', hue(S.profile.name));
}

export function go(view) {
    S.view = view;
    S.revealed.clear(); // passwords shown on the health page hide again when you leave it
    VIEWS.forEach((v) => { $('view-' + v).hidden = v !== view; });
    document.querySelectorAll('#nav [data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    $('searchWrap').hidden = view !== 'vault';
    $('actVault').hidden = view === 'auth';
    $('actAuth').hidden = view !== 'auth';
    if (view === 'auth') { auth.loadAuth().catch(reportError); auth.startAuthTicker(); } else auth.stopAuthTicker();
    renderHeader();
    if (view === 'vault') vault.renderVault();
    if (view === 'health') health.renderHealth();
    if (view === 'settings') settings.renderSettings();
    if (view === 'gen' && !G.value) health.genNew();
}

function render() {
    renderHeader();
    vault.renderVault();
    if (S.view === 'health') health.renderHealth();
    if (S.view === 'settings') settings.renderSettings();
}

function applyResume(r) {
    S.filter = r.filter; S.tag = r.tag || ''; S.query = r.query; S.hFilter = r.hFilter; S.authTab = r.authTab; S.mvFilter = r.mvFilter;
    $('search').value = r.query;
    if (r.audit && r.audit.count === S.creds.length) { S.audit = r.audit.results; S.auditAt = r.audit.at; S.auditFailed = r.audit.failed; }
    go(r.view);
    vault.restoreDrawer(r.drawer);
    if (r.change && S.creds[r.change.i]) vault.startChange(r.change.i, r.change.pw).catch(reportError);
    requestAnimationFrame(() => { document.querySelector('main').scrollTop = r.scroll; });
}

// Nothing readable stays on screen while the vault is locked
function clearScreen() {
    auth.stopAuthTicker();
    S.auth.accounts = []; S.auth.codes = {};
    vault.closeDrawer();
    vault.closeChange();
    for (const id of ['grid', 'authGrid', 'authMove', 'hList', 'hTiles', 'logList', 'backupList', 'onboard', 'stats', 'chips', 'tagChips', 'palList']) $(id).innerHTML = '';
    $('secNotice').hidden = true;
}

Object.assign(hooks, {
    go, render, renderHeader, setRing: health.setRing, applyResume, clearScreen,
    captureDrawer: vault.captureDrawer, captureChange: vault.captureChange,
    loadAuth: auth.loadAuth, renderThemeSeg: settings.renderThemeSeg
});

/* =====================================================================
   ACTIONS: every button with a data-act="..." ends up here
   ===================================================================== */
const int = (el) => parseInt(el.dataset.i, 10);

const actions = {
    // --- lock screen ---
    'wiz-next': lock.wizNext,
    'wiz-back': () => lock.wizGo(Math.max(1, S.wizard - 1)),
    'wiz-skip': () => lock.finishCreate(false),
    'wiz-finish': () => lock.finishCreate(true),
    'wiz-done': () => lock.enter(),
    'pin-key': (el) => lock.pinPress(el.dataset.key),
    'use-pass': () => lock.showPanel('pass'),
    'use-pin': () => lock.showPanel('pin'),
    'sign-in': lock.submitPassword,
    forgot: lock.forgot,
    'recover-back': () => lock.showPanel('pass'),
    'recover-go': lock.submitRecover,
    'lock-restore': lock.restoreFromLock,
    'lock-use-file': lock.useVaultFileFromLock,
    'lock-default': lock.useDefaultFromLock,
    ...recovery.keyActions,
    'make-recovery': recovery.makeRecovery,
    'key-done': recovery.closeKeyDlg,

    // --- shell ---
    nav: (el) => go(el.dataset.view),
    'nav-auth': () => go('auth'),
    lock: () => lock.goLock(),
    help: () => { try { localStorage.setItem('pk-help-seen', '1'); } catch (e) { /* ignore */ } openModal('helpDlg', { onClose: () => closeModal('helpDlg') }); if (S.view === 'vault') vault.renderVault(); },
    'close-help': () => closeModal('helpDlg'),
    palette: vault.openPalette,
    'close-palette': vault.closePalette,
    'pal-pick': (el) => vault.palettePick(int(el)),
    'toast-close': closeToast,
    'toast-action': runToastAction,
    'dlg-ok': submitDialog,
    'dlg-cancel': () => finishDialog(false),
    'open-url': (el) => api.openExternal(el.dataset.url),

    // --- vault ---
    new: () => vault.openDrawer(-1),
    open: (el) => vault.openDrawer(int(el)),
    filter: (el) => { S.filter = el.dataset.f; if (S.filter === 'trash') S.tag = ''; vault.renderVault(); renderHeader(); },
    tag: (el) => { S.tag = S.tag === el.dataset.t ? '' : el.dataset.t; vault.renderVault(); },
    'copy-user': (el) => vault.copyCred(int(el), 'username'),
    'copy-pass': (el) => vault.copyCred(int(el), 'password'),
    'copy-field': (el) => vault.copyText(S.creds[int(el)] && S.creds[int(el)][el.dataset.f], true, 'Copied'),
    fav: (el) => vault.toggleFav(int(el)),
    login: (el) => vault.signIn(int(el)),
    'trash-restore': (el) => vault.restoreTrash(parseInt(el.dataset.n, 10)),
    'trash-delete': (el) => vault.deleteForever(parseInt(el.dataset.n, 10)),
    'trash-empty': vault.emptyTrash,
    'dismiss-notice': () => { S.secNotice = null; vault.renderVault(); },
    'dismiss-onboard': async () => { if (await saveSetting({ onboardingDone: true })) vault.renderVault(); },

    // --- the item drawer ---
    'close-drawer': () => vault.closeDrawer(),
    'save-item': vault.saveItem,
    'delete-item': () => vault.trashItem(S.editing),
    'd-fav': () => { S.editFav = !S.editFav; vault.renderDrawerStar(); },
    'd-type': (el) => vault.switchDrawerType(el.dataset.v),
    'toggle-pass': () => { const f = $('dPass'); if (f.type === 'password') vault.scramble(f); else f.type = 'password'; },
    'gen-drawer': async () => {
        const r = await api.generate({ length: 20 });
        if (!r.ok) return toast(r.error);
        $('dPass').value = r.password;
        vault.scramble($('dPass'));
        vault.updateDrawerLive();
    },
    'copy-d-pass': () => vault.copyText($('dPass').value, true),
    'copy-d-user': () => vault.copyText($('dUser').value, false, 'Username'),
    'copy-card-num': () => vault.copyText($('dCardNum').value.replace(/\s+/g, ''), true, 'Card number'),
    'copy-card-cvv': () => vault.copyText($('dCardCvv').value, true, 'Security code'),
    'toggle-card': () => { S.cardShown = !S.cardShown; vault.updateCredit(); },
    'open-site': vault.openSite,
    'login-site': vault.openSite,
    'd-totp-copy': vault.copyDrawerCode,
    'hist-show': (el) => {
        const n = parseInt(el.dataset.n, 10);
        if (S.histShown.has(n)) S.histShown.delete(n); else S.histShown.add(n);
        vault.renderHistory(S.creds[S.editing]);
    },
    'hist-copy': (el) => vault.copyText(((S.creds[S.editing] || {}).history || [])[parseInt(el.dataset.n, 10)]?.password, true),

    // --- import and the guided password change ---
    import: vault.openImport,
    'close-import': vault.closeImport,
    'import-file': vault.importFile,
    'import-sample': vault.importSample,
    'import-spass': vault.importSpass,
    'change-flow': (el) => vault.startChange(int(el)),
    'close-change': vault.closeChange,
    'cg-open': () => vault.signIn(vault.CG.i),
    'cg-eye': () => { vault.CG.shown = !vault.CG.shown; vault.renderChange(); },
    'cg-new': vault.newChangePassword,
    'cg-copy': () => vault.copyText(vault.CG.pw, true),
    'cg-save': vault.saveChange,

    // --- authenticator ---
    'auth-tab': (el) => { S.authTab = el.dataset.v; auth.renderAuthTab(); },
    'mv-filter': (el) => { S.mvFilter = el.dataset.f; auth.renderMove(); },
    'mv-open': (el) => auth.openSecurityPage(int(el)),
    'mv-done': (el) => auth.setTwofa(int(el), 'moved'),
    'mv-none': (el) => auth.setTwofa(int(el), 'none'),
    'mv-undo': (el) => auth.setTwofa(int(el), ''),
    'auth-open-add': auth.openAuthDlg,
    'close-auth': auth.closeAuthDlg,
    'auth-add': auth.addAuth,
    'auth-scan-screen': () => auth.scanQr('screen'),
    'auth-scan-file': () => auth.scanQr('file'),
    'auth-copy': (el) => auth.copyAuthCode(el.dataset.id),
    'auth-edit': (el) => auth.openAuthEdit(el.dataset.id),
    'close-auth-edit': auth.closeAuthEdit,
    'auth-save': auth.saveAuthEdit,
    'auth-delete': auth.deleteAuth,
    'auth-showkey': auth.showAuthKey,

    // --- health and generator ---
    'run-audit': () => health.runAudit(render),
    'h-filter': (el) => { S.hFilter = S.hFilter === el.dataset.f ? 'all' : el.dataset.f; health.renderHealth(); },
    'h-reveal': (el) => {
        const i = int(el);
        if (S.revealed.has(i)) S.revealed.delete(i); else S.revealed.add(i);
        health.renderHealth();
    },
    'gen-new': health.genNew,
    'gen-copy': () => vault.copyText(G.value, true),
    'gen-use': () => { const v = G.value; vault.openDrawer(-1); $('dPass').value = v; vault.updateDrawerLive(); },
    'gen-toggle': (el) => {
        const k = el.dataset.k;
        const on = ['lower', 'upper', 'digits', 'symbols'].filter((x) => G[x]);
        if (G[k] && on.length === 1) return; // keep at least one kind selected
        G[k] = !G[k];
        health.renderToggles();
        health.genNew();
    },

    // --- settings ---
    'set-theme': (el) => setTheme(el.dataset.v),
    'set-open': (el) => settings.setOpen(el.dataset.v),
    'toggle-bool': settings.toggleBool,
    'toggle-reauth': settings.toggleReauth,
    'save-name': settings.saveName,
    'save-pin': settings.savePin,
    'remove-pin': settings.removePin,
    'change-pass': settings.changePass,
    'export-csv': settings.exportCsv,
    'backup-now': settings.backupNow,
    'backup-vault': settings.backupVault,
    'choose-backup-dir': settings.chooseBackupDir,
    'reveal-backups': () => api.revealBackups(),
    'restore-open': settings.openRestore,
    'restore-this': (el) => settings.restoreBackup(el.dataset.path),
    'restore-file': () => settings.restoreBackup(undefined),
    'close-restore': settings.closeRestore,
    'show-vault': () => api.revealVault(),
    'move-vault': settings.moveVault,
    'use-vault-file': settings.useVaultFile,
    'use-default-vault': settings.useDefaultVault,
    'erase-vault': settings.eraseVault,
    'check-updates': settings.checkUpdates,
    'open-demo': async () => { const r = await api.openDemo(); toast(r.ok === false ? r.error : 'Opening the demo in a new window. It uses invented accounts.'); },
    'open-repo': settings.openRepo
};

document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.act];
    if (fn) Promise.resolve(fn(el, e)).catch(reportError);
});

// Checkboxes that unlock a button (the recovery key screens)
document.addEventListener('change', (e) => {
    if (e.target.id === 'wzSaved') $('wzDone').disabled = !e.target.checked;
    if (e.target.id === 'setSaved') $('setKeyDone').disabled = !e.target.checked;
});

/* =====================================================================
   KEYBOARD
   ===================================================================== */
const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '');

document.addEventListener('keydown', (e) => {
    if (!$('lock').hidden) {
        if (dialogOpen()) { // a dialog on the lock screen (for example "restore a backup")
            if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') { e.preventDefault(); submitDialog(); }
            else if (e.key === 'Escape') escapeTop();
            else trapTab(e);
            return;
        }
        if (!$('panelPin').hidden && !typing(e)) {
            if (/^\d$/.test(e.key)) lock.pinPress(e.key);
            else if (e.key === 'Backspace') lock.pinPress('back');
        }
        if (e.key === 'Enter') {
            const id = e.target && e.target.id;
            if (id === 'cpName' || id === 'cpPass' || id === 'cpPass2') lock.wizNext();
            else if (id === 'cpPin') lock.finishCreate(true).catch(reportError);
            else if (id === 'lpPass') lock.submitPassword().catch(reportError);
            else if (id === 'rKey' || id === 'rPass' || id === 'rPass2') lock.submitRecover().catch(reportError);
        }
        return;
    }

    // dialogs first
    if (dialogOpen() && e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') { e.preventDefault(); submitDialog(); return; }
    if (modalOpen()) {
        if (e.key === 'Escape') { e.preventDefault(); escapeTop(); }
        else if (e.key === 'Enter' && e.target.id === 'spassPw') vault.importSpass().catch(reportError);
        else if (e.key === 'Enter' && e.target.id === 'aSecret') auth.addAuth().catch(reportError);
        else trapTab(e);
        return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { // Quick launch from anywhere
        e.preventDefault();
        if ($('palette').hidden) vault.openPalette(); else vault.closePalette();
        return;
    }
    if (!$('palette').hidden) { // keyboard control while Quick launch is open
        const P = vault.palette;
        if (e.key === 'Escape') vault.closePalette();
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            P.sel = (P.sel + (e.key === 'ArrowDown' ? 1 : -1) + P.rows.length) % Math.max(1, P.rows.length);
            vault.renderPalette();
        } else if (e.key === 'Enter' && P.rows[P.sel]) { e.preventDefault(); vault.palettePick(P.rows[P.sel].i); }
        return;
    }
    if (e.key === 'Escape') vault.closeDrawer();
    else if (e.key === '/' && !typing(e)) { e.preventDefault(); go('vault'); $('search').focus(); }
    else if (e.key === '?' && !typing(e)) { e.preventDefault(); actions.help(); }
    else if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('item') && !e.target.classList.contains('trash-row')) vault.openDrawer(parseInt(e.target.dataset.i, 10));
});

// Using the app counts as activity: it restarts the auto-lock timer
['pointerdown', 'keydown', 'pointermove'].forEach((ev) =>
    document.addEventListener(ev, () => { if (!$('app').hidden && lock.sinceArm() > 1000) lock.armIdle(); }, { passive: true }));

window.addEventListener('error', (e) => reportError(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => reportError(e.reason));

/* =====================================================================
   FIELD LISTENERS AND START
   ===================================================================== */
async function init() {
    if (!api) throw new Error('The secure bridge (preload) did not load. Please report this on the project page.');
    api.onLocked(() => { if (!$('app').hidden) lock.goLock('Locked because your computer locked.'); });
    api.onNotice((message) => { if ($('app').hidden) showMsg(message, 'info'); else toast(message); }); // e.g. "unlock first" after pressing the auto-type shortcut
    api.onActivity(() => { if (!$('app').hidden) lock.armIdle(); });                       // auto-type counts as using PassKeeper
    const st = await api.status();
    if (!st.ok) { lock.showPanel('pass'); return showMsg(st.error || 'Could not read your vault file.'); }
    S.status = st;
    lock.route();
}

applyTheme(getTheme());
fillIcons();
lock.buildKeypad();
health.renderToggles();

$('search').addEventListener('input', () => { S.query = $('search').value; vault.renderGrid(); });
$('palInput').addEventListener('input', () => { vault.palette.sel = 0; vault.renderPalette(); });
$('palList').addEventListener('pointermove', (e) => { // hovering with the mouse moves the highlight too
    const row = e.target.closest('.pal-item');
    const P = vault.palette;
    if (row && Number(row.dataset.n) !== P.sel) { P.sel = Number(row.dataset.n); $('palList').querySelectorAll('.pal-item').forEach((b, n) => b.classList.toggle('sel', n === P.sel)); }
});
$('sAtKey').addEventListener('change', async () => {
    if (await saveSetting({ autotypeKey: $('sAtKey').value })) {
        settings.renderSettings();
        const st = S.autotype || {};
        toast(st.error ? st.error : st.key !== st.wanted ? `${st.wanted} is taken, so PassKeeper uses ${st.key}` : `Shortcut is now ${st.key}`);
    }
});
$('sClip').addEventListener('change', () => saveSetting({ clipboardClearSeconds: parseInt($('sClip').value, 10) }, 'Clipboard setting saved'));
$('cpPass').addEventListener('input', () => meter('cpMeterBar', 'cpMeterLabel', $('cpPass').value));
$('dPass').addEventListener('input', vault.updateDrawerLive);
['dCardNum', 'dCardExp', 'dCardHolder'].forEach((id) => $(id).addEventListener('input', vault.updateCredit));
$('gLen').addEventListener('input', () => { G.length = parseInt($('gLen').value, 10); $('gLenVal').textContent = G.length; health.genNew(); });
$('sLock').addEventListener('change', async () => {
    const minutes = parseInt($('sLock').value, 10);
    if (await saveSetting({ autoLockMinutes: minutes }, 'Auto-lock updated')) lock.armIdle();
});

window.__pkBooted = true; // lets the main process confirm this script started
init().catch(reportError);
