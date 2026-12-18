/**
 * ¿Quién sos? Elegir el nombre de la nómina (buscador por apellido). Si no
 * está, se puede escribir: la tarja queda marcada y el panel la vincula después.
 *
 * Entrega 2: quien tiene cuenta de campo (alta de RRHH) entra con su DNI y la
 * jornada queda firmada con su usuario. Con login "opcional" el resto sigue como
 * siempre; con "obligatorio" solo se listan cuentas.
 */
(function () {
  const CLAVE = 'tf_identidad';

  function actual() {
    try { return JSON.parse(localStorage.getItem(CLAVE) || 'null'); } catch (e) { return null; }
  }
  function guardar(id) { localStorage.setItem(CLAVE, JSON.stringify(id)); }
  function borrar() { localStorage.removeItem(CLAVE); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /** Dibuja la pantalla dentro de `cont` y llama a alElegir({legajo, nombre, manual}). */
  /** Clave de un nombre: mismas palabras en cualquier orden, sin acentos. */
  function clave(n) { return normalizarTexto_(n).split(' ').filter(Boolean).sort().join(' '); }

  /**
   * Opciones para la búsqueda `q`: las cuentas (con su id) y, si el login es opcional, los
   * nombres de la nómina que no son de ninguna cuenta. [{nombre, legajo, cuenta}]
   */
  function opciones_(personas, cuentas, login, q) {
    const palabras = normalizarTexto_(q).split(' ').filter(Boolean);
    if (!palabras.length) return [];
    const coincide = (n) => { const t = normalizarTexto_(n); return palabras.every((w) => t.indexOf(w) >= 0); };
    const tapados = {};
    const deCuentas = (cuentas || []).filter((c) => {
      const nombres = [c.nombre].concat(String(c.otros_nombres || '').split(';')).filter((x) => x.trim());
      nombres.forEach((n) => { tapados[clave(n)] = true; });
      return nombres.some(coincide);
    }).map((c) => ({ nombre: c.nombre, legajo: '', cuenta: c.id, detalle: c.detalle || '' }));
    const sueltos = login === 'obligatorio' ? [] : (personas || [])
      .filter((p) => !tapados[clave(p.nombre)] && coincide(p.nombre))
      .map((p) => ({ nombre: p.nombre, legajo: String(p.legajo || ''), cuenta: '' }));
    return deCuentas.concat(sueltos).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es')).slice(0, 20);
  }

  /** Pide el DNI de una cuenta. `motivo` arriba si es un reingreso. Llama a alElegir con la identidad con token. */
  function pedirDni(cont, cuenta, alElegir, motivo) {
    const login = Datos.get().login;
    cont.innerHTML = `
      ${motivo ? `<div class="aviso alerta">${esc(motivo)}</div>` : ''}
      <h2>${esc(cuenta.nombre)}</h2>
      <p class="ayuda">Escribí tu DNI, sin puntos. Es tu contraseña: no se lo pases a nadie.</p>
      <div class="tarjeta">
        <label>DNI</label>
        <input type="password" inputmode="numeric" id="idDni" autocomplete="off" autofocus>
        <div style="height:.6rem"></div>
        <button class="principal" id="idEntrar" disabled>Ingresar</button>
        <div id="idError"></div>
      </div>
      <button class="secundaria" id="idOtro">No soy yo</button>`;
    const dni = cont.querySelector('#idDni');
    const entrar = cont.querySelector('#idEntrar');
    const err = cont.querySelector('#idError');
    dni.oninput = () => { entrar.disabled = dni.value.replace(/\D/g, '').length < 6; };
    dni.onkeydown = (e) => { if (e.key === 'Enter' && !entrar.disabled) entrar.click(); };
    cont.querySelector('#idOtro').onclick = () => { borrar(); pantalla(cont, alElegir); };
    entrar.onclick = async () => {
      entrar.disabled = true; entrar.textContent = 'Ingresando…'; err.innerHTML = '';
      try {
        const r = await API.llamar('campo_ingresar', { usuario_id: cuenta.cuenta || cuenta.id, dni: dni.value, dispositivo: String(navigator.userAgent || '').slice(0, 120) });
        const id = { legajo: r.usuario.legajo, nombre: r.usuario.nombre, manual: false, id: r.usuario.id, token: r.token };
        guardar(id);
        alElegir(id);
      } catch (e) {
        entrar.disabled = false; entrar.textContent = 'Ingresar';
        const sinSenal = e.message === API.SIN_SEÑAL;
        err.innerHTML = `<div class="aviso error" style="margin-top:.6rem">${esc(sinSenal ? 'Para ingresar con el DNI hace falta señal.' : e.message)}</div>` +
          (sinSenal && login !== 'obligatorio' ? '<button class="secundaria" id="idSinDni" style="margin-top:.5rem">Seguir sin DNI por ahora</button>' : '');
        const sin = err.querySelector('#idSinDni');
        if (sin) sin.onclick = () => { const id = { legajo: '', nombre: cuenta.nombre, manual: false }; guardar(id); alElegir(id); };
      }
    };
  }

  function pantalla(cont, alElegir) {
    const { personas, cuentas, login } = Datos.get();
    const obligatorio = login === 'obligatorio';
    cont.innerHTML = `
      <h2>¿Quién sos?</h2>
      <p class="ayuda">Buscá tu apellido y tocá tu nombre. El celular lo recuerda.</p>
      <div class="tarjeta">
        <input type="search" id="idBuscar" placeholder="Escribí tu apellido" autocomplete="off" autofocus>
        <div class="lista" id="idLista"></div>
      </div>
      ${obligatorio ? '<p class="tenue">¿No aparecés? Pedile a RRHH que te dé de alta.</p>' : '<button class="secundaria" id="idManual">No estoy en la lista</button>'}
      <div id="idManualBloque" hidden class="tarjeta" style="margin-top:.9rem">
        <label>Nombre y apellido</label>
        <input type="text" id="idNombre" placeholder="Ej.: Carlos Gómez" autocomplete="off">
        <p class="tenue" style="margin:.5rem 0 0">Escribilo completo. La oficina lo va a vincular con tu legajo.</p>
        <div style="height:.6rem"></div>
        <button class="principal" id="idSeguir" disabled>Continuar</button>
      </div>`;

    const buscar = cont.querySelector('#idBuscar');
    const lista = cont.querySelector('#idLista');
    const bloque = cont.querySelector('#idManualBloque');
    const nombre = cont.querySelector('#idNombre');
    const seguir = cont.querySelector('#idSeguir');

    function pintarLista() {
      const q = buscar.value.trim();
      const r = opciones_(personas, cuentas, login, q);
      lista.innerHTML = r.length
        ? r.map((p, i) => `<button class="opcion" data-i="${i}">${esc(p.nombre)}${p.detalle ? ` <small>(${esc(p.detalle)})</small>` : ''}</button>`).join('')
        : (q ? `<div class="tenue" style="padding:.6rem 0">No aparece nadie con ese apellido. Probá con menos letras${obligatorio ? '' : ' o tocá "No estoy en la lista"'}.</div>` : '');
      lista.querySelectorAll('.opcion').forEach((b) => {
        b.onclick = () => {
          const o = r[Number(b.dataset.i)];
          if (o.cuenta) return pedirDni(cont, o, alElegir);
          const id = { legajo: o.legajo, nombre: o.nombre, manual: false };
          guardar(id);
          alElegir(id);
        };
      });
    }
    buscar.oninput = pintarLista;

    if (obligatorio) return;
    cont.querySelector('#idManual').onclick = () => {
      bloque.hidden = false;
      nombre.focus();
    };
    function valido() {
      const v = nombre.value.trim();
      return v.length >= 5 && v.split(/\s+/).length >= 2;
    }
    nombre.oninput = () => { seguir.disabled = !valido(); };
    seguir.onclick = () => {
      if (!valido()) return;
      const id = { legajo: '', nombre: nombre.value.trim(), manual: true };
      guardar(id);
      alElegir(id);
    };
  }

  window.Identidad = { actual, guardar, borrar, pantalla, pedirDni, opciones_ };
})();
