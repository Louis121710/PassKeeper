// The vault: the list of items (logins, notes, cards, identities), the item drawer, trash, tags, import,
// favorites, quick launch, opening websites, and the guided "change password".
import { api, $, S, hooks, esc, icon, avatar, hue, toast, meter, secondsLabel, plural, dateLabel, reportError, fillIcons } from './core.js';
import { confirmBox, notify, openModal, closeModal } from './ui.js';
import { loginUrlFor, displayName, hostOf, changeUrl, typeOf, itemSubtitle, matchesAccount, androidPackage } from './sites.js';
import { analyze, issuesFor, score } from './analysis.js';

const TYPES = ['login', 'note', 'card', 'identity'];
const TYPE_LABEL = { login: 'Login', note: 'Note', card: 'Card', identity: 'Identity' };
const TYPE_ICON = { note: 'note', card: 'card', identity: 'id' };
const DAY = 86400000;

/* =====================================================================
   SAVING
   ===================================================================== */
export async function reload() {
    const d = await api.getData();
    if (d.ok) { S.creds = d.credentials; S.trash = d.trash || []; S.settings = d.settings; hooks.render(); }
}

// Saves items and trash together. If it fails, the page is put back to what the app really has.
export async function persist() {
    const res = await api.saveAll({ credentials: S.creds, trash: S.trash });
    if (!res.ok) {
        toast('Could not save: ' + res.error);
        await reload();
        return false;
    }
    S.audit = null; // breach results no longer line up once items change
    S.auditAt = null; S.auditFailed = 0; S.rev++; S.revealed.clear();
    return true;
}

// Saved without clearing breach results: use for changes that do not touch any password (favorites, 2-step checklist ticks)
export async function persistQuiet() {
    const res = await api.saveAll({ credentials: S.creds, trash: S.trash });
    if (!res.ok) toast('Could not save: ' + res.error);
    return res.ok;
}

/* =====================================================================
   COPYING
   ===================================================================== */
export async function copyText(text, secret, label) {
    if (!text) return toast('Nothing to copy');
    const res = await api.copy(text, !!secret);
    if (!res.ok) return toast(res.error);
    if (!secret) return toast(`${label || 'Text'} copied`);
    toast(res.seconds ? `${label || 'Password'} copied · clears in ${secondsLabel(res.seconds)}` : `${label || 'Password'} copied`, res.seconds);
}
export const copyCred = (i, field) => copyText(S.creds[i] && S.creds[i][field], field === 'password', field === 'password' ? 'Password' : 'Username');

/* =====================================================================
   THE LIST
   ===================================================================== */
const allTags = () => {
    const counts = new Map();
    S.creds.forEach((c) => (c.tags || []).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)));
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
};

export function renderVault() {
    const an = analyze(S.creds, S.audit);
    const logins = an.filter((a) => a.type === 'login');
    const n = S.creds.length;
    const sc = score(an);
    const weak = an.filter((a) => a.weak).length;
    const reused = an.filter((a) => a.reused).length;
    const breached = S.audit ? an.filter((a) => a.breached).length : null;
    const count = (t) => S.creds.filter((c) => typeOf(c) === t).length;

    hooks.setRing('scoreBox', 'arc', 'scoreNum', sc, logins.length);
    $('heroTitle').textContent = !n ? 'Your vault is empty' : !logins.length ? 'Nothing to check yet' : sc >= 85 ? 'Your vault looks healthy' : sc >= 55 ? 'A few things need attention' : 'Your vault needs attention';
    $('heroSub').textContent = !n ? 'Add your first item, or import from another password manager.'
        : `${plural(n, 'item')} protected · ` + (weak + reused ? `${weak} weak, ${reused} reused` : 'no weak or reused passwords');
    $('stats').innerHTML = [['Items', n, ''], ['Weak', weak, weak ? 'warn' : ''], ['Reused', reused, reused ? 'warn' : ''], ['Breached', breached === null ? '–' : breached, breached ? 'bad' : '']]
        .map(([l, v, tone]) => `<div class="stat"><b class="${tone}">${v}</b><span>${l}</span></div>`).join('');

    const chips = [['all', 'All', n], ['fav', 'Favorites', S.creds.filter((c) => c.favorite).length], ['weak', 'Weak', weak], ['reused', 'Reused', reused], ['breached', 'Breached', breached || 0]];
    if (count('note')) chips.push(['note', 'Notes', count('note')]);
    if (count('card')) chips.push(['card', 'Cards', count('card')]);
    if (count('identity')) chips.push(['identity', 'Identities', count('identity')]);
    chips.push(['trash', 'Trash', S.trash.length]);
    $('chips').innerHTML = chips.map(([f, l, c]) => `<button class="chip ${S.filter === f ? 'on' : ''}" data-act="filter" data-f="${f}">${l}<small>${c}</small></button>`).join('');

    const tags = allTags();
    $('tagChips').hidden = !tags.length || S.filter === 'trash';
    $('tagChips').innerHTML = tags.length ? '<span class="chip-label">Tags</span>' + tags.map(([t, c]) =>
        `<button class="chip tag ${S.tag === t ? 'on' : ''}" data-act="tag" data-t="${esc(t)}">${esc(t)}<small>${c}</small></button>`).join('') : '';

    renderNotice();
    renderOnboarding();
    renderGrid(an);
}

