const CACHE_NAME = "homework-web-shell-v2";
const ROOT = "/homework-web/";

// A first visit loads the entry script before a new worker controls the page.
// Cache the exact hashed JS/CSS referenced by the HTML before publishing it as
// the offline fallback. Don't replace a usable copy with an incomplete update.
async function saveShell(response) {
  if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) return;
  const html = await response.clone().text();
  const assets = [...html.matchAll(/(?:src|href)="(\/homework-web\/assets\/[^"]+\.(?:js|css))"/g)].map(match=>match[1]);
  if (!assets.length) return;
  const cache = await caches.open(CACHE_NAME);
  const missing = [];
  for (const asset of assets) if (!await cache.match(asset)) missing.push(asset);
  if (missing.length) await cache.addAll(missing);
  await cache.put(ROOT,response);
}

self.addEventListener("install", event => {
  event.waitUntil((async()=>{
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll([ROOT+"manifest.webmanifest",ROOT+"pwa-icon.svg"]);
    await saveShell(await fetch(ROOT,{cache:"no-cache"}));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async()=>{
    await caches.delete("homework-web-shell-v1");
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method!=="GET" || url.origin!==self.location.origin || !url.pathname.startsWith(ROOT)) return;
  const navigation = event.request.mode==="navigate";
  const network = fetch(event.request);
  if (navigation) event.waitUntil(network.then(r=>saveShell(r.clone())).catch(()=>{}));
  event.respondWith(network.catch(async()=>{
    const cache = await caches.open(CACHE_NAME);
    return await cache.match(navigation ? ROOT : event.request, {ignoreVary:true}) || Response.error();
  }));
});
