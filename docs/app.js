/**
 * PWA del operario.
 *
 * Criterio: una sola cosa en pantalla por vez, el botón de avanzar aparece
 * solamente cuando el paso está completo, y nada de texto libre donde alcance
 * con elegir. Alguien que nunca la vio tiene que terminar sin leer nada.
 *
 * Orden:
 *   Primera vez → ¿quién sos? (nómina) → ¿qué equipo? (con pistas y confirmación)
 *   Apertura    → foto del horómetro con el valor debajo → obra → enviar (entrega 3:
 *                 sin revisión ni firma, solo la hora de arranque)
 *   Cierre      → foto del horómetro con el valor debajo → revisión del equipo por
 *                 clasificación (con implementos) → consumos y firma → ¡Carga registrada!
 *                 Mismos pasos y textos que la app vieja de PARTES DIARIOS.

 *   Quedó abierta por otro → cerrarla yo (foto + valor + motivo) → después abro la mía
 *
 * Funciona sin señal: datos de referencia cacheados (Datos), cargas en cola
 * (API) y estado de la jornada abierta recordado en el celular.
 */

const app = document.getElementById('app');
const colaAviso = document.getElementById('colaAviso');
const hEquipo = document.getElementById('hEquipo');
const hFecha = document.getElementById('hFecha');
const hQuien = document.getElementById('hQuien');
const btnCambiar = document.getElementById('btnCambiar');

const MAX_HORAS = 14;   // mismo valor que CONFIG del servidor (el servidor manda)

let estado = null;      // respuesta de `estado` (o armada desde caché)
let borrador = null;    // lo que el operario viene cargando
let equipo = null;      // equipo elegido (objeto de Datos)
let quien = null;       // identidad {legajo, nombre, manual}

// ---------- utilidades ----------

function pintar(html) {
  app.innerHTML = '<div id="cartelGps"></div>' + html;
  pintarCartelGps();
}

// ---------- cartel de ubicación ----------

/**
 * Sin ubicación no hay mapa ni "Ver ubicación" en PARTES DIARIOS. La carga
 * nunca se bloquea por esto: el cartel solo insiste hasta que el GPS ande.
 */
function pintarCartelGps() {
  const cont = document.getElementById('cartelGps');
  if (!cont || !window.Camara) return;
  const e = Camara.estadoGps();
  const textos = {
    preguntar: `<strong>📍 Activá la ubicación.</strong> Cuando el celular pregunte, tocá <strong>Permitir</strong>. Así sabemos dónde está cada equipo.
      <div style="height:.5rem"></div><button class="secundaria" id="btnGps">Activar ubicación</button>`,
    denegado: `<strong>📍 La ubicación está bloqueada.</strong> La necesitamos para saber dónde está cada equipo.<br>
      Tocá el <strong>candado</strong> (o los <strong>tres puntos ⋮ → ℹ️</strong>) arriba, al lado de la dirección, entrá a <strong>Permisos → Ubicación</strong> y elegí <strong>Permitir</strong>.<br>
      Si la abrís desde el ícono: <strong>Ajustes del celular → Aplicaciones → Chrome → Permisos → Ubicación → Permitir</strong>. Después volvé a abrir la app.`,
    apagado: `<strong>📍 La ubicación del celular está apagada.</strong> Bajá la barra de arriba de la pantalla y tocá <strong>Ubicación</strong> para encenderla.
      <div style="height:.5rem"></div><button class="secundaria" id="btnGps">Ya la encendí</button>`,
    sin_gps: '<strong>📍 Este celular no da la ubicación.</strong> Avisale a tu supervisor.'
  };
  if (e === 'ok' || !textos[e]) { cont.innerHTML = ''; return; }
  cont.innerHTML = aviso('alerta', textos[e]);
  const b = document.getElementById('btnGps');
  if (b) b.onclick = () => { b.textContent = 'Buscando ubicación…'; b.disabled = true; Camara.pedirGps(); setTimeout(pintarCartelGps, 15000); };
}
if (window.Camara) Camara.alCambiarGps(pintarCartelGps);
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function aviso(tipo, texto) { return `<div class="aviso ${tipo}">${texto}</div>`; }

function conError(fn) {
  return async (...args) => {
    try { await fn(...args); }
    catch (e) {
      const arriba = document.createElement('div');
      arriba.className = 'aviso error';
      arriba.textContent = e.message;
      app.prepend(arriba);
      window.scrollTo(0, 0);
    }
  };
}

