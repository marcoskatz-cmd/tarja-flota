/**
 * SATÉLITE DE LA TARJA — archivo nuevo (no viene del backend original de tarja-flota).
 *
 * Desde que la tarja corre en la plataforma (Vercel + Postgres), este proyecto de Apps Script es el ÚNICO que
 * escribe en las planillas de mantenimiento, que son de otra área y se siguen cargando a mano:
 *   - PARTES DIARIOS DE EQUIPOS: pestañas PARTES DIARIOS, CHECKLISTS y REGISTRO APP, y la copia de la firma en la
 *     carpeta "FIRMAS - PARTES DIARIOS DE EQUIPOS"   → espejarParte_ (Espejo.gs)
 *   - TRABAJOS DE EQUIPOS: pestaña TRABAJOS PENDIENTES, en los dos sentidos → sincronizarTrabajosPendientes_
 *
 * Corre por trigger cada 5 minutos (sateliteTarjas). En cada pasada:
 *   1. le pide a la plataforma qué hay para volcar    POST {action:'satelite_cambios', clave, desde, max}
 *   2. escribe cada jornada cerrada con espejarParte_ (no duplica: la reconoce por ID CARGA en REGISTRO APP)
 *   3. sincroniza TRABAJOS PENDIENTES una vez
 *   4. le informa lo que hizo                         POST {action:'satelite_resultado', clave, partes, pendientes_cerrados, trabajos}
 *   5. guarda hasta dónde llegó (el cursor), solo si ningún parte quedó sin escribir
 * Las dos rutas están en sistemas/tarjas/plataforma-satelite.js. Diseño: sistemas/tarjas/NOTAS.md §4 y §9.
 *
 * Script Properties:
 *   PLATAFORMA_TARJAS_URL   dirección de la tarja en la plataforma (https://…/api/tarjas)
 *   CLAVE_SATELITE          la misma clave que tiene la plataforma (20 caracteres o más)
 *   SAT_TARJAS_CURSOR       (la escribe el satélite) hasta dónde llegó, 'yyyy-MM-dd HH:mm:ss'
 *   SAT_TARJAS_FALLOS       (la escribe el satélite) partes que fallaron y cuándo se vuelven a intentar
 *   ID_PARTES_DIARIOS, ID_TRABAJOS_EQUIPOS   solo existen mientras corre sateliteTarjasProbarEnCopia_
 *
 * Este archivo no define doGet ni doPost: la dirección web del proyecto la atiende el reenvío (satelite/armar.mjs).
 */

var SATELITE_TARJAS = {
  PROP_URL: 'PLATAFORMA_TARJAS_URL',
  PROP_CLAVE: 'CLAVE_SATELITE',
  PROP_CURSOR: 'SAT_TARJAS_CURSOR',
  PROP_FALLOS: 'SAT_TARJAS_FALLOS',
  PROP_TRABAJOS: 'SAT_TARJAS_TRABAJOS',      // "NO" = no tocar TRABAJOS PENDIENTES (ver el paso 3 de la pasada)
  PROP_ID_PARTES: 'ID_PARTES_DIARIOS',       // la misma que ya usaba ssEspejo_() del original para probar en una copia
  PROP_ID_TRABAJOS: 'ID_TRABAJOS_EQUIPOS',   // su equivalente para TRABAJOS DE EQUIPOS
  TOPE_MS: 4.5 * 60 * 1000,                  // una ejecución de Apps Script dura como mucho 6 minutos
  SOLAPE_MS: 15 * 60 * 1000,                 // se vuelve a pedir un rato para atrás: repetir una jornada no duplica
  MAX_PARTES: 40,                            // jornadas por pedido
  MAX_PAGINAS: 25,
  FALLAS_SEGUIDAS: 3,                        // tres partes seguidos que fallan: algo general anda mal, se corta la pasada
  ESPERA_MAX_MS: 6 * 60 * 60 * 1000,         // lo que más se espera para reintentar algo que viene fallando
  FALLOS_MAX: 30
};

/** Lo que la pasada en curso recibió de la plataforma y lo que va juntando para informarle. Se llena al correr. */
var SATELITE_CORRIDA_ = { cambios: null, fila: 0, cerrados: [] };

// ---------- funciones de los triggers ----------

/**
 * La del trigger (cada 5 minutos). Devuelve un resumen de lo que hizo y lo deja en el registro de la ejecución
 * (un trigger no muestra lo que devuelve la función). Si la plataforma no contesta, termina con error: se ve
 * como ejecución fallida en el panel de Apps Script.
 */
