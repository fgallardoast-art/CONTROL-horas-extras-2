/*
 * CONTROL HORAS EXTRAS JAVIER CORTES 2.0
 * ARCHIVO: sw.js
 * SERVICE WORKER - VERSION 1.2
 *
 * FUNCIONAMIENTO OFFLINE
 * COMPATIBLE CON APP 1.2
 * VALIDACION API DE PRUEBAS
 * SIN ACCESO A GOOGLE SHEETS
 * CONSERVACION DE INDEXEDDB
 */

"use strict";

const VERSION_SW = "1.2";

const CACHE_NAME =
  "control-horas-extras-v" + VERSION_SW;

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

  event.waitUntil(instalarCache());

});

async function instalarCache() {

  const cache = await caches.open(CACHE_NAME);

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

  /*
   * La nueva version solamente se activa
   * si todos los archivos se descargan.
   */

  await cache.addAll(solicitudes);

  await self.skipWaiting();

}


/* =========================================
   ACTIVACION
========================================= */

self.addEventListener("activate", function(event) {

  event.waitUntil(activarVersion());

});

async function activarVersion() {

  const nombres = await caches.keys();

  await Promise.all(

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

  /*
   * No se elimina IndexedDB.
   * Las marcaciones locales se conservan.
   */

  await self.clients.claim();

}


/* =========================================
   CONTROL DE SOLICITUDES
========================================= */

self.addEventListener("fetch", function(event) {

  const solicitud = event.request;

  /*
   * No interceptar solicitudes POST.
   * La API responde directamente.
   */

  if (solicitud.method !== "GET") {
    return;
  }

  const url = new URL(solicitud.url);

  /*
   * No interceptar Google Apps Script,
   * Google Maps ni servicios externos.
   */

  if (url.origin !== self.location.origin) {
    return;
  }

  /*
   * Normalizar parametros adicionales.
   * Permite abrir la aplicacion offline
   * aunque el enlace tenga parametros.
   */

  const urlNormalizada = new URL(url.href);

  urlNormalizada.search = "";
  urlNormalizada.hash = "";

  const claveCache = urlNormalizada.href;

  if (!ARCHIVOS_PERMITIDOS.has(claveCache)) {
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

    /*
     * Con internet se consulta primero
     * la version disponible en GitHub.
     */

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

    /*
     * Si GitHub devuelve un error,
     * se utiliza la copia local.
     */

    const guardado = await cache.match(
      claveCache
    );

    return guardado || respuesta;

  } catch (errorRed) {

    /*
     * Sin internet se utiliza
     * la version almacenada.
     */

    const guardado = await cache.match(
      claveCache
    );

    if (guardado) {

      return guardado;

    }

    /*
     * Respaldo para la pagina principal.
     */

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
