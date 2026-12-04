// Runs before the stylesheet and the app, so the first paint already uses the right theme
// (no flash of the light theme for dark-mode users). A separate file rather than an inline
// script, because the Content Security Policy only allows scripts from this site.
// Must match THEME_STORAGE_KEY and resolveTheme in src/utils/theme.js.
(function () {
  var preference = 'system';
  try {
    var saved = window.localStorage.getItem('equipshare.theme');
    if (saved === 'light' || saved === 'dark' || saved === 'system') preference = saved;
  } catch {
    // Storage blocked (private mode, disabled site data): follow the device.
  }
  var dark = preference === 'dark'
    || (preference === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}());