function sateliteTarjas() {
  var r = sateliteTarjasCorrer_({});
  Logger.log(JSON.stringify(r));
  return r;
}

// Triggers viejos de este proyecto (cada hora). Esas tareas ahora corren en la plataforma; se dejan vacías para
// que los triggers que todavía existan no den error. Se pueden borrar a mano desde el editor.
function syncFuentes() { }
function avisarAbiertasLargas() { }

// ---------- para correr a mano ----------

/** Deja un solo trigger de sateliteTarjas, cada 5 minutos (borra el anterior si existía). No toca otros triggers. */
function sateliteTarjasInstalar_() {
  var borrados = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sateliteTarjas') { ScriptApp.deleteTrigger(t); borrados++; }
  });
  ScriptApp.newTrigger('sateliteTarjas').timeBased().everyMinutes(5).create();
  return {
    instalado: 'sateliteTarjas cada 5 minutos',
    borrados: borrados,
    triggers: ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); })
  };
}

/**
 * PRUEBA: una pasada completa escribiendo en COPIAS de las dos planillas, sin tocar las reales.
 *   idPartesCopia    ID de una copia de PARTES DIARIOS DE EQUIPOS, en una carpeta DISTINTA de la real (la carpeta de
 *                    firmas se busca al lado de la planilla: en otra carpeta se crea una de prueba)
 *   idTrabajosCopia  ID de una copia de TRABAJOS DE EQUIPOS
 *   desde            opcional, 'yyyy-MM-dd HH:mm:ss'; si falta, los últimos 7 días
 * Lee de la plataforma lo mismo que una pasada real, pero NO le informa nada (no cierra fallas ni escribe en su
 * LOG) y no mueve el cursor. Devuelve el resumen y, en `informe`, lo que le hubiera mandado.
 * Usa el mecanismo del original (Script Property ID_PARTES_DIARIOS) y lo deja como estaba al terminar.
 */
function sateliteTarjasProbarEnCopia_(idPartesCopia, idTrabajosCopia, desde) {
  var partes = String(idPartesCopia || '').trim(), trabajos = String(idTrabajosCopia || '').trim();
  if (!partes || !trabajos) throw new Error('Faltan los IDs de las dos copias: sateliteTarjasProbarEnCopia_(idPartesCopia, idTrabajosCopia).');
  if (partes === ESPEJO.ID_DEFECTO) throw new Error('Ese es el ID de la planilla PARTES DIARIOS real, no el de una copia.');
  if (sateliteTarjasCarpetaDe_(partes) === sateliteTarjasCarpetaDe_(ESPEJO.ID_DEFECTO)) {
    throw new Error('La copia de PARTES DIARIOS está en la misma carpeta que la real: las firmas de la prueba irían a la carpeta de firmas real. Movela a otra carpeta.');
  }
  return sateliteTarjasCorrer_({ prueba: { partes: partes, trabajos: trabajos }, desde: String(desde || '').trim() });
}

// ---------- lo que usan las copias de Espejo.gs y TrabajosPendientes.gs (ver sus marcas "PLATAFORMA:") ----------

/** La última respuesta de satelite_cambios: partes, pendientes, equipos, trabajos, hasta, hay_mas. */
function sateliteRecibido_() {
  return SATELITE_CORRIDA_.cambios || {};
}

/**
 * Reemplaza a config_() del original (leía la hoja CONFIG de la planilla de la tarja, que ahora está en la
 * plataforma). Solo las dos claves que usa TrabajosPendientes.gs. Si la tarja no tiene configurada la planilla
 * de trabajos, acá tampoco: se saltea igual que antes.
 */
function sateliteConfig_(clave) {
  var t = sateliteRecibido_().trabajos || {};
  if (clave === 'SHEET_TRABAJOS_ID') return t.sheet_id ? String(prop_(SATELITE_TARJAS.PROP_ID_TRABAJOS) || t.sheet_id) : '';
  if (clave === 'HOJA_TRABAJOS_PENDIENTES') return String(t.hoja || '');
  return '';
}

/** Reemplaza al log_('sistema', 'ESPEJO_OK', …) de escribirPartePD_: anota en qué fila quedó el parte. */
function sateliteParteEscrito_(fila) {
  SATELITE_CORRIDA_.fila = fila;
}

/** Reemplaza al actualizar_('PENDIENTES', …) de sincronizarTrabajosPendientes_: la falla la cierra la plataforma. */
function sateliteCerrarPendiente_(id, cambios) {
  SATELITE_CORRIDA_.cerrados.push({ id: String(id), fecha_cierre: String((cambios && cambios.fecha_cierre) || '') });
}

