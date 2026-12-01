/*
 * CONTROL HORAS EXTRAS JAVIER CORTES 2.0
 * ARCHIVO: app.js
 * VERSION PWA: 1.1
 *
 * CONEXION API DE PRUEBAS
 * FUNCIONAMIENTO OFFLINE
 * SIN ESCRITURA EN GOOGLE SHEETS
 */

"use strict";

const CONFIG = Object.freeze({
  VERSION: "1.1",
  BD_NOMBRE: "control-horas-pwa-2",
  BD_VERSION: 1,
  ALMACEN: "marcaciones",
  MAX_DESCRIPCION: 500,
  ZONA_HORARIA: "America/Santiago",
  GPS_TIMEOUT: 20000,
  API_TIMEOUT: 30000,
  API_INTERVALO: 60000,
  MODO_PRUEBA: true,
  API_URL: "https://script.google.com/macros/s/AKfycbx92kA8a30W_1YG9slxEPbuH3ORCfuszPYqK0uRjNrUfVpS1xROr_VYBx3KaUo3w_-p/exec"
});

const TIPOS = [
  "SALIDA DE CASA",
  "LLEGADA A FAENA",
  "SALIDA DE FAENA",
  "LLEGADA A CASA"
];

const ESTADOS_RECORRIDO = [
  "En domicilio - listo para iniciar recorrido",
  "En traslado hacia faena",
  "En faena - realizando actividades",
  "En traslado hacia domicilio"
];

let baseLocal = null;
let usuarioActual = null;
let marcacionEnProceso = false;
let generacionSesion = 0;

let servidorConectado = false;
let controladorAPI = null;
let generacionAPI = 0;

function el(id) {
  return document.getElementById(id);
}

function mensaje(id, texto, clase) {
  const elemento = el(id);

  elemento.textContent = texto;
  elemento.className = clase || "estado";
}

function generarId() {

  if (
    window.crypto &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }

  if (window.crypto && crypto.getRandomValues) {

    const bytes = new Uint8Array(16);

    crypto.getRandomValues(bytes);

    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;

    const hex = Array.from(bytes).map(function(n) {
      return n.toString(16).padStart(2, "0");
    });

    return (
      hex.slice(0, 4).join("") + "-" +
      hex.slice(4, 6).join("") + "-" +
      hex.slice(6, 8).join("") + "-" +
      hex.slice(8, 10).join("") + "-" +
      hex.slice(10, 16).join("")
    );
  }

  throw new Error(
    "No se pudo generar un identificador seguro."
  );
}


/* =========================================
   ALMACENAMIENTO LOCAL
========================================= */

function abrirBaseLocal() {

  return new Promise(function(resolve, reject) {

    if (!window.indexedDB) {
      reject(new Error("IndexedDB no disponible."));
      return;
    }

    const solicitud = indexedDB.open(
      CONFIG.BD_NOMBRE,
      CONFIG.BD_VERSION
    );

    solicitud.onupgradeneeded = function(evento) {

      const db = evento.target.result;

      if (!db.objectStoreNames.contains(CONFIG.ALMACEN)) {

        const almacen = db.createObjectStore(
          CONFIG.ALMACEN,
          { keyPath: "id" }
        );

        almacen.createIndex(
          "rut",
          "rut",
          { unique: false }
        );

        almacen.createIndex(
          "fechaHora",
          "fechaHora",
          { unique: false }
        );
      }
    };

    solicitud.onsuccess = function() {
      resolve(solicitud.result);
    };

    solicitud.onerror = function() {
      reject(
        solicitud.error ||
        new Error("Error de almacenamiento.")
      );
    };

    solicitud.onblocked = function() {
      reject(new Error("Base local bloqueada."));
    };

  });
}

function guardarRegistro(registro) {

  return new Promise(function(resolve, reject) {

    if (!baseLocal) {
      reject(new Error("Base local no disponible."));
      return;
    }

    const tx = baseLocal.transaction(
      CONFIG.ALMACEN,
      "readwrite"
    );

    tx.objectStore(CONFIG.ALMACEN).add(registro);

    tx.oncomplete = function() {
      resolve(registro);
    };

    tx.onerror = function() {
      reject(
        tx.error ||
        new Error("No se pudo guardar.")
      );
    };

    tx.onabort = function() {
      reject(new Error("Guardado cancelado."));
    };

  });
}