function horaLocal() {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
function hoyLocal() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// Estado de jornada abierta recordado en el celular (para operar sin señal).
function claveAbierta(codigo) { return 'tf_abierta_' + codigo; }
function abiertaLocal(codigo) {
  try { return JSON.parse(localStorage.getItem(claveAbierta(codigo)) || 'null'); } catch (e) { return null; }
}
function guardarAbiertaLocal(codigo, info) { localStorage.setItem(claveAbierta(codigo), JSON.stringify(info)); }
function borrarAbiertaLocal(codigo) { localStorage.removeItem(claveAbierta(codigo)); }

// ---------- cargas guardadas sin señal ----------

function pintarCola(pendientes) {
  if (!pendientes.length) { colaAviso.hidden = true; return; }
  colaAviso.hidden = false;
  const n = pendientes.length;
  colaAviso.innerHTML = `
    <span>${n} carga${n === 1 ? '' : 's'} guardada${n === 1 ? '' : 's'} en el celular, sin enviar todavía.</span>
    <button id="btnEnviarCola">Enviar ahora</button>`;
  document.getElementById('btnEnviarCola').onclick = async (ev) => {
    ev.target.disabled = true;
    ev.target.textContent = 'Enviando…';
    const ok = await API.sincronizar(() => {});
    if (ok) iniciar(); else { ev.target.disabled = false; ev.target.textContent = 'Enviar ahora'; }
  };
}
API.alCambiarCola(pintarCola);

// ---------- arranque ----------

function pintarEncabezado() {
  hQuien.textContent = quien ? quien.nombre + (quien.token ? ' ✓' : '') : '';
  hQuien.hidden = !quien;
  hEquipo.textContent = equipo ? equipo.codigo : 'Tarja de equipos';
  hFecha.textContent = equipo ? (equipo.descripcion || '') : '';
  btnCambiar.hidden = !equipo;
}

async function iniciar(yaReingreso) {
  pintar('<div class="cargando">Cargando…</div>');
  try {
    await Datos.cargar();
  } catch (e) {
    return pintar(aviso('alerta', esc(e.message)) + `<button class="principal" onclick="location.reload()">Reintentar</button>`);
  }

  quien = Identidad.actual();
  if (!quien) return pantallaIdentidad();

  const cod = Selector.actual();
  equipo = cod ? Datos.equipo(cod) : null;
  if (!equipo) return pantallaSelector();
  pintarEncabezado();

  // Antes que nada, mandar lo que haya quedado en cola sin señal.
  // Si quedó algo por una sesión cerrada: se le pide el DNI solo a su dueño (una vez); lo de
  // otra persona espera en el celular a que esa persona vuelva a entrar.
  let mia = false;
  const ajenas = new Set();
  await API.sincronizar((a) => {
    if (a.tipo !== 'sesion') return;
    const d = a.item.datos || {};
    if (quien && quien.id && d.usuario_campo_id === quien.id) mia = true; else ajenas.add(d.operador || 'otra persona');
  });
  if (mia && !yaReingreso) {
    await reingresar('Tu sesión se cerró. Volvé a ingresar con tu DNI para mandar lo que quedó guardado.');
    return iniciar(true);
  }
  const cola = await API.pendientesEnCola();
  pintarCola(cola);
  if (ajenas.size && !colaAviso.hidden) {
    colaAviso.insertAdjacentHTML('beforeend', `<small>Hay cargas de ${esc([...ajenas].join(', '))}: se mandan cuando ${ajenas.size === 1 ? 'vuelva' : 'vuelvan'} a entrar con su DNI.</small>`);
  }

  // Si la carga de este equipo todavía está en cola, el servidor no la conoce.
  const propia = cola.filter((c) => c.equipo === equipo.codigo);
  if (propia.length) return pantallaEnCola(propia);

  try {
    estado = await API.llamar('estado', { equipo: equipo.codigo });
    estado.offline = false;
    try { localStorage.setItem('tf_pd_' + equipo.codigo, JSON.stringify(estado.pd || {})); } catch (e) { }
    if (estado.abierta) guardarAbiertaLocal(equipo.codigo, { tarja_id: estado.abierta.tarja_id, operador: estado.abierta.operador, legajo: estado.abierta.legajo, horom_ini: estado.abierta.horom_ini, ts: estado.abierta.ts_apertura, enviada: true, revision_al_cierre: estado.abierta.revision_al_cierre === true });
    else borrarAbiertaLocal(equipo.codigo);
  } catch (e) {
    estado = estadoDesdeCache();
  }
  pintarEncabezado();
  pantallaInicio();
}

/** Sin señal: lo que el celular sabe del equipo alcanza para operar. */
function estadoDesdeCache() {
  const ab = abiertaLocal(equipo.codigo);
  return {
    offline: true,
    fecha: hoyLocal(),
    equipo: equipo.codigo,
    tipo_rodado: equipo.tipo_rodado,
    // Sin el dato, la apertura es de la versión anterior (con revisión y firma): el cierre no las pide.
    abierta: ab ? { tarja_id: ab.tarja_id || '', operador: ab.operador, legajo: ab.legajo, horom_ini: ab.horom_ini, ts_apertura: ab.ts, op_id_apertura: ab.op_id, revision_al_cierre: ab.revision_al_cierre === true } : null,
    sugerido: (equipo.horom_tarja === '' || equipo.horom_tarja == null) ? null : Number(equipo.horom_tarja),
    origen_horom: equipo.origen_horom || '',
    checklist_pendiente: !(ab && ab.fecha === hoyLocal()) && localStorage.getItem('tf_checklist_' + equipo.codigo) !== hoyLocal(),
    items: Datos.itemsPara(equipo.tipo_rodado),
    revision: Datos.revisionPara(equipo.clasificacion),
    motivos_cierre_tercero: ['Se olvidó de cerrar', 'Cambio de turno', 'Otro'],
    pd: listasPDLocal(equipo.codigo)
  };
}

function listasPDLocal(codigo) {
  try { return JSON.parse(localStorage.getItem('tf_pd_' + codigo) || '{}'); } catch (e) { return {}; }
}

function esMia(abierta) {
  if (!abierta) return false;
  if (quien.legajo && abierta.legajo) return String(quien.legajo) === String(abierta.legajo);
  return normalizarTexto_(quien.nombre) === normalizarTexto_(abierta.operador);
}

async function pantallaInicio() {
  const sinSenal = estado.offline ? aviso('alerta', 'Sin señal. Podés cargar igual: se guarda en el celular y se envía solo después.') : '';
  // Cargas que el servidor rechazó: se muestran hasta que el operario las vea.
  const rech = await API.rechazadas();
  if (rech.length) return pantallaRechazadas(rech);
  if (estado.abierta && !esMia(estado.abierta)) return pantallaAbiertaPorOtro(sinSenal);
  if (estado.abierta) return pantallaCierre(sinSenal);
  const horom = estado.sugerido === null
    ? 'Sin horómetro previo registrado: el primero que cargues es el que vale.'
    : `Último horómetro: <strong>${estado.sugerido}</strong>${estado.origen_horom === 'INGECOV' ? ' (según mantenimiento)' : ''}`;
  pintar(`
    ${sinSenal}
    <div class="tarjeta centro">
      <div class="codigo">${esc(equipo.codigo)}</div>
      <div class="desc">${esc(equipo.descripcion || '')}</div>
      <div class="tenue">${horom}</div>
    </div>
    <button class="principal" id="abrir">Empezar la jornada</button>
  `);
  document.getElementById('abrir').onclick = aperturaHorometro;
}

/** El servidor rechazó una carga hecha sin señal. No se pierde en silencio. */
function pantallaRechazadas(rech) {
  const r = rech[0];
  const que = r.action === 'abrir' ? 'la apertura' : 'el cierre';
  const cuando = new Date(r.ts).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  pintar(`
    ${aviso('error', `<strong>No se pudo registrar ${que} de ${esc(r.equipo)}</strong> que cargaste el ${esc(cuando)} sin señal.<br>El sistema respondió: <em>${esc(r.error)}</em>`)}
    <p class="ayuda">Si hace falta, cargala de nuevo. Si tenés dudas, avisá a la oficina con el código del equipo y la hora.</p>
    <button class="principal" id="ok">Entendido</button>
  `);
  document.getElementById('ok').onclick = async () => { await API.descartarRechazada(r.id); iniciar(); };
}

// ---------- identidad y equipo ----------

function pantallaIdentidad() {
  equipo = null; pintarEncabezado();
  Identidad.pantalla(app, (id) => { quien = id; iniciar(); });
}

function pantallaSelector() {
  pintarEncabezado();
  Selector.pantalla(app, (e) => { equipo = e; iniciar(); });
}

btnCambiar.onclick = () => { Selector.borrar(); pantallaSelector(); };
hQuien.onclick = () => {
  // Salir: con cuenta de campo también se cierra la sesión en el servidor (si hay señal).
  if (quien && quien.token) API.llamar('campo_salir', { token: quien.token }).catch(() => {});
  Identidad.borrar(); pantallaIdentidad();
};

// ---------- sesión de campo (entrega 2) ----------

function sesionCampo() {
  return quien && quien.token ? { token_campo: quien.token, usuario_campo_id: quien.id || '' } : {};
}

/** Vuelve a pedir el DNI (o quién sos, si no tiene cuenta) y resuelve con la identidad nueva. */
function reingresar(motivo) {
  return new Promise((resolver) => {
    const listo = (id) => { quien = id; pintarEncabezado(); resolver(id); };
    if (quien && quien.id) Identidad.pedirDni(app, { id: quien.id, nombre: quien.nombre }, listo, motivo);
    else { Identidad.borrar(); Identidad.pantalla(app, listo); }
  });
}

/**
 * Manda abrir/cerrar. Si el servidor dice que la sesión se cerró (o que hace falta el DNI),
 * pide el DNI y reintenta con lo ya cargado: no se pierde la foto ni la firma.
 */
async function enviarConSesion(action, datos, cod) {
  try {
    return await API.enviar(action, datos, cod);
  } catch (e) {
    if (!API.RE_SESION_CAMPO.test(e.message) && !/ingresar con tu DNI/.test(e.message)) throw e;
    const id = await reingresar(e.message);
    Object.assign(datos, { token_campo: id.token || '', usuario_campo_id: id.id || '', operador: id.nombre, legajo: id.legajo || '' });
    return API.enviar(action, datos, cod);
  }
}

// ---------- cámara ----------

function pantallaCamara({ titulo, indicacion, conValor, alVolver }) {
  pintar(`
    <h2>${titulo}</h2>
    <div class="camara tarjeta" style="padding:0">
      <video id="vid" playsinline muted></video>
      <div class="indicacion">${indicacion}</div>
    </div>
    <button class="principal" id="btnFoto" disabled>Preparando cámara…</button>
    <div style="height:.5rem"></div>
    <button class="secundaria" id="btnVolver">Volver</button>
  `);
  const vid = document.getElementById('vid');
  const btn = document.getElementById('btnFoto');
  document.getElementById('btnVolver').onclick = () => { Camara.cerrarCamara(); (alVolver || pantallaInicio)(); };

  Camara.abrirCamara(vid).then(() => {
    btn.disabled = false;
    btn.textContent = 'Sacar la foto';
  }).catch(() => {
    pintar(
      aviso('error', 'No se pudo abrir la cámara. Revisá que le hayas dado permiso a la app.') +
      `<button class="principal" onclick="location.reload()">Reintentar</button>`
    );
  });

  btn.onclick = conError(async () => {
    const tsFoto = API.tsLocal();   // hora del celular al sacar la foto (entrega 2: horas de RRHH)
    const foto = Camara.capturar(vid, equipo.codigo, estado.fecha + ' ' + horaLocal());
    Camara.cerrarCamara();
    const volver = () => pantallaCamara({ titulo, indicacion, conValor, alVolver });
    conValor(foto, volver, tsFoto);
  });
}

// ---------- apertura ----------

function aperturaHorometro() {
  borrador = { checklist: [], confirmo_equipo: false };
  pantallaCamara({
    titulo: 'Foto del horómetro',
    indicacion: 'Que se lean los números completos.',
    conValor: (foto, repetir, ts) => { borrador.ts_foto_ini = ts; aperturaValor(foto, repetir); }
  });
}

/** La foto arriba y el número debajo: se tipea mirando la misma imagen. */
function aperturaValor(foto, repetir) {
  const sinPrevio = estado.sugerido === null || estado.sugerido === undefined;
  const sugerido = sinPrevio ? null : Number(estado.sugerido);
  pintar(`
    <h2>Horómetro</h2>
    <img class="previa" src="${foto}" alt="Foto del horómetro">
    <div style="height:.5rem"></div>
    <button class="secundaria" id="rep">Repetir la foto</button>
    <div class="tarjeta" style="margin-top:.9rem">
      <label>Escribí lo que muestra el horómetro</label>
      <input type="number" id="valor" inputmode="decimal" step="0.1" ${sinPrevio ? 'placeholder="Ej.: 4812.5"' : `value="${sugerido}"`}>
      <div class="tenue" style="margin-top:.5rem">${sinPrevio ? 'Sin horómetro previo registrado en ' + esc(equipo.codigo) + '.' : `Último registrado en ${esc(equipo.codigo)}: <strong>${sugerido}</strong>.`}</div>
      <div id="bloqueMotivo" hidden>
        <label>¿Por qué no coincide?</label>
        <textarea id="motivo" rows="3" placeholder="Ej.: el horómetro se reinició, o el valor anterior se cargó mal"></textarea>
      </div>
    </div>
    <button class="principal" id="seguir">Continuar</button>
  `);

  const valor = document.getElementById('valor');
  const bloque = document.getElementById('bloqueMotivo');
  valor.oninput = () => { bloque.hidden = sinPrevio || Math.abs(Number(valor.value) - sugerido) <= 0.001; };
  document.getElementById('rep').onclick = repetir;

  document.getElementById('seguir').onclick = conError(() => {
    const v = Number(valor.value);
    if (valor.value === '' || !isFinite(v) || v < 0) throw new Error('El valor del horómetro no es válido.');
    const motivo = document.getElementById('motivo').value.trim();
    const corregido = !sinPrevio && Math.abs(v - sugerido) > 0.001;
    if (corregido && !motivo) throw new Error('El número no coincide con el último registrado: hace falta explicar por qué.');
    borrador.foto_horometro = foto;
    borrador.horom_ini = v;
    borrador.motivo_correccion = motivo;
    // Misma regla que el servidor, aplicada antes para no esperar la red.
    if (corregido && diferenciaSospechosa_(v, sugerido, estado.origen_horom, 50) && !borrador.confirmo_equipo) {
      return preguntarEquipo(v, sugerido, () => { borrador.confirmo_equipo = true; siguienteTrasHorometro(); });
    }
    siguienteTrasHorometro();
  });
}

function preguntarEquipo(v, sugerido, alConfirmar) {
  pintar(`
    ${aviso('alerta', `El horómetro que tipeaste (<strong>${v}</strong>) está a <strong>${Math.abs(v - sugerido).toFixed(0)} hs</strong> del último registrado (${sugerido}).`)}
    <h2>¿Seguro que estás en ${esc(equipo.codigo)}?</h2>
    <p class="ayuda">${esc(equipo.descripcion || '')}${equipo.lugar ? ' · ' + esc(equipo.lugar) : ''}</p>
    <button class="principal" id="si">Sí, es ${esc(equipo.codigo)}</button>
    <div style="height:.5rem"></div>
    <button class="secundaria" id="no">No, cambiar equipo</button>
  `);
  document.getElementById('si').onclick = alConfirmar;
  document.getElementById('no').onclick = () => { Selector.borrar(); pantallaSelector(); };
}

function siguienteTrasHorometro() {
  // Entrega 3: la revisión del equipo pasó al cierre, como en la app vieja.
  aperturaObra();
}

// ---------- apertura: obra ----------

/** Obra particular, de la misma lista que usaba la app de PARTES DIARIOS; se puede escribir otra. */
function aperturaObra() {
  const obras = (estado.pd && estado.pd.obras) || [];
  const previa = localStorage.getItem('tf_obra_' + equipo.codigo) || '';
  pintar(`
    <h2>¿Dónde trabaja hoy ${esc(equipo.codigo)}?</h2>
    <p class="ayuda">Buscá la obra o escribila si no está.</p>
    <div class="tarjeta">
      <input type="text" id="buscaObra" placeholder="Ej.: Avenida Mitre" value="${esc(previa)}" autocomplete="off">
      <div class="opciones-col" id="listaObras" style="margin-top:.6rem"></div>
    </div>
    <button class="principal" id="seguir" disabled>Empezar la jornada</button>
  `);
  const input = document.getElementById('buscaObra');
  const lista = document.getElementById('listaObras');
  const seguir = document.getElementById('seguir');
  let elegida = '';

  function pintarLista() {
    const q = normalizarTexto_(input.value);
    const vis = obras.filter((o) => !q || normalizarTexto_(o).includes(q)).slice(0, 8);
    lista.innerHTML = vis.map((o) => `<button class="opcion${o === elegida ? ' elegido' : ''}" data-o="${esc(o)}">${esc(o)}</button>`).join('');
    lista.querySelectorAll('.opcion').forEach((b) => {
      b.onclick = () => { elegida = b.dataset.o; input.value = elegida; revisar(); pintarLista(); };
    });
  }
  function revisar() {
    const v = input.value.trim();
    if (elegida && v !== elegida) elegida = '';
    seguir.disabled = !v;
    seguir.textContent = v && !elegida && !obras.some((o) => normalizarTexto_(o) === normalizarTexto_(v)) ? `Usar "${v}" y empezar` : 'Empezar la jornada';
  }
  input.oninput = () => { revisar(); pintarLista(); };
  pintarLista(); revisar();

  seguir.onclick = conError(async () => {
    const v = input.value.trim();
    const exacta = obras.find((o) => normalizarTexto_(o) === normalizarTexto_(v));
    borrador.obra = exacta || v;
    localStorage.setItem('tf_obra_' + equipo.codigo, borrador.obra);
    return enviarApertura(seguir);
  });
}

// ---------- apertura: envío ----------

/**
 * Apertura corta (entrega 3): foto, horómetro y obra. La revisión del equipo
 * y la firma se hacen al cerrar, como en la app vieja.
 */
async function enviarApertura(btn) {
  btn.disabled = true; btn.textContent = 'Enviando…';
  const datos = {
    equipo: equipo.codigo,
    legajo: quien.legajo || '',
    operador: quien.nombre,
    operador_manual: !!quien.manual,
    foto_horometro: borrador.foto_horometro,
    horom_ini: borrador.horom_ini,
    motivo_correccion: borrador.motivo_correccion || '',
    confirmo_equipo: !!borrador.confirmo_equipo,
    obra: borrador.obra || '',
    ts_foto_ini: borrador.ts_foto_ini || '',
    revision_al_cierre: true,
    ...sesionCampo(),
    ...Camara.gpsParaEnvio()
  };
  let r;
  try {
    r = await enviarConSesion('abrir', datos, equipo.codigo);
  } catch (e) {
    if (e.code === 'CONFIRMAR_EQUIPO') {
      return preguntarEquipo(borrador.horom_ini, estado.sugerido, () => { borrador.confirmo_equipo = true; aperturaObra(); });
    }
    btn.disabled = false; btn.textContent = 'Empezar la jornada';
    throw e;
  }
  if (r.encolado) {
    guardarAbiertaLocal(equipo.codigo, { op_id: r.op_id, operador: quien.nombre, legajo: quien.legajo, horom_ini: borrador.horom_ini, ts: hoyLocal() + ' ' + horaLocal(), fecha: hoyLocal(), enviada: false, revision_al_cierre: true });
    Datos.actualizarEquipo(equipo.codigo, { ultimo_operador: quien.nombre, ultima_tarja: hoyLocal(), abierta_por: quien.nombre });
    return pantallaGuardadoSinSeñal('La jornada quedó abierta en este celular.');
  }
  Datos.actualizarEquipo(equipo.codigo, { ultimo_operador: quien.nombre, ultima_tarja: hoyLocal(), abierta_por: quien.nombre });
  iniciar();
}

/** Firma con el dedo en un canvas. Devuelve cómo saber si firmó y la imagen (fondo blanco). */
function armarFirma(canvas, borrar, alCambiar) {
  const ctx = canvas.getContext('2d');
  let firmado = false;
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = rect.width * dpr; canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr); ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.strokeStyle = (window.IG && IG.color('tinta')) || '#0f1a3d';

  let dibujando = false;
  const punto = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); dibujando = true; const p = punto(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); });
  canvas.addEventListener('pointermove', (e) => { if (!dibujando) return; e.preventDefault(); const p = punto(e); ctx.lineTo(p.x, p.y); ctx.stroke(); if (!firmado) { firmado = true; alCambiar(); } });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => canvas.addEventListener(ev, () => { dibujando = false; }));
  borrar.onclick = () => { ctx.clearRect(0, 0, canvas.width, canvas.height); firmado = false; alCambiar(); };

  return {
    firmado: () => firmado,
    imagen: () => {
      const plano = document.createElement('canvas');
      plano.width = canvas.width; plano.height = canvas.height;
      const c2 = plano.getContext('2d');
      c2.fillStyle = '#ffffff'; c2.fillRect(0, 0, plano.width, plano.height); c2.drawImage(canvas, 0, 0);
      return plano.toDataURL('image/jpeg', 0.8);
    }
  };
}

