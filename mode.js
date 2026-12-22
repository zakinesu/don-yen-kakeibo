/* mode.js — runs in <head> so the saved colour mode is applied before first paint. White is the default. */
try {
  if (JSON.parse(localStorage.getItem('kk:mode')) === 'dark') document.documentElement.setAttribute('data-mode', 'dark');
} catch (e) { /* storage unavailable: stay light */ }
