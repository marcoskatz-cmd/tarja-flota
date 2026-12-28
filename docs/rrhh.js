/**
 * Tarja de personal (módulo TARJA_PERSONAL de App INGECO): la hoja de horas de
 * cada operario por quincena, como la planilla de papel "Tarja de personal —
 * control diario de horas". RRHH completa a mano lo que la app no registró.
 *
 * Rutas: rrhh_quincena, rrhh_hoja, rrhh_corregir (Rrhh.gs en ingeco-plataforma).
 */

const app = document.getElementById('app');
const impresion = document.getElementById('impresion');
const APP_INGECO = 'https://app.ingecosa.com.ar/';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hs = (v) => (v == null || v === '' ? '—' : Number(v).toLocaleString('es-AR', { maximumFractionDigits: 1 }));
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const diaCorto = (iso) => { const d = new Date(iso + 'T12:00:00'); return DIAS[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1); };
const ddmm = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);

async function api(action, datos) {
  let r;
  try {
    r = await fetch(window.TARJA_API_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, sesion: window.INGECO_SESION, ...(datos || {}) })
    });
  } catch (e) { throw new Error('No se pudo conectar con el servidor. Revisá la conexión.'); }
  let j;
  try { j = await r.json(); } catch (e) { throw new Error('No se pudo conectar con el servidor.'); }
  if (!j.ok) throw new Error(j.error || 'Ocurrió un error inesperado.');
  return j.data;
}

// ---------- quincenas (misma regla que el servidor) ----------

function hoyIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
}
function desdeDe(iso) { return iso.slice(0, 8) + (Number(iso.slice(8, 10)) <= 15 ? '01' : '16'); }
/** Quincena anterior (-1) o siguiente (+1). */
function corrida(desde, sentido) {
  const d = new Date(desde + 'T12:00:00');
  if (sentido < 0) d.setDate(d.getDate() - 1);
  else if (desde.slice(8) === '01') d.setDate(16);
  else { d.setDate(1); d.setMonth(d.getMonth() + 1); }
  const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  return desdeDe(iso);
}

// ---------- estado ----------

const S = { desde: desdeDe(hoyIso()), q: null, busq: '', hoja: null, editando: false, motivo: '', vista: 'horas', usuarios: null, ubusq: '' };

function iniciar() {
  if (!window.INGECO_USUARIO || !window.INGECO_SESION) {
    app.innerHTML = `<div class="bloqueado"><h2>Abrí esta pantalla desde la app INGECO</h2>
      <p class="sub">${esc(window.INGECO_MOTIVO || 'El acceso se da desde la app, no por link.')}</p>
      <a href="${APP_INGECO}">Ir a la app INGECO</a></div>`;
    return;
  }
  cargarQuincena();
}

async function cargarQuincena() {
  S.hoja = null; S.editando = false;
  app.innerHTML = '<div class="cargando">Cargando…</div>';
  try { S.q = await api('rrhh_quincena', { desde: S.desde }); } catch (e) { return error(e); }
  pintarLista();
}

function error(e) { app.innerHTML = `<div class="banner">${esc(e.message || e)}</div><button class="boton" id="reintentar">Reintentar</button>`; document.getElementById('reintentar').onclick = cargarQuincena; }

// ---------- lista ----------

/** Pestañas de arriba: las horas de la quincena o las cuentas de los operarios. */
function pestanas() {
  return `<div class="rr-pestanas" role="tablist">
    <button role="tab" data-vista="horas" class="${S.vista === 'horas' ? 'activa' : ''}">Horas</button>
    <button role="tab" data-vista="usuarios" class="${S.vista === 'usuarios' ? 'activa' : ''}">Usuarios</button>
  </div>`;
}
function conectarPestanas() {
  app.querySelectorAll('[data-vista]').forEach((b) => {
    b.onclick = () => { S.vista = b.dataset.vista; if (S.vista === 'usuarios') cargarUsuarios(); else cargarQuincena(); };
  });
}

