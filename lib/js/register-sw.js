/*
 * Register the offline worker from the site root so nested checklist pages
 * and a GitHub Pages subdirectory share one cache.
 */
(function () {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) {
    return;
  }

  function siteRootUrl() {
    var path = window.location.pathname;
    var marker = "/examples/";
    var at = path.indexOf(marker);
    var rootPath = at === -1 ? path.replace(/[^/]*$/, "") : path.slice(0, at + 1);
    return new URL(rootPath, window.location.origin);
  }

  function register() {
    var root = siteRootUrl();
    navigator.serviceWorker
      .register(new URL("sw.js", root), { scope: root.pathname })
      .catch(function () {
        // The checklist still works if the worker cannot be registered.
      });
  }

  if (document.readyState === "complete") {
    register();
  } else {
    window.addEventListener("load", register);
  }
})();