// ---------- la pasada ----------

function sateliteTarjasCorrer_(o) {
  var S = SATELITE_TARJAS;
  var url = String(prop_(S.PROP_URL) || '').trim(), clave = String(prop_(S.PROP_CLAVE) || '').trim();
  if (!url || !clave) {
    var faltan = [];
    if (!url) faltan.push(S.PROP_URL);
    if (!clave) faltan.push(S.PROP_CLAVE);
    return { ok: false, omitido: 'Faltan Script Properties: ' + faltan.join(', ') + '. El satélite no hizo nada.' };
  }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return { ok: false, omitido: 'Hay otra pasada del satélite en curso. Esta no hizo nada.' };
  try {
    if (!o.prueba) {
      if (prop_(S.PROP_ID_PARTES) || prop_(S.PROP_ID_TRABAJOS)) {
        throw new Error('Quedó cargada la Script Property ' + S.PROP_ID_PARTES + ' o ' + S.PROP_ID_TRABAJOS + ' (IDs de copias de prueba). ' +
          'El satélite no escribe mientras estén: borralas para que vuelva a escribir en las planillas reales.');
      }
      return sateliteTarjasPasada_(url, clave, o);
    }
    var antesP = prop_(S.PROP_ID_PARTES), antesT = prop_(S.PROP_ID_TRABAJOS);
    setProp_(S.PROP_ID_PARTES, o.prueba.partes);
    setProp_(S.PROP_ID_TRABAJOS, o.prueba.trabajos);
    try { return sateliteTarjasPasada_(url, clave, o); }
    finally {
      if (antesP) setProp_(S.PROP_ID_PARTES, antesP); else borrarProp_(S.PROP_ID_PARTES);
      if (antesT) setProp_(S.PROP_ID_TRABAJOS, antesT); else borrarProp_(S.PROP_ID_TRABAJOS);
    }
  } finally {
    lock.releaseLock();
  }
}