function barraQuincena() {
  const hoy = desdeDe(hoyIso());
  return `<div class="rr-quincena">
    <button class="boton chico" data-q="-1" aria-label="Quincena anterior">‹</button>
    <div><b>${esc(S.q.etiqueta)}</b><span>${ddmm(S.q.desde)} al ${ddmm(S.q.hasta)}</span></div>
    <button class="boton chico" data-q="1" aria-label="Quincena siguiente" ${S.desde >= hoy ? 'disabled' : ''}>›</button>
  </div>`;
}

function pintarLista() {
  const ops = S.q.operarios.filter((o) => !S.busq || norm(o.nombre).includes(norm(S.busq)));
  const sinReg = S.q.operarios.filter((o) => o.dias_sin_registro > 0).length;
  app.innerHTML = `
    ${pestanas()}
    ${barraQuincena()}
    ${sinReg ? `<div class="banner info">${sinReg === 1 ? 'Un operario tiene' : sinReg + ' operarios tienen'} días sin hora de entrada o salida: la app vieja no las registra. Se completan a mano desde la hoja de cada uno.</div>` : ''}
    <div class="rr-acciones">
      <input type="search" id="busq" placeholder="Buscar operario" value="${esc(S.busq)}" autocomplete="off">
      <button class="boton chico" id="excel" ${S.q.operarios.length ? '' : 'disabled'}>Excel</button>
      <button class="boton chico" id="todas" ${S.q.operarios.length ? '' : 'disabled'}>Todas en PDF</button>
    </div>
    ${S.q.operarios.length ? '' : '<div class="vacio">No hay jornadas en esta quincena.</div>'}
    <div class="lista">${ops.map((o) => `
      <button class="fila rr-op" data-clave="${esc(o.clave)}">
        <div class="cuerpo"><div class="t">${esc(o.nombre)}</div>
          <div class="m">${o.dias_trabajados} ${o.dias_trabajados === 1 ? 'día' : 'días'} · ${o.dias_sin_registro === o.dias_trabajados ? 'sin horas de reloj' : hs(o.horas_persona) + ' h persona'} · ${hs(o.horas_maquina)} h máquina</div></div>
        ${o.dias_sin_registro ? `<span class="etq rr-sin">${o.dias_sin_registro} sin registrar</span>` : ''}
      </button>`).join('')}</div>`;
  conectarPestanas();
  app.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => { S.desde = corrida(S.desde, Number(b.dataset.q)); cargarQuincena(); }; });
  const busq = document.getElementById('busq');
  busq.oninput = () => { S.busq = busq.value; const pos = busq.selectionStart; pintarLista(); const b = document.getElementById('busq'); b.focus(); b.setSelectionRange(pos, pos); };
  app.querySelectorAll('.rr-op').forEach((b) => { b.onclick = () => abrirHoja(b.dataset.clave); });
  document.getElementById('excel').onclick = () => conTodas(bajarExcel);
  document.getElementById('todas').onclick = () => conTodas(imprimirTodas);
}

// ---------- hoja de un operario ----------

async function abrirHoja(clave) {
  app.innerHTML = '<div class="cargando">Cargando…</div>';
  try { S.hoja = await api('rrhh_hoja', { desde: S.desde, clave }); } catch (e) { return error(e); }
  S.editando = false; S.motivo = '';
  pintarHoja();
  window.scrollTo(0, 0);
}

function obsDe(d) {
  const p = d.maquinas.map((m) => `${m.equipo}${m.obra ? ' · ' + m.obra : ''} · ${m.horas_maquina == null ? 'en curso' : hs(m.horas_maquina) + ' h máq.'}`);
  (d.avisos || []).forEach((a) => p.push('⚠ ' + a));
  if (d.cargo_a) p.push('cargó por la app vieja a las ' + d.cargo_a);
  if (d.corregido_por) p.push('cargado por ' + d.corregido_por + ': ' + d.motivo);
  return p;
}

function celdaHora(d, campo) {
  const v = d[campo], o = d['origen_' + campo];
  if (!d.trabajado) return '';
  if (o === 'sin_registrar' || !v) return '<span class="rr-sinreg">sin registrar</span>';
  const masUno = campo === 'salida' && d.entrada && v < d.entrada ? ' <small>(+1 día)</small>' : '';
  const clase = o === 'manual' ? 'rr-manual' : d.a_revisar ? 'rr-revisar' : '';
  return `<span class="${clase}">${esc(v)}</span>${masUno}`;
}

