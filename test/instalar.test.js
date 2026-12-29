const assert = require('assert');
const { tipoDe, correspondeMostrar } = require('../docs/instalar.js');
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const CHROME = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const base = { tipo: 'android', instalada: false, incrustada: false, pendientes: 0, visto: null, hoy: '2026-12-29' };

module.exports = {
  'instalar: reconoce cada navegador': () => {
    assert.equal(tipoDe(SAFARI, 5), 'iphone');
    assert.equal(tipoDe(SAFARI.replace('Version/18.1', 'CriOS/143.0'), 5), 'iphone-chrome');
    assert.equal(tipoDe(SAFARI.replace(' Safari/604.1', ''), 5), 'iphone-otro');
    assert.equal(tipoDe(CHROME, 5), 'android');
    assert.equal(tipoDe(CHROME.replace('K)', 'K; wv)'), 5), 'android-otro');
    assert.equal(tipoDe(CHROME.replace('Chrome/', 'SamsungBrowser/28.0 Chrome/'), 5), 'samsung');
    assert.equal(tipoDe('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0 Safari/537.36', 0), 'compu');
  },
  'instalar: aparece la primera vez y al día siguiente, no dos veces el mismo día': () => {
    assert.equal(correspondeMostrar(base), true);
    assert.equal(correspondeMostrar({ ...base, visto: '2026-12-28' }), true);
    assert.equal(correspondeMostrar({ ...base, visto: '2026-12-29' }), false);
  },
  'instalar: no aparece instalada, en la compu, incrustada ni con cargas sin enviar': () => {
    for (const x of [{ instalada: true }, { tipo: 'compu' }, { incrustada: true }, { pendientes: 1 }])
      assert.equal(correspondeMostrar({ ...base, ...x }), false);
  }
};
