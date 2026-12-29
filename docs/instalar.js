/**
 * Instructivo "Guardá la tarja en tu teléfono".
 *
 * Aparece solo la primera vez que se entra desde el navegador del celular, y otra
 * vez al día siguiente si se cerró con "Ahora no". Nunca aparece si la app se abrió
 * desde el ícono, si ya se instaló en este navegador, en una computadora, dentro de
 * otra página o si hay cargas sin enviar. A mano: enlace del pie (abrir()).
 *
 * En iPhone la app instalada no comparte datos con Safari: por eso conviene
 * mostrarlo ANTES de que el operario empiece a cargar.
 */
(function () {
  const CLAVE_VISTO = 'tf_instalar_visto';
  const CLAVE_HECHO = 'tf_instalada';

  /** Qué instructivo corresponde según el navegador. */
  function tipoDe(ua, puntosTactiles) {
    ua = String(ua || '');
    const iphone = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && puntosTactiles > 1);
    if (iphone) {
      if (/CriOS/.test(ua)) return 'iphone-chrome';
      if (/FBAN|FBAV|Instagram|WhatsApp|GSA\//.test(ua) || !/Safari\//.test(ua)) return 'iphone-otro';
      return 'iphone';
    }
    if (/Android/.test(ua)) {
      if (/; wv\)|FBAN|FBAV|Instagram|WhatsApp/.test(ua)) return 'android-otro';
      if (/SamsungBrowser/.test(ua)) return 'samsung';
      return 'android';
    }
    return 'compu';
  }

  /** ¿Se muestra solo? (función pura, para poder probarla) */
  function correspondeMostrar(c) {
    if (c.tipo === 'compu' || c.instalada || c.incrustada || c.pendientes > 0) return false;
    return c.visto !== c.hoy;
  }

  if (typeof module !== 'undefined' && module.exports) { module.exports = { tipoDe, correspondeMostrar }; return; }

  const leer = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } };
  const hoy = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  const desdeIcono = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  const tipo = tipoDe(navigator.userAgent, navigator.maxTouchPoints || 0);
  let pedido = null;   // el aviso de instalación de Android, si el navegador lo ofrece
  let caja = null;

  const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const I = {
    compartir: svg('<path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2"/>'),
    agregar: svg('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/>'),
    puntos: svg('<path stroke-width="4" d="M12 5h.01M12 12h.01M12 19h.01"/>'),
    rayas: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
    listo: svg('<path d="M5 13l4 4L19 7"/>'),
    navegador: svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>')
  };
  const ICONO_APP = '<img src="icono-192.png" alt="">';
  const ABRILA = [ICONO_APP, 'Listo: desde ahora entrá siempre tocando el ícono <strong>Tarja</strong>.'];

  const PASOS = {
    'android': [
      [I.puntos, 'Tocá los <strong>tres puntitos</strong>, arriba a la derecha.'],
      [I.agregar, 'Tocá <strong>Agregar a la pantalla principal</strong> (o <strong>Instalar app</strong>).'],
      [I.listo, 'Confirmá con <strong>Instalar</strong> o <strong>Agregar</strong>.'], ABRILA],
    'samsung': [
      [I.rayas, 'Tocá las <strong>tres rayitas</strong>, abajo a la derecha.'],
      [I.agregar, 'Tocá <strong>Agregar página a</strong> y después <strong>Pantalla de inicio</strong>.'],
      [I.listo, 'Confirmá con <strong>Agregar</strong>.'], ABRILA],
    'iphone': [
      [I.compartir, 'Tocá <strong>Compartir</strong>, abajo en la pantalla. Si no lo ves, tocá primero los <strong>tres puntitos</strong>.'],
      [I.agregar, 'Bajá y tocá <strong>Agregar a inicio</strong>.'],
      [I.listo, 'Tocá <strong>Agregar</strong>, arriba a la derecha.'], ABRILA],
    'iphone-chrome': [
      [I.compartir, 'Tocá <strong>Compartir</strong>, arriba a la derecha, al lado de la dirección.'],
      [I.agregar, 'Bajá y tocá <strong>Agregar a inicio</strong>.'],
      [I.listo, 'Tocá <strong>Agregar</strong>.'], ABRILA],
    'iphone-otro': [
      [I.navegador, 'Primero abrila en <strong>Safari</strong>: copiá la dirección con el botón de abajo y pegala ahí.'],
      [I.compartir, 'En Safari, tocá <strong>Compartir</strong>.'],
      [I.agregar, 'Bajá, tocá <strong>Agregar a inicio</strong> y después <strong>Agregar</strong>.'], ABRILA],
    'android-otro': [
      [I.navegador, 'Primero abrila en <strong>Chrome</strong> con el botón de abajo.'],
      [I.puntos, 'En Chrome, tocá los <strong>tres puntitos</strong>, arriba a la derecha.'],
      [I.agregar, 'Tocá <strong>Agregar a la pantalla principal</strong> (o <strong>Instalar app</strong>).'], ABRILA]
  };
  PASOS.compu = PASOS.android;

  function cerrar() {
    guardar(CLAVE_VISTO, hoy());
    if (caja) caja.remove();
    caja = null;
    document.body.classList.remove('instalando');
  }

  function pintar(hecho) {
    if (!caja) {
      caja = document.createElement('div');
      caja.className = 'instalar';
      caja.setAttribute('role', 'dialog');
      caja.setAttribute('aria-modal', 'true');
      caja.setAttribute('aria-labelledby', 'instalarTitulo');
      document.body.appendChild(caja);
      document.body.classList.add('instalando');
    }
    if (hecho) {
      caja.innerHTML = `<div class="instalar-hoja">
        <img class="instalar-icono" src="icono-192.png" alt="">
        <h2 id="instalarTitulo">¡Listo! Ya está en tu teléfono</h2>
        <p class="ayuda">Buscá el ícono <strong>Tarja</strong> en la pantalla del celular y entrá siempre desde ahí.</p>
        <button class="principal" data-cerrar>Seguir a la tarja</button></div>`;
    } else {
      const pasos = pedido
        ? [[ICONO_APP, 'Tocá el botón <strong>Instalar</strong> y confirmá.'], ABRILA]
        : PASOS[tipo];
      const boton = pedido ? '<button class="principal" data-instalar>Instalar</button>'
        : tipo === 'android-otro' ? '<a class="principal" href="intent://tarjas.ingecosa.com.ar/#Intent;scheme=https;package=com.android.chrome;end">Abrir en Chrome</a>'
        : tipo === 'iphone-otro' ? '<button class="principal" data-copiar>Copiar la dirección</button>' : '';
      caja.innerHTML = `<div class="instalar-hoja">
        <img class="instalar-icono" src="icono-192.png" alt="">
        <h2 id="instalarTitulo">Guardá la tarja en tu teléfono</h2>
        <p class="ayuda">Se hace una sola vez. Después la abrís como cualquier app, también sin señal.</p>
        <ol class="instalar-pasos">${pasos.map((p) => `<li><span class="ic">${p[0]}</span><span>${p[1]}</span></li>`).join('')}</ol>
        ${boton}
        <button class="secundaria" data-cerrar>${boton ? 'Ahora no' : 'Ahora no, seguir a la tarja'}</button></div>`;
    }
    caja.querySelector('[data-cerrar]').onclick = cerrar;
    const bi = caja.querySelector('[data-instalar]');
    if (bi) bi.onclick = async () => {
      const p = pedido;
      pedido = null;   // el navegador lo deja usar una sola vez
      p.prompt();
      const r = await p.userChoice;
      if (r && r.outcome === 'accepted') { guardar(CLAVE_HECHO, 'SI'); pintar(true); } else pintar();
    };
    const bc = caja.querySelector('[data-copiar]');
    if (bc) bc.onclick = async () => {
      try { await navigator.clipboard.writeText('https://tarjas.ingecosa.com.ar/'); bc.textContent = 'Copiada. Pegala en Safari'; }
      catch (e) { bc.textContent = 'Escribí: tarjas.ingecosa.com.ar'; }
    };
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    pedido = e;
    if (caja) pintar();
  });
  window.addEventListener('appinstalled', () => { guardar(CLAVE_HECHO, 'SI'); if (caja) pintar(true); });

  window.Instalar = {
    abrir: () => pintar(),
    async alEntrar() {
      if (desdeIcono()) { guardar(CLAVE_HECHO, 'SI'); return; }
      let pendientes = 0;
      try { pendientes = (await API.pendientesEnCola()).length; } catch (e) { }
      if (correspondeMostrar({
        tipo, pendientes, hoy: hoy(), visto: leer(CLAVE_VISTO),
        instalada: leer(CLAVE_HECHO) === 'SI', incrustada: window.top !== window
      })) pintar();
    }
  };
  document.addEventListener('DOMContentLoaded', () => {
    const pie = document.getElementById('pieInstalar');
    if (pie) { pie.hidden = desdeIcono(); pie.onclick = (e) => { e.preventDefault(); pintar(); }; }
    window.Instalar.alEntrar();
  });
})();
