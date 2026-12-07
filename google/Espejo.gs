/**
 * SATÉLITE DE LA TARJA — copia recortada de sistemas/tarjas/Espejo.gs (el original corre en la plataforma y no se toca).
 * Acá queda solo lo que hace falta para escribir un parte: espejarParte_ y todo lo que usa. Cada función es igual a
 * la del original, salvo las líneas marcadas con "PLATAFORMA:" (lo verifica tests/sistemas/tarjas-satelite.test.mjs).
 * No se trajo: implementos de la app (IMPLEMENTOS_PD…), reenviarPartes, las rutas de la app, la lectura de PARTES
 * DIARIOS (importarPartes_, importarFallas_, posiciones…) ni las pruebas a mano: eso corre en la plataforma.
 * Quién la llama: sateliteTarjas() en Satelite.gs.
 */

/**
 * Copia de cada jornada cerrada en la planilla "PARTES DIARIOS DE EQUIPOS"
 * (la de la app de tarjas anterior). Escribe EXACTAMENTE como lo hacía su
 * guardarCarga() (proyecto 1GkkkXa58…, App.js), para que sigan andando los
 * procesos que leen de ahí (PDF automáticos, sincronización a EQUIPOS, etc.):
 *   - PARTES DIARIOS: una fila por equipo y otra por cada implemento usado.
 *   - CHECKLISTS: una fila por cada parte, con el mismo formato de texto.
 *   - REGISTRO APP: una fila de respaldo por carga.
 *   - Firma en su carpeta "FIRMAS - PARTES DIARIOS DE EQUIPOS" con su nombre.
 * EQUIPO, serie y operario salen de sus mismas listas. OBRA GENERAL y ENLACE
 * quedan vacíos, igual que con su app (los completan sus procesos).
 */

var ESPEJO = {
  ID_DEFECTO: '1e_emRVEUxTaNtLxeC0wXIWKzcKuoulZkFSS9O1e0XHo',
  ID_EQUIPOS: '1EwbNlmBMx3OIviplvHSJM3N4CZ3vVXgVxH208VugG3M',
  ID_OBRAS: '1b-s0K6Cek_9XTr9OJ7BC1XTBSwaee2eKW1qnIAlGENA',
  ID_PERSONAL: '1cld1eFpsRir4RMwNE-h4drsF2fj53DmBzz-FHHbiXdk',
  PARTES: 'PARTES DIARIOS',
  CHECKLISTS: 'CHECKLISTS',
  REGISTRO: 'REGISTRO APP',
  CARPETA_FIRMAS: 'FIRMAS - PARTES DIARIOS DE EQUIPOS',
  VERSION: 'tarja-flota'
};

function ssEspejo_() {
  return SpreadsheetApp.openById(prop_('ID_PARTES_DIARIOS') || ESPEJO.ID_DEFECTO);
}

// ---------- listas (las mismas que usa su app) ----------

function conCache_(clave, segundos, fn) {
  var c = CacheService.getScriptCache();
  var v = c.get(clave);
  if (v) return JSON.parse(v);
  var r = fn();
  try { c.put(clave, JSON.stringify(r), segundos); } catch (e) { }
  return r;
}

/** { 'CF-02': { opt: 'CF-02 — Cargador…', patente: '…' } } según su hoja EQUIPOS. */
function equiposPD_() {
  return conCache_('pd_equipos', 600, function () {
    var h = SpreadsheetApp.openById(ESPEJO.ID_EQUIPOS).getSheetByName('EQUIPOS');
    var m = {};
    if (!h || h.getLastRow() < 2) return m;
    h.getRange(2, 1, h.getLastRow() - 1, 5).getValues().forEach(function (r) {
      var cod = String(r[0] || '').trim();
      if (!cod) return;
      var nombre = [r[1], r[2], r[3]].map(function (v) { return String(v || '').trim(); })
        .filter(function (v) { return v && v !== '-'; }).join(' ').replace(/\s+/g, ' ').trim();
      var pat = String(r[4] || '').trim();
      m[cod.toUpperCase()] = {
        opt: (cod + ' — ' + nombre).replace(/\s+—\s+$/, '').trim(),
        patente: pat && pat !== '-' ? pat : ''
      };
    });
    return m;
  });
}

/** Nombres "Nombre Apellido" de su hoja PERSONAL. */
function personalPD_() {
  return conCache_('pd_personal', 600, function () {
    var h = SpreadsheetApp.openById(ESPEJO.ID_PERSONAL).getSheetByName('PERSONAL');
    if (!h || h.getLastRow() < 2) return [];
    return h.getRange(2, 1, h.getLastRow() - 1, 2).getValues().map(function (r) {
      return (String(r[0] || '').trim() + ' ' + String(r[1] || '').trim()).replace(/\s+/g, ' ').trim();
    }).filter(String);
  });
}

