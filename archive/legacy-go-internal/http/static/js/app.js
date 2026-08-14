/* GlowGo app JS: toasts, sheets, tz, glow burst, htmx hooks */
(function () {
  'use strict';

  // toast helper
  window.ggToast = function (msg, ms) {
    var t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove('show'); }, ms || 2600);
  };

  // auto-dismiss flash toast
  var flash = document.getElementById('flash-toast');
  if (flash) {
    setTimeout(function () { flash.classList.remove('show'); }, 3800);
  }

  // glow burst on success pages (booking complete etc.)
  var burstEl = document.querySelector('[data-glow-burst]');
  if (burstEl) burstEl.classList.add('glow-burst');

  // htmx error handling
  document.addEventListener('htmx:responseError', function (evt) {
    var txt = evt.detail.xhr.responseText || 'Something went wrong';
    window.ggToast(txt.slice(0, 140), 4000);
  });

  // confirm helper for dangerous forms
  window.ggConfirm = function (msg) { return window.confirm(msg); };
})();