function firmaDe(d, campo) {
  if (!d.trabajado || !d[campo]) return '';
  if (d['origen_' + campo] === 'manual') return '<span class="rr-manual">RRHH</span>';
  return d.firma === 'usuario' ? '✓ con usuario' : d.firma === 'dibujada' ? 'firmó en la app' : '';
}

function pintarHoja() {
  const h = S.hoja, ed = S.editando;
  app.innerHTML = `
    <button class="boton chico rr-volver" id="volver">‹ Volver a la lista</button>
    <div class="rr-hoja-cab">
      <div class="rr-nombre">${esc(h.nombre)}</div>
      <div class="m">${esc(h.etiqueta)} · ${ddmm(h.desde)} al ${ddmm(h.hasta)}</div>
      <div class="m">Categoría: ${esc(h.categoria || '—')} · Legajo: ${esc(h.legajo || '—')}</div>
    </div>
    <div class="datos rr-tot">
      <div class="dato"><span>Días trabajados</span><b>${h.totales.dias_trabajados}</b></div>
      <div class="dato"><span>Horas persona</span><b>${hs(h.totales.horas_persona)}</b></div>
      <div class="dato"><span>Horas máquina</span><b>${hs(h.totales.horas_maquina)}</b></div>
    </div>
    ${ed ? `<div class="rr-editor">
        <label>Motivo (para todos los cambios)<input id="motivo" placeholder="Ej.: según planilla papel 1ra quincena dic" value="${esc(S.motivo)}"></label>
        <div class="fila-acciones"><button class="boton" id="cancelar">Cancelar</button><button class="boton primario" id="guardar">Guardar</button></div>
        <div id="errorEd"></div>
      </div>` : `<div class="fila-acciones"><button class="boton" id="pdf">PDF</button><button class="boton primario" id="editar">Completar horas</button></div>`}
    <div class="rr-dias">${h.dias.map((d, i) => `
      <div class="rr-dia ${d.trabajado ? '' : 'libre'}" data-fecha="${d.fecha}">
        <div class="rr-fecha"><b>${i + 1}</b> ${diaCorto(d.fecha)}</div>
        <div class="rr-horas">
          ${ed ? `<label>Entrada<input type="time" data-campo="entrada" value="${esc(d.entrada)}"></label>
                  <label>Salida<input type="time" data-campo="salida" value="${esc(d.salida)}"></label>`
               : `<div><span>Entrada</span>${celdaHora(d, 'entrada') || '—'}</div>
                  <div><span>Salida</span>${celdaHora(d, 'salida') || '—'}</div>
                  <div><span>Horas</span>${d.horas == null ? '—' : hs(d.horas)}${d.a_revisar ? ' <small class="rr-revisar">a revisar</small>' : ''}</div>
                  ${d.trabajado && d.firma === 'usuario' ? '<div><span>Firma</span>✓ con usuario</div>' : ''}`}
        </div>
        ${obsDe(d).length ? `<div class="rr-obs">${obsDe(d).map(esc).join('<br>')}</div>` : ''}
      </div>`).join('')}</div>`;
  document.getElementById('volver').onclick = () => { S.hoja = null; pintarLista(); };
  if (!ed) {
    document.getElementById('editar').onclick = () => { S.editando = true; pintarHoja(); };
    document.getElementById('pdf').onclick = () => imprimir([h]);
    return;
  }
  const motivo = document.getElementById('motivo');
  motivo.oninput = () => { S.motivo = motivo.value; };
  app.querySelectorAll('input[type=time]').forEach((inp) => { inp.dataset.orig = inp.value; inp.oninput = () => inp.classList.toggle('tocado', inp.value !== inp.dataset.orig); });
  document.getElementById('cancelar').onclick = () => { S.editando = false; pintarHoja(); };
  document.getElementById('guardar').onclick = guardar;
}

