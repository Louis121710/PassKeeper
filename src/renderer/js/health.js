// Vault health (weak, reused, old and breached passwords) and the password generator.
import { api, $, S, G, esc, icon, avatar, toast, plural, meter } from './core.js';
import { displayName, typeOf } from './sites.js';
import { analyze, issuesFor, score } from './analysis.js';
import { issueListHtml } from './vault.js';

// The ring that shows a 0-100 score (used on the Vault page and here)
export function setRing(boxId, arcId, numId, sc, n) {
    const box = $(boxId);
    box.classList.remove('low', 'mid', 'good');
    box.classList.add(sc >= 80 ? 'good' : sc >= 50 ? 'mid' : 'low');
    $(arcId).style.strokeDashoffset = String(326.7 * (1 - sc / 100));
    $(numId).textContent = n ? String(sc) : '–';
}

const HEALTH_FILTERS = {
    all: 'Passwords that need attention',
    breached: 'Compromised passwords',
    reused: 'Reused passwords',
    weak: 'Weak passwords',
    old: 'Old passwords'
};

export async function runAudit(rerender) {
    const logins = S.creds.filter((c) => typeOf(c) === 'login' && c.password);
    if (!logins.length) return toast('Add some passwords first.');
    if (S.scanning) return;
    const rev = S.rev;
    S.scanning = true;
    renderHealth();
    try {
        const res = await api.audit();
        if (!res.ok) return toast(res.error || 'The breach check failed.');
        if (rev !== S.rev) return; // items changed while checking: these results no longer line up
        S.audit = res.results;
        S.auditAt = new Date();
        S.auditFailed = res.results.filter((r) => r.error).length;
    } finally {
        S.scanning = false;
        rerender();
    }
}

