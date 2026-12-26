/*
 * Cache the static checklist files so a previously opened site still works
 * offline, including a cold start on a phone.
 */
const CACHE = "checklist-offline-v1";
const PRECACHE = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon.svg",
  "./llms.txt",
  "./lib/css/base.css",
  "./lib/css/checklist.css",
  "./lib/js/checklist.js",
  "./lib/js/register-sw.js",
  "./lib/fonts/open-sans-latin.woff2",
  "./examples/cleaning-checklist/checklist.html",
  "./examples/cleaning-checklist/checklist.txt",
  "./examples/cleaning-checklist/questions.json",
  "./examples/cleaning-checklist/tasks.json",
  "./examples/cleaning-checklist/presets.json",
  "./examples/hotel-checkout-checklist/checklist.html",
  "./examples/hotel-checkout-checklist/checklist.txt",
  "./examples/hotel-checkout-checklist/questions.json",
  "./examples/hotel-checkout-checklist/tasks.json",
  "./examples/jira-release-checklist/checklist.html",
  "./examples/jira-release-checklist/checklist.txt",
  "./examples/jira-release-checklist/questions.json",
  "./examples/jira-release-checklist/tasks.json",
  "./examples/moving-checklist/checklist.html",
  "./examples/moving-checklist/checklist.txt",
  "./examples/moving-checklist/questions.json",
  "./examples/moving-checklist/tasks.json",
  "./examples/stretch-checklist/checklist.html",
  "./examples/stretch-checklist/checklist.txt",
  "./examples/stretch-checklist/questions.json",
  "./examples/stretch-checklist/tasks.json",
  "./examples/travel-checklist/checklist.html",
  "./examples/travel-checklist/checklist.txt",
  "./examples/travel-checklist/questions.json",
  "./examples/travel-checklist/tasks.json",
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(PRECACHE);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (key) {
          return key !== CACHE;
        }).map(function (key) {
          return caches.delete(key);
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function cachedResponse(request) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(request).then(function (exact) {
      if (exact) {
        return exact;
      }
      return cache.match(request, { ignoreSearch: true });
    });
  });
}

function remember(request, response) {
  if (!response || !response.ok || response.type !== "basic") {
    return response;
  }
  const copy = response.clone();
  const url = new URL(request.url);
  const stored = url.search ? new Request(url.origin + url.pathname) : request;
  caches.open(CACHE).then(function (cache) {
    cache.put(stored, copy);
  });
  return response;
}

function offlineFallback(request, cached) {
  if (cached) {
    return cached;
  }
  if (request.mode === "navigate") {
    return cachedResponse(new URL("./index.html", self.location).href);
  }
  return Response.error();
}

self.addEventListener("fetch", function (event) {
  const request = event.request;
  if (request.method !== "GET") {
    return;
  }
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    cachedResponse(request).then(function (cached) {
      const fetched = fetch(request)
        .then(function (response) {
          return remember(request, response);
        })
        .catch(function () {
          return offlineFallback(request, cached);
        });
      return cached || fetched;
    })
  );
});
