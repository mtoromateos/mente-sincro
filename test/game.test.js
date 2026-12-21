const assert = require('assert');
const G = require('../game');

function run(name, fn) { fn(); console.log('✓', name); }
const ids = ['a', 'b'];
const s = G.defaultSettings(2);

run('reparte nivel 1 y sincroniza', () => {
  const g = G.createGame(ids, s);
  assert.equal(g.hands.a.length, 1);
  assert.equal(g.phase, 'sync');
  G.setReady(g, 'a'); G.setReady(g, 'b');
  assert.equal(g.phase, 'playing');
});

run('jugar en orden supera el nivel y da recompensa en nivel 2', () => {
  const g = G.createGame(ids, s);
  for (let lvl = 1; lvl <= 2; lvl++) {
    if (g.phase === 'levelDone') { G.setReady(g, 'a'); G.setReady(g, 'b'); }
    G.setReady(g, 'a'); G.setReady(g, 'b');
    while (g.phase === 'playing') {
      const who = ids.filter((p) => g.hands[p].length).sort((x, y) => g.hands[x][0] - g.hands[y][0])[0];
      G.playCard(g, who);
    }
  }
  assert.equal(g.phase, 'levelDone');
  assert.equal(g.stars, 2);
});

run('error quita vida y descarta menores', () => {
  const g = G.createGame(ids, s);
  g.hands = { a: [10], b: [50] };
  G.setReady(g, 'a'); G.setReady(g, 'b');
  G.playCard(g, 'b');
  assert.equal(g.lives, 1);
  assert.equal(g.hands.a.length, 0);
  assert.equal(g.phase, 'levelDone');
});

run('perder la última vida es derrota', () => {
  const g = G.createGame(ids, { ...s, lives: 1 });
  g.hands = { a: [10], b: [50] };
  G.setReady(g, 'a'); G.setReady(g, 'b');
  G.playCard(g, 'b');
  assert.equal(g.phase, 'lost');
});

run('estrella requiere unanimidad', () => {
  const g = G.createGame(ids, s);
  g.level = 3; g.hands = { a: [5, 9], b: [7, 20] };
  G.setReady(g, 'a'); G.setReady(g, 'b');
  G.proposeStar(g, 'a');
  assert.equal(g.stars, 1);
  G.voteStar(g, 'b', true);
  assert.equal(g.stars, 0);
  assert.deepEqual(g.hands, { a: [9], b: [20] });
});

run('ajustes personalizados se limitan', () => {
  const c = G.sanitizeSettings({ auto: false, lives: 99, levels: 0, deckSize: 1000 }, s, 6);
  assert.equal(c.lives, 5); assert.equal(c.levels, 1); assert.equal(c.deckSize, 200);
});

run('estrella durante la sincronización no bloquea a quien se queda sin cartas', () => {
  const g = G.createGame(['a', 'b', 'c'], G.defaultSettings(3));
  g.level = 3; g.hands = { a: [5], b: [7, 20], c: [30, 40] }; g.ready = {};
  G.setReady(g, 'b');
  G.proposeStar(g, 'a'); G.voteStar(g, 'b', true); G.voteStar(g, 'c', true);
  assert.equal(g.phase, 'sync');
  G.setReady(g, 'c');
  assert.equal(g.phase, 'playing');
});

run('estrella durante la sincronización con todos listos arranca la ronda', () => {
  const g = G.createGame(['a', 'b'], G.defaultSettings(2));
  g.level = 2; g.hands = { a: [5, 9], b: [7, 20] }; g.ready = {};
  G.setReady(g, 'a'); G.proposeStar(g, 'b');
  assert.equal(g.phase, 'sync');
  G.voteStar(g, 'a', true);
  assert.deepEqual(g.hands, { a: [9], b: [20] });
});

run('al perder con "repetir nivel" se reparte el mismo nivel desde 0', () => {
  const g = G.createGame(['a', 'b'], { ...G.defaultSettings(2), onLoss: 'level' });
  g.level = 3; g.lives = 1; g.stars = 2; g.hands = { a: [10, 11, 12], b: [50, 60, 70] };
  g.levelStart = { lives: 2, stars: 1 };
  G.setReady(g, 'a'); G.setReady(g, 'b');
  G.playCard(g, 'b');
  assert.equal(g.phase, 'sync');
  assert.equal(g.level, 3);
  assert.equal(g.lives, 2); assert.equal(g.stars, 1);
  assert.equal(g.hands.a.length, 3); assert.equal(g.pile.length, 0);
  assert.equal(g.retries, 1);
});

run('al perder con "volver al nivel 1" se reinicia la partida', () => {
  const s3 = { ...G.defaultSettings(3), onLoss: 'restart' };
  const g = G.createGame(['a', 'b', 'c'], s3);
  g.level = 5; g.lives = 1; g.stars = 0; g.hands = { a: [10], b: [50], c: [60] };
  G.setReady(g, 'a'); G.setReady(g, 'b'); G.setReady(g, 'c');
  G.playCard(g, 'b');
  assert.equal(g.level, 1); assert.equal(g.lives, s3.lives); assert.equal(g.stars, s3.stars);
  assert.equal(g.hands.a.length, 1); assert.equal(g.phase, 'sync');
});

run('la opción al perder se guarda también con reglas estándar', () => {
  const c = G.sanitizeSettings({ auto: true, onLoss: 'level' }, G.defaultSettings(2), 2);
  assert.equal(c.onLoss, 'level');
  assert.equal(G.sanitizeSettings({ onLoss: 'xx' }, c, 2).onLoss, 'level');
});
