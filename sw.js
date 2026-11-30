/*
 * CONTROL HORAS EXTRAS 2.0
 * SERVICE WORKER - VERSION 1.0
 */

const CACHE_NAME = "control-horas-extras-v1";

const ARCHIVOS_OFFLINE = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json"
];

// INSTALACION

self.addEventListener("install", function(event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function(cache) {
        return cache.addAll(ARCHIVOS_OFFLINE);
      })
      .then(function() {
        return self.skipWaiting();
      })
  );
});

// ACTIVACION

self.addEventListener("activate", function(event) {
  event.waitUntil(
    caches.keys()
      .then(function(nombres) {
        return Promise.all(
          nombres.map(function(nombre) {
            if (
              nombre.startsWith("control-horas-extras-") &&
              nombre !== CACHE_NAME
            ) {
              return caches.delete(nombre);
            }
          })
        );
      })
      .then(function() {
        return self.clients.claim();
      })
  );
});

// FUNCIONAMIENTO SIN INTERNET

self.addEventListener("fetch", function(event) {

  const solicitud = event.request;

  if (solicitud.method !== "GET") {
    return;
  }

  const url = new URL(solicitud.url);

  if (url.origin !== self.location.origin) {
    return;
  }

  const archivosPermitidos = ARCHIVOS_OFFLINE.map(
    function(archivo) {
      return new URL(
        archivo,
        self.registration.scope
      ).href;
    }
  );

  if (!archivosPermitidos.includes(url.href)) {
    return;
  }

  event.respondWith(
    fetch(solicitud)
      .then(function(respuesta) {

        if (respuesta.ok) {
          const copia = respuesta.clone();

          return caches.open(CACHE_NAME)
            .then(function(cache) {
              return cache.put(solicitud, copia);
            })
            .catch(function() {})
            .then(function() {
              return respuesta;
            });
        }

        return respuesta;
      })
      .catch(function() {
        return caches.match(solicitud)
          .then(function(guardado) {

            if (guardado) {
              return guardado;
            }

            if (solicitud.mode === "navigate") {
              return caches.match("./index.html");
            }

            return Response.error();
          });
      })
  );
});
