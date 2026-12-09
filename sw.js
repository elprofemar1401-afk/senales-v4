/* Service worker: app sin conexión, revisión periódica de la señal y notificaciones. */
importScripts("v4.js");
const VERSION = "senales-v4-3";
const ARCHIVOS = ["./", "index.html", "v4.js", "manifest.webmanifest", "icono-192.png", "icono-512.png", "apple-touch-icon.png"];

self.addEventListener("install", e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS))); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("senales-v4-") && k !== VERSION).map(k => caches.delete(k)))));
  self.clients.claim();
});
// archivos propios: red primero (para recibir mejoras) y copia guardada si no hay conexión
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(VERSION).then(c => c.put(e.request, cp)); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match("index.html"))));
});

async function revisar() {
  const r = await V4.calcular();
  const alerta = await V4.revisarCambio(r);
  if (alerta) {
    await self.registration.showNotification(alerta.titulo, { body: alerta.cuerpo, icon: "icono-192.png", badge: "icono-192.png", tag: "v4-cierre", renotify: true });
    const log = (await V4.leer("alertas")) || []; log.unshift({ t: Date.now(), ...alerta }); await V4.guardar("alertas", log.slice(0, 50));
  }
}
self.addEventListener("periodicsync", e => { if (e.tag === "senales-v4") e.waitUntil(revisar().catch(() => {})); });
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(cs => cs.length ? cs[0].focus() : self.clients.openWindow("./")));
});