// ---------- jornada abierta por otro ----------

function pantallaAbiertaPorOtro(prefijo) {
  const a = estado.abierta;
  pintar(`
    ${prefijo || ''}
    ${aviso('alerta', `<strong>Quedó abierta por ${esc(a.operador)}</strong> el ${esc(String(a.ts_apertura || '').slice(0, 16))}, con horómetro <strong>${esc(a.horom_ini)}</strong>. Hay que cerrarla antes de empezar la tuya.`)}
    <button class="principal" id="cerrarla">Cerrarla yo</button>
    <div style="height:.5rem"></div>
    <button class="secundaria" id="otro">Elegir otro equipo</button>
  `);
  document.getElementById('cerrarla').onclick = () => pantallaCierre('', true);
  document.getElementById('otro').onclick = () => { Selector.borrar(); pantallaSelector(); };
}

// ---------- cierre ----------
// Mismo orden que la app vieja (entrega 3): horómetro → revisión del equipo
// (con los implementos) → parte del día (consumos y firma) → ¡Carga registrada!

let cierre = null;   // lo que el operario viene cargando al cerrar

/** La jornada se abrió corta (sin firma): la revisión del equipo y la firma van ahora. */
function conRevision() {
  return !!(estado.abierta && estado.abierta.revision_al_cierre);
}