export function renderHealth() {
    const an = analyze(S.creds, S.audit);
    const logins = an.filter((a) => a.type === 'login');
    const n = S.creds.filter((c) => typeOf(c) === 'login' && c.password).length;
    setRing('hScoreBox', 'hArc', 'hScoreNum', score(an), n);

    const count = { breached: an.filter((a) => a.breached).length, reused: an.filter((a) => a.reused).length, weak: an.filter((a) => a.weak).length, old: an.filter((a) => a.old).length };
    const flagged = logins.filter((a) => a.breached || a.reused || a.weak || a.old);
    const checked = !!S.audit;

    // --- top card: the verdict, the scan button and when it last ran ---
    $('hTitle').textContent = !n ? 'No passwords to check'
        : flagged.length ? `${flagged.length} of ${plural(n, 'password')} ${flagged.length === 1 ? 'needs' : 'need'} attention`
        : checked && !S.auditFailed ? 'Your passwords look good' : 'No weak, reused or old passwords';
    $('hSub').textContent = !n ? 'Add some passwords to see how healthy your vault is.'
        : S.scanning ? `Checking ${plural(n, 'password')} against known data breaches…`
        : checked ? 'Checked for weak, reused, old and breached passwords.'
        : 'Weak, reused and old passwords are checked automatically. Run a breach check to see if any have leaked online.';
    const status = $('hStatus');
    status.className = 'hint' + (S.auditFailed ? ' warn' : '');
    status.textContent = S.scanning ? '' : S.auditFailed ? `Could not check ${plural(S.auditFailed, 'password')}. You may be offline.`
        : S.auditAt ? 'Last checked ' + S.auditAt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : 'Breach check not run yet';
    $('auditLabel').textContent = S.scanning ? 'Checking…' : checked ? 'Check again' : 'Check for breaches';
    $('auditBtn').disabled = S.scanning || !n;
    $('auditBar').hidden = !S.scanning;

    // --- summary tiles, each one filters the list below ---
    const tiles = [
        ['breached', 'Compromised', 'alert', 'red', checked ? count.breached : null, checked ? 'Found in data breaches' : 'Not checked yet'],
        ['reused', 'Reused', 'repeat', 'amber', count.reused, 'Same password on several accounts'],
        ['weak', 'Weak', 'unlock', 'amber', count.weak, 'Short or easy to guess'],
        ['old', 'Old', 'clock', 'amber', count.old, 'Not changed in over a year']
    ];
    $('hTiles').innerHTML = tiles.map(([k, label, ic, tone, num, desc]) => {
        const t = num === null ? 'idle' : num ? tone : 'ok';
        return `<button class="tile ${t} ${S.hFilter === k ? 'on' : ''}" data-act="h-filter" data-f="${k}" aria-pressed="${S.hFilter === k}">
            <span class="tile-ic">${icon(num === 0 ? 'check' : ic)}</span>
            <span class="tile-body"><span class="tile-label">${label}</span><b>${num === null ? '–' : num}</b><small>${desc}</small></span></button>`;
    }).join('');

    // --- the list: one card per password with what is wrong and what to do ---
    const filter = S.hFilter;
    const rows = flagged.filter((a) => filter === 'all' || a[filter])
        .sort((x, y) => (x.breached ? 0 : x.reused ? 1 : x.weak ? 2 : 3) - (y.breached ? 0 : y.reused ? 1 : y.weak ? 2 : 3));
    let html = '';
    if (n && (rows.length || filter !== 'all')) html += `<div class="hlist-head"><h3>${HEALTH_FILTERS[filter]}</h3><span class="hint">${rows.length}</span></div>`;
    if (!n) {
        html = '';
    } else if (filter === 'breached' && !checked) {
        html += `<div class="panel empty"><div class="empty-ic">${icon('shield')}</div><h3>Breach check not run yet</h3><p>Run a check to find out whether any of your passwords have leaked online.</p></div>`;
    } else if (!rows.length) {
        html += `<div class="panel empty"><div class="empty-ic">${icon('check')}</div><h3>${filter === 'all' ? 'No problems found' : 'None found'}</h3><p>${filter === 'all' ? 'None of your passwords are weak, reused, old or breached.' : 'Nothing to fix here.'}</p></div>`;
    } else {
        html += rows.map((a) => {
            const c = S.creds[a.i];
            const shown = S.revealed.has(a.i);
            return `<article class="hrow">
                <div class="hrow-head">${avatar(displayName(c))}
                    <div class="grow"><h4>${esc(displayName(c))}</h4><p>${esc(c.username || 'No username')}</p></div>
                    <div class="hrow-pass"><code class="${shown ? '' : 'masked'}">${shown ? esc(c.password) : '•'.repeat(10)}</code>
                        <button class="icon" data-act="h-reveal" data-i="${a.i}" title="${shown ? 'Hide' : 'Show'} password" aria-label="${shown ? 'Hide' : 'Show'} password">${icon(shown ? 'eyeoff' : 'eye')}</button>
                        <button class="icon" data-act="copy-pass" data-i="${a.i}" title="Copy password" aria-label="Copy password">${icon('copy')}</button></div>
                    <button class="primary" data-act="change-flow" data-i="${a.i}">Change password</button>
                </div>
                ${issueListHtml(issuesFor(a))}
            </article>`;
        }).join('');
    }
    $('hList').innerHTML = html;
}

/* ---------- generator ---------- */
export async function genNew() {
    const r = await api.generate({ length: G.length, lower: G.lower, upper: G.upper, digits: G.digits, symbols: G.symbols });
    if (!r.ok) return toast(r.error);
    G.value = r.password;
    $('gOut').textContent = G.value;
    meter('gMeterBar', 'gMeterLabel', G.value);
}

export function renderToggles() {
    $('gToggles').innerHTML = [['lower', 'abc'], ['upper', 'ABC'], ['digits', '123'], ['symbols', '#$%']]
        .map(([k, l]) => `<button class="chip ${G[k] ? 'on' : ''}" data-act="gen-toggle" data-k="${k}">${l}</button>`).join('');
}
