/*
 * Runs before the page is drawn, so dark mode never flashes white.
 * Same rules as lib/theme.ts (resolveTheme / applyTheme); keep them in step.
 */
(function () {
  var theme = 'light';
  try {
    var pref = localStorage.getItem('qr-theme');
    var dark = pref === 'dark' || (pref !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark && !/^\/p\//i.test(location.pathname)) theme = 'dark';
  } catch {
    /* storage blocked: light */
  }
  var root = document.documentElement;
  root.setAttribute('data-theme', theme);
  // Loading screen (index.html #boot): pages reached by scanning a code keep the small mark;
  // everything else is the app and opens on the big indigo mark. Same paths as lib/routes.ts.
  var scanned = /^\/(?:(?:p|view|c|e|a|m|f|g|secure)\/|qr-error\/?$)/i.test(location.pathname);
  root.setAttribute('data-boot', scanned ? 'public' : 'app');
  root.style.colorScheme = theme;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#14172A' : '#1E2672');
})();
