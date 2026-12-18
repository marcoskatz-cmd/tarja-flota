// Entrega 3: revisión del equipo al cerrar (la parte que no es pantalla).
const assert = require('assert');
const { crearContextoFront } = require('./helpers');

const PUNTOS = [
  { orden: 1, seccion: 'Motor y niveles', item: 'Combustible' },
  { orden: 2, seccion: 'Motor y niveles', item: 'Fugas visibles' },
  { orden: 3, seccion: 'Seguridad', item: 'Cinturón y extintor' },
  { orden: 4, seccion: 'Prueba', item: 'Sin alarmas' }
];
const REVISION = {
  'Cargador frontal': PUNTOS,
  '*': [{ orden: 1, seccion: 'Prueba', item: 'Sin alarmas en tablero' }]
};

function revision() { return crearContextoFront(['docs/reglas.js', 'docs/revision.js']).Revision; }

module.exports = {
  'secciones: agrupa en el orden en que aparecen': () => {
    const s = revision().secciones(PUNTOS);
    assert.deepEqual(JSON.parse(JSON.stringify(s.map(x => [x.seccion, x.puntos.map(p => p.orden)]))),
      [['Motor y niveles', [1, 2]], ['Seguridad', [3]], ['Prueba', [4]]]);
  },
  'completa: falta un punto, falla sin comentario, falla sin foto': () => {
    const R = revision();
    const ok = { 1: { estado: 'OK' }, 2: { estado: 'OK' }, 3: { estado: 'OK' }, 4: { estado: 'OK' } };
    assert.equal(R.completa(PUNTOS, ok), true);
    assert.equal(R.completa(PUNTOS, Object.assign({}, ok, { 4: undefined })), false);
    assert.equal(R.completa(PUNTOS, Object.assign({}, ok, { 2: { estado: 'PROBLEMA', comentario: '  ' } })), false);
    assert.equal(R.completa(PUNTOS, Object.assign({}, ok, { 2: { estado: 'PROBLEMA', comentario: 'pierde' } })), true, 'la foto es opcional');
    assert.equal(R.completa([], {}), true, 'sin puntos no hay nada que revisar');
  },
  'paraEnviar: uno por punto, en orden, con su texto (el servidor lo usa si su lista cambió) y el comentario recortado': () => {
    const r = revision().paraEnviar(PUNTOS, { 4: { estado: 'OK' }, 1: { estado: 'OK' }, 2: { estado: 'PROBLEMA', comentario: ' pierde ', foto: 'data:x' }, 3: { estado: 'OK' } });
    assert.deepEqual(JSON.parse(JSON.stringify(r)), [
      { orden: 1, seccion: 'Motor y niveles', item: 'Combustible', estado: 'OK', comentario: '', foto: '' },
      { orden: 2, seccion: 'Motor y niveles', item: 'Fugas visibles', estado: 'PROBLEMA', comentario: 'pierde', foto: 'data:x' },
      { orden: 3, seccion: 'Seguridad', item: 'Cinturón y extintor', estado: 'OK', comentario: '', foto: '' },
      { orden: 4, seccion: 'Prueba', item: 'Sin alarmas', estado: 'OK', comentario: '', foto: '' }]);
  },
  'Datos guarda la revisión de la ruta items y la busca por clasificación': async () => {
    const ctx = crearContextoFront(['docs/reglas.js', 'docs/datos.js'], { API: { llamar: async (a) => ({
      nomina: { personas: [{ legajo: '', nombre: 'A' }], login: 'opcional', cuentas: [] },
      equipos: { hoy: '2026-12-18', equipos: [{ codigo: 'CF-03', clasificacion: 'Cargador frontal' }] },
      items: { items: [], revision: REVISION } })[a] } });
    await ctx.Datos.cargar();
    assert.equal(ctx.Datos.revisionPara('cargador FRONTAL').length, 4);
    assert.equal(ctx.Datos.revisionPara('Grúa')[0].item, 'Sin alarmas en tablero');
    assert.ok(ctx.localStorage.getItem('tf_revision'), 'queda en el celular para usarla sin señal');
    // Sin señal: sale de lo guardado.
    const sin = crearContextoFront(['docs/reglas.js', 'docs/datos.js'], { API: { llamar: async () => { throw new Error('sin señal'); } } });
    Object.assign(sin.localStorage.__store, ctx.localStorage.__store);
    await sin.Datos.cargar();
    assert.equal(sin.Datos.revisionPara('Cargador frontal').length, 4);
    const vacio = crearContextoFront(['docs/reglas.js', 'docs/datos.js'], { API: { llamar: async () => ({}) } });
    assert.deepEqual(JSON.parse(JSON.stringify(vacio.Datos.revisionPara('Cargador frontal'))), [], 'sin caché: lista vacía, no error');
  }
};