function renderNotice() {
    const el = $('secNotice');
    const sn = S.secNotice;
    el.hidden = !sn;
    if (!sn) return;
    el.innerHTML = `${icon('alert')}<div><b>${plural(sn.failed, 'wrong password attempt')} since your last sign-in</b>
        <span>If that was not you, change your password in Settings and check Security activity.</span></div>
        <button class="ghost sm" data-act="dismiss-notice">Dismiss</button>`;
}

function renderOnboarding() {
    const el = $('onboard');
    if (S.settings.onboardingDone || S.filter === 'trash') { el.innerHTML = ''; return; }
    let helpSeen = false;
    try { helpSeen = localStorage.getItem('pk-help-seen') === '1'; } catch (e) { /* ignore */ }
    const steps = [
        { done: S.recoveryEnabled, t: 'Save your recovery key', p: 'It is the only way back in if you forget your password.', b: ['Create recovery key', 'make-recovery'] },
        { done: S.creds.length > 0, t: 'Add your passwords', p: 'Type one in, or import from Chrome, Bitwarden, LastPass, 1Password and more.', b: ['Import', 'import'] },
        { done: S.auth.accounts.length > 0, t: 'Add your 2-step codes', p: 'Scan the QR code on a site’s security page to keep its codes here.', b: ['Open Authenticator', 'nav-auth'] },
        { done: helpSeen, t: 'Learn the shortcuts', p: 'Quick launch with Ctrl+K, and auto-type into any window.', b: ['Show shortcuts', 'help'] }
    ];
    const all = steps.every((s) => s.done);
    el.innerHTML = `<div class="panel onboard"><div class="onboard-head"><div><h2>${all ? 'You’re all set' : 'Getting started'}</h2>
        <p class="sub">${all ? 'PassKeeper is ready. You can hide this checklist.' : `${steps.filter((s) => s.done).length} of ${steps.length} done`}</p></div>
        <button class="ghost sm" data-act="dismiss-onboard">${all ? 'Hide' : 'Dismiss'}</button></div>
        <div class="onboard-steps">${steps.map((s) => `<div class="ob ${s.done ? 'done' : ''}"><span class="ob-ic">${icon('check')}</span><div><b>${s.t}</b><span>${s.p}</span></div>
            ${s.done ? '' : `<button class="ghost sm" data-act="${s.b[1]}">${s.b[0]}</button>`}</div>`).join('')}</div></div>`;
}

function typeTile(c) { return `<span class="av type" style="--h:${hue(typeOf(c))}">${icon(TYPE_ICON[typeOf(c)])}</span>`; }

function rowHtml({ c, i, a }) {
    const type = typeOf(c);
    const name = displayName(c);
    const lu = loginUrlFor(c);
    const star = `<button class="icon star ${c.favorite ? 'on' : ''}" data-act="fav" data-i="${i}" title="${c.favorite ? 'Remove from favorites' : 'Add to favorites'}" aria-label="${c.favorite ? 'Remove from favorites' : 'Add to favorites'}">${icon('star')}</button>`;
    if (type === 'login') {
        const badges = `${a.breached ? '<span class="b red">Breached</span>' : ''}${a.reused ? '<span class="b amber">Reused</span>' : ''}${a.weak ? '<span class="b amber">Weak</span>' : ''}${a.old ? '<span class="b amber">Old</span>' : ''}${c.card ? '<span class="b">Card</span>' : ''}`;
        return `<article class="item" data-act="open" data-i="${i}" tabindex="0">
            <div class="item-top">${avatar(name, S.settings.siteIcons ? hostOf(lu) : '')}<div class="item-id"><h3>${esc(name)}</h3><p>${lu ? `<button class="hostlink" data-act="login" data-i="${i}" title="Open the login page">${esc(hostOf(lu))}</button>` : 'No website'}</p></div></div>
            <div class="item-user">${esc(c.username || '–')}</div>
            <div class="item-badges">${badges}</div>
            <div class="item-btns">${star}
                <button class="icon" data-act="copy-user" data-i="${i}" title="Copy username" aria-label="Copy username">${icon('user')}</button>
                <button class="icon" data-act="copy-pass" data-i="${i}" title="Copy password" aria-label="Copy password">${icon('key')}</button>
                ${lu ? `<button class="primary sm" data-act="login" data-i="${i}" title="Open the login page for ${esc(hostOf(lu))}">Open login${icon('external')}</button>` : ''}
            </div></article>`;
    }
    const detail = type === 'note' ? String(c.notes || '').replace(/\s+/g, ' ').slice(0, 70) : type === 'card' ? (c.card_holder || '') : (c.id_phone || c.id_name || '');
    const copy = type === 'card' ? `<button class="icon" data-act="copy-field" data-i="${i}" data-f="card_number" title="Copy card number" aria-label="Copy card number">${icon('copy')}</button>`
        : type === 'identity' && c.id_email ? `<button class="icon" data-act="copy-field" data-i="${i}" data-f="id_email" title="Copy email" aria-label="Copy email">${icon('copy')}</button>` : '';
    return `<article class="item" data-act="open" data-i="${i}" tabindex="0">
        <div class="item-top">${typeTile(c)}<div class="item-id"><h3>${esc(name)}</h3><p>${esc(itemSubtitle(c))}</p></div></div>
        <div class="item-user">${esc(detail)}</div>
        <div class="item-badges"><span class="b">${TYPE_LABEL[type]}</span>${(c.tags || []).slice(0, 2).map((t) => `<span class="b">${esc(t)}</span>`).join('')}</div>
        <div class="item-btns">${star}${copy}</div></article>`;
}

