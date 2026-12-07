/**
 * SATÉLITE DE LA TARJA — funciones chicas que Espejo.gs y TrabajosPendientes.gs usan y que en el backend original
 * viven en otros archivos (Config.gs, Reglas.gs, Fuentes.gs, Tarjas.gs). Copiadas tal cual, sin ningún cambio
 * (lo verifica tests/sistemas/tarjas-satelite.test.mjs); de cada archivo se trajo solo lo que se usa acá.
 */

// ---------- de Config.gs ----------

var PROP = PropertiesService.getScriptProperties();

var CFG = {
  MAX_HORAS_JORNADA: 14,
  TZ: 'America/Argentina/Buenos_Aires',
  MODULO: 'TARJAS',
  URL_PWA: 'https://marcoskatz-cmd.github.io/tarja-flota/',
  URL_PANEL: 'https://marcoskatz-cmd.github.io/tarja-flota/panel.html'
};

// ---------- helpers de propiedades ----------

function prop_(k) { return PROP.getProperty(k); }

function setProp_(k, v) { PROP.setProperty(k, String(v)); }

function borrarProp_(k) { PROP.deleteProperty(k); }

/** Fecha/hora SIEMPRE del servidor, nunca del dispositivo. */
function ahora_() { return new Date(); }

function hoyStr_() { return Utilities.formatDate(ahora_(), CFG.TZ, 'yyyy-MM-dd'); }

// ---------- de Reglas.gs ----------

/** Mayúsculas, sin acentos ni símbolos: para comparar textos de planillas. */
function normalizarTexto_(s) {
  return String(s == null ? '' : s)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Fecha de planilla a 'yyyy-MM-dd'. Acepta Date, 'dd/mm/yyyy' y 'yyyy-mm-dd'; si no, ''. */
function fechaIso_(v) {
  var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
  if (v instanceof Date || (v && typeof v.getFullYear === 'function')) {
    if (isNaN(v.getTime())) return '';
    return v.getFullYear() + '-' + p2(v.getMonth() + 1) + '-' + p2(v.getDate());
  }
  var t = String(v == null ? '' : v).trim();
  var m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return m[3] + '-' + p2(+m[2]) + '-' + p2(+m[1]);
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  return '';
}

// ---------- de Fuentes.gs ----------

/** Índice de columna por sinónimos, normalizando acentos y símbolos. -1 si no está. */
function idx_(header, sinonimos) {
  var h = header.map(function (c) { return normalizarTexto_(c).replace(/ /g, ''); });
  for (var i = 0; i < sinonimos.length; i++) {
    var k = h.indexOf(normalizarTexto_(sinonimos[i]).replace(/ /g, ''));
    if (k >= 0) return k;
  }
  return -1;
}

// ---------- de Tarjas.gs ----------

function gpsValido_(lat, lon) {
  var a = Number(lat), b = Number(lon);
  return lat !== '' && lat != null && lon !== '' && lon != null && isFinite(a) && isFinite(b) && (a !== 0 || b !== 0);
}