function puntosRevision() {
  if (!conRevision()) return [];
  return (estado.revision && estado.revision.length) ? estado.revision : Datos.revisionPara(equipo.clasificacion);
}

function pantallaCierre(prefijo, tercero) {
  cierre = { tercero: !!tercero, resp: {}, observaciones: '', implementosArmados: false };
  pantallaCamara({
    titulo: 'Foto del horómetro al terminar',
    indicacion: 'Que se lean los números completos.',
    conValor: (foto, repetir, ts) => cierreValor(foto, repetir, ts)
  });
}

function cierreValor(foto, repetir, tsFoto) {
  const a = estado.abierta;
  const ini = Number(a.horom_ini);
  const tercero = cierre.tercero;
  const motivos = estado.motivos_cierre_tercero || ['Se olvidó de cerrar', 'Cambio de turno', 'Otro'];
  pintar(`
    <h2>Horómetro al terminar</h2>
    <img class="previa" src="${foto}" alt="Foto del horómetro">
    <div style="height:.5rem"></div>
    <button class="secundaria" id="rep">Repetir la foto</button>
    <div class="tarjeta" style="margin-top:.9rem">
      <label>Escribí lo que muestra el horómetro</label>
      <input type="number" id="valor" inputmode="decimal" step="0.1" placeholder="Ej.: ${(ini + 8).toFixed(1)}">
      <div class="tenue" style="margin-top:.5rem">Al abrir marcaba <strong>${ini}</strong>${tercero ? ` (la abrió ${esc(a.operador)})` : ''}.</div>
      <div id="calc" class="tenue" style="margin-top:.4rem"></div>
      <div id="bloqueExceso" hidden>
        <label>¿Por qué da más de ${MAX_HORAS} horas?</label>
        <textarea id="motivoExceso" rows="2" placeholder="Ej.: quedó abierta desde ayer, se trabajó dos turnos"></textarea>
      </div>
      ${tercero ? `
        <label>¿Por qué la cerrás vos?</label>
        <div class="opciones-col" id="motivos">
          ${motivos.map((m) => `<button class="opcion" data-m="${esc(m)}">${esc(m)}</button>`).join('')}
        </div>` : ''}
    </div>
    <button class="principal" id="seguir" disabled>Continuar ›</button>
  `);

  const valor = document.getElementById('valor');
  const calc = document.getElementById('calc');
  const seguir = document.getElementById('seguir');
  const bloqueExceso = document.getElementById('bloqueExceso');
  const motivoExceso = document.getElementById('motivoExceso');
  let motivo = '';
  document.getElementById('rep').onclick = repetir;

  function revisar() {
    const v = Number(valor.value);
    const h = v - ini;
    let ok = true;
    let exceso = false;
    if (!valor.value || !isFinite(v)) { calc.textContent = ''; ok = false; }
    else if (h < 0) { calc.textContent = 'El valor es menor que el de apertura. Revisalo.'; ok = false; }
    else if (h > MAX_HORAS) {
      // Jornada que quedó abierta días: se puede cerrar igual, explicando por qué.
      exceso = true;
      calc.textContent = `Daría ${h.toFixed(1)} h, más de las ${MAX_HORAS} de una jornada. Si el número está bien, explicá por qué.`;
      if (!motivoExceso.value.trim()) ok = false;
    }
    else calc.textContent = `Serían ${h.toFixed(1)} horas de trabajo.`;
    bloqueExceso.hidden = !exceso;
    if (tercero && !motivo) ok = false;
    seguir.disabled = !ok;
  }
  valor.oninput = revisar;
  motivoExceso.oninput = revisar;
  if (tercero) {
    document.querySelectorAll('#motivos .opcion').forEach((b) => {
      b.onclick = () => {
        document.querySelectorAll('#motivos .opcion').forEach((x) => x.classList.remove('elegido'));
        b.classList.add('elegido'); motivo = b.dataset.m; revisar();
      };
    });
  }

  seguir.onclick = () => {
    const v = Number(valor.value);
    Object.assign(cierre, {
      foto, tsFoto: tsFoto || '', horom_fin: v, horas: v - ini, motivo,
      exceso: v - ini > MAX_HORAS, motivo_exceso: motivoExceso.value.trim()
    });
    cierreRevision();
  };
}

