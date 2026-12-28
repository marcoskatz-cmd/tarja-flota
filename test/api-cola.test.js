const assert = require('assert');
const { crearContextoFront } = require('./helpers');

/** IndexedDB falso mínimo: stores en memoria con put/getAll/delete/clear. */
function indexedDBFake() {
  const stores = {};
  const req = (result) => {
    const r = { result };
    setTimeout(() => r.onsuccess && r.onsuccess({ target: r }), 0);
    return r;
  };
  const db = {
    objectStoreNames: { contains: (n) => !!stores[n] },
    createObjectStore: (n) => { stores[n] = new Map(); return {}; },
    transaction: (n) => {
      const tx = {};
      tx.objectStore = () => ({
        put: (v) => { stores[n].set(v.id, v); return req(v.id); },
        getAll: () => req([...stores[n].values()]),
        delete: (id) => { stores[n].delete(id); return req(undefined); },
        clear: () => { stores[n].clear(); return req(undefined); }
      });
      setTimeout(() => tx.oncomplete && tx.oncomplete(), 1);
      return tx;
    }
  };
  return {
    __stores: stores,
    open: (nombre, version) => {
      const r = { result: db };
      setTimeout(() => {
        if (r.onupgradeneeded) r.onupgradeneeded({ oldVersion: 0 });
        r.onsuccess && r.onsuccess();
      }, 0);
      return r;
    }
  };
}

function armar(respuestas, idb = indexedDBFake()) {
  let online = true;
  const ctx = crearContextoFront(['docs/cola.js', 'docs/api.js'], {
    TARJA_API_URL: '/api',
    indexedDB: idb,
    fetch: async (url, o) => {
      if (!online) throw new TypeError('Failed to fetch');
      const body = JSON.parse(o.body);
      const r = respuestas(body);
      return { ok: true, json: async () => r };
    },
    setTimeout, clearTimeout
  });
  return { ctx, idb, setOnline: (v) => { online = v; } };
}