function obtenerRegistros(rut) {

  return new Promise(function(resolve, reject) {

    if (!baseLocal || !rut) {
      reject(new Error("Almacenamiento no disponible."));
      return;
    }

    const tx = baseLocal.transaction(
      CONFIG.ALMACEN,
      "readonly"
    );

    const solicitud = tx
      .objectStore(CONFIG.ALMACEN)
      .index("rut")
      .getAll(rut);

    solicitud.onsuccess = function() {
      resolve(solicitud.result || []);
    };

    solicitud.onerror = function() {
      reject(
        solicitud.error ||
        new Error("Error al consultar registros.")
      );
    };

    tx.onabort = function() {
      reject(new Error("Consulta local cancelada."));
    };

  });
}


/* =========================================
   CONEXION A INTERNET
========================================= */

function actualizarConexion() {

  if (navigator.onLine) {

    mensaje(
      "estadoConexion",
      "CONEXION DETECTADA",
      "correcto"
    );

  } else {

    mensaje(
      "estadoConexion",
      "SIN CONEXION A INTERNET",
      "pendiente"
    );

  }
}


/* =========================================
   CONEXION API DE PRUEBAS
========================================= */

function cancelarConsultaAPI() {

  generacionAPI++;

  if (controladorAPI) {
    controladorAPI.abort();
    controladorAPI = null;
  }

  servidorConectado = false;
}

function verificarRespuestaAPI(datos) {

  return (
    datos &&
    datos.correcto === true &&
    datos.servicio === "CONTROL HORAS EXTRAS API PRUEBAS" &&
    datos.servidor === "CONECTADO" &&
    datos.modo === "SOLO_PRUEBA" &&
    datos.baseDatosConectada === false &&
    datos.escrituraReal === false &&
    datos.guardadosEnSheets === 0
  );
}

async function verificarServidor() {

  actualizarConexion();

  if (!navigator.onLine) {

    cancelarConsultaAPI();

    mensaje(
      "estadoServidor",
      "SERVIDOR SIN CONEXION - MODO OFFLINE",
      "pendiente"
    );

    return false;
  }

  if (controladorAPI) {
    return false;
  }

  const generacion = ++generacionAPI;

  const controlador = new AbortController();

  controladorAPI = controlador;

  servidorConectado = false;

  mensaje(
    "estadoServidor",
    "VERIFICANDO SERVIDOR DE PRUEBAS...",
    "estado"
  );

  const tiempo = setTimeout(function() {
    controlador.abort();
  }, CONFIG.API_TIMEOUT);

  try {

    const url = new URL(CONFIG.API_URL);

    url.searchParams.set("accion", "PING");

    const respuesta = await fetch(url.href, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      redirect: "follow",
      cache: "no-store",
      signal: controlador.signal
    });

    if (!respuesta.ok) {
      throw new Error("HTTP " + respuesta.status);
    }

    const datos = await respuesta.json();

    if (
      generacion !== generacionAPI ||
      !navigator.onLine
    ) {
      return false;
    }

    if (!verificarRespuestaAPI(datos)) {
      throw new Error(
        "Respuesta de servidor no autorizada."
      );
    }

    servidorConectado = true;

    mensaje(
      "estadoServidor",
      "SERVIDOR DE PRUEBAS CONECTADO",
      "correcto"
    );

    return true;

  } catch (error) {

    if (generacion !== generacionAPI) {
      return false;
    }

    servidorConectado = false;

    mensaje(
      "estadoServidor",
      "SERVIDOR NO DISPONIBLE - REGISTRO LOCAL ACTIVO",
      "pendiente"
    );

    return false;

  } finally {

    clearTimeout(tiempo);

    if (controladorAPI === controlador) {
      controladorAPI = null;
    }

  }
}

function gestionarCambioConexion() {

  actualizarConexion();

  if (!navigator.onLine) {

    cancelarConsultaAPI();

    mensaje(
      "estadoServidor",
      "SERVIDOR SIN CONEXION - MODO OFFLINE",
      "pendiente"
    );

  } else {

    verificarServidor();

  }
}


