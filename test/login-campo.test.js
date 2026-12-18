// Entrega 2: ingreso con nombre y DNI en el celular (la parte que no es pantalla).
const assert = require('assert');
const { crearContextoFront } = require('./helpers');
const api = require('./api-cola.test.js');

const RE_TS = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

function identidad(store) {
  const ctx = crearContextoFront(['docs/reglas.js', 'docs/identidad.js']);
  Object.assign(ctx.localStorage.__store, store || {});
  return ctx;
}

const PERSONAS = [{ legajo: '', nombre: 'PÉREZ JUAN' }, { legajo: '', nombre: 'RUIZ ANA' }, { legajo: '', nombre: 'GÓMEZ LUIS' }];
const CUENTAS = [{ id: 'u1', nombre: 'Juan Pérez', otros_nombres: '' }, { id: 'u2', nombre: 'Ana María Ruiz', otros_nombres: 'Ruiz Ana' }];

module.exports = {
  'quién sos (opcional): las cuentas tapan a su nombre de la nómina; el resto sigue sin DNI': () => {
    const { Identidad } = identidad();
    const r = Identidad.opciones_(PERSONAS, CUENTAS, 'opcional', 'r');   // "r" está en PÉREZ, RUIZ y LUIS? no: Pérez y Ruiz
    assert.deepEqual(r.map(o => [o.nombre, o.cuenta || '']), [['Ana María Ruiz', 'u2'], ['Juan Pérez', 'u1']]);
    const g = Identidad.opciones_(PERSONAS, CUENTAS, 'opcional', 'gomez');
    assert.deepEqual(g.map(o => [o.nombre, o.cuenta || '']), [['GÓMEZ LUIS', '']]);
  },
  'quién sos (obligatorio): solo cuentas': () => {
    const { Identidad } = identidad();
    assert.deepEqual(Identidad.opciones_(PERSONAS, CUENTAS, 'obligatorio', 'gomez'), []);
    assert.equal(Identidad.opciones_(PERSONAS, CUENTAS, 'obligatorio', 'perez')[0].cuenta, 'u1');
  },
  'la identidad con cuenta guarda id y token': () => {
    const ctx = identidad();
    ctx.Identidad.guardar({ legajo: '120', nombre: 'Juan Pérez', manual: false, id: 'u1', token: 'tok' });
    assert.deepEqual([ctx.Identidad.actual().id, ctx.Identidad.actual().token], ['u1', 'tok']);
  },
  'Datos guarda login y cuentas de la nómina': async () => {
    const ctx = crearContextoFront(['docs/reglas.js', 'docs/datos.js'], { API: { llamar: async (a) => ({
      nomina: { personas: PERSONAS, login: 'obligatorio', cuentas: CUENTAS },
      equipos: { hoy: '2026-12-18', equipos: [{ codigo: 'CF-03' }] }, items: { items: [] } })[a] } });
    const d = await ctx.Datos.cargar();
    assert.deepEqual([d.login, d.cuentas.length], ['obligatorio', 2]);
    assert.ok(ctx.localStorage.getItem('tf_cuentas'));
  },
  'abrir y cerrar llevan ts_envio (hora del celular al mandar) y ts_carga (al cargar)': async () => {
    const enviados = [];
    const { ctx } = api.__armar((b) => { enviados.push(b); return { ok: true, data: {} }; });
    await ctx.API.enviar('abrir', { equipo: 'CF-03' }, 'CF-03');
    await ctx.API.llamar('estado', { equipo: 'CF-03' });
    assert.match(enviados[0].ts_envio, RE_TS);
    assert.match(enviados[0].ts_carga, RE_TS);
    assert.equal(enviados[1].ts_envio, undefined);
  },
  'sesión cerrada al sincronizar: no se descarta; con el reingreso del mismo usuario sale con el token nuevo': async () => {
    const enviados = [];
    let valido = 'tok-nuevo';
    const { ctx, setOnline } = api.__armar((b) => {
      enviados.push(b);
      return b.token_campo === valido ? { ok: true, data: { tarja: { id: 'T1' } } } : { ok: false, error: 'Tu sesión se cerró. Volvé a ingresar con tu DNI.' };
    });
    setOnline(false);
    await ctx.API.enviar('abrir', { equipo: 'CF-03', token_campo: 'tok-viejo', usuario_campo_id: 'u1' }, 'CF-03');
    setOnline(true);
    const avisos = [];
    assert.equal(await ctx.API.sincronizar((a) => avisos.push(a.tipo)), false);
    assert.deepEqual(avisos, ['sesion']);
    assert.equal((await ctx.API.pendientesEnCola()).length, 1, 'sigue en la cola');
    assert.equal((await ctx.API.rechazadas()).length, 0);
    ctx.localStorage.setItem('tf_identidad', JSON.stringify({ id: 'u1', token: 'tok-nuevo', nombre: 'Juan Pérez' }));
    assert.equal(await ctx.API.sincronizar(() => {}), true);
    assert.equal((await ctx.API.pendientesEnCola()).length, 0);
    assert.equal(enviados[enviados.length - 1].token_campo, 'tok-nuevo');
  }
};