module.exports = {
  __armar: armar,
  'C3: un rechazo del servidor sale de la cola pero queda en rechazadas con el mensaje': async () => {
    const { ctx, idb, setOnline } = armar(() => ({ ok: false, error: 'Ya hay una jornada abierta en CF-03.' }));
    setOnline(false);
    const r = await ctx.API.enviar('abrir', { equipo: 'CF-03', horom_ini: 1 }, 'CF-03');
    assert.strictEqual(r.encolado, true);
    setOnline(true);
    await ctx.API.sincronizar(() => {});
    assert.strictEqual((await ctx.API.pendientesEnCola()).length, 0);
    const rech = await ctx.API.rechazadas();
    assert.strictEqual(rech.length, 1);
    assert.strictEqual(rech[0].equipo, 'CF-03');
    assert.ok(/jornada abierta/.test(rech[0].error));
    await ctx.API.descartarRechazada(rech[0].id);
    assert.strictEqual((await ctx.API.rechazadas()).length, 0);
  },
  'C3b: un cierre rechazado no guarda las fotos de la revisión (entrega 3)': async () => {
    const { ctx, setOnline } = armar(() => ({ ok: false, error: 'Esta jornada fue anulada desde el panel.' }));
    setOnline(false);
    await ctx.API.enviar('cerrar', { horom_fin: 2, firma: 'data:f', revision: [{ orden: 1, estado: 'PROBLEMA', comentario: 'x', foto: 'data:grande' }, { orden: 2, estado: 'OK', foto: '' }] }, 'CF-03');
    setOnline(true);
    await ctx.API.sincronizar(() => {});
    const rech = await ctx.API.rechazadas();
    assert.deepStrictEqual(JSON.parse(JSON.stringify(rech[0].datos.revision.map((r) => r.foto))), ['(foto)', '']);
    assert.strictEqual(rech[0].datos.firma, undefined);
  },
  'C1: "todavía no llegó la apertura" no es rechazo: el cierre se queda en la cola': async () => {
    const { ctx, setOnline } = armar((b) => b.action === 'cerrar'
      ? { ok: false, error: 'Todavía no llegó la apertura de esta jornada. Se va a reintentar cuando llegue.' }
      : { ok: true, data: {} });
    setOnline(false);
    await ctx.API.enviar('cerrar', { op_id_apertura: 'A', horom_fin: 5 }, 'CF-03');
    setOnline(true);
    const ok = await ctx.API.sincronizar(() => {});
    assert.strictEqual(ok, true);
    assert.strictEqual((await ctx.API.pendientesEnCola()).length, 1, 'sigue en cola');
    assert.strictEqual((await ctx.API.rechazadas()).length, 0);
  },
  'sincronizar manda la apertura y el cierre en orden, el cierre con op_id_apertura resuelto en el servidor': async () => {
    const enviados = [];
    const { ctx, setOnline } = armar((b) => { enviados.push(b); return { ok: true, data: b.action === 'abrir' ? { tarja: { id: 'T1' } } : {} }; });
    setOnline(false);
    const a = await ctx.API.enviar('abrir', { equipo: 'CF-03' }, 'CF-03');
    await ctx.API.enviar('cerrar', { op_id_apertura: a.op_id, horom_fin: 5 }, 'CF-03');
    setOnline(true);
    await ctx.API.sincronizar(() => {});
    assert.strictEqual(enviados.map((e) => e.action).join('|'), 'abrir|cerrar');
    assert.strictEqual(enviados[1].tarja_id, 'T1');
    assert.strictEqual((await ctx.API.pendientesEnCola()).length, 0);
  },
  'una falla pasajera de Google no descarta la carga: queda en la cola con sus fotos': async () => {
    let googleAnda = false;
    const { ctx, setOnline } = armar(() => googleAnda ? { ok: true, data: { tarja: { id: 'T1' } } }
      : { ok: false, error: 'No se pudo llegar a Google para completar la operación. Probá de nuevo en un momento.' });
    setOnline(false);
    await ctx.API.enviar('abrir', { equipo: 'CF-03', foto_horometro: 'data:foto' }, 'CF-03');
    setOnline(true);
    await ctx.API.sincronizar(() => {});
    const cola = await ctx.API.pendientesEnCola();
    assert.strictEqual(cola.length, 1);
    assert.strictEqual(cola[0].datos.foto_horometro, 'data:foto');
    assert.strictEqual((await ctx.API.rechazadas()).length, 0);
    googleAnda = true;
    await ctx.API.sincronizar(() => {});
    assert.strictEqual((await ctx.API.pendientesEnCola()).length, 0);
  },
  'un cierre mandado con señal cuya apertura sigue en el celular va a la cola en vez de perderse': async () => {
    const { ctx, setOnline } = armar(() => ({ ok: false, error: 'Todavía no llegó la apertura de esta jornada. Se va a reintentar cuando llegue.' }));
    setOnline(false);
    const a = await ctx.API.enviar('abrir', { equipo: 'CF-03' }, 'CF-03');
    setOnline(true);
    const r = await ctx.API.enviar('cerrar', { op_id_apertura: a.op_id, horom_fin: 5 }, 'CF-03');
    assert.strictEqual(r.encolado, true);
    assert.strictEqual((await ctx.API.pendientesEnCola()).length, 2);
    // Si esa apertura no está en el celular, se avisa: no tiene sentido esperarla.
    await assert.rejects(ctx.API.enviar('cerrar', { op_id_apertura: 'otra', horom_fin: 5 }, 'CF-03'), /no llegó la apertura/);
  },
  'con señal muy mala el pedido se corta y la carga pasa a la cola con el mismo op_id': async () => {
    const plazos = [];
    const ctx = crearContextoFront(['docs/cola.js', 'docs/api.js'], {
      TARJA_API_URL: '/api', indexedDB: indexedDBFake(), AbortController, clearTimeout,
      // El plazo se cumple enseguida; los demás timers del arnés siguen igual.
      setTimeout: (fn, ms) => { if (ms > 1000) { plazos.push(ms); ms = 5; } return setTimeout(fn, ms); },
      fetch: (url, o) => new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(new Error('AbortError'))))
    });
    const r = await ctx.API.enviar('abrir', { equipo: 'CF-03' }, 'CF-03');
    assert.strictEqual(r.encolado, true);
    assert.strictEqual((await ctx.API.pendientesEnCola())[0].id, r.op_id);
    assert.ok(plazos[0] >= 60000, 'una carga con fotos espera al menos un minuto');
    await assert.rejects(ctx.API.llamar('estado', { equipo: 'CF-03' }), /No se pudo conectar/);
    assert.strictEqual(plazos[1], 25000);
  },
  'con el celular sin espacio avisa en vez de quedar esperando': async () => {
    const idb = indexedDBFake();
    const { ctx, setOnline } = armar(() => ({ ok: true }), idb);
    const abrir = idb.open;
    idb.open = (...a) => {
      const r = abrir(...a);
      const tx = r.result.transaction;
      r.result.transaction = (...b) => {
        r.result.transaction = tx;
        const t = { objectStore: () => ({ put: () => ({}) }) };
        setTimeout(() => t.onabort && t.onabort(), 0);
        return t;
      };
      return r;
    };
    setOnline(false);
    await assert.rejects(ctx.API.enviar('abrir', { equipo: 'CF-03' }, 'CF-03'), /sin espacio/);
  }
};
