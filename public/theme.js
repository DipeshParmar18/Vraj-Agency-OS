// Runs before the page draws, so there is no flash of the wrong theme.
(function () {
  var t = null;
  try { t = localStorage.getItem('theme'); } catch (e) { /* storage is blocked */ }
  if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
})();
