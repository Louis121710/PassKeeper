// Working out websites from what people have saved. Pure functions: no page access, so they can be tested in Node.
//
// Handles the odd addresses phones and Chrome save: app logins (android://...@com.facebook.katana/),
// addresses typed without ".com", and items that have no address at all but a well-known name.

export const KNOWN_LOGINS = {
    facebook: 'https://www.facebook.com/login', instagram: 'https://www.instagram.com/accounts/login/', whatsapp: 'https://web.whatsapp.com/',
    messenger: 'https://www.messenger.com/login', google: 'https://accounts.google.com/signin', gmail: 'https://accounts.google.com/signin',
    youtube: 'https://accounts.google.com/signin', twitter: 'https://x.com/login', linkedin: 'https://www.linkedin.com/login',
    netflix: 'https://www.netflix.com/login', spotify: 'https://accounts.spotify.com/login', amazon: 'https://www.amazon.com/ap/signin',
    microsoft: 'https://login.live.com', outlook: 'https://login.live.com', apple: 'https://appleid.apple.com/sign-in', icloud: 'https://www.icloud.com',
    paypal: 'https://www.paypal.com/signin', github: 'https://github.com/login', reddit: 'https://www.reddit.com/login', tiktok: 'https://www.tiktok.com/login',
    snapchat: 'https://accounts.snapchat.com/accounts/login', discord: 'https://discord.com/login', steam: 'https://store.steampowered.com/login',
    dropbox: 'https://www.dropbox.com/login', pinterest: 'https://www.pinterest.com/login', twitch: 'https://www.twitch.tv/login',
    samsung: 'https://account.samsung.com', telegram: 'https://web.telegram.org', ebay: 'https://signin.ebay.com', uber: 'https://auth.uber.com/login'
};

// Where each well-known site keeps its two-step settings (pages can move: when one does not land right, the hint says what to look for)
export const SECURITY_PAGES = {
    google: 'https://myaccount.google.com/signinoptions/two-step-verification', gmail: 'https://myaccount.google.com/signinoptions/two-step-verification',
    microsoft: 'https://account.microsoft.com/security', outlook: 'https://account.microsoft.com/security', hotmail: 'https://account.microsoft.com/security',
    github: 'https://github.com/settings/security', dropbox: 'https://www.dropbox.com/account/security', linkedin: 'https://www.linkedin.com/psettings/two-step-verification',
    paypal: 'https://www.paypal.com/myaccount/security/', apple: 'https://appleid.apple.com/account/manage', icloud: 'https://appleid.apple.com/account/manage',
    facebook: 'https://accountscenter.facebook.com/password_and_security', instagram: 'https://accountscenter.instagram.com/password_and_security',
    amazon: 'https://www.amazon.com/a/settings/approval', twitter: 'https://x.com/settings/security', discord: 'https://discord.com/login'
};

export const typeOf = (c) => c.type || 'login';
export const brandKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const androidPackage = (url) => { const m = /^android(?:app)?:\/\/(?:.*@)?([a-z0-9_.]+)/i.exec(String(url || '').trim()); return m ? m[1].toLowerCase() : ''; };

export function hostOf(url) {
    if (!url) return '';
    try { return new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url).hostname.replace(/^www\./, ''); } catch (e) { return url; }
}

function findKnown(table, s) {
    const k = brandKey(s);
    if (!k) return '';
    if (table[k]) return table[k];
    const hit = Object.keys(table).find((name) => name.length >= 5 && k.includes(name));
    return hit ? table[hit] : '';
}

// A real web address to open for an item, or '' if none can be worked out
export function loginUrlFor(c) {
    if (typeOf(c) !== 'login') return '';
    const raw = String(c.url || '').trim();
    const pkg = androidPackage(raw);
    if (raw && !pkg) {
        let u = raw.replace(/\s+/g, '');
        if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
        try {
            const x = new URL(u);
            if (!x.hostname.includes('.') && x.hostname !== 'localhost') x.hostname += '.com'; // "facebook" -> facebook.com
            return x.href;
        } catch (e) { return ''; }
    }
    const parts = pkg.split('.'); // com.facebook.katana -> "facebook"
    const known = findKnown(KNOWN_LOGINS, parts[1]) || findKnown(KNOWN_LOGINS, c.site_name);
    if (known) return known;
    return pkg && parts.length >= 2 && /^(com|org|net|io|co|app)$/.test(parts[0]) ? `https://www.${parts[1]}.${parts[0]}/` : '';
}

export function displayName(c) {
    const generic = ['sign up', 'signup', 'account', 'login', 'signin', 'register', 'home', 'portal', 'auth'];
    const n = (c.site_name || '').trim();
    if (n && !generic.includes(n.toLowerCase()) && !n.startsWith('http')) return n;
    try {
        const host = new URL(loginUrlFor(c)).hostname.replace(/^www\./, '');
        const parts = host.split('.');
        const brand = parts.length >= 2 ? parts[parts.length - 2] : host;
        return brand.charAt(0).toUpperCase() + brand.slice(1);
    } catch (e) {
        return n || 'Untitled';
    }
}

export function changeUrl(url) {
    try { return new URL(url.startsWith('http') ? url : 'https://' + url).origin + '/settings'; } catch (e) { return url; }
}

export function securityUrlFor(c) {
    const key = brandKey(displayName(c));
    const brand = brandKey((hostOf(loginUrlFor(c)).split('.').slice(-2, -1)[0]) || '');
    return [key, brand].map((k) => findKnown(SECURITY_PAGES, k)).find(Boolean) || '';
}

// Is there already a 2-step account in PassKeeper for this item? (matched by name, since the codes are stored separately)
export function matchesAccount(c, accounts) {
    const nk = brandKey(displayName(c));
    const hb = brandKey(hostOf(loginUrlFor(c)).split('.').slice(-2, -1)[0] || '');
    return (accounts || []).find((a) => {
        const ik = brandKey(a.issuer || '');
        if (ik.length < 3) return false;
        return nk === ik || hb === ik || (nk.length >= 4 && (nk.includes(ik) || ik.includes(nk))) || (hb.length >= 4 && (hb.includes(ik) || ik.includes(hb)));
    });
}

// One line under an item's name in the list
export function itemSubtitle(c) {
    switch (typeOf(c)) {
        case 'note': return 'Secure note';
        case 'card': { const d = String(c.card_number || '').replace(/\D/g, ''); return d ? `Card · •••• ${d.slice(-4)}` : 'Card'; }
        case 'identity': return c.id_email || c.id_name || 'Identity';
        default: return hostOf(loginUrlFor(c)) || 'No website';
    }
}