/** Paso 2 de la vieja: implementos usados y revisión del equipo por clasificación. */
function cierreRevision(volviendo) {
  const puntos = puntosRevision();
  const hayImp = implementosPosibles().length > 0;
  if (!puntos.length && !hayImp) return cierreParte();
  pintar(`
    <h2>Revisión del equipo</h2>
    ${puntos.length ? `<p class="ayuda">Al terminar la jornada, revisá cada punto. Tocá <b>OK</b> si quedó bien o <b>Falla</b> si algo anda mal, y contá brevemente qué viste: eso ayuda al taller a prepararse para el día siguiente.</p>` : ''}
    ${hayImp ? '<div class="tarjeta" id="implementos"></div>' : ''}
    ${Revision.secciones(puntos).map((s) => `
      <div class="tarjeta">
        <h3 style="margin-top:0">${esc(s.seccion)}</h3>
        ${s.puntos.map((p) => `
          <div class="item" data-orden="${p.orden}">
            <div class="texto">${esc(p.item)}</div>
            <div class="opciones">
              <button class="ok" data-estado="OK">✓ OK</button>
              <button class="problema" data-estado="PROBLEMA">✕ Falla</button>
            </div>
            <div class="detalle" hidden></div>
          </div>`).join('')}
      </div>`).join('')}
    ${puntos.length ? `
      <div class="tarjeta">
        <label>Observaciones del checklist</label>
        <div class="tenue">Cualquier detalle general que quieras dejar registrado (opcional).</div>
        <textarea id="obs" rows="2" placeholder="Ej.: el equipo quedó con poca agua en el radiador…">${esc(cierre.observaciones)}</textarea>
      </div>` : ''}
    <button class="principal" id="seguir" disabled>Falta responder</button>
  `);

  const btn = document.getElementById('seguir');
  const resp = cierre.resp;
  // Al volver de sacar la foto de una falla, quedar donde estaba; si no, desde arriba.
  window.scrollTo(0, volviendo ? cierre.scroll || 0 : 0);

  function revisar() {
    const listos = puntos.filter((p) => resp[p.orden]).length;
    const ok = Revision.completa(puntos, resp) && (!hayImp || Implementos.completo());
    btn.disabled = !ok;
    btn.textContent = ok ? 'Continuar al parte ›'
      : listos < puntos.length ? `Falta responder (${listos}/${puntos.length})`
      : !Revision.completa(puntos, resp) ? 'Falta contar qué viste en la falla'
      : 'Falta responder los implementos';
  }

  function armarDetalle(p, r, detalle) {
    detalle.hidden = false;
    detalle.innerHTML = `
      <input type="text" placeholder="¿Qué viste? (obligatorio)" value="${esc(r.comentario || '')}">
      ${r.foto ? `<img class="previa" src="${r.foto}" alt="Foto de la falla" style="margin-top:.5rem">` : ''}
      <div style="height:.5rem"></div>
      <button class="secundaria btn-foto">${r.foto ? 'Repetir la foto' : 'Si podés, sacale una foto'}</button>`;
    const txt = detalle.querySelector('input');
    txt.oninput = () => { r.comentario = txt.value; revisar(); };
    detalle.querySelector('.btn-foto').onclick = () => {
      cierre.scroll = window.scrollY;
      pantallaCamara({
        titulo: p.item,
        indicacion: 'Que se vea la falla.',
        conValor: (f) => { r.foto = f; cierreRevision(true); },
        alVolver: () => cierreRevision(true)
      });
    };
  }

  app.querySelectorAll('.item[data-orden]').forEach((div) => {
    const orden = Number(div.dataset.orden);
    const p = puntos.find((x) => x.orden === orden);
    const detalle = div.querySelector('.detalle');
    const marcar = () => {
      const r = resp[orden];
      div.querySelectorAll('.opciones button').forEach((x) => x.classList.toggle('elegido', !!r && x.dataset.estado === r.estado));
      if (r && r.estado === 'PROBLEMA') armarDetalle(p, r, detalle);
      else { detalle.hidden = true; detalle.innerHTML = ''; }
    };
    div.querySelectorAll('.opciones button').forEach((b) => {
      b.onclick = () => {
        const previa = resp[orden];
        resp[orden] = b.dataset.estado === 'OK' ? { estado: 'OK' }
          : { estado: 'PROBLEMA', comentario: previa && previa.comentario || '', foto: previa && previa.foto || '' };
        marcar(); revisar();
      };
    });
    marcar();
  });

  const obs = document.getElementById('obs');
  if (obs) obs.oninput = () => { cierre.observaciones = obs.value; };
  if (hayImp) {
    Implementos.armar(document.getElementById('implementos'), revisar, cierre.implementosArmados);
    cierre.implementosArmados = true;
  }
  revisar();
  btn.onclick = () => cierreParte();
}

