// Service worker de todos os apps do site (dieta/, treino/...).
// Só guarda arquivos do próprio site (HTML, JS, CSS, ícones). Nunca guarda nada da API do GitHub.
// Rede primeiro: com conexão, sempre a versão nova; sem conexão, a última cópia.
<<<<<<< Updated upstream
const CACHE = "saude-app-v36";
=======
const CACHE = "saude-app-v35";
>>>>>>> Stashed changes

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (e) => {
  if (e.data?.tipo !== "precache") return;
  const urls = (e.data.urls || []).filter((u) => new URL(u).origin === self.location.origin);
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(urls.map((u) => c.add(new Request(u, { cache: "reload" })).catch(() => {})))));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.includes("/__")) return;
  e.respondWith((async () => {
    try {
      const r = await fetch(req, { cache: "no-cache" });
      if (r.ok && r.type === "basic") {
        const c = await caches.open(CACHE);
        await c.put(req, r.clone());
      }
      return r;
    } catch {
      const c = await caches.open(CACHE);
      return (await c.match(req, { ignoreSearch: true })) || (req.mode === "navigate" && (await c.match(new URL("./", req.url).href))) || Response.error();
    }
  })());
});
