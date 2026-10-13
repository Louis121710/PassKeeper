// Modals and dialogs: focus handling, the stack of open modals, and the in-app replacement for confirm / alert / prompt.
import { $, esc, S } from './core.js';

/* ---------- modal stack ---------- */
const stack = []; // open modals, topmost last: { el, onClose, opener }

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([hidden]):not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function openModal(id, { onClose, focus } = {}) {
    const el = $(id);
    if (!el.hidden) return;
    stack.push({ el, onClose: onClose || null, opener: document.activeElement });
    el.hidden = false;
    setTimeout(() => { // move the keyboard focus into the dialog
        const target = focus ? $(focus) : el.querySelector('input:not([hidden]):not([type=checkbox]), textarea, select');
        const first = target || el.querySelector('.modal-box button.primary, .modal-box button');
        if (first) first.focus();
    }, 30);
}

export function closeModal(id) {
    const el = $(id);
    el.hidden = true;
    const i = stack.findIndex((m) => m.el === el);
    if (i >= 0) {
        const [m] = stack.splice(i, 1);
        if (m.opener && document.contains(m.opener) && typeof m.opener.focus === 'function') { try { m.opener.focus(); } catch (e) { /* ignore */ } }
    }
}

export const modalOpen = () => stack.length > 0;

// Esc: close the topmost modal. Returns true if there was one.
export function escapeTop() {
    const m = stack[stack.length - 1];
    if (!m) return false;
    if (m.onClose) m.onClose(); else closeModal(m.el.id);
    return true;
}

// Keeps Tab inside the topmost modal
export function trapTab(e) {
    const m = stack[stack.length - 1];
    if (!m || e.key !== 'Tab') return;
    const box = m.el.querySelector('.modal-box') || m.el;
    const items = [...box.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || !box.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !box.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
}

export function closeAllModals() {
    stack.length = 0;
    document.querySelectorAll('.modal').forEach((m) => { m.hidden = true; });
    $('palette').hidden = true;
    finishDialog(false);
}

/* ---------- the generic dialog ---------- */
let resolveDlg = null;
let dlgOpts = null;

// opts: { title, message | html, confirmLabel, cancelLabel, danger, hideCancel, input: { type, placeholder, label }, onConfirm(value) -> error text | null }
// Resolves { ok, value }. With onConfirm, the dialog stays open and shows the error until it returns nothing.
export function dialog(opts) {
    if (resolveDlg) finishDialog(false);
    return new Promise((resolve) => {
        resolveDlg = resolve;
        dlgOpts = opts;
        $('dlgTitle').textContent = opts.title || '';
        $('dlgMsg').innerHTML = opts.html !== undefined ? opts.html : esc(opts.message || '').replace(/\n/g, '<br>');
        const input = $('dlgInput');
        input.hidden = !opts.input;
        input.value = '';
        if (opts.input) {
            input.type = opts.input.type || 'text';
            input.placeholder = opts.input.placeholder || '';
            input.setAttribute('aria-label', opts.input.label || opts.input.placeholder || 'Answer');
        }
        $('dlgErr').textContent = '';
        const ok = $('dlgOk');
        ok.textContent = opts.confirmLabel || 'OK';
        ok.className = opts.danger ? 'danger' : 'primary';
        ok.disabled = false;
        $('dlgCancel').textContent = opts.cancelLabel || 'Cancel';
        $('dlgCancel').hidden = !!opts.hideCancel;
        openModal('dlg', { onClose: () => finishDialog(false), focus: opts.input ? 'dlgInput' : 'dlgOk' });
    });
}

export const dialogOpen = () => !$('dlg').hidden;

export async function submitDialog() {
    if (!dlgOpts) return;
    const o = dlgOpts;
    const value = $('dlgInput').value;
    if (o.input && !value && o.input.required !== false) { $('dlgErr').textContent = 'Please type your answer first.'; return; }
    if (o.onConfirm) {
        $('dlgOk').disabled = true;
        let err = null;
        try { err = await o.onConfirm(value); } catch (e) { err = e.message || 'That did not work.'; }
        if (!dlgOpts) return;                     // closed while we were waiting
        $('dlgOk').disabled = false;
        if (err) { $('dlgErr').textContent = err; $('dlgInput').select(); return; }
    }
    finishDialog(true, value);
}

export function finishDialog(ok, value = '') {
    const r = resolveDlg;
    resolveDlg = null;
    dlgOpts = null;
    if (!$('dlg').hidden) closeModal('dlg');
    $('dlgInput').value = '';
    if (r) r({ ok, value });
}

/* ---------- ready-made dialogs ---------- */
export const confirmBox = async (opts) => (await dialog(opts)).ok;
export const notify = (opts) => dialog({ confirmLabel: 'OK', hideCancel: true, ...opts });

// Ask for the account password, then run an action with it. The dialog stays open (showing the error) until the password is accepted.
// run(password) must return { ok: true, ... } or { ok: false, error }. Returns that result, or null if cancelled.
// When "ask for my password again" is switched off in Settings, the action runs straight away.
export async function withPassword({ title, message, confirmLabel = 'Continue', danger = false, run, always = false }) {
    if (!always && S.settings.requireReauth === false) return run(undefined);
    let result = null;
    const r = await dialog({
        title, message, confirmLabel, danger,
        input: { type: 'password', label: 'Account password', placeholder: 'Account password' },
        onConfirm: async (pw) => {
            const out = await run(pw);
            if (out && out.ok === false) return out.error || 'That did not work.';
            result = out;
            return null;
        }
    });
    return r.ok ? result : null;
}
