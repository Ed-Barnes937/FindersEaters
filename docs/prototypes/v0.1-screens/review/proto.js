// Prototype helpers (#84): URL state and theme. Not app code.
// ?state=<name> picks the state; ?theme=dark or ?theme=light forces a theme
// (default follows the system, as tokens.css does).
(function () {
  var params = new URLSearchParams(location.search);
  var theme = params.get('theme');
  window.PROTO = { state: params.get('state'), theme: theme };
  if (theme !== 'dark' && theme !== 'light') return;
  // The tokens are inlined verbatim, so their dark block is a
  // @media (prefers-color-scheme: dark) rule. Force it on or off without
  // touching any value: copy its inner rules out unconditionally, or delete it.
  var tokens = document.getElementById('tokens');
  var sheet = tokens && tokens.sheet;
  if (!sheet) return;
  for (var i = sheet.cssRules.length - 1; i >= 0; i--) {
    var rule = sheet.cssRules[i];
    if (!rule.media || !/prefers-color-scheme:\s*dark/.test(rule.media.mediaText)) continue;
    var inner = Array.prototype.map.call(rule.cssRules, function (r) { return r.cssText; });
    sheet.deleteRule(i);
    if (theme === 'dark') inner.forEach(function (css) { sheet.insertRule(css, sheet.cssRules.length); });
  }
  document.documentElement.style.colorScheme = theme;
})();

// Inline icons, drawn with currentColor so they take the token colour of their context.
window.ICON = {
  back: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  next: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 3l5 5-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  tick: '<svg width="16" height="16" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M2.5 7.5l3 3 6-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  tickSm: '<svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M2.5 7.5l3 3 6-7" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  x: '<svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  info: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.5"/><path d="M8 7.2v4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="4.9" r="1" fill="currentColor"/></svg>',
  pencil: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 13l.6-2.9L10.8 3a1.4 1.4 0 012 0l.2.2a1.4 1.4 0 010 2L5.9 12.4 3 13z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  down: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  heart: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 16.5s-6-3.7-6-8.2A3.3 3.3 0 0110 6.4a3.3 3.3 0 016 1.9c0 4.5-6 8.2-6 8.2z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  more: '<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="10" cy="4.5" r="1.6"/><circle cx="10" cy="10" r="1.6"/><circle cx="10" cy="15.5" r="1.6"/></svg>'
};

window.esc = function (s) {
  return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
};
