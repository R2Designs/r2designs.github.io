// Google Analytics for Arc. Loaded by every page; the game calls window.track(name, details).
// It runs only on the live addresses, never while developing. It never sends names, room codes or sign-in codes:
// addresses are cut down to the page plus campaign tags before anything leaves the browser.
(function () {
  var ID = 'G-YCPYL8B1KE', on = /^(cokoo\.in|r2designs\.github\.io)$/.test(location.hostname);
  window.track = function (name, details) { if (on) try { gtag('event', name, details || {}); } catch (e) {} };
  if (!on) return;
  window.dataLayer = window.dataLayer || []; window.gtag = function () { dataLayer.push(arguments); };
  var no = { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };
  // Europe, the UK and Switzerland need consent before cookies, so visits from there are counted without them.
  gtag('consent', 'default', Object.assign({ analytics_storage: 'denied', region: 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB CH'.split(' ') }, no));
  gtag('consent', 'default', Object.assign({ analytics_storage: 'granted' }, no));
  var from = new URLSearchParams(location.search), keep = new URLSearchParams();
  from.forEach(function (v, k) { if (/^utm_[a-z_]+$/.test(k)) keep.set(k, v); });
  var set = { page_location: location.origin + location.pathname + (keep.size ? '?' + keep : ''), page_referrer: document.referrer.split(/[?#]/)[0], allow_google_signals: false, allow_ad_personalization_signals: false };
  if (from.has('code')) set.ignore_referrer = 'true'; // coming back from Google sign-in is not a new visit
  gtag('js', new Date()); gtag('config', ID, set);
  var s = document.createElement('script'); s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID; document.head.appendChild(s);
})();