/* =========================================
   GPS
========================================= */

function obtenerGPS() {

  return new Promise(function(resolve, reject) {

    if (!navigator.geolocation) {
      reject(new Error("GPS no disponible."));
      return;
    }

    navigator.geolocation.getCurrentPosition(

      function(posicion) {

        const latitud = Number(
          posicion.coords.latitude
        );

        const longitud = Number(
          posicion.coords.longitude
        );

        const precision = Number(
          posicion.coords.accuracy
        );

        if (
          !Number.isFinite(latitud) ||
          !Number.isFinite(longitud) ||
          latitud < -90 ||
          latitud > 90 ||
          longitud < -180 ||
          longitud > 180
        ) {
          reject(new Error("Coordenadas invalidas."));
          return;
        }

        resolve({
          latitud: latitud,
          longitud: longitud,
          precisionGPS:
            Number.isFinite(precision) &&
            precision >= 0
              ? precision
              : ""
        });

      },

      function(error) {

        let texto = "No se pudo obtener GPS.";

        if (error.code === 1) {
          texto = "Permiso GPS rechazado.";
        }

        if (error.code === 2) {
          texto = "Ubicacion no disponible.";
        }

        if (error.code === 3) {
          texto = "Tiempo de espera GPS agotado.";
        }

        reject(new Error(texto));

      },

      {
        enableHighAccuracy: true,
        timeout: CONFIG.GPS_TIMEOUT,
        maximumAge: 0
      }

    );

  });
}


/* =========================================
   SESION DE DEMOSTRACION
========================================= */

async function iniciarSesion(evento) {

  evento.preventDefault();

  if (!baseLocal || usuarioActual) return;

  const rut = el("rut").value.trim();
  const clave = el("clave").value;

  /*
   * Credenciales publicas de demostracion.
   * No constituyen autenticacion real.
   */

  if (
    rut !== "DEMO" ||
    clave !== "DEMO2026"
  ) {

    mensaje(
      "mensajeLogin",
      "Utilice exclusivamente la cuenta de demostracion.",
      "error"
    );

    return;
  }

  generacionSesion++;

  usuarioActual = {
    rut: "DEMO",
    nombre: "TRABAJADOR DEMOSTRACION",
    faena: "F001",
    rol: "TRABAJADOR",
    esPrueba: true
  };

  el("formLogin").reset();
  el("clave").type = "password";

  el("nombreTrabajador").textContent =
    usuarioActual.nombre;

  el("rutTrabajador").textContent =
    usuarioActual.rut;

  el("faenaTrabajador").textContent =
    usuarioActual.faena;

  el("panelLogin").hidden = true;
  el("panelTrabajador").hidden = false;

  el("botonActualizarHistorial").disabled = false;
  el("botonCerrarSesion").disabled = false;
  el("botonSincronizar").disabled = true;

  el("descripcionActividad").value = "";

  actualizarContador();

  mensaje(
    "mensajeSincronizacion",
    "Modo demostracion. No se enviaran marcaciones al servidor.",
    "pendiente"
  );

  await actualizarBotones();
  await mostrarHistorial();

  verificarServidor();
}

function cerrarSesion() {

  if (marcacionEnProceso) return;

  generacionSesion++;

  usuarioActual = null;

  el("panelTrabajador").hidden = true;
  el("panelLogin").hidden = false;

  el("nombreTrabajador").textContent = "";
  el("rutTrabajador").textContent = "";
  el("faenaTrabajador").textContent = "";

  el("listaMarcaciones").textContent = "";
  el("descripcionActividad").value = "";

  el("cantidadPendientes").textContent = "0";
  el("cantidadSincronizadas").textContent = "0";

  el("contadorMarcaciones").textContent =
    "Registros locales: 0";

  el("formLogin").reset();
  el("clave").type = "password";

  for (let i = 0; i < 4; i++) {
    el("marca" + i).disabled = true;
  }

  actualizarContador();

  mensaje(
    "mensajeLogin",
    "Sesion cerrada. Registros locales conservados.",
    "correcto"
  );
}


/* =========================================
   CONTROL DE RECORRIDOS
========================================= */

