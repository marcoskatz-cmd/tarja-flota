/**
 * Cliente de la API + cola offline.
 *
 * Las fotos son pesadas y la señal en obra es mala: la cola vive en IndexedDB
 * (localStorage no aguanta) y sobrevive a que el operario cierre la app o se
 * quede sin batería.
 *
 * Cada operación lleva un `op_id` propio que NO cambia entre reintentos. El
 * backend lo usa para reconocer un envío repetido: si la carga llegó y lo que
 * se cortó fue la respuesta, el reintento devuelve la misma tarja en vez de
 * crear una segunda.
 */

const API_URL = window.TARJA_API_URL;

// ---------- HTTP ----------

const SIN_SEÑAL = 'No se pudo conectar con el servidor.';
const RE_SESION_CAMPO = /Volvé a ingresar con tu DNI/;
// El servidor contestó, pero Google no guardó la foto en ese momento (falla pasajera).
const RE_FALLA_PASAJERA = /No se pudo llegar a Google|Google respondió algo inesperado/i;
const RE_FALTA_APERTURA = /no llegó la apertura/i;

/** Hora del celular 'yyyy-MM-dd HH:mm:ss' (horas de las fotos, de carga y de envío). */
function tsLocal() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}
const CON_HORA = ['abrir', 'cerrar'];

/**
 * Cuánto esperar una respuesta. Con una rayita de señal el pedido puede quedar
 * colgado varios minutos sin fallar, y mientras tanto la cola no se activa.
 * Las cargas llevan fotos: se les da más tiempo según lo que pesan.
 */
function esperaMaxima(action, largo) {
  return CON_HORA.includes(action) ? 60000 + Math.round(largo / 10) : 25000;
}

/** Con el tiempo cumplido corta el pedido. Repetirlo es seguro: el op_id no cambia. */
async function llamar(action, datos = {}) {
  // ts_envio: el servidor lo compara con su reloj para saber si la hora del celular es confiable.
  const cuerpo = JSON.stringify(CON_HORA.includes(action) ? { action, ...datos, ts_envio: tsLocal() } : { action, ...datos });
  const corte = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const reloj = corte ? setTimeout(() => corte.abort(), esperaMaxima(action, cuerpo.length)) : null;
  try {
    return await pedirConCorte(cuerpo, corte ? corte.signal : undefined);
  } finally {
    if (reloj) clearTimeout(reloj);
  }
}

async function pedirConCorte(cuerpo, signal) {
  let r;
  try {
    r = await fetch(API_URL, {
      method: 'POST',
      // text/plain evita el preflight CORS, que Apps Script no contesta.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: cuerpo,
      signal
    });
  } catch (e) {
    // Sin red (o con el tiempo cumplido), fetch tira un error, no devuelve una respuesta fallada.
    // Si esto no se traduce a SIN_SEÑAL, la cola offline nunca se activa.
    throw new Error(SIN_SEÑAL);
  }
  if (!r.ok) throw new Error(SIN_SEÑAL);
  let j;
  try {
    j = await r.json();
  } catch (e) {
    throw new Error(SIN_SEÑAL);
  }
  if (!j.ok) {
    const err = new Error(j.error || 'Ocurrió un error inesperado.');
    if (j.code) err.code = j.code;
    throw err;
  }
  return j.data;
}

// ---------- IndexedDB ----------

const DB_NOMBRE = 'tarja-flota';
const STORE = 'cola';
// Cargas que el servidor rechazó por una regla: no se reintentan, pero tampoco
// desaparecen sin que el operario las vea.
const STORE_RECHAZADAS = 'rechazadas';

function abrirDB() {
  return new Promise((res, rej) => {
    const req = indexedDB.open(DB_NOMBRE, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_RECHAZADAS)) db.createObjectStore(STORE_RECHAZADAS, { keyPath: 'id' });
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(new Error('No se pudo abrir el almacenamiento local.'));
  });
}

async function conStore(modo, fn, nombre = STORE) {
  const db = await abrirDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(nombre, modo);
    const out = fn(tx.objectStore(nombre));
    tx.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
    tx.onerror = () => rej(new Error('Falló el almacenamiento local.'));
    // Con el celular lleno la transacción se aborta sin pasar por onerror: sin esto quedaba esperando para siempre.
    tx.onabort = () => rej(new Error('No se pudo guardar en el celular: puede que esté sin espacio. Borrá algo y volvé a tocar el botón.'));
  });
}

async function guardarRechazada(item, error) {
  // Sin las fotos: pesan y ya no se van a enviar. Queda el qué, el cuándo y el porqué.
  const datos = { ...item.datos };
  ['foto_horometro', 'firma'].forEach((k) => { delete datos[k]; });
  ['checklist', 'revision'].forEach((k) => {
    if (Array.isArray(datos[k])) datos[k] = datos[k].map((c) => ({ ...c, foto: c && c.foto ? '(foto)' : '' }));
  });
  const r = { id: item.id, action: item.action, equipo: item.equipo, ts: item.ts, ts_rechazo: Date.now(), error, datos };
  await conStore('readwrite', (s) => s.put(r), STORE_RECHAZADAS);
}