async function guardar() {
  const cambios = [];
  app.querySelectorAll('.rr-dia').forEach((dia) => {
    const c = { fecha: dia.dataset.fecha };
    dia.querySelectorAll('input[type=time]').forEach((inp) => { if (inp.value !== inp.dataset.orig) c[inp.dataset.campo] = inp.value; });
    if (Object.keys(c).length > 1) cambios.push(c);
  });
  const err = document.getElementById('errorEd');
  if (!cambios.length) { err.innerHTML = '<div class="banner">No cambiaste ninguna hora.</div>'; return; }
  const btn = document.getElementById('guardar');
  btn.disabled = true; btn.textContent = 'Guardando…';
  try {
    await api('rrhh_corregir', { clave: S.hoja.clave, nombre: S.hoja.nombre, motivo: S.motivo, cambios });
    const clave = S.hoja.clave;
    S.q = await api('rrhh_quincena', { desde: S.desde });
    await abrirHoja(clave);
  } catch (e) {
    btn.disabled = false; btn.textContent = 'Guardar';
    err.innerHTML = `<div class="banner">${esc(e.message || e)}</div>`;
  }
}

// ---------- todas las hojas (PDF y Excel) ----------

async function conTodas(fn) {
  const aviso = document.createElement('div');
  aviso.className = 'rr-progreso';
  aviso.textContent = `Preparando ${S.q.operarios.length} hojas…`;
  document.body.appendChild(aviso);
  try {
    const q = await api('rrhh_quincena', { desde: S.desde, completas: true });
    fn(q.hojas);
  } catch (e) {
    alert(e.message || e);
  } finally {
    aviso.remove();
  }
}

function imprimirTodas(hojas) { imprimir(hojas); }

