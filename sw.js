/* Service worker — QAQC Paneles
   Cachea el "app shell" para que el formulario abra y funcione sin conexión
   en el celular/tablet del inspector después de la primera visita.
   Sube CACHE_NAME cada vez que cambies index.html/manifest/iconos para forzar
   que los dispositivos ya instalados recojan la versión nueva. */

const CACHE_NAME = "qaqc-paneles-v34";

const APP_SHELL = [
  "./",
  "./index.html",
  "./app.js",
  "./manifest.json",
  "./fonts/wqy-zenhei-subset.b64.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  // SheetJS (cdnjs) y otras librerías externas de terceros: dejar pasar sin interceptar,
  // para no interferir con la carga diferida de la exportación/importación de Excel.
  if (req.url.indexOf("cdnjs.cloudflare.com") !== -1) return;

  const url = new URL(req.url);
  const propio = url.origin === self.location.origin;

  // v3.6.3: los archivos que cambian en cada versión (la página y el código) se piden
  // SIEMPRE a la red primero, con un tope de espera corto. Así, apenas el celular tenga
  // señal, el inspector abre la versión nueva sin tener que tocar nada. Si no hay señal
  // (en la mina) o la red tarda, se usa la copia guardada y la app abre igual de rápido.
  const esVersionado = propio && (req.mode === "navigate"
    || /\/(index\.html|app\.js|manifest\.json)$/.test(url.pathname) || url.pathname.endsWith("/"));

  if (esVersionado) {
    event.respondWith(redPrimero(req, 2500));
    return;
  }

  if (propio) {
    // Tipografías, iconos: no cambian entre versiones -> caché primero (abre al instante).
    event.respondWith(
      caches.match(req).then((cached) => {
        const network = fetch(req)
          .then((res) => {
            caches.open(CACHE_NAME).then((cache) => cache.put(req, res.clone()));
            return res;
          })
          .catch(() => cached);
        return cached || network;
      })
    );
  } else {
    // Origen externo (Google Fonts): red primero; si no hay conexión, usa lo cacheado
    // de una visita anterior. Si nunca se cacheó, la tipografía cae a la del sistema.
    event.respondWith(
      fetch(req)
        .then((res) => {
          caches.open(CACHE_NAME).then((cache) => cache.put(req, res.clone()));
          return res;
        })
        .catch(() => caches.match(req))
    );
  }
});

// Red primero con tope de espera: si la red responde a tiempo, esa respuesta se usa y se
// guarda; si tarda más de "ms" o falla, se responde con la copia guardada (y la respuesta
// de red, si llega después, queda guardada para la próxima vez).
function redPrimero(req, ms) {
  return new Promise((resolve) => {
    let resuelto = false;
    const responderDeCache = () =>
      caches.match(req).then((c) => c || caches.match("./index.html")).then((c) => resolve(c || Response.error()));

    const temporizador = setTimeout(() => {
      if (resuelto) return;
      resuelto = true;
      responderDeCache();
    }, ms);

    fetch(req).then((res) => {
      const copia = res.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(req.mode === "navigate" ? "./index.html" : req, copia));
      if (resuelto) return;                 // ya se respondió del caché: la copia queda para la próxima
      resuelto = true; clearTimeout(temporizador);
      resolve(res);
    }).catch(() => {
      if (resuelto) return;
      resuelto = true; clearTimeout(temporizador);
      responderDeCache();
    });
  });
}