/**
 * El operario como figura en su PERSONAL. Primero igualdad sin tildes; si no,
 * mismas palabras en cualquier orden ("Gramajo Matías" = "Matías Gramajo").
 */
function operarioPD_(nombre) {
  var lista = [];
  try { lista = personalPD_(); } catch (e) { }
  var n = normalizarTexto_(nombre);
  var palabras = n.split(' ').sort().join(' ');
  for (var i = 0; i < lista.length; i++) if (normalizarTexto_(lista[i]) === n) return lista[i];
  for (var j = 0; j < lista.length; j++) {
    if (normalizarTexto_(lista[j]).split(' ').sort().join(' ') === palabras) return lista[j];
  }
  return String(nombre || '').trim();
}

// ---------- escritura con el mismo formato que su app ----------

function encabezadosPD_(h) {
  return h.getRange(1, 1, 1, h.getLastColumn()).getValues()[0].map(String);
}

/** Fila vacía del ancho de la hoja que se llena por nombre de encabezado (como su _filaPorNombrePD). */
function filaPorNombrePD_(heads) {
  var fila = new Array(heads.length).fill('');
  return {
    fila: fila,
    set: function (nombre, valor) {
      var i = heads.indexOf(nombre);
      if (i === -1 && nombre === 'N° SERIE/PATENTE') i = heads.indexOf('Nº SERIE/PATENTE');
      if (i !== -1) fila[i] = valor;
    }
  };
}

function hipervinculoPD_(url, texto) {
  return '=HYPERLINK("' + String(url).replace(/"/g, '%22') + '";"' + texto + '")';
}

function escribirFechaPD_(celda, fecha) {
  celda.setNumberFormat('dd/mm/yyyy').setValue(fecha);
}

function escribirEnlacePD_(celda, url, texto) {
  if (url) celda.setFormula(hipervinculoPD_(url, texto));
}

function fechaComoDate_(yyyyMMdd) {
  var p = String(yyyyMMdd).split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}

function numPD_(v) {
  var n = parseFloat(String(v == null ? '' : v).replace(',', '.'));
  return isNaN(n) ? '' : n;
}