/** Hoja igual a la de papel: una por operario, A4 vertical. "Guardar como PDF" en el diálogo de impresión. */
function imprimir(hojas) {
  impresion.innerHTML = hojas.map((h) => `
    <section class="papel">
      <table class="papel-cab">
        <tr><td class="papel-logo" rowspan="3">INGECO</td><td class="papel-tit" colspan="2">TARJA DE PERSONAL — CONTROL DIARIO DE HORAS</td></tr>
        <tr><td class="papel-et">CATEGORÍA ${esc(h.categoria || '')}</td><td class="papel-nom" rowspan="2">${esc(h.nombre.toUpperCase())}<br><small>${esc(h.etiqueta)} · ${ddmm(h.desde)} al ${ddmm(h.hasta)}</small></td></tr>
        <tr><td class="papel-et">LEGAJO Nº ${esc(h.legajo || '')}</td></tr>
      </table>
      <table class="papel-tabla">
        <thead><tr><th>Nº</th><th>FECHA</th><th>HORA ENTRADA</th><th>FIRMA</th><th>HORA SALIDA</th><th>FIRMA</th><th>HORAS</th><th>OBSERVACIONES</th></tr></thead>
        <tbody>${h.dias.map((d, i) => `<tr class="${d.trabajado ? '' : 'libre'}">
          <td>${i + 1}</td><td>${ddmm(d.fecha)}</td>
          <td>${celdaHora(d, 'entrada')}</td><td>${firmaDe(d, 'entrada')}</td>
          <td>${celdaHora(d, 'salida')}</td><td>${firmaDe(d, 'salida')}</td>
          <td>${d.horas == null ? '' : hs(d.horas)}</td>
          <td class="papel-obs">${obsDe(d).map(esc).join('<br>')}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="6">Totales: ${h.totales.dias_trabajados} días · ${hs(h.totales.horas_maquina)} h máquina</td><td>${hs(h.totales.horas_persona)}</td><td></td></tr></tfoot>
      </table>
      <div class="papel-firmas"><div>FIRMA Y ACLARACIÓN DEL RESPONSABLE</div><div>FIRMA Y ACLARACIÓN DEL EMPLEADO</div></div>
      <div class="papel-pie">Generado por la Tarja de equipos el ${new Date().toLocaleString('es-AR')} · "sin registrar": la app no tiene ese dato · RRHH: hora cargada a mano por RRHH.</div>
    </section>`).join('');
  window.print();
}

function bajarExcel(hojas) {
  const filas = [['fecha', 'operario', 'legajo', 'entrada', 'salida', 'horas_persona', 'equipos', 'horas_maquina', 'origen', 'corregida', 'a_revisar', 'firma']];
  const n = (v) => (v == null || v === '' ? '' : String(v).replace('.', ','));
  hojas.forEach((h) => h.dias.filter((d) => d.trabajado).forEach((d) => {
    const origen = d.origen_entrada === 'manual' || d.origen_salida === 'manual' ? 'manual'
      : d.maquinas.some((m) => m.origen === 'nueva') ? 'app nueva' : 'app vieja';
    const hm = d.maquinas.reduce((s, m) => s + (m.horas_maquina || 0), 0);
    filas.push([ddmm(d.fecha), h.nombre, h.legajo, d.entrada, d.salida, n(d.horas), d.maquinas.map((m) => m.equipo).join(' + '),
      n(Math.round(hm * 10) / 10), origen, d.corregido_por ? 'sí: ' + d.motivo : '', d.a_revisar ? 'sí' : '', d.firma === 'usuario' ? 'con usuario' : d.firma]);
  }));
  // Un texto que empieza con = + - @ Excel lo toma como fórmula: se le antepone un apóstrofo.
  const csv = filas.map((f) => f.map((c) => { let s = String(c == null ? '' : c); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'tarja-personal-' + S.q.desde + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
}

// ---------- usuarios (cuentas de campo: ingreso con nombre y DNI) ----------

const ROLES = { operario: 'Operario', mecanico: 'Mecánico', jefe_taller: 'Jefe de taller', compras: 'Compras', pavimax: 'Vendedor PAVIMAX' };

async function cargarUsuarios() {
  app.innerHTML = pestanas() + '<div class="cargando">Cargando…</div>';
  conectarPestanas();
  try { S.usuarios = await api('campo_usuarios', {}); } catch (e) { return error(e); }
  pintarUsuarios();
}

function pintarUsuarios() {
  const U = S.usuarios;
  const lista = U.usuarios.filter((u) => !S.ubusq || norm(u.nombre + ' ' + u.otros_nombres + ' ' + u.legajo).includes(norm(S.ubusq)));
  app.innerHTML = `
    ${pestanas()}
    <div class="banner info">Ingreso con DNI: <b>${U.login === 'obligatorio' ? 'obligatorio' : 'opcional'}</b>. ${U.login === 'obligatorio'
      ? 'Nadie abre ni cierra una jornada sin entrar con su DNI.'
      : 'Quien tiene cuenta entra con su DNI y la jornada queda firmada con su usuario; el resto sigue como hoy.'}</div>
    <div class="rr-acciones">
      <input type="search" id="ubusq" placeholder="Buscar por nombre o legajo" value="${esc(S.ubusq)}" autocomplete="off">
      <button class="boton chico primario" id="nueva">Nueva cuenta</button>
    </div>
    ${U.usuarios.length ? '' : '<div class="vacio">Todavía no hay cuentas. Se cargan con la lista de RRHH o de a una con "Nueva cuenta".</div>'}
    <div class="lista">${lista.map((u) => `
      <button class="fila rr-usu" data-id="${esc(u.id)}">
        <div class="cuerpo"><div class="t">${esc(u.nombre)}</div>
          <div class="m">${esc(ROLES[u.rol] || u.rol)}${u.legajo ? ' · legajo ' + esc(u.legajo) : ''}${u.categoria ? ' · ' + esc(u.categoria) : ''}${u.sesiones ? ' · ' + u.sesiones + (u.sesiones === 1 ? ' celular' : ' celulares') : ''}</div></div>
        ${u.bloqueado ? '<span class="etq rr-sin">bloqueado</span>' : ''}${u.activo ? '' : '<span class="etq rr-inactivo">de baja</span>'}
      </button>`).join('')}</div>`;
  conectarPestanas();
  const b = document.getElementById('ubusq');
  b.oninput = () => { S.ubusq = b.value; const pos = b.selectionStart; pintarUsuarios(); const x = document.getElementById('ubusq'); x.focus(); x.setSelectionRange(pos, pos); };
  document.getElementById('nueva').onclick = () => fichaUsuario(null);
  app.querySelectorAll('.rr-usu').forEach((x) => { x.onclick = () => fichaUsuario(U.usuarios.find((u) => u.id === x.dataset.id)); });
}

function fichaUsuario(u) {
  const nuevo = !u;
  u = u || { nombre: '', legajo: '', categoria: '', rol: 'operario', otros_nombres: '', activo: true, bloqueado: false, sesiones: 0 };
  app.innerHTML = `
    <button class="boton chico rr-volver" id="volver">‹ Volver a usuarios</button>
    <div class="rr-nombre">${nuevo ? 'Nueva cuenta' : esc(u.nombre)}</div>
    ${u.bloqueado ? '<div class="banner">Bloqueado: escribió mal el DNI 5 veces seguidas.</div>' : ''}
    <div class="rr-ficha">
      <label>Nombre y apellido<input id="f_nombre" value="${esc(u.nombre)}" autocomplete="off"></label>
      <label>DNI${nuevo ? '' : ' (dejalo vacío para no cambiarlo)'}<input id="f_dni" inputmode="numeric" autocomplete="off" placeholder="${nuevo ? 'Ej.: 30123456' : '••••••••'}"></label>
      <label>Legajo<input id="f_legajo" value="${esc(u.legajo)}" inputmode="numeric" autocomplete="off"></label>
      <label>Categoría<input id="f_categoria" value="${esc(u.categoria)}" autocomplete="off"></label>
      <label>Rol<select id="f_rol">${Object.keys(ROLES).map((r) => `<option value="${r}" ${u.rol === r ? 'selected' : ''}>${ROLES[r]}</option>`).join('')}</select></label>
      <label>Otros nombres con que figura en la tarja<input id="f_otros" value="${esc(u.otros_nombres)}" placeholder="Ej.: Pérez Juan; Juancito Pérez" autocomplete="off">
        <small>Separados por punto y coma. Une sus jornadas viejas a esta persona.</small></label>
      <label class="rr-check"><input type="checkbox" id="f_activo" ${u.activo ? 'checked' : ''}> Activo</label>
      <div id="f_error"></div>
      <div class="fila-acciones"><button class="boton" id="cancelar">Cancelar</button><button class="boton primario" id="guardarU">Guardar</button></div>
      ${nuevo ? '' : `<div class="fila-acciones">
        ${u.bloqueado ? '<button class="boton" id="desbloquear">Desbloquear</button>' : ''}
        ${u.sesiones ? `<button class="boton" id="revocar">Cerrar la sesión en ${u.sesiones === 1 ? 'su celular' : 'sus ' + u.sesiones + ' celulares'}</button>` : ''}
      </div>`}
    </div>`;
  const volver = () => pintarUsuarios();
  document.getElementById('volver').onclick = volver;
  document.getElementById('cancelar').onclick = volver;
  const err = document.getElementById('f_error');
  const accion = async (action, datos, boton) => {
    boton.disabled = true; err.innerHTML = '';
    try { await api(action, datos); await cargarUsuarios(); }
    catch (e) { boton.disabled = false; err.innerHTML = `<div class="banner">${esc(e.message || e)}</div>`; }
  };
  const g = document.getElementById('guardarU');
  g.onclick = () => accion('campo_guardar', {
    id: u.id || '', nombre: document.getElementById('f_nombre').value, dni: document.getElementById('f_dni').value,
    legajo: document.getElementById('f_legajo').value, categoria: document.getElementById('f_categoria').value,
    rol: document.getElementById('f_rol').value, otros_nombres: document.getElementById('f_otros').value,
    activo: document.getElementById('f_activo').checked
  }, g);
  const d = document.getElementById('desbloquear'); if (d) d.onclick = () => accion('campo_desbloquear', { id: u.id }, d);
  const r = document.getElementById('revocar'); if (r) r.onclick = () => accion('campo_revocar', { id: u.id }, r);
  window.scrollTo(0, 0);
}

iniciar();