function sateliteTarjasPasada_(url, clave, o) {
  var S = SATELITE_TARJAS, t0 = Date.now(), prueba = !!o.prueba;
  var cursor = prueba ? '' : String(prop_(S.PROP_CURSOR) || '');
  var fallos = prueba ? {} : sateliteTarjasFallos_();
  var informe = { partes: [], pendientes_cerrados: [], trabajos: null };
  var res = {
    ok: true, prueba: prueba, desde: '', cursor: cursor, completo: false,
    partes: { recibidos: 0, escritos: 0, ya_estaban: 0, fallaron: 0, en_espera: 0 },
    trabajos: null
  };
  SATELITE_CORRIDA_.cambios = null;
  SATELITE_CORRIDA_.cerrados = [];
  var error = null, cambios = null, cursorNuevo = '';
  var pendiente = false;   // algún parte quedó sin escribir: el cursor no se mueve

  try {
    // 1 y 2. Partes: página por página, en orden de cierre.
    var desde = (prueba && o.desde) || (cursor ? sateliteTarjasRestar_(cursor, S.SOLAPE_MS) : '');
    res.desde = desde;
    var vistos = {}, seguidas = 0, cortar = false;
    for (var pagina = 0; pagina < S.MAX_PAGINAS && !cortar; pagina++) {
      var pedido = { max: S.MAX_PARTES };
      if (desde) pedido.desde = desde;
      cambios = sateliteTarjasPedir_(url, clave, 'satelite_cambios', pedido);
      SATELITE_CORRIDA_.cambios = cambios;
      if (prueba && String((cambios.trabajos || {}).sheet_id || '') === o.prueba.trabajos) {
        throw new Error('Ese es el ID de la planilla TRABAJOS DE EQUIPOS real, no el de una copia.');
      }
      var partes = cambios.partes || [];
      for (var i = 0; i < partes.length; i++) {
        var t = partes[i], id = String(t.id);
        if (vistos[id]) continue;   // el corte entre páginas es inclusivo: la última de una página abre la siguiente
        if (Date.now() - t0 > S.TOPE_MS) { cortar = true; res.sin_tiempo = true; break; }
        if (seguidas >= S.FALLAS_SEGUIDAS) { cortar = true; res.cortado_por_fallas = true; break; }
        vistos[id] = true;
        res.partes.recibidos++;
        var f = fallos[id];
        if (f && sateliteTarjasEnEspera_(f)) { res.partes.en_espera++; pendiente = true; continue; }
        var que = { tarja_id: id, equipo: String(t.equipo || '').trim(), fecha: String(t.fecha || '') };
        SATELITE_CORRIDA_.fila = 0;
        try {
          var escribio = espejarParte_(t, null);
          seguidas = 0;
          delete fallos[id];
          if (escribio) res.partes.escritos++; else res.partes.ya_estaban++;
          // Solo se informa lo que el original anotaba en su LOG: cuando el parte quedó registrado en esta pasada.
          if (SATELITE_CORRIDA_.fila) { que.ok = true; que.fila = SATELITE_CORRIDA_.fila; informe.partes.push(que); }
          if (!pendiente) cursorNuevo = String(t.ts_cierre || '') || cursorNuevo;
        } catch (e) {
          seguidas++;
          pendiente = true;
          res.partes.fallaron++;
          var msg = String(e && e.message || e), corto = msg.slice(0, 100);
          // El mismo error del mismo parte se informa una sola vez (se reintenta varias veces: ver sateliteTarjasEnEspera_).
          if (!f || f.e !== corto) { que.ok = false; que.error = msg; informe.partes.push(que); }
          fallos[id] = { n: (f ? Number(f.n) || 0 : 0) + 1, t: Date.now(), e: corto };
        }
      }
      if (cortar) break;
      if (!pendiente) cursorNuevo = String(cambios.hasta || '') || cursorNuevo;
      if (!cambios.hay_mas) { res.completo = true; break; }
      if (String(cambios.hasta || '') === desde) { res.atascado = 'más de ' + S.MAX_PARTES + ' jornadas cerradas en el mismo segundo (' + desde + ')'; break; }
      desde = String(cambios.hasta || '');
    }

    // 3. TRABAJOS PENDIENTES, una vez por pasada, con los pendientes de la última respuesta.
    // Llave: con la Script Property SAT_TARJAS_TRABAJOS = NO este paso no corre (no se escribe en esa planilla).
    // Motivo (7-dic-2026): un proceso automático de mantenimiento reescribe TRABAJOS PENDIENTES cada pocos minutos
    // y se lleva las filas de la tarja; INGECOV ahora lee las fallas directo de la planilla de la tarja.
    if (String(prop_(S.PROP_TRABAJOS) || '').toUpperCase() === 'NO') {
      res.trabajos = { omitido: 'apagado por SAT_TARJAS_TRABAJOS = NO' };
    } else if (cambios && Date.now() - t0 <= S.TOPE_MS) {
      var ft = fallos.TRABAJOS;
      if (ft && sateliteTarjasEnEspera_(ft)) {
        res.trabajos = { en_espera: ft.e };
      } else {
        var r;
        try { r = sincronizarTrabajosPendientes_(); }
        catch (eT) { r = { error: String(eT && eT.message || eT) }; }
        informe.pendientes_cerrados = SATELITE_CORRIDA_.cerrados.slice();   // también los que alcanzó a juntar antes de un error
        res.trabajos = r;
        var errT = String(r.error || r.error_estado || '');
        var hizo = (Number(r.agregados) || 0) + (Number(r.cerrados_en_hoja) || 0) + informe.pendientes_cerrados.length;
        // Un error que se repite igual pasada tras pasada se informa una sola vez.
        if (hizo || (errT && (!ft || ft.e !== errT.slice(0, 100)))) {
          informe.trabajos = { agregados: Number(r.agregados) || 0, cerrados_en_hoja: Number(r.cerrados_en_hoja) || 0, error_estado: errT };
        }
        if (errT) fallos.TRABAJOS = { n: (ft ? Number(ft.n) || 0 : 0) + 1, t: Date.now(), e: errT.slice(0, 100) };
        else delete fallos.TRABAJOS;
      }
    }
  } catch (eG) {
    error = eG;
  }

  if (prueba) {
    res.informe = informe;
    if (error) { error.message = error.message + ' · alcanzó a hacer: ' + JSON.stringify(res.partes); throw error; }
    return res;
  }

  // 4. Informar lo que sí se hizo, también si la pasada se cortó por un error.
  var informado = true;
  if (informe.partes.length || informe.pendientes_cerrados.length || informe.trabajos) {
    try { res.informado = sateliteTarjasPedir_(url, clave, 'satelite_resultado', informe); }
    catch (eI) {
      informado = false;
      // Lo que no llegó a informarse se vuelve a informar en el próximo intento de cada uno.
      Object.keys(fallos).forEach(function (k) { fallos[k].e = ''; });
      if (!error) error = eI;
    }
  }

  // 5. Estado para la próxima pasada. El cursor solo avanza si se informó y ningún parte quedó sin escribir.
  sateliteTarjasGuardarFallos_(fallos);
  if (informado && !pendiente && cursorNuevo && cursorNuevo > cursor) {
    setProp_(S.PROP_CURSOR, cursorNuevo);
    res.cursor = cursorNuevo;
  }
  if (error) {
    res.ok = false;
    error.message = error.message + ' · alcanzó a hacer: ' + JSON.stringify(res.partes) + (informado ? ' (informado a la plataforma)' : ' (NO se pudo informar)');
    throw error;
  }
  return res;
}