function matchesQuery(c, q) {
    const fields = [c.site_name, c.username, c.url, c.phone, c.location, c.notes, c.card_holder, c.id_name, c.id_email, c.id_phone, displayName(c), (c.tags || []).join(' ')];
    return fields.some((v) => v && String(v).toLowerCase().includes(q));
}

export function renderGrid(an = analyze(S.creds, S.audit)) {
    if (S.filter === 'trash') return renderTrash();
    const q = S.query.trim().toLowerCase();
    const rows = S.creds.map((c, i) => ({ c, i, a: an[i] })).filter(({ c, a }) => {
        if (S.filter === 'weak' && !a.weak) return false;
        if (S.filter === 'reused' && !a.reused) return false;
        if (S.filter === 'breached' && !a.breached) return false;
        if (S.filter === 'fav' && !c.favorite) return false;
        if (TYPES.includes(S.filter) && typeOf(c) !== S.filter) return false;
        if (S.tag && !(c.tags || []).includes(S.tag)) return false;
        return !q || matchesQuery(c, q);
    }).sort((x, y) => (y.c.favorite ? 1 : 0) - (x.c.favorite ? 1 : 0)); // favorites first, otherwise the order you added them
    $('grid').innerHTML = rows.length
        ? '<div class="list-head"><span>Name</span><span>Details</span><span>Status</span><span></span></div>' + rows.map(rowHtml).join('')
        : S.creds.length
            ? `<div class="empty"><div class="empty-ic">${icon('search')}</div><h3>No matching items</h3><p>Try a different search or filter.</p></div>`
            : `<div class="empty"><div class="empty-ic">${icon('key')}</div><h3>No items yet</h3><p>Add your first password, or import them from another password manager.</p>
                <div class="empty-actions"><button class="primary" data-act="new">${icon('plus')}New item</button><button class="ghost" data-act="import">${icon('download')}Import</button></div></div>`;
    loadIcons($('grid'));
}

/* ---------- site logos (opt-in) ---------- */
const iconCache = new Map(); // host -> data URL or null (asked once per session)
export async function loadIcons(root = document) {
    if (!S.settings.siteIcons) return;
    const nodes = [...root.querySelectorAll('.av[data-host]')];
    const hosts = [...new Set(nodes.map((n) => n.dataset.host).filter(Boolean))].filter((h) => !iconCache.has(h));
    await Promise.all(hosts.map(async (h) => { const r = await api.siteIcon(h); iconCache.set(h, r.ok ? r.icon : null); }));
    for (const n of nodes) {
        const src = iconCache.get(n.dataset.host);
        if (!src || n.querySelector('img') || !document.contains(n)) continue;
        const img = document.createElement('img');
        img.alt = '';
        img.src = src;
        n.textContent = '';
        n.classList.add('logo');
        n.appendChild(img);
    }
}

/* =====================================================================
   TRASH
   ===================================================================== */
const daysLeft = (t) => Math.max(0, 30 - Math.floor((Date.now() - Date.parse(t.deletedAt)) / DAY));

function renderTrash() {
    const q = S.query.trim().toLowerCase();
    const rows = S.trash.map((t, n) => ({ t, n })).filter(({ t }) => !q || matchesQuery(t.item, q));
    $('grid').innerHTML = !S.trash.length
        ? `<div class="empty"><div class="empty-ic">${icon('trash')}</div><h3>The trash is empty</h3><p>Deleted items wait here for 30 days before they are gone for good.</p></div>`
        : `<div class="trash-bar"><span>${icon('trash')} Deleted items are removed for good after 30 days.</span><button class="danger sm" data-act="trash-empty">Empty trash</button></div>`
          + rows.map(({ t, n }) => {
              const c = t.item;
              return `<article class="item trash-row"><div class="item-top">${typeOf(c) === 'login' ? avatar(displayName(c)) : typeTile(c)}<div class="item-id"><h3>${esc(displayName(c))}</h3><p>${esc(itemSubtitle(c))}</p></div></div>
                <div class="item-user">Deleted ${esc(dateLabel(t.deletedAt))}</div>
                <div class="item-badges"><span class="b">${plural(daysLeft(t), 'day')} left</span></div>
                <div class="item-btns"><button class="ghost sm" data-act="trash-restore" data-n="${n}">${icon('undo')}Restore</button><button class="icon" data-act="trash-delete" data-n="${n}" title="Delete forever" aria-label="Delete forever">${icon('trash')}</button></div></article>`;
          }).join('');
}