/** Paso 3 de la vieja: consumos y firma. */
function cierreParte() {
  const a = estado.abierta;
  const firmar = conRevision();
  pintar(`
    <h2>Parte del día</h2>
    <div class="tarjeta">
      <h3 style="margin-top:0">¿Cargaste algo hoy? (litros)</h3>
      <div class="tenue">Dejá vacío lo que no cargaste.</div>
      <label>Combustible</label><input type="number" id="fl_comb" inputmode="decimal" min="0" placeholder="0">
      <label>Aceite de motor</label><input type="number" id="fl_motor" inputmode="decimal" min="0" placeholder="0">
      <label>Aceite hidráulico</label><input type="number" id="fl_hidr" inputmode="decimal" min="0" placeholder="0">
      <label>Aceite de transmisión</label><input type="number" id="fl_trans" inputmode="decimal" min="0" placeholder="0">
      <label>¿Se cargó grasa?</label>
      <div class="opciones" id="grasa">
        <button class="opcion" data-g="No">No</button>
        <button class="opcion" data-g="Sí">Sí</button>
      </div>
    </div>
    ${firmar ? `
      <div class="tarjeta">
        <label>Firma del operario</label>
        <canvas class="firma" id="canvas"></canvas>
        <div style="height:.5rem"></div>
        <button class="secundaria" id="borrar">Borrar la firma</button>
      </div>` : ''}
    <button class="principal" id="enviar" disabled>✔ Guardar parte</button>
  `);

  window.scrollTo(0, 0);
  const enviar = document.getElementById('enviar');
  let grasa = '';
  const FLUIDOS = ['fl_comb', 'fl_motor', 'fl_hidr', 'fl_trans'];
  const litros = (id) => Number(document.getElementById(id).value) || 0;
  const firma = firmar ? armarFirma(document.getElementById('canvas'), document.getElementById('borrar'), () => revisar()) : null;

  function revisar() {
    let ok = !!grasa;
    if (FLUIDOS.some((id) => Number(document.getElementById(id).value) < 0)) ok = false;
    if (firma && !firma.firmado()) ok = false;
    enviar.disabled = !ok;
  }
  FLUIDOS.forEach((id) => { document.getElementById(id).oninput = revisar; });
  document.querySelectorAll('#grasa .opcion').forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll('#grasa .opcion').forEach((x) => x.classList.remove('elegido'));
      b.classList.add('elegido'); grasa = b.dataset.g; revisar();
    };
  });

  enviar.onclick = conError(async () => {
    enviar.disabled = true; enviar.textContent = 'Enviando…';
    const datos = {
      foto_horometro: cierre.foto,
      horom_fin: cierre.horom_fin,
      legajo: quien.legajo || '',
      operador: quien.nombre,
      combustible: litros('fl_comb'),
      aceite_motor: litros('fl_motor'),
      aceite_hidr: litros('fl_hidr'),
      aceite_trans: litros('fl_trans'),
      grasa,
      implementos: Implementos.valor(),
      ts_foto_fin: cierre.tsFoto,
      ...sesionCampo(),
      ...Camara.gpsParaEnvio()
    };
    if (firmar) {
      datos.revision = Revision.paraEnviar(puntosRevision(), cierre.resp);
      datos.observaciones = String(cierre.observaciones || '').trim();
      datos.firma = firma.imagen();
    }
    if (cierre.tercero) datos.motivo_cierre_tercero = cierre.motivo;
    if (cierre.exceso) { datos.confirmo_exceso = true; datos.motivo_exceso = cierre.motivo_exceso; }
    if (a.tarja_id) datos.tarja_id = a.tarja_id;
    else datos.op_id_apertura = a.op_id_apertura;
    let r;
    try {
      r = await enviarConSesion('cerrar', datos, equipo.codigo);
    } catch (e) {
      enviar.disabled = false; enviar.textContent = '✔ Guardar parte';
      throw e;
    }
    borrarAbiertaLocal(equipo.codigo);
    Datos.actualizarEquipo(equipo.codigo, { horom_tarja: cierre.horom_fin, origen_horom: 'TARJA', abierta_por: '', ultimo_operador: quien.nombre, ultima_tarja: hoyLocal() });
    if (r.encolado) return pantallaGuardadoSinSeñal('La jornada quedó cerrada en este celular.');
    pantallaCargaRegistrada(cierre.horas, firmar);
  });
}