/** Copia la firma a su carpeta, con su nombre "FIRMA - OPERARIO - CÓDIGO - dd/mm/aaaa.png". */
function firmaEnCarpetaPD_(ss, urlFirma, operario, codigo, fechaTxt, idCarga) {
  if (!urlFirma) return '';
  var m = String(urlFirma).match(/[-\w]{25,}/);
  if (!m) return urlFirma;
  var padres = DriveApp.getFileById(ss.getId()).getParents();
  var padre = padres.hasNext() ? padres.next() : DriveApp.getRootFolder();
  var it = padre.getFoldersByName(ESPEJO.CARPETA_FIRMAS);
  var carpeta = it.hasNext() ? it.next() : padre.createFolder(ESPEJO.CARPETA_FIRMAS);
  var nombre = 'FIRMA - ' + (operario || 'operario') + ' - ' + (codigo || 'EQ') + ' - ' + fechaTxt + '.png';
  var ex = carpeta.getFilesByName(nombre);
  while (ex.hasNext()) {
    var f = ex.next();
    if (f.getDescription() === String(idCarga)) return f.getUrl();
  }
  var blob = DriveApp.getFileById(m[0]).getBlob().setName(nombre);
  var nuevo = carpeta.createFile(blob);
  try { nuevo.setDescription(String(idCarga)); } catch (e) { }
  try { nuevo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { }
  return nuevo.getUrl();
}

/** ¿Ya está esta carga en REGISTRO APP con estado OK? (mismo ID = id de la tarja). */
function cargaYaRegistradaPD_(hR, idCarga) {
  if (!hR || hR.getLastRow() < 2) return false;
  var heads = encabezadosPD_(hR);
  var iId = heads.indexOf('ID CARGA'), iE = heads.indexOf('ESTADO');
  if (iId === -1) return false;
  var desde = Math.max(2, hR.getLastRow() - 1500);
  var v = hR.getRange(desde, 1, hR.getLastRow() - desde + 1, heads.length).getValues();
  return v.some(function (r) { return String(r[iId]) === String(idCarga) && /^OK/.test(String(r[iE])); });
}

/** Mismo CÓDIGO, OPERARIO y horómetros en las últimas 300 filas (su _buscarParteIgualPD). */
function parteIgualPD_(h, heads, codigo, operario, he, hs) {
  if (he === '' || hs === '' || h.getLastRow() < 2) return 0;
  var last = h.getLastRow(), ini = Math.max(2, last - 299);
  var v = h.getRange(ini, 1, last - ini + 1, heads.length).getValues();
  var iC = heads.indexOf('CÓDIGO'), iO = heads.indexOf('OPERARIO');
  var iHE = heads.indexOf('HORÓMETRO ENTRADA'), iHS = heads.indexOf('HORÓMETRO SALIDA');
  for (var k = v.length - 1; k >= 0; k--) {
    if (String(v[k][iC]).trim() === String(codigo).trim() && String(v[k][iO]).trim() === String(operario).trim() &&
        numPD_(v[k][iHE]) === he && numPD_(v[k][iHS]) === hs) return ini + k;
  }
  return 0;
}

/** Fila de CHECKLISTS con el formato de su app. checklist = [{item, estado:'OK'|'FALLA', detalle}] */
function filaChecklistPD_(hC, fecha, opt, codigo, operario, gpsUrl, checklist, observaciones) {
  var fallas = checklist.filter(function (c) { return c.estado === 'FALLA'; });
  var resumen = fallas.length
    ? fallas.map(function (c) { return c.item + (c.detalle ? ' (' + c.detalle + ')' : ''); }).join(' · ')
    : 'Sin fallas';
  var detalle = checklist.map(function (c) {
    return c.item + ': ' + (c.estado === 'FALLA' ? 'FALLA' : 'OK') + (c.detalle ? ' — ' + c.detalle : '');
  }).join('\n');
  var rC = hC.getLastRow() + 1;
  hC.getRange(rC, 1, 1, 10).setValues([[
    '', opt, codigo, operario, gpsUrl ? '' : 'Ubicación no disponible',
    checklist.length, fallas.length, resumen, detalle, observaciones || ''
  ]]);
  escribirFechaPD_(hC.getRange(rC, 1), fecha);
  if (gpsUrl) escribirEnlacePD_(hC.getRange(rC, 5), gpsUrl, 'Ver ubicación');
  if (fallas.length) hC.getRange(rC, 1, 1, 10).setBackground('#fce8e8');
}

/**
 * Escribe la jornada cerrada `t` en PARTES DIARIOS / CHECKLISTS / REGISTRO APP.
 * Devuelve true si escribió, false si ya estaba.
 */
function espejarParte_(t, equipo, opciones) {
  opciones = opciones || {};
  if (!t || String(t.estado) !== 'cerrada') return false;
  void equipo;
  var ss = ssEspejo_();
  var hP = ss.getSheetByName(ESPEJO.PARTES);
  var hC = ss.getSheetByName(ESPEJO.CHECKLISTS);
  var hR = ss.getSheetByName(ESPEJO.REGISTRO);
  if (!hP) throw new Error('No existe la hoja ' + ESPEJO.PARTES);
  if (cargaYaRegistradaPD_(hR, t.id)) return false;

  var codigo = String(t.equipo).trim();
  var eq = equiposPD_()[codigo.toUpperCase()] || { opt: codigo, patente: '' };
  var operario = operarioPD_(t.operador);
  var fecha = fechaComoDate_(t.fecha);
  var fechaTxt = Utilities.formatDate(fecha, CFG.TZ, 'dd/MM/yyyy');
  var gpsOk = gpsValido_(t.lat, t.lon);
  var gpsUrl = gpsOk ? 'https://maps.google.com/?q=' + t.lat + ',' + t.lon : '';
  var he = numPD_(t.horom_ini), hs = numPD_(t.horom_fin);

  var filaLog = 0;
  if (hR) {
    filaLog = hR.getLastRow() + 1;
    hR.getRange(filaLog, 1, 1, 13).setValues([[
      new Date(), String(t.id), ESPEJO.VERSION, fecha, codigo, operario, he, hs,
      '', '', '', 'EN CURSO', 'Desde tarjas.ingecosa.com.ar'
    ]]);
    escribirFechaPD_(hR.getRange(filaLog, 4), fecha);
    hR.getRange(filaLog, 1).setNumberFormat('dd/mm/yyyy hh:mm');
    if (gpsUrl) escribirEnlacePD_(hR.getRange(filaLog, 9), gpsUrl, 'Ver ubicación');
  }

  try {
    return escribirPartePD_(ss, hP, opciones.sinChecklist ? null : hC, hR, filaLog, t, codigo, eq, operario, fecha, fechaTxt, gpsOk, gpsUrl, he, hs);
  } catch (e) {
    if (hR && filaLog) hR.getRange(filaLog, 12, 1, 2).setValues([['ERROR', String(e && e.stack || e)]]);
    throw e;
  }
}

function escribirPartePD_(ss, hP, hC, hR, filaLog, t, codigo, eq, operario, fecha, fechaTxt, gpsOk, gpsUrl, he, hs) {
  var firmaUrl = '';
  try { firmaUrl = firmaEnCarpetaPD_(ss, t.firma, operario, codigo, fechaTxt, t.id); }
  catch (e) { firmaUrl = String(t.firma || ''); }
  if (hR && firmaUrl) escribirEnlacePD_(hR.getRange(filaLog, 10), firmaUrl, 'Ver firma');

  var heads = encabezadosPD_(hP);
  var rP = parteIgualPD_(hP, heads, codigo, operario, he, hs);
  var yaExistia = !!rP;
  if (!yaExistia) {
    var fp = filaPorNombrePD_(heads);
    fp.set('EQUIPO', eq.opt);
    fp.set('CÓDIGO', codigo);
    fp.set('N° SERIE/PATENTE', eq.patente);
    fp.set('OPERARIO', operario);
    fp.set('UBICACIÓN/OBRA PARTICULAR', t.obra || '');
    fp.set('UBICACIÓN GPS', gpsOk ? '' : 'Ubicación no disponible');
    fp.set('HORÓMETRO ENTRADA', he);
    fp.set('HORÓMETRO SALIDA', hs);
    fp.set('TIEMPO TRABAJO (HR)', numPD_(t.horas));
    fp.set('ACEITE MOTOR (L)', numPD_(t.aceite_motor));
    fp.set('ACEITE HIDRÁULICO (L)', numPD_(t.aceite_hidr));
    fp.set('ACEITE TRANSMISIÓN (L)', numPD_(t.aceite_trans));
    fp.set('COMBUSTIBLE (L)', numPD_(t.combustible));
    fp.set('GRASA', t.grasa || 'No');
    fp.set('OBRA GENERAL', '');
    rP = hP.getLastRow() + 1;
    hP.getRange(rP, 1, 1, heads.length).setValues([fp.fila]);
    escribirFechaPD_(hP.getRange(rP, heads.indexOf('FECHA') + 1), fecha);
    if (gpsUrl) escribirEnlacePD_(hP.getRange(rP, heads.indexOf('UBICACIÓN GPS') + 1), gpsUrl, 'Ver ubicación');
    if (firmaUrl) escribirEnlacePD_(hP.getRange(rP, heads.indexOf('FIRMA') + 1), firmaUrl, 'Ver firma');

    var chkEq = t.checklist || []; // PLATAFORMA: era checklistDeTarjaPD_(t.id); CHECKLIST_RESP está en la plataforma y el checklist ya viene armado en satelite_cambios
    if (hC && chkEq.length) filaChecklistPD_(hC, fecha, eq.opt, codigo, operario, gpsUrl, chkEq, '');

    // Implementos usados: parte aparte, sin horómetros, con su checklist.
    var imps = [];
    try { imps = JSON.parse(t.implementos || '[]'); } catch (e) { imps = []; }
    imps.forEach(function (imp) {
      if (!imp.codigo) return;
      var opt = (equiposPD_()[String(imp.codigo).toUpperCase()] || {}).opt || (imp.codigo + (imp.nombre ? ' — ' + imp.nombre : ''));
      var fi = filaPorNombrePD_(heads);
      fi.set('EQUIPO', opt);
      fi.set('CÓDIGO', imp.codigo);
      fi.set('OPERARIO', operario);
      fi.set('UBICACIÓN/OBRA PARTICULAR', t.obra || '');
      fi.set('UBICACIÓN GPS', gpsOk ? '' : 'Ubicación no disponible');
      fi.set('GRASA', 'No');
      fi.set('OBRA GENERAL', '');
      var rI = hP.getLastRow() + 1;
      hP.getRange(rI, 1, 1, heads.length).setValues([fi.fila]);
      escribirFechaPD_(hP.getRange(rI, heads.indexOf('FECHA') + 1), fecha);
      if (gpsUrl) escribirEnlacePD_(hP.getRange(rI, heads.indexOf('UBICACIÓN GPS') + 1), gpsUrl, 'Ver ubicación');
      if (firmaUrl) escribirEnlacePD_(hP.getRange(rI, heads.indexOf('FIRMA') + 1), firmaUrl, 'Ver firma');
      if (hC) filaChecklistPD_(hC, fecha, opt, imp.codigo, operario, gpsUrl, imp.checklist || [], '');
    });
  }

  if (hR) {
    hR.getRange(filaLog, 11, 1, 3).setValues([[rP, 'OK', yaExistia
      ? 'Ya estaba cargado en la fila ' + rP + ' (no se duplicó) · Desde tarjas.ingecosa.com.ar'
      : 'Desde tarjas.ingecosa.com.ar']]);
  }
  SpreadsheetApp.flush();
  sateliteParteEscrito_(rP); // PLATAFORMA: era log_('sistema', 'ESPEJO_OK', codigo + ' ' + t.fecha, 'fila ' + rP); el LOG está en la plataforma: la fila se junta y va en satelite_resultado
  return !yaExistia;
}