async function obtenerEstadoRecorrido(rut) {

  const registros = await obtenerRegistros(rut);

  registros.sort(function(a, b) {
    return Date.parse(a.fechaHora) -
           Date.parse(b.fechaHora);
  });

  let siguiente = 0;
  let faenaRecorrido = "";

  registros.forEach(function(r) {

    const indice = TIPOS.indexOf(r.tipo);

    if (indice === siguiente) {

      if (siguiente === 0) {
        faenaRecorrido = r.faena || "";
      }

      siguiente++;

      if (siguiente === 4) {
        siguiente = 0;
        faenaRecorrido = "";
      }
    }

  });

  return {
    siguiente: siguiente,
    faenaRecorrido: faenaRecorrido
  };
}

async function actualizarBotones() {

  for (let i = 0; i < 4; i++) {
    el("marca" + i).disabled = true;
  }

  if (
    !usuarioActual ||
    !baseLocal ||
    marcacionEnProceso
  ) {
    return;
  }

  const generacion = generacionSesion;
  const rut = usuarioActual.rut;

  try {

    const estado = await obtenerEstadoRecorrido(rut);

    if (
      generacion !== generacionSesion ||
      marcacionEnProceso
    ) {
      return;
    }

    el("marca" + estado.siguiente).disabled = false;

    el("estadoRecorrido").textContent =
      ESTADOS_RECORRIDO[estado.siguiente] +
      " | Proxima marcacion: " +
      TIPOS[estado.siguiente];

  } catch (error) {

    mensaje(
      "mensajeMarcacion",
      error.message,
      "error"
    );

  }
}


/* =========================================
   DESCRIPCION DE ACTIVIDAD
========================================= */

function actualizarContador() {

  const cantidad =
    el("descripcionActividad").value.length;

  el("contadorCaracteres").textContent =
    cantidad + " / " +
    CONFIG.MAX_DESCRIPCION +
    " caracteres";
}


/* =========================================
   REGISTRAR MARCACIONES
========================================= */

async function registrarMarcacion(indice) {

  if (
    marcacionEnProceso ||
    !usuarioActual ||
    !baseLocal ||
    !Number.isInteger(indice) ||
    indice < 0 ||
    indice >= TIPOS.length
  ) {
    return;
  }

  const usuario = Object.assign({}, usuarioActual);
  const generacion = generacionSesion;

  const fechaHora = new Date().toISOString();

  const descripcion = el("descripcionActividad")
    .value.trim();

  if (descripcion.length > CONFIG.MAX_DESCRIPCION) {

    mensaje(
      "mensajeMarcacion",
      "La descripcion supera los 500 caracteres.",
      "error"
    );

    return;
  }

  marcacionEnProceso = true;

  el("botonCerrarSesion").disabled = true;
  el("descripcionActividad").disabled = true;

  await actualizarBotones();

  try {

    const estado = await obtenerEstadoRecorrido(
      usuario.rut
    );

    if (generacion !== generacionSesion) {
      throw new Error("La sesion cambio.");
    }

    if (indice !== estado.siguiente) {
      throw new Error("Marcacion fuera de secuencia.");
    }

    const faena = indice === 0
      ? usuario.faena
      : estado.faenaRecorrido;

    if (!faena) {
      throw new Error("No existe faena asignada.");
    }

    let gps = null;
    let incidencia = "";

    mensaje(
      "mensajeMarcacion",
      "Solicitando ubicacion GPS...",
      "estado"
    );

    try {

      gps = await obtenerGPS();

    } catch (errorGPS) {

      incidencia = "SIN_GPS: " + errorGPS.message;

      const continuar = window.confirm(
        "No se obtuvo GPS.\n\n" +
        errorGPS.message +
        "\n\nGuardar igualmente como SIN_GPS?"
      );

      if (!continuar) {

        mensaje(
          "mensajeMarcacion",
          "Marcacion cancelada.",
          "pendiente"
        );

        return;
      }

    }

    if (generacion !== generacionSesion) {
      throw new Error("La sesion cambio.");
    }

    const registro = {

      id: generarId(),

      rut: usuario.rut,

      nombre: usuario.nombre,

      tipo: TIPOS[indice],

      fechaHora: fechaHora,

      faena: faena,

      descripcionActividad: descripcion,

      latitud: gps ? gps.latitud : "",

      longitud: gps ? gps.longitud : "",

      precisionGPS: gps ? gps.precisionGPS : "",

      estadoGPS: gps ? "GPS_OK" : "SIN_GPS",

      incidencia: incidencia,

      estadoSync: "SOLO_PRUEBA",

      estadoRegistro: "SOLO_PRUEBA",

      esPrueba: true,

      modoRecorrido: true,

      origen: "PWA_DEMO_1.1"

    };

    await guardarRegistro(registro);

    el("descripcionActividad").value = "";

    actualizarContador();

    mensaje(
      "mensajeMarcacion",
      "Marcacion de prueba guardada: " +
      registro.tipo,
      "correcto"
    );

    await mostrarHistorial();

  } catch (error) {

    mensaje(
      "mensajeMarcacion",
      error.message,
      "error"
    );

  } finally {

    marcacionEnProceso = false;

    el("botonCerrarSesion").disabled = false;
    el("descripcionActividad").disabled = false;

    await actualizarBotones();

  }
}