function pantallaCargaRegistrada(horas, conRev) {
  pintar(`
    <div class="tarjeta centro">
      <div class="codigo">✓</div>
      <h2>¡Carga registrada!</h2>
      <p class="ayuda">${horas.toFixed(1)} horas en ${esc(equipo.codigo)}. ${conRev ? 'El parte y la revisión quedaron guardados.' : 'El parte quedó guardado.'}</p>
    </div>
    <button class="principal" id="otro">Cargar otro equipo</button>
    <div style="height:.5rem"></div>
    <button class="secundaria" id="ok">Listo</button>
  `);
  document.getElementById('otro').onclick = () => { Selector.borrar(); pantallaSelector(); };
  document.getElementById('ok').onclick = iniciar;
}

// ---------- cierre: implementos (batea, carretón, martillo) ----------

function implementosPosibles() {
  return (estado.pd && estado.pd.implementos) || [];
}

/**
 * Para cada implemento que puede usar el equipo: ¿lo usaste? (y marca si
 * corresponde) y, si sí, su checklist OK/Falla con detalle obligatorio. Se
 * guarda como un parte aparte en PARTES DIARIOS, como hacía la app anterior.
 */
const Implementos = (() => {
  let uso = {};
  /** conservar: volver a pintar lo ya respondido (al volver de sacar una foto). */
  function armar(cont, alCambiar, conservar) {
    if (!conservar) uso = {};
    if (!cont) return;
    const lista = implementosPosibles();
    lista.forEach((imp) => { if (!uso[imp.key]) uso[imp.key] = { usado: null, marca: '', chk: {} }; });
    function pintarTodo() {
      cont.innerHTML = '<h3 style="margin-top:0">Implementos</h3>' + lista.map((imp) => {
        const u = uso[imp.key];
        return `<div class="imp" data-k="${imp.key}">
          <label>¿Se utilizó ${esc(imp.nombre)}${imp.codigo ? ' (' + esc(imp.codigo) + ')' : ''} hoy?</label>
          <div class="opciones">
            <button class="opcion${u.usado === true ? ' elegido' : ''}" data-uso="si">Sí</button>
            <button class="opcion${u.usado === false ? ' elegido' : ''}" data-uso="no">No</button>
          </div>
          ${u.usado && imp.marcas ? `<label>¿Cuál?</label><div class="opciones">${imp.marcas.map((m) => `<button class="opcion${u.marca === m ? ' elegido' : ''}" data-marca="${esc(m)}">${esc(m)}</button>`).join('')}</div>` : ''}
          ${u.usado ? imp.items.map((it, i) => {
            const c = u.chk[i] || {};
            return `<div class="item" data-i="${i}">
              <div class="texto">${esc(it)}</div>
              <div class="opciones">
                <button class="ok${c.estado === 'OK' ? ' elegido' : ''}" data-estado="OK">✓ OK</button>
                <button class="problema${c.estado === 'FALLA' ? ' elegido' : ''}" data-estado="FALLA">✕ Falla</button>
              </div>
              ${c.estado === 'FALLA' ? `<input type="text" class="det" placeholder="¿Qué viste? (obligatorio)" value="${esc(c.detalle || '')}">` : ''}
            </div>`;
          }).join('') : ''}
        </div>`;
      }).join('');
      cont.querySelectorAll('.imp').forEach((div) => {
        const imp = lista.find((x) => x.key === div.dataset.k);
        const u = uso[imp.key];
        div.querySelectorAll('[data-uso]').forEach((b) => { b.onclick = () => { u.usado = b.dataset.uso === 'si'; pintarTodo(); alCambiar(); }; });
        div.querySelectorAll('[data-marca]').forEach((b) => { b.onclick = () => { u.marca = b.dataset.marca; pintarTodo(); alCambiar(); }; });
        div.querySelectorAll('.item').forEach((it) => {
          const i = Number(it.dataset.i);
          it.querySelectorAll('[data-estado]').forEach((b) => {
            b.onclick = () => { u.chk[i] = { estado: b.dataset.estado, detalle: '' }; pintarTodo(); alCambiar(); };
          });
          const det = it.querySelector('.det');
          if (det) det.oninput = () => { u.chk[i].detalle = det.value; alCambiar(); };
        });
      });
    }
    pintarTodo();
  }
  function completo() {
    return implementosPosibles().every((imp) => {
      const u = uso[imp.key];
      if (!u || u.usado === null) return false;
      if (!u.usado) return true;
      if (imp.marcas && !u.marca) return false;
      return imp.items.every((_, i) => u.chk[i] && (u.chk[i].estado === 'OK' || (u.chk[i].estado === 'FALLA' && String(u.chk[i].detalle || '').trim())));
    });
  }
  function valor() {
    return implementosPosibles().filter((imp) => uso[imp.key] && uso[imp.key].usado).map((imp) => ({
      key: imp.key,
      marca: uso[imp.key].marca || '',
      checklist: imp.items.map((item, i) => ({ item, estado: uso[imp.key].chk[i].estado, detalle: String(uso[imp.key].chk[i].detalle || '').trim() }))
    }));
  }
  return { armar, completo, valor };
})();

