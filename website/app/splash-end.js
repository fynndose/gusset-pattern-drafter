/* (Round r24) The start-up splash in a browser: the mark sewing itself together while the scripts load. It goes once the page
   has loaded (gussetSplashEnd(), from the app), SPLASH_MIN after the page's start at the earliest, fading in 0.2 s (the marks
   "gusset-ready" and "gusset-splash-gone"); a click on it skips it (and goes no further). The desktop app has a splash window
   of its own: there it is taken away before anything is drawn.
   (Round r37) A file of its own, loaded where it stood in the page: the Content-Security-Policy runs no script written into the page. */
(function () {
  var el = document.getElementById("splash"), MIN = 600, done = false;
  if (!el) return;
  if (window.desktop) { el.parentNode.removeChild(el); return; }
  function end() {
    if (done) return;
    done = true; el.className = "out";
    try { performance.mark("gusset-splash-gone"); } catch (e) {}
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 200);
  }
  el.addEventListener("pointerdown", function (e) { e.preventDefault(); e.stopPropagation(); end(); });
  // (POST8 batch 0r) asked again until SPLASH_MIN has really passed: a timer may come a fraction of a millisecond early
  window.gussetSplashEnd = function () { (function wait() { var left = MIN - performance.now(); if (left > 0) setTimeout(wait, Math.ceil(left)); else end(); })(); };
})();
