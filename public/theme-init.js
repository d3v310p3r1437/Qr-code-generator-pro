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
  root.style.colorScheme = theme;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#14172A' : '#1E2672');
})();