export async function trashItem(i) {
    const c = S.creds[i];
    if (!c) return;
    const entry = { item: c, deletedAt: new Date().toISOString() };
    S.creds.splice(i, 1);
    S.trash.unshift(entry);
    if (!(await persist())) return;
    closeDrawer();
    hooks.render();
    toast(`${displayName(c)} moved to trash`, { action: { label: 'Undo', run: () => restoreTrash(S.trash.indexOf(entry)) } });
}

export async function restoreTrash(n) {
    const t = S.trash[n];
    if (!t) return;
    S.trash.splice(n, 1);
    S.creds.push(t.item);
    if (!(await persist())) return;
    hooks.render();
    toast(`${displayName(t.item)} restored`);
}

export async function deleteForever(n) {
    const t = S.trash[n];
    if (!t) return;
    if (!(await confirmBox({ title: 'Delete forever?', message: `“${displayName(t.item)}” will be permanently deleted. This cannot be undone.`, confirmLabel: 'Delete forever', danger: true }))) return;
    S.trash.splice(n, 1);
    if (await persist()) { hooks.render(); toast('Deleted for good'); }
}

export async function emptyTrash() {
    if (!S.trash.length) return;
    if (!(await confirmBox({ title: 'Empty the trash?', message: `${plural(S.trash.length, 'item')} will be permanently deleted. This cannot be undone.`, confirmLabel: 'Empty trash', danger: true }))) return;
    S.trash = [];
    if (await persist()) { hooks.render(); toast('Trash emptied'); }
}

/* =====================================================================
   THE ITEM DRAWER
   ===================================================================== */
export const DRAWER_FIELDS = ['dName', 'dUrl', 'dUser', 'dPass', 'dPhone', 'dLoc', 'dKeys', 'dChange', 'dCardHolder', 'dCardNum', 'dCardExp', 'dCardCvv', 'dIdName', 'dIdEmail', 'dIdPhone', 'dIdAddress', 'dTags', 'dNotes'];

const NAME_HINT = { login: 'e.g. GitHub', note: 'e.g. Wi-Fi at home', card: 'e.g. Everyday card', identity: 'e.g. Personal details' };
const parseTags = (s) => [...new Set(String(s || '').split(',').map((t) => t.trim()).filter(Boolean))].slice(0, 12);

