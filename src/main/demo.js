"use strict";
// Demo mode (npm run demo): a throwaway vault full of invented accounts, so anyone can look around without entering a real password.
// It lives in a temporary folder that is deleted by the operating system, and never touches a real vault.
const DEMO_PASSWORD = 'demo-password-1234';
// Typed on the lock screen (as the password, or as a 4-digit PIN), this code opens the demo instead of the real vault.
// It never unlocks anything: it only starts a separate demo process with invented data, so it is safe to show people.
const SHOWCASE_CODE = '1111';

async function seedDemo(store) {
    const now = Date.now();
    const iso = (daysAgo) => new Date(now - daysAgo * 86400000).toISOString();
    const login = (site_name, url, username, password, extra = {}) => ({ type: 'login', site_name, url, username, password, phone: '', location: '', card: '', security_keys: '', notes: '', tags: [], createdAt: iso(200), ...extra });
    const creds = [
        login('GitHub', 'github.com', 'demo-dev', 'Gh!7vQ2#xLp9$rT4mZ', { favorite: true, tags: ['Work'] }),
        login('Notion', 'notion.so', 'demo@work.example', 'tR9&kW3!bN7@cE5pV2', { favorite: true, tags: ['Work'] }),
        login('Netflix', 'netflix.com', 'family@example.com', 'password1', { tags: ['Home'] }),
        login('Amazon', 'amazon.com', 'family@example.com', 'password1', { tags: ['Home'] }),
        login('Spotify', 'spotify.com', 'demo-music', 'abc123'),
        login('Dropbox', 'dropbox.com', 'demo@example.com', 'mQ4$zX8!hY1#nB6vL3', { createdAt: iso(500), tags: ['Work'] }),
        login('Figma', 'figma.com', 'design@work.example', 'Zk2!pL9@wR6#tY3mQ8', { tags: ['Work'] }),
        login('Ubisoft', 'account.ubisoft.com', 'player-one', 'Ub7#nV3!kP9$xR2eT5', { tags: ['Games'] }),
        login('Facebook', 'android://hash@com.facebook.katana/', 'demo@example.com', 'Fb5!mT8#qW2$jL7nZ4'),
        login('Reddit', 'reddit.com', 'demo_redditor', 'Rd8@yH3!cK6#sV1pN9', { tags: ['Home'] }),
        login('LinkedIn', 'linkedin.com', 'demo@work.example', 'Ln4#bT7!gM2$wQ9xE5', { createdAt: iso(60), tags: ['Work'] }),
        login('PayPal', 'paypal.com', 'demo@example.com', 'Pp3!zJ6@hD8#uF1kR7', { favorite: true, tags: ['Finance'] }),
        login('Steam', 'steampowered.com', 'demo_gamer', 'qwerty123', { tags: ['Games'] }),
        login('Old router login', '192.168.0.1', 'admin', 'admin', { createdAt: iso(1200), tags: ['Home'] }),
        { type: 'card', site_name: 'Everyday card', card_holder: 'A. DEMO', card_number: '4111 1111 1111 1111', card_exp: '12/29', card_cvv: '123', notes: '', tags: ['Finance'], createdAt: iso(90) },
        { type: 'note', site_name: 'Wi-Fi at home', notes: 'Network: DemoNet\nPassword: correct-horse-battery-staple\nRouter admin: 192.168.0.1', tags: ['Home'], createdAt: iso(40) },
        { type: 'identity', site_name: 'Personal details', id_name: 'Alex Demo', id_email: 'demo@example.com', id_phone: '+1 555 0100', id_address: '1 Example Street, Sample City', tags: [], createdAt: iso(10) }
    ];
    await store.createProfile({ name: 'Demo', password: DEMO_PASSWORD, credentials: creds });
    store.setAuthenticators([
        { id: 'demo-1', issuer: 'GitHub', account: 'demo-dev', secret: 'JBSWY3DPEHPK3PXP', algorithm: 'SHA1', digits: 6, period: 30, addedAt: iso(30) },
        { id: 'demo-2', issuer: 'Microsoft', account: 'demo@outlook.example', secret: 'KRSXG5CTMVRXEZLUKN2XAZLSKRSXG5CT', algorithm: 'SHA1', digits: 6, period: 30, addedAt: iso(20) },
        { id: 'demo-3', issuer: 'Ubisoft', account: 'player-one', secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', algorithm: 'SHA1', digits: 6, period: 30, addedAt: iso(10) },
        { id: 'demo-4', issuer: 'PayPal', account: 'demo@example.com', secret: 'MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U', algorithm: 'SHA1', digits: 6, period: 30, addedAt: iso(8) },
        { id: 'demo-5', issuer: 'Reddit', account: 'demo_redditor', secret: 'NBSWY3DPEB3W64TMMQQQ====', algorithm: 'SHA1', digits: 6, period: 30, addedAt: iso(5) }
    ]);
    store.setAllWithTrash(creds, [{ item: login('Old forum account', 'forum.example.com', 'olduser', 'oldpass-1234', { createdAt: iso(900) }), deletedAt: iso(3) }]);
    // a little history, so the Security activity list has something to show
    store.addLog('profile-created', 'demo');
    store.addLog('import', '9 from Chrome');
    store.addLog('breach-check');
    store.addLog('backup', 'automatic (scheduled)');
    store.addLog('unlock', 'password');
    store.lock();
}

module.exports = { seedDemo, DEMO_PASSWORD, SHOWCASE_CODE };
