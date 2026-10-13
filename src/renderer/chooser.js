'use strict';
const api = window.chooserApi;
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hue = (name) => { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
let items = [], shown = [], sel = 0;

function render() {
    const q = $('q').value.trim().toLowerCase();
    shown = items.filter((x) => !q || [x.name, x.username, x.host].some((v) => v && v.toLowerCase().includes(q))).slice(0, 30);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    $('list').innerHTML = shown.length ? shown.map((x, n) => `<div class="pal-item ${n === sel ? 'sel' : ''}" data-n="${n}">
        <span class="av" style="--h:${hue(x.name)}">${esc((x.name.trim()[0] || '?').toUpperCase())}</span>
        <span class="grow"><b>${esc(x.name)}${x.score > 0 ? '<span class="best">Matches this window</span>' : ''}</b>
            <small>${esc(x.username || 'No username')}${x.host ? ' · ' + esc(x.host) : ''}</small>
            <span class="acts"><button class="main" data-m="login">Username + password</button><button data-m="password">Password</button><button data-m="username">Username</button>${x.hasCode ? '<button data-m="code">2-step code</button>' : ''}</span></span>
        ${x.hasCode ? '<span class="tag">2-step</span>' : ''}</div>`).join('')
        : '<div class="pal-empty">No matching accounts.</div>';
    const s = $('list').querySelector('.sel');
    if (s) s.scrollIntoView({ block: 'nearest' });
}

function choose(mode) {
    const x = shown[sel];
    if (!x) return;
    if (mode === 'code' && !x.hasCode) return;
    api.pick(x.i, mode);
}

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { api.cancel(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % Math.max(1, shown.length);
        render();
    } else if (e.key === 'Enter') {
        e.preventDefault();
        choose(e.altKey ? 'code' : e.shiftKey ? 'password' : e.ctrlKey ? 'username' : 'login');
    }
});
$('q').addEventListener('input', () => { sel = 0; render(); });
$('list').addEventListener('pointermove', (e) => {
    const row = e.target.closest('.pal-item');
    if (row && Number(row.dataset.n) !== sel) { sel = Number(row.dataset.n); render(); }
});
$('list').addEventListener('click', (e) => {
    const row = e.target.closest('.pal-item');
    if (!row) return;
    sel = Number(row.dataset.n);
    const b = e.target.closest('button[data-m]');
    choose(b ? b.dataset.m : 'login');
});

(async () => {
    const d = await api.data();
    if (!d) return;
    items = d.items;
    $('target').textContent = 'Typing into: ' + (d.title || d.process || 'the window you were in');
    $('foot').innerHTML = `<span><kbd>Enter</kbd> username + password${d.enterAfter ? ' + Enter' : ''}</span><span><kbd>Shift</kbd>+<kbd>Enter</kbd> password only</span><span><kbd>Ctrl</kbd>+<kbd>Enter</kbd> username only</span><span><kbd>Alt</kbd>+<kbd>Enter</kbd> 2-step code</span>`;
    render();
    $('q').focus();
})();