// ---------- pantallas finales ----------

function pantallaGuardadoSinSeñal(extra) {
  pintar(
    aviso('alerta', `<strong>Guardado en el celular.</strong> ${extra || ''} No hay señal, así que se va a enviar solo cuando vuelva. No hace falta cargarlo de nuevo.`) +
    `<button class="principal" id="ok">Entendido</button>`
  );
  document.getElementById('ok').onclick = iniciar;
}

/** Hay cargas de este equipo esperando señal. */
async function pantallaEnCola(items) {
  const rech = await API.rechazadas();
  if (rech.length) return pantallaRechazadas(rech);
  const ultima = items[items.length - 1];
  const ab = abiertaLocal(equipo.codigo);
  let acciones = '';
  estado = estadoDesdeCache();
  // Lo último encolado fue una apertura: se puede cerrar igual, sin señal.
  if (ultima.action === 'abrir' && ab) {
    acciones = `<button class="principal" id="cerrar">Cerrar la jornada</button><div style="height:.5rem"></div>`;
  }
  // Lo último fue un cierre: se puede empezar otra jornada sin esperar la señal.
  if (ultima.action === 'cerrar' && !ab) {
    acciones = `<button class="principal" id="abrir">Empezar otra jornada</button><div style="height:.5rem"></div>`;
  }
  pintar(
    aviso('alerta', `<strong>Hay ${items.length} carga${items.length > 1 ? 's' : ''} de ${esc(equipo.codigo)} sin enviar.</strong> Quedaron guardadas porque no había señal. Se mandan solas cuando vuelva.`) +
    acciones +
    `<button class="secundaria" id="reintentar">Intentar enviar ahora</button>`
  );
  const c = document.getElementById('cerrar');
  if (c) c.onclick = () => pantallaCierre('');
  const ab2 = document.getElementById('abrir');
  if (ab2) ab2.onclick = aperturaHorometro;
  document.getElementById('reintentar').onclick = async (ev) => {
    ev.target.disabled = true; ev.target.textContent = 'Enviando…';
    const ok = await API.sincronizar(() => {});
    if (ok) return iniciar();
    ev.target.disabled = false; ev.target.textContent = 'Intentar enviar ahora';
    app.prepend(Object.assign(document.createElement('div'), { className: 'aviso error', textContent: 'Sigue sin haber señal. Probá más tarde; no se pierde nada.' }));
  };
}

// ---------- ciclo ----------

iniciar();
