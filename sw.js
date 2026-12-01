/*
 * CONTROL HORAS EXTRAS JAVIER CORTES 2.0
 * ARCHIVO: sw.js
 * SERVICE WORKER - VERSION 1.1
 *
 * FUNCIONAMIENTO OFFLINE
 * SIN ACCESO A GOOGLE SHEETS
 */

"use strict";

const CACHE_NAME = "control-horas-extras-v1.1";

const ARCHIVOS_OFFLINE = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json"
];

const URL_INICIO = new URL(
  "./index.html",
  self.registration.scope
).href;

const ARCHIVOS_PERMITIDOS = new Set(
  ARCHIVOS_OFFLINE.map(function(archivo) {
    return new URL(
      archivo,
      self.registration.scope
    ).href;
  })
);


/* =========================================
   INSTALACION
========================================= */

self.addEventListener("install", function(event) {

  event.waitUntil(

    caches.open(CACHE_NAME)

      .then(function(cache) {

        const solicitudes = ARCHIVOS_OFFLINE.map(
          function(archivo) {

            return new Request(
              new URL(
                archivo,
                self.registration.scope
              ).href,
              { cache: "reload" }
            );

          }
        );

        return cache.addAll(solicitudes);

      })

      .then(function() {

        return self.skipWaiting();

      })

  );

});


/* =========================================
   ACTIVACION
========================================= */

self.addEventListener("activate", function(event) {

  event.waitUntil(

    caches.keys()

      .then(function(nombres) {

        return Promise.all(

          nombres.map(function(nombre) {

            if (
              nombre.startsWith(
                "control-horas-extras-"
              ) &&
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


/* =========================================
   FUNCIONAMIENTO OFFLINE
========================================= */

self.addEventListener("fetch", function(event) {

  const solicitud = event.request;

  if (solicitud.method !== "GET") {
    return;
  }

  const url = new URL(solicitud.url);

  /*
   * No interceptar solicitudes externas.
   * La API debe responder directamente.
   */

  if (url.origin !== self.location.origin) {
    return;
  }

  /*
   * Normalizar parametros adicionales.
   */

  const urlNormalizada = new URL(url.href);

  urlNormalizada.search = "";
  urlNormalizada.hash = "";

  const claveCache = urlNormalizada.href;

  if (
    !ARCHIVOS_PERMITIDOS.has(claveCache)
  ) {
    return;
  }

  event.respondWith(

    responderSolicitud(
      solicitud,
      claveCache
    )

  );

});


/* =========================================
   RESPUESTA ONLINE Y OFFLINE
========================================= */

async function responderSolicitud(
  solicitud,
  claveCache
) {

  const cache = await caches.open(
    CACHE_NAME
  );

  try {

    const respuesta = await fetch(
      solicitud,
      { cache: "no-cache" }
    );

    if (respuesta.ok) {

      try {

        await cache.put(
          claveCache,
          respuesta.clone()
        );

      } catch (errorCache) {

        console.warn(
          "No se pudo actualizar cache:",
          errorCache
        );

      }

      return respuesta;

    }

    const guardado = await cache.match(
      claveCache
    );

    return guardado || respuesta;

  } catch (errorRed) {

    const guardado = await cache.match(
      claveCache
    );

    if (guardado) {

      return guardado;

    }

    if (solicitud.mode === "navigate") {

      const inicio = await cache.match(
        URL_INICIO
      );

      if (inicio) {

        return inicio;

      }

    }

    return Response.error();

  }

}