// ---------- auxiliares del satélite ----------

/** POST a la tarja de la plataforma. Devuelve `data`; si la plataforma no acepta el pedido, tira un error. */
function sateliteTarjasPedir_(url, clave, action, datos) {
  var cuerpo = { action: action, clave: clave };
  Object.keys(datos || {}).forEach(function (k) { cuerpo[k] = datos[k]; });
  var r, codigo;
  for (var intento = 1; ; intento++) {
    r = UrlFetchApp.fetch(url, { method: 'post', contentType: 'text/plain;charset=utf-8', payload: JSON.stringify(cuerpo), muteHttpExceptions: true });
    codigo = r.getResponseCode();
    if (codigo !== 503 || intento >= 3) break;   // 503: la plataforma está atendiendo otro pedido de la tarja y no escribió nada
    Utilities.sleep(2000 * intento);
  }
  var texto = String(r.getContentText() || ''), j = null;
  try { j = JSON.parse(texto); } catch (e) { }
  if (codigo !== 200 || !j || j.ok !== true) {
    throw new Error('La plataforma no aceptó ' + action + ' (código ' + codigo + '): ' + ((j && j.error) || texto.slice(0, 200) || 'sin respuesta'));
  }
  return j.data || {};
}

/** 'yyyy-MM-dd HH:mm:ss' menos `ms`, como hora de reloj (Argentina no tiene horario de verano). '' si no es una fecha. */
function sateliteTarjasRestar_(ts, ms) {
  var m = String(ts).match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return '';
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - ms);
  var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()) + ' ' +
    p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ':' + p2(d.getUTCSeconds());
}

/** { <id de tarja> | 'TRABAJOS': { n: intentos fallidos, t: cuándo fue el último, e: error ya informado } } */
function sateliteTarjasFallos_() {
  var f = {};
  try { f = JSON.parse(prop_(SATELITE_TARJAS.PROP_FALLOS) || '{}') || {}; } catch (e) { f = {}; }
  var limite = Date.now() - 8 * 24 * 60 * 60 * 1000;
  Object.keys(f).forEach(function (k) { if (!f[k] || !(Number(f[k].t) > limite)) delete f[k]; });
  return f;
}

function sateliteTarjasGuardarFallos_(fallos) {
  var S = SATELITE_TARJAS, claves = Object.keys(fallos);
  if (!claves.length) { if (prop_(S.PROP_FALLOS)) borrarProp_(S.PROP_FALLOS); return; }
  // Una Script Property guarda hasta 9 KB: se recuerdan los más recientes.
  claves.sort(function (a, b) { return Number(fallos[b].t) - Number(fallos[a].t); });
  var o = {};
  claves.slice(0, S.FALLOS_MAX).forEach(function (k) { o[k] = fallos[k]; });
  try { setProp_(S.PROP_FALLOS, JSON.stringify(o)); } catch (e) { }
}

/**
 * ¿Hay que esperar antes de reintentar algo que falló? El primer reintento es en la pasada siguiente; después
 * se espera 10, 20, 40… minutos, hasta 6 horas. Así un parte que la planilla rechaza siempre no llena REGISTRO
 * APP de filas "ERROR" (cada intento deja una) ni el LOG de la tarja.
 */
function sateliteTarjasEnEspera_(f) {
  var n = Number(f.n) || 0;
  if (n < 2) return false;
  var espera = Math.min(SATELITE_TARJAS.ESPERA_MAX_MS, 5 * 60 * 1000 * Math.pow(2, n - 1));
  return Date.now() < Number(f.t) + espera;
}

/** ID de la carpeta de Drive donde está un archivo ('' si está suelto). */
function sateliteTarjasCarpetaDe_(idArchivo) {
  var it = DriveApp.getFileById(idArchivo).getParents();
  return it.hasNext() ? it.next().getId() : '';
}