function setDrawerType(type) {
    S.editType = type;
    document.querySelectorAll('#dType [data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === type));
    document.querySelector('.f-login').hidden = type !== 'login';
    document.querySelector('.f-card').hidden = type !== 'card';
    document.querySelector('.f-identity').hidden = type !== 'identity';
    $('dName').placeholder = NAME_HINT[type];
    $('dNotes').rows = type === 'note' ? 10 : 3;
    $('dNotesLabel').textContent = type === 'note' ? 'Note' : 'Notes';
    $('dNotes').placeholder = type === 'note' ? 'Write anything you want to keep private' : 'Anything else worth remembering';
    updateDrawerLive();
}
export const switchDrawerType = (type) => { if (S.editing < 0) setDrawerType(type); };

export function openDrawer(i, newType = 'login') {
    S.editing = i;
    S.cardShown = false;
    const c = i >= 0 ? S.creds[i] : {};
    const type = i >= 0 ? typeOf(c) : newType;
    const name = displayName(c);
    $('dTitle').textContent = i >= 0 ? name : `New ${TYPE_LABEL[type].toLowerCase()}`;
    $('dSub').textContent = i >= 0 ? (type === 'login' ? (c.username || 'No username') : itemSubtitle(c)) : 'Saved encrypted on this computer';
    $('dAvatar').innerHTML = i < 0 ? avatar('+') : type === 'login' ? avatar(name, S.settings.siteIcons ? hostOf(loginUrlFor(c)) : '') : typeTile(c);
    if (i >= 0 && type === 'login') loadIcons($('dAvatar'));
    $('dType').hidden = i >= 0;                     // the kind of an existing item is fixed

    const set = (id, v) => { $(id).value = v || ''; };
    set('dName', c.site_name); set('dUrl', c.url); set('dUser', c.username); set('dPass', c.password);
    set('dPhone', c.phone); set('dLoc', c.location); set('dKeys', c.security_keys);
    set('dChange', c.change_url || (c.url ? changeUrl(c.url) : ''));
    set('dCardHolder', c.card_holder); set('dCardNum', c.card_number); set('dCardExp', c.card_exp); set('dCardCvv', c.card_cvv);
    set('dIdName', c.id_name); set('dIdEmail', c.id_email); set('dIdPhone', c.id_phone); set('dIdAddress', c.id_address);
    set('dTags', (c.tags || []).join(', ')); set('dNotes', c.notes);
    $('dPass').type = 'password';
    $('dPass').placeholder = 'Password';
    $('dCardCvv').type = 'password';
    $('dDelete').hidden = i < 0;
    $('dDelete').lastChild.textContent = 'Move to trash';
    S.editFav = !!c.favorite;
    renderDrawerStar();

    $('dLogin').innerHTML = i >= 0 && type === 'login' && loginUrlFor(c)
        ? `<div class="signin-box"><button class="primary" data-act="login-site">${icon('external')}Open login page</button>`
          + `<p class="hint">${openHint(c)}${androidPackage(c.url) || !c.url ? ' This item has no web address saved, so we use ' + esc(hostOf(loginUrlFor(c))) + '. Put the right website in the Website box if that is wrong.' : ''}</p></div>`
        : '';
    const issues = i >= 0 && type === 'login' ? issuesFor(analyze(S.creds, S.audit)[i]) : [];
    $('dIssue').innerHTML = !issues.length ? '' : `<div class="issue-box">${issueListHtml(issues)}`
        + `<button class="primary sm" data-act="change-flow" data-i="${i}">Change password</button>`
        + '<p class="hint">We’ll make a strong new password, open the website for you, and save it once you’ve changed it there.</p></div>';
    S.histShown.clear();
    renderHistory(i >= 0 ? c : {});
    setDrawerType(type);
    if (i >= 0 && type === 'login') showDrawerTotp(c); else stopDrawerTotp();
    $('scrim').hidden = false;
    $('drawer').hidden = false;
    if (i < 0) setTimeout(() => $('dName').focus(), 80);
}

export const issueListHtml = (issues) => `<ul class="issues">${issues.map((x) =>
    `<li class="issue ${x.tone}"><span class="issue-ic">${icon(x.ic)}</span><div><b>${esc(x.title)}</b><span>${esc(x.detail)}</span></div></li>`).join('')}</ul>`;

export function renderDrawerStar() {
    const b = $('dStar');
    b.classList.toggle('on', !!S.editFav);
    b.title = S.editFav ? 'Remove from favorites' : 'Add to favorites';
    b.setAttribute('aria-label', b.title);
}

export function closeDrawer() {
    stopDrawerTotp();
    $('dIssue').innerHTML = '';
    $('dLogin').innerHTML = '';
    $('dTotp').innerHTML = '';
    $('scrim').hidden = true;
    $('drawer').hidden = true;
    DRAWER_FIELDS.forEach((id) => { $(id).value = ''; });
    S.editing = -1;
}

/* ---- card picture ---- */
export function updateCredit() {
    const num = $('dCardNum').value.trim();
    $('credit').hidden = !num;
    if (!num) return;
    const digits = num.replace(/\D/g, '');
    $('ccNum').textContent = S.cardShown ? (digits.replace(/(.{4})/g, '$1 ').trim() || num)
        : '•••• •••• •••• ' + (digits.slice(-4) || '••••');
    $('ccExp').textContent = $('dCardExp').value.trim() || 'MM/YY';
    $('ccName').textContent = ($('dCardHolder').value.trim() || S.profile.name).toUpperCase();
}

export function updateDrawerLive() {
    if (S.editType === 'login') meter('dMeterBar', 'dMeterLabel', $('dPass').value);
    if (S.editType === 'card') updateCredit();
}

export function scramble(inp) {
    const real = inp.value;
    inp.type = 'text';
    if (!real) return;
    const chars = '!@#$%^&*abcdefghijklmnopqrstuvwxyz0123456789';
    let n = 0;
    const t = setInterval(() => {
        n++;
        const keep = Math.floor(real.length * n / 8);
        inp.value = real.slice(0, keep) + Array.from({ length: real.length - keep }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
        if (n >= 8) { clearInterval(t); inp.value = real; }
    }, 40);
}

/* ---- saving ---- */
function collectDrawer() {
    const i = S.editing;
    const type = S.editType;
    const v = (id) => $(id).value.trim();
    const rec = {
        ...(i >= 0 ? S.creds[i] : {}), // keep any field we don't show, so nothing is lost on edit
        type, site_name: v('dName'), tags: parseTags($('dTags').value), notes: $('dNotes').value, favorite: !!S.editFav
    };
    if (i < 0) rec.createdAt = new Date().toISOString();
    if (type === 'login') {
        const url = v('dUrl');
        Object.assign(rec, { url, change_url: v('dChange') || (url ? changeUrl(url) : ''), username: v('dUser'), password: $('dPass').value, phone: v('dPhone'), location: v('dLoc'), security_keys: $('dKeys').value });
    } else if (type === 'card') {
        Object.assign(rec, { card_holder: v('dCardHolder'), card_number: v('dCardNum'), card_exp: v('dCardExp'), card_cvv: $('dCardCvv').value.trim() });
    } else if (type === 'identity') {
        Object.assign(rec, { id_name: v('dIdName'), id_email: v('dIdEmail'), id_phone: v('dIdPhone'), id_address: $('dIdAddress').value.trim() });
    }
    return rec;
}

export async function saveItem() {
    const i = S.editing;
    const rec = collectDrawer();
    if (!rec.site_name) return toast('Give this item a name first.');
    const before = i >= 0 ? S.creds[i] : null;
    if (rec.type === 'login' && before && before.password && before.password !== rec.password) { // a different password typed by hand: keep the old one in the history
        const now = new Date().toISOString();
        rec.history = [{ password: before.password, date: now }, ...(before.history || [])].slice(0, 5);
        rec.changed_at = now;
    }
    if (i >= 0) S.creds[i] = rec; else S.creds.push(rec);
    if (await persist()) { closeDrawer(); hooks.render(); toast('Saved'); }
}

// Opens the website typed in the drawer (signed in if this item is already saved)
export async function openSite() {
    const url = loginUrlFor({ type: 'login', url: $('dUrl').value, site_name: $('dName').value });
    if (!url) return toast('Add the website first.');
    const res = S.editing >= 0 ? await signIn(S.editing, url) : await api.openExternal(url);
    if (!res.ok) toast(res.error || 'Could not open that page.');
}

/* ---- previous passwords (kept when a password is changed, in case a website did not accept the new one) ---- */
export function renderHistory(c) {
    const h = (c && c.history) || [];
    $('dHistory').innerHTML = !h.length ? '' : '<label>Previous passwords</label><ul class="history">' + h.map((x, n) => {
        const shown = S.histShown.has(n);
        return `<li><span class="hint">${esc(dateLabel(x.date))}</span><code class="${shown ? '' : 'masked'}">${shown ? esc(x.password) : '•'.repeat(10)}</code>
            <button class="icon" data-act="hist-show" data-n="${n}" title="${shown ? 'Hide' : 'Show'}" aria-label="${shown ? 'Hide' : 'Show'}">${icon(shown ? 'eyeoff' : 'eye')}</button>
            <button class="icon" data-act="hist-copy" data-n="${n}" title="Copy" aria-label="Copy">${icon('copy')}</button></li>`;
    }).join('') + '</ul>';
}

/* ---- the 2-step code of a login, right in its drawer ---- */
const dt = { id: null, timer: null, code: null, fetching: false };
const fmtCode = (code) => { const h = Math.ceil(code.length / 2); return code.slice(0, h) + ' ' + code.slice(h); };

async function fetchDrawerCode() {
    const r = await api.totpCodes();
    if (r.ok && dt.id && r.codes[dt.id]) dt.code = r.codes[dt.id];
}

async function showDrawerTotp(c) {
    stopDrawerTotp();
    const acc = matchesAccount(c, S.auth.accounts);
    if (!acc) { $('dTotp').innerHTML = ''; return; }
    dt.id = acc.id;
    await fetchDrawerCode();
    if (!dt.code || dt.id !== acc.id) return;
    $('dTotp').innerHTML = `<div class="dtotp"><div class="dtotp-main"><span class="dtotp-label">2-step code · ${esc(acc.issuer || acc.account)}</span>
        <button class="code" data-act="d-totp-copy" title="Click to copy" aria-label="Copy 2-step code">${fmtCode(dt.code.code)}</button></div>
        <svg class="ring" viewBox="0 0 36 36" aria-hidden="true"><circle class="rt" cx="18" cy="18" r="15"/><circle class="rv" cx="18" cy="18" r="15"/></svg><span class="left"></span></div>`;
    dt.timer = setInterval(tickDrawerTotp, 250);
    tickDrawerTotp();
}

function tickDrawerTotp() {
    const box = $('dTotp').querySelector('.dtotp');
    if (!box || !dt.code || $('drawer').hidden) return stopDrawerTotp();
    const left = Math.max(0, (dt.code.validUntil - Date.now()) / 1000);
    box.querySelector('.rv').style.strokeDashoffset = String(94.25 * (1 - left / dt.code.period));
    box.querySelector('.left').textContent = Math.ceil(left) + 's';
    box.classList.toggle('low', left <= 5);
    if (left <= 0 && !dt.fetching) {
        dt.fetching = true;
        fetchDrawerCode().then(() => { const b = $('dTotp').querySelector('.code'); if (b && dt.code) b.textContent = fmtCode(dt.code.code); }).finally(() => { dt.fetching = false; });
    }
}

function stopDrawerTotp() { clearInterval(dt.timer); dt.timer = null; dt.id = null; dt.code = null; }
export const copyDrawerCode = () => (dt.code ? copyText(dt.code.code, true, 'Code') : null);

/* ---- what the lock screen needs to remember and bring back ---- */
export function captureDrawer() {
    if ($('drawer').hidden) return null;
    return { editing: S.editing, type: S.editType, editFav: S.editFav, fields: Object.fromEntries(DRAWER_FIELDS.map((id) => [id, $(id).value])) };
}
export function restoreDrawer(d) {
    if (!d || (d.editing >= 0 && !S.creds[d.editing])) return;
    openDrawer(d.editing, d.type);
    DRAWER_FIELDS.forEach((id) => { $(id).value = d.fields[id]; });
    S.editFav = d.editFav;
    renderDrawerStar();
    updateDrawerLive();
}

/* =====================================================================
   IMPORT
   ===================================================================== */
export function openImport() { openModal('importDlg', { onClose: closeImport, focus: 'spassPw' }); }
export function closeImport() { $('spassPw').value = ''; closeModal('importDlg'); }

async function finishImport(res, advice) {
    await reload();
    let filled = false;
    S.creds.forEach((c) => { if (typeOf(c) === 'login' && !c.change_url && c.url) { c.change_url = changeUrl(c.url); filled = true; } });
    if (filled) await persist();
    hooks.render();
    if (res.accountsAdded) await hooks.loadAuth();
    const lines = [`Imported <b>${plural(res.count, 'item')}</b>${res.source ? ' from ' + esc(res.source) : ''}${res.skipped ? ` (${plural(res.skipped, 'duplicate')} skipped)` : ''}.`];
    if (res.accountsAdded) lines.push(`Also added <b>${plural(res.accountsAdded, '2-step account')}</b> to the Authenticator.`);
    if (res.problems && res.problems.length) lines.push(`<span class="warn-text">Some rows had problems:</span><br>${res.problems.map(esc).join('<br>')}`);
    lines.push(esc(advice));
    await notify({ title: 'Import finished', html: lines.join('<br><br>') });
}

export async function importFile() {
    const res = await api.importFile();
    if (!res.ok) { if (res.message !== 'Cancelled') toast(res.error || res.message || 'Import failed.'); return; }
    closeImport();
    await finishImport(res, 'Delete the export file now: it holds your passwords in readable text.');
}

// Demo only: imports one of the bundled sample exports
export async function importSample(el) {
    const res = await api.importDemoSample(el.dataset.v);
    if (!res.ok) { toast(res.error || res.message || 'Import failed.'); return; }
    closeImport();
    await finishImport(res, 'This was a sample file with invented accounts. Nothing was read from your computer.');
}

export async function importSpass() {
    const pw = $('spassPw').value;
    if (!pw) return toast('Type the password you chose when you exported from Samsung Pass.');
    const res = await api.importSpass(pw);
    if (!res.ok) { if (res.message !== 'Cancelled') toast(res.error || res.message || 'Import failed.'); return; }
    closeImport();
    await finishImport(res, 'You can delete the Samsung Pass export file now. It is only protected by the password you chose for it.');
}

/* =====================================================================
   OPENING WEBSITES, FAVORITES, QUICK LAUNCH
   ===================================================================== */
export const usesWindow = () => S.settings.openIn === 'window';

// The small hint shown under the "Open login page" button
export function openHint(c) {
    if (usesWindow()) return c.password ? 'Opens in a PassKeeper window and fills in your username and password. Then press the site’s sign-in button.' : 'Opens in a PassKeeper window.';
    return S.settings.copyOnOpen !== false && c.password ? 'Opens in your browser and copies your password, so you can paste it into the site.' : 'Opens in your browser.';
}

// Opens an item's login page. Default: your normal browser, with the password copied ready to paste.
// Optional (Settings): PassKeeper's own private window, which fills in the login itself.
export async function signIn(i, urlOverride) {
    const c = S.creds[i];
    const url = urlOverride || (c && loginUrlFor(c));
    if (!c || !url) return toast('Add a website to this item first.');
    const name = displayName(c);

    if (usesWindow()) {
        toast(c.password ? `Opening ${name}. Your login will be filled in.` : `Opening ${name}…`);
        const res = await api.openLogin({ url, index: i });
        if (!res.ok) toast(res.error || 'Could not open that page.');
        return res;
    }

    const res = await api.openExternal(url);
    if (!res.ok) { toast(res.error || 'Could not open your browser.'); return res; }
    if (S.settings.copyOnOpen !== false && c.password) {
        const cp = await api.copy(c.password, true);
        if (cp.ok) toast(`Opened ${name}. Password copied: paste it on the site.` + (cp.seconds ? ` (clears in ${secondsLabel(cp.seconds)})` : ''), cp.seconds);
    } else {
        toast(`Opened ${name} in your browser.`);
    }
    return res;
}

export async function toggleFav(i) {
    const c = S.creds[i];
    if (!c) return;
    c.favorite = !c.favorite;
    if (!(await persistQuiet())) { c.favorite = !c.favorite; return; }
    hooks.render();
    toast(c.favorite ? `${displayName(c)} added to favorites` : `${displayName(c)} removed from favorites`);
}

const P = { sel: 0, rows: [] };
export const palette = P;

export function openPalette() {
    if (!S.creds.some((c) => typeOf(c) === 'login')) return toast('Add some logins first, then you can launch them from here.');
    $('palette').hidden = false;
    $('palInput').value = '';
    P.sel = 0;
    renderPalette();
    $('palInput').focus();
}
export function closePalette() { $('palette').hidden = true; }

export function renderPalette() {
    const q = $('palInput').value.trim().toLowerCase();
    P.rows = S.creds.map((c, i) => ({ c, i })).filter(({ c }) => typeOf(c) === 'login')
        .filter(({ c }) => !q || [c.site_name, c.url, c.username, displayName(c)].some((v) => v && String(v).toLowerCase().includes(q)))
        .sort((x, y) => (y.c.favorite ? 1 : 0) - (x.c.favorite ? 1 : 0) || displayName(x.c).localeCompare(displayName(y.c)))
        .slice(0, 8);
    P.sel = Math.min(P.sel, Math.max(0, P.rows.length - 1));
    $('palList').innerHTML = P.rows.length ? P.rows.map(({ c, i }, n) => `<button class="pal-item ${n === P.sel ? 'sel' : ''}" data-act="pal-pick" data-i="${i}" data-n="${n}">
            ${avatar(displayName(c), S.settings.siteIcons ? hostOf(loginUrlFor(c)) : '')}
            <span class="grow"><b>${esc(displayName(c))}</b><small>${esc(c.username || 'No username')} · ${esc(hostOf(loginUrlFor(c)) || 'no website')}</small></span>
            ${c.favorite ? `<span class="star-on">${icon('star')}</span>` : ''}
            <span class="go">${loginUrlFor(c) ? 'Open login' : 'Open'}${icon(loginUrlFor(c) ? 'external' : 'key')}</span></button>`).join('')
        : '<div class="pal-empty">No matching sites.</div>';
    const sel = $('palList').querySelector('.sel');
    if (sel) sel.scrollIntoView({ block: 'nearest' });
    loadIcons($('palList'));
}

export function palettePick(i) {
    closePalette();
    const c = S.creds[i];
    if (c && loginUrlFor(c)) signIn(i).catch(reportError); else openDrawer(i);
}

/* =====================================================================
   GUIDED "CHANGE PASSWORD": new password ready, open the site, then save once the site accepted it
   ===================================================================== */
export const CG = { i: -1, pw: '', shown: false };

export function renderChange() {
    const el = $('cgPass');
    el.textContent = CG.shown ? CG.pw : '•'.repeat(20);
    el.classList.toggle('masked', !CG.shown);
}

export async function newChangePassword() {
    const r = await api.generate({ length: 20 });
    if (!r.ok) return toast(r.error);
    CG.pw = r.password;
    renderChange();
}

export async function startChange(i, restorePw) { // restorePw: put the dialog back exactly as it was (after the vault locked)
    const c = S.creds[i];
    if (!c) return;
    closeDrawer();
    CG.i = i;
    CG.shown = false;
    $('cgTitle').textContent = `Change password for ${displayName(c)}`;
    const lu = loginUrlFor(c);
    $('cgOpenBtn').innerHTML = lu ? `<button class="ghost" data-act="cg-open">${icon('external')}Open login page</button>` : '';
    $('cgOpenNote').textContent = !lu ? 'This item has no website saved, so open the site yourself.'
        : usesWindow() ? 'Opens a PassKeeper window and signs in with your current password.'
        : S.settings.copyOnOpen !== false && c.password ? 'Opens in your browser and copies your current password. Paste it to sign in.' : 'Opens in your browser. Sign in with your current password.';
    openModal('changeDlg', { onClose: closeChange });
    fillIcons($('changeDlg'));
    if (restorePw) { CG.pw = restorePw; renderChange(); } else await newChangePassword();
}

export function closeChange() {
    closeModal('changeDlg');
    CG.i = -1;
    CG.pw = '';
}
export const captureChange = () => ($('changeDlg').hidden ? null : { i: CG.i, pw: CG.pw });

export async function saveChange() {
    const c = S.creds[CG.i];
    if (!c || !CG.pw) return;
    const now = new Date().toISOString();
    if (c.password) c.history = [{ password: c.password, date: now }, ...(c.history || [])].slice(0, 5); // keep the old one, just in case
    c.password = CG.pw;
    c.changed_at = now;
    const name = displayName(c);
    if (await persist()) { closeChange(); hooks.render(); toast(`New password saved for ${name}`); }
}
