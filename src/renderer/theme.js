/* Pick the theme before the first paint so there is no flash. Light is the default. */
(function () {
    var pref = 'light';
    try { pref = localStorage.getItem('pk-theme') || 'light'; } catch (e) { /* storage unavailable */ }
    var dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