/* =========================================
   FORMATO DE FECHA Y HORA
========================================= */

function formatearFecha(fechaHora) {

  const fecha = new Date(fechaHora);

  if (!Number.isFinite(fecha.getTime())) {
    return "Fecha invalida";
  }

  return fecha.toLocaleString("es-CL", {
    timeZone: CONFIG.ZONA_HORARIA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
}


/* =========================================
   GOOGLE MAPS
========================================= */

function crearEnlaceMapa(registro) {

  if (registro.estadoGPS !== "GPS_OK") {
    return "";
  }

  if (
    registro.latitud === "" ||
    registro.longitud === "" ||
    registro.latitud == null ||
    registro.longitud == null
  ) {
    return "";
  }

  const latitud = Number(registro.latitud);
  const longitud = Number(registro.longitud);

  if (
    !Number.isFinite(latitud) ||
    !Number.isFinite(longitud) ||
    latitud < -90 ||
    latitud > 90 ||
    longitud < -180 ||
    longitud > 180
  ) {
    return "";
  }

  return (
    "https://www.google.com/maps/search/?api=1&query=" +
    encodeURIComponent(latitud + "," + longitud)
  );
}


/* =========================================
   HISTORIAL LOCAL
========================================= */

async function mostrarHistorial() {

  if (!usuarioActual || !baseLocal) return;

  const generacion = generacionSesion;
  const rut = usuarioActual.rut;

  const lista = el("listaMarcaciones");

  try {

    const registros = await obtenerRegistros(rut);

    if (generacion !== generacionSesion) return;

    lista.textContent = "";

    registros.sort(function(a, b) {
      return Date.parse(b.fechaHora) -
             Date.parse(a.fechaHora);
    });

    el("contadorMarcaciones").textContent =
      "Registros locales: " + registros.length;

    el("cantidadPendientes").textContent = "0";
    el("cantidadSincronizadas").textContent = "0";

    if (!registros.length) {

      const aviso = document.createElement("p");

      aviso.className = "aviso";

      aviso.textContent =
        "Todavia no existen marcaciones.";

      lista.appendChild(aviso);

      return;
    }

    registros.forEach(function(r) {

      const tarjeta = document.createElement("div");

      tarjeta.className = "registro";

      function agregarLinea(texto, negrita) {

        const linea = document.createElement(
          negrita ? "strong" : "div"
        );

        linea.textContent = texto;

        tarjeta.appendChild(linea);
      }

      agregarLinea(r.tipo + " (PRUEBA)", true);

      agregarLinea(
        "Fecha y hora: " +
        formatearFecha(r.fechaHora)
      );

      agregarLinea("Faena: " + r.faena);

      agregarLinea("Estado: " + r.estadoSync);

      agregarLinea("GPS: " + r.estadoGPS);

      const descripcion = document.createElement("div");

      descripcion.className = "descripcionRegistro";

      descripcion.textContent =
        "Descripcion de actividad:\n" +
        (
          r.descripcionActividad ||
          "Sin descripcion registrada."
        );

      tarjeta.appendChild(descripcion);

      if (r.incidencia) {

        agregarLinea(
          "Incidencia: " + r.incidencia
        );

      }

      const mapa = crearEnlaceMapa(r);

      if (mapa) {

        if (
          r.precisionGPS !== "" &&
          r.precisionGPS != null &&
          Number.isFinite(Number(r.precisionGPS))
        ) {

          agregarLinea(
            "Precision GPS: ±" +
            Math.round(Number(r.precisionGPS)) +
            " metros"
          );

        }

        const enlace = document.createElement("a");

        enlace.className = "enlaceMapa";
        enlace.href = mapa;
        enlace.target = "_blank";
        enlace.rel = "noopener noreferrer";

        enlace.textContent = "VER EN GOOGLE MAPS";

        tarjeta.appendChild(enlace);

      }

      lista.appendChild(tarjeta);

    });

  } catch (error) {

    mensaje(
      "mensajeMarcacion",
      "Error de historial: " + error.message,
      "error"
    );

  }
}


/* =========================================
   SERVICE WORKER
========================================= */

function actualizarEstadoOffline() {

  if (navigator.serviceWorker.controller) {

    mensaje(
      "estadoOffline",
      "SERVICE WORKER ACTIVO - PWA " +
      CONFIG.VERSION,
      "correcto"
    );

  } else {

    mensaje(
      "estadoOffline",
      "Service Worker registrado. Recargue con internet.",
      "pendiente"
    );

  }
}

async function iniciarServiceWorker() {

  if (!("serviceWorker" in navigator)) {

    mensaje(
      "estadoOffline",
      "Service Worker no disponible.",
      "error"
    );

    return;
  }

  try {

    navigator.serviceWorker.addEventListener(
      "controllerchange",
      actualizarEstadoOffline
    );

    await navigator.serviceWorker.register(
      "./sw.js",
      { updateViaCache: "none" }
    );

    actualizarEstadoOffline();

  } catch (error) {

    mensaje(
      "estadoOffline",
      "Modulo offline pendiente de configuracion.",
      "pendiente"
    );

  }
}


/* =========================================
   INICIALIZACION
========================================= */

async function iniciarAplicacion() {

  actualizarConexion();

  el("descripcionActividad").value = "";

  actualizarContador();

  mensaje(
    "estadoServidor",
    "INICIANDO CONEXION API DE PRUEBAS...",
    "pendiente"
  );

  el("formLogin").addEventListener(
    "submit",
    iniciarSesion
  );

  el("mostrarClave").addEventListener(
    "change",
    function() {

      el("clave").type = this.checked
        ? "text"
        : "password";

    }
  );

  el("descripcionActividad").addEventListener(
    "input",
    actualizarContador
  );

  for (let i = 0; i < 4; i++) {

    el("marca" + i).addEventListener(
      "click",
      function() {
        registrarMarcacion(i);
      }
    );

  }

  el("botonCerrarSesion").addEventListener(
    "click",
    cerrarSesion
  );

  el("botonActualizarHistorial").addEventListener(
    "click",
    mostrarHistorial
  );

  el("botonSincronizar").disabled = true;

  window.addEventListener(
    "online",
    gestionarCambioConexion
  );

  window.addEventListener(
    "offline",
    gestionarCambioConexion
  );

  document.addEventListener(
    "visibilitychange",
    function() {

      if (document.visibilityState === "visible") {
        gestionarCambioConexion();
      }

    }
  );

  setInterval(function() {

    if (document.visibilityState === "visible") {
      gestionarCambioConexion();
    }

  }, CONFIG.API_INTERVALO);

  try {

    baseLocal = await abrirBaseLocal();

    mensaje(
      "estadoAlmacenamiento",
      "ALMACENAMIENTO LOCAL DISPONIBLE",
      "correcto"
    );

    el("botonLogin").disabled = false;

    mensaje(
      "mensajeLogin",
      "Modo demostracion. Usuario: DEMO | Clave: DEMO2026",
      "estado"
    );

  } catch (error) {

    mensaje(
      "estadoAlmacenamiento",
      "ERROR DE ALMACENAMIENTO: " +
      error.message,
      "error"
    );

    el("botonLogin").disabled = true;

  }

  iniciarServiceWorker();

  gestionarCambioConexion();

}

document.addEventListener(
  "DOMContentLoaded",
  iniciarAplicacion
);