async function rechazadas() {
  const items = await conStore('readonly', (s) => s.getAll(), STORE_RECHAZADAS);
  return (items || []).sort((a, b) => a.ts - b.ts);
}

async function descartarRechazada(id) {
  return conStore('readwrite', (s) => s.delete(id), STORE_RECHAZADAS);
}

async function encolar(action, datos, equipo) {
  const item = { id: datos.op_id, action, datos, equipo, ts: Date.now() };
  await conStore('readwrite', (s) => s.put(item));
  return item;
}

async function pendientesEnCola() {
  const items = await conStore('readonly', (s) => s.getAll());
  return ordenarCola_(items || []);
}

async function sacarDeCola(id) {
  return conStore('readwrite', (s) => s.delete(id));
}

// ---------- sincronización ----------

const oyentes = [];
function alCambiarCola(fn) { oyentes.push(fn); }
async function avisar() {
  const p = await pendientesEnCola();
  oyentes.forEach((fn) => fn(p));
}

function identidadGuardada() {
  try { return JSON.parse(localStorage.getItem('tf_identidad') || 'null'); } catch (e) { return null; }
}

let sincronizando = false;
// op_id de apertura → tarja_id, para que un cierre encolado encuentre su jornada.
const aperturasEnviadas = {};

/**
 * Envía lo que haya en cola, en orden (aperturas primero). Si falla por red se
 * corta y se reintenta después; si el servidor lo rechaza por una regla, se
 * descarta con aviso (reintentarlo eternamente no lo va a arreglar).
 */
async function sincronizar(alAvisar) {
  if (sincronizando) return false;
  sincronizando = true;
  try {
    const items = await pendientesEnCola();
    for (const it of items) {
      const res = resolverTarjaId_(it, aperturasEnviadas);
      // Si la persona que la cargó volvió a ingresar con su DNI, sale con su sesión nueva.
      const yo = identidadGuardada();
      if (res.datos.usuario_campo_id && yo && yo.id === res.datos.usuario_campo_id && yo.token) res.datos.token_campo = yo.token;
      try {
        const data = await llamar(it.action, res.datos);
        if (it.action === 'abrir' && data && data.tarja) aperturasEnviadas[it.datos.op_id] = data.tarja.id;
        await sacarDeCola(it.id);
        alAvisar && alAvisar({ tipo: 'ok', item: it, data });
      } catch (e) {
        if (e.message === SIN_SEÑAL) {
          alAvisar && alAvisar({ tipo: 'sin_señal' });
          return false;
        }
        // El servidor todavía no tiene la apertura de este cierre: no es un
        // rechazo, se reintenta en la próxima sincronización.
        if (RE_FALTA_APERTURA.test(e.message)) { alAvisar && alAvisar({ tipo: 'espera', item: it }); continue; }
        // Google no pudo guardar la foto ahora: se reintenta. Descartarla acá borraba las fotos y la firma.
        if (RE_FALLA_PASAJERA.test(e.message)) { alAvisar && alAvisar({ tipo: 'espera', item: it }); continue; }
        // Sesión cerrada: no es un rechazo; queda en la cola hasta que esa persona vuelva a ingresar
        // con su DNI. Lo que viene detrás (de esa u otra persona) sigue saliendo.
        if (RE_SESION_CAMPO.test(e.message)) { alAvisar && alAvisar({ tipo: 'sesion', item: it }); continue; }
        await guardarRechazada(it, e.message);
        await sacarDeCola(it.id);
        alAvisar && alAvisar({ tipo: 'rechazado', item: it, error: e.message });
      }
    }
    return true;
  } finally {
    sincronizando = false;
    await avisar();
  }
}

/**
 * Manda ahora; si no hay señal, lo deja en la cola y avisa que quedó guardado.
 * También va a la cola un cierre cuya apertura sigue guardada en este celular.
 * El op_id se genera una sola vez y viaja con la operación.
 */
async function enviar(action, datos, equipo) {
  const conOp = { ...datos, op_id: datos.op_id || crypto.randomUUID() };
  if (CON_HORA.includes(action) && !conOp.ts_carga) conOp.ts_carga = tsLocal();
  try {
    const data = await llamar(action, conOp);
    return { encolado: false, data, op_id: conOp.op_id };
  } catch (e) {
    const esperaApertura = RE_FALTA_APERTURA.test(e.message) &&
      (await pendientesEnCola()).some((it) => it.id === conOp.op_id_apertura);
    if (e.message !== SIN_SEÑAL && !esperaApertura) throw e;
    await encolar(action, conOp, equipo);
    await avisar();
    return { encolado: true, op_id: conOp.op_id };
  }
}

// Reintentar cuando vuelve la señal y cada vez que el operario vuelve a la app:
// el evento `online` solo no alcanza, miente seguido en Android.
window.addEventListener('online', () => sincronizar(() => {}));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) sincronizar(() => {});
});

window.API = { llamar, enviar, sincronizar, pendientesEnCola, alCambiarCola, avisar, rechazadas, descartarRechazada, SIN_SEÑAL, RE_SESION_CAMPO, tsLocal };
