// Lógica pura del juego (sin red). El navegador del anfitrión es la única fuente de verdad.
(function (root) {
'use strict';

const DEFAULTS_BY_PLAYERS = {
  1: { levels: 12, lives: 2, stars: 1 },
  2: { levels: 12, lives: 2, stars: 1 },
  3: { levels: 10, lives: 3, stars: 1 },
  4: { levels: 8, lives: 4, stars: 1 },
  5: { levels: 7, lives: 5, stars: 1 },
  6: { levels: 6, lives: 5, stars: 2 },
  7: { levels: 6, lives: 5, stars: 2 },
  8: { levels: 5, lives: 5, stars: 2 },
  9: { levels: 5, lives: 5, stars: 2 },
  10: { levels: 4, lives: 5, stars: 2 },
  11: { levels: 4, lives: 5, stars: 2 },
  12: { levels: 4, lives: 5, stars: 2 },
};

const DEFAULT_REWARDS = { 2: 'star', 3: 'life', 5: 'star', 6: 'life', 8: 'star', 9: 'life' };

const MAX_PLAYERS = 12;
const ON_LOSS = ['end', 'level', 'restart'];

function defaultSettings(numPlayers) {
  const n = Math.min(Math.max(numPlayers, 1), MAX_PLAYERS);
  const d = DEFAULTS_BY_PLAYERS[n];
  return {
    auto: true, // si es true, se recalcula al cambiar el número de jugadores
    levels: d.levels,
    lives: d.lives,
    stars: d.stars,
    maxLives: 5,
    maxStars: 3,
    deckSize: 100,
    rewards: true,
    starsEnabled: true,
    showCounts: true, // mostrar cuántas cartas le quedan a cada uno
    discardOnError: true, // descartar las cartas menores tras un error
    onLoss: 'end', // al perder la última vida: 'end' fin | 'level' repetir nivel | 'restart' volver al nivel 1
  };
}

const clampInt = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

function sanitizeSettings(input, current, numPlayers) {
  const s = { ...current };
  if (typeof input.auto === 'boolean') s.auto = input.auto;
  if (s.auto) return { ...defaultSettings(numPlayers), ...pickBools(input, current), auto: true };
  s.deckSize = clampInt(input.deckSize, 50, 200, s.deckSize);
  s.maxLives = clampInt(input.maxLives, 1, 10, s.maxLives);
  s.maxStars = clampInt(input.maxStars, 0, 10, s.maxStars);
  s.lives = clampInt(input.lives, 1, s.maxLives, Math.min(s.lives, s.maxLives));
  s.stars = clampInt(input.stars, 0, s.maxStars, Math.min(s.stars, s.maxStars));
  s.levels = clampInt(input.levels, 1, 20, s.levels);
  Object.assign(s, pickBools(input, s));
  return s;
}

function pickBools(input, current) {
  const out = {};
  for (const k of ['rewards', 'starsEnabled', 'showCounts', 'discardOnError']) {
    out[k] = typeof input[k] === 'boolean' ? input[k] : current[k];
  }
  out.onLoss = ON_LOSS.includes(input.onLoss) ? input.onLoss : current.onLoss || 'end';
  return out;
}

// Nivel máximo jugable con el mazo: nivel * jugadores <= tamaño del mazo
function maxPlayableLevel(settings, numPlayers) {
  return Math.floor(settings.deckSize / Math.max(1, numPlayers));
}

function shuffle(arr, rng = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function createGame(playerIds, settings, rng = Math.random) {
  const g = {
    settings: { ...settings },
    players: playerIds.slice(),
    level: 1,
    lives: settings.lives,
    stars: settings.starsEnabled ? settings.stars : 0,
    hands: {},
    pile: [],
    discards: [], // { value, playerId, reason }
    phase: 'sync', // sync | playing | levelDone | won | lost
    ready: {},
    vote: null, // { proposer, yes: {id:true} }
    lastEvent: null,
    retries: 0, // veces que se ha reiniciado tras perder todas las vidas
    rng,
  };
  g.settings.levels = Math.min(g.settings.levels, maxPlayableLevel(g.settings, g.players.length));
  deal(g);
  return g;
}

function deal(g) {
  g.levelStart = { lives: g.lives, stars: g.stars };
  const deck = shuffle(Array.from({ length: g.settings.deckSize }, (_, i) => i + 1), g.rng);
  g.hands = {};
  for (const id of g.players) {
    g.hands[id] = deck.splice(0, g.level).sort((a, b) => a - b);
  }
  g.pile = [];
  g.discards = [];
  g.vote = null;
  startSync(g);
}

function startSync(g) {
  g.phase = 'sync';
  g.ready = {};
  for (const id of g.players) if (g.hands[id].length === 0) g.ready[id] = true;
}

function setReady(g, id, value = true) {
  if (g.phase !== 'sync' && g.phase !== 'levelDone') return { error: 'No es momento de sincronizar.' };
  if (!g.players.includes(id)) return { error: 'No estás en la partida.' };
  g.ready[id] = value;
  return advanceIfAllReady(g);
}

// En la sincronización, quien ya no tiene cartas no tiene que poner la mano
function allReady(g) {
  return g.players.every((p) => g.ready[p] || (g.phase === 'sync' && g.hands[p].length === 0));
}

function advanceIfAllReady(g) {
  if (allReady(g)) {
    if (g.phase === 'levelDone') {
      g.level += 1;
      deal(g);
      g.lastEvent = { type: 'newLevel', level: g.level };
    } else {
      g.phase = 'playing';
      g.ready = {};
      g.lastEvent = { type: 'go' };
    }
  }
  return { ok: true };
}

function totalCards(g) {
  return g.players.reduce((n, p) => n + g.hands[p].length, 0);
}

function playCard(g, id) {
  if (g.phase !== 'playing') return { error: 'La ronda no está en marcha.' };
  const hand = g.hands[id];
  if (!hand || hand.length === 0) return { error: 'No te quedan cartas.' };
  if (g.vote) return { error: 'Hay una votación de estrella en curso.' };
  const value = hand.shift();
  g.pile.push({ value, playerId: id });

  // ¿Alguien tenía cartas menores?
  const lower = [];
  for (const p of g.players) {
    for (const v of g.hands[p]) if (v < value) lower.push({ value: v, playerId: p });
  }

  if (lower.length === 0) {
    g.lastEvent = { type: 'play', playerId: id, value };
    return afterChange(g);
  }

  g.lives -= 1;
  if (g.settings.discardOnError) {
    for (const p of g.players) g.hands[p] = g.hands[p].filter((v) => v > value);
    for (const l of lower) g.discards.push({ ...l, reason: 'error' });
  }
  g.lastEvent = { type: 'error', playerId: id, value, lower };
  if (g.lives <= 0) {
    g.lives = 0;
    if (g.settings.onLoss === 'level' || g.settings.onLoss === 'restart') return restartAfterLoss(g, value, lower);
    g.phase = 'lost';
    return { ok: true };
  }
  if (totalCards(g) === 0) return afterChange(g);
  startSync(g);
  return { ok: true };
}

// Sin vidas con la opción de reinicio: se reparte de nuevo desde 0
function restartAfterLoss(g, value, lower) {
  g.retries += 1;
  if (g.settings.onLoss === 'restart') {
    g.level = 1;
    g.lives = g.settings.lives;
    g.stars = g.settings.starsEnabled ? g.settings.stars : 0;
  } else {
    g.lives = Math.max(1, g.levelStart.lives);
    g.stars = g.levelStart.stars;
  }
  deal(g);
  g.lastEvent = { type: 'restart', mode: g.settings.onLoss, level: g.level, value, lower };
  return { ok: true };
}

function afterChange(g) {
  if (totalCards(g) === 0) completeLevel(g);
  return { ok: true };
}

function completeLevel(g) {
  g.vote = null;
  const reward = g.settings.rewards ? DEFAULT_REWARDS[g.level] : null;
  let gained = null;
  if (reward === 'life' && g.lives < g.settings.maxLives) {
    g.lives += 1;
    gained = 'life';
  } else if (reward === 'star' && g.settings.starsEnabled && g.stars < g.settings.maxStars) {
    g.stars += 1;
    gained = 'star';
  }
  if (g.level >= g.settings.levels) {
    g.phase = 'won';
    g.lastEvent = { type: 'won', level: g.level };
    return;
  }
  g.phase = 'levelDone';
  g.ready = {};
  g.lastEvent = { type: 'levelDone', level: g.level, reward: gained };
}

function proposeStar(g, id) {
  if (g.phase !== 'playing' && g.phase !== 'sync') return { error: 'No se puede usar ahora.' };
  if (!g.settings.starsEnabled || g.stars <= 0) return { error: 'No quedan estrellas.' };
  if (g.vote) return voteStar(g, id, true);
  g.vote = { proposer: id, yes: { [id]: true } };
  return checkVote(g);
}

function voteStar(g, id, accept) {
  if (!g.vote) return { error: 'No hay votación.' };
  if (!accept) {
    g.vote = null;
    g.lastEvent = { type: 'starRejected', playerId: id };
    return { ok: true };
  }
  g.vote.yes[id] = true;
  return checkVote(g);
}

function checkVote(g) {
  // Solo votan los jugadores que aún tienen cartas
  const voters = g.players.filter((p) => g.hands[p].length > 0);
  if (!voters.every((p) => g.vote.yes[p])) return { ok: true };
  g.vote = null;
  g.stars -= 1;
  const revealed = [];
  for (const p of g.players) {
    if (g.hands[p].length) {
      const v = g.hands[p].shift();
      revealed.push({ value: v, playerId: p });
      g.discards.push({ value: v, playerId: p, reason: 'star' });
    }
  }
  g.lastEvent = { type: 'star', revealed };
  if (totalCards(g) === 0) completeLevel(g);
  else if (g.phase === 'sync') advanceIfAllReady(g);
  return { ok: true };
}

function removePlayer(g, id) {
  // Si alguien abandona, sus cartas se descartan y la partida sigue
  if (!g.players.includes(id)) return;
  for (const v of g.hands[id] || []) g.discards.push({ value: v, playerId: id, reason: 'left' });
  g.players = g.players.filter((p) => p !== id);
  delete g.hands[id];
  delete g.ready[id];
  if (g.vote) delete g.vote.yes[id];
  if (g.players.length === 0) return;
  if (['playing', 'sync'].includes(g.phase) && totalCards(g) === 0) completeLevel(g);
  else if (g.vote) checkVote(g);
  else if (g.phase === 'sync' || g.phase === 'levelDone') {
    advanceIfAllReady(g);
  }
}

// Vista que recibe cada jugador: solo ve su propia mano
function viewFor(g, id) {
  return {
    level: g.level,
    levels: g.settings.levels,
    lives: g.lives,
    stars: g.stars,
    maxLives: g.settings.maxLives,
    maxStars: g.settings.maxStars,
    phase: g.phase,
    pile: g.pile,
    discards: g.discards,
    ready: g.ready,
    vote: g.vote,
    myHand: g.hands[id] || [],
    counts: Object.fromEntries(
      g.players.map((p) => [p, g.settings.showCounts || g.phase === 'won' || g.phase === 'lost' ? g.hands[p].length : null])
    ),
    finalHands: g.phase === 'lost' ? g.hands : null,
    lastEvent: g.lastEvent,
    retries: g.retries,
    settings: g.settings,
  };
}

const api = {
  DEFAULT_REWARDS,
  MAX_PLAYERS,
  defaultSettings,
  sanitizeSettings,
  maxPlayableLevel,
  createGame,
  setReady,
  playCard,
  proposeStar,
  voteStar,
  removePlayer,
  viewFor,
};

if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.G = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
