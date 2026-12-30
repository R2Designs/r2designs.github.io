// Google Analytics for Arc. Loaded by every page; the game calls window.track(name, details).
// It runs only on the live addresses, never while developing. It never sends names, room codes or sign-in codes.
// Google's script reports whatever is in the address bar, so it is loaded only once the game has taken those codes out.
(function () {
  var ID = 'G-YCPYL8B1KE', on = /^(cokoo\.in|r2designs\.github\.io)$/.test(location.hostname);
  window.track = function (name, details) { if (on) try { gtag('event', name, details || {}); } catch (e) {} };
  if (!on) return;
  window.dataLayer = window.dataLayer || []; window.gtag = function () { dataLayer.push(arguments); };
  var no = { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };
  // Europe, the UK and Switzerland need consent before cookies, so visits from there are counted without them.
  gtag('consent', 'default', Object.assign({ analytics_storage: 'denied', region: 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB CH'.split(' ') }, no));
  gtag('consent', 'default', Object.assign({ analytics_storage: 'granted' }, no));
  gtag('js', new Date()); gtag('config', ID, { allow_google_signals: false, allow_ad_personalization_signals: false });
  var SECRET = ['room', 'code', 'error', 'error_code', 'error_description', 'state', 'sb_flow_id'], tries = 0;
  (function load() {
    var u = new URL(location.href), dirty = u.hash.length > 1 || SECRET.some(function (k) { return u.searchParams.has(k); });
    if (dirty && tries++ < 100) return setTimeout(load, 100); // sign-in needs a moment to use its code
    if (dirty) { SECRET.forEach(function (k) { u.searchParams.delete(k); }); u.hash = ''; history.replaceState(history.state, '', u); }
    var s = document.createElement('script'); s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID; document.head.appendChild(s);
  })();
})();
