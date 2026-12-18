/**
 * Revisión del equipo al cerrar (entrega 3): los puntos de la app vieja por
 * clasificación. Acá solo la lógica; las pantallas están en app.js.
 * Respuestas: { [orden]: { estado: 'OK'|'PROBLEMA', comentario, foto } }.
 */
(function () {
  function secciones(puntos) {
    const out = [];
    (puntos || []).forEach((p) => {
      let s = out[out.length - 1];
      if (!s || s.seccion !== p.seccion) { s = { seccion: p.seccion, puntos: [] }; out.push(s); }
      s.puntos.push({ orden: p.orden, item: p.item });
    });
    return out;
  }

  /** Todos respondidos; una falla necesita qué se vio (la foto es opcional). */
  function completa(puntos, resp) {
    return (puntos || []).every((p) => {
      const r = resp && resp[p.orden];
      if (!r || (r.estado !== 'OK' && r.estado !== 'PROBLEMA')) return false;
      return r.estado === 'OK' || !!String(r.comentario || '').trim();
    });
  }

  function paraEnviar(puntos, resp) {
    return (puntos || []).map((p) => {
      const r = (resp && resp[p.orden]) || {};
      return { orden: p.orden, seccion: p.seccion, item: p.item, estado: r.estado, comentario: String(r.comentario || '').trim(), foto: r.foto || '' };
    });
  }

  window.Revision = { secciones, completa, paraEnviar };
})();
