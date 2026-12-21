const socket = Net;
const $ = (s) => document.querySelector(s);
let state = null;
let lastEventKey = '';

const store = {
  get name() { return localStorage.getItem('ms-name') || ''; },
  set name(v) { localStorage.setItem('ms-name', v); },
  get session() { try { return JSON.parse(localStorage.getItem('ms-session')); } catch { return null; } },
  set session(v) { v ? localStorage.setItem('ms-session', JSON.stringify(v)) : localStorage.removeItem('ms-session'); },
};

function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  document.body.classList.toggle('in-game', id === 'screen-game');
  keepAwake(id === 'screen-game');
}

// ---------- Móvil: pantalla completa, pantalla encendida y vibración ----------
const root = document.documentElement;
const fsSupported = !!(root.requestFullscreen || root.webkitRequestFullscreen);
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
const isStandalone = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function updateFsButton() {
  const btn = $('#btn-fs');
  // Ya abierta como app (icono en la pantalla de inicio): no hace falta el botón
  const visible = !isStandalone && (fsSupported || isIOS);
  btn.classList.toggle('hidden', !visible);
  document.body.classList.toggle('has-fs', visible);
  const on = !!fsElement();
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-label', on ? 'Salir de pantalla completa' : 'Pantalla completa');
  btn.title = btn.getAttribute('aria-label');
}

async function toggleFullscreen() {
  if (!fsSupported) return $('#fs-help').classList.remove('hidden');
  try {
    if (fsElement()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: 'hide' });
    else root.webkitRequestFullscreen();
  } catch { toast('Tu navegador no permite la pantalla completa'); }
}

$('#btn-fs').onclick = toggleFullscreen;
$('#btn-fs-close').onclick = () => $('#fs-help').classList.add('hidden');
document.addEventListener('fullscreenchange', updateFsButton);
document.addEventListener('webkitfullscreenchange', updateFsButton);
updateFsButton();

// Mantiene la pantalla encendida durante la partida (si el móvil se bloquea, se corta la conexión)
let wakeLock = null;
let wantAwake = false;
async function keepAwake(on) {
  wantAwake = on;
  if (!('wakeLock' in navigator)) return;
  try {
    if (on && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wantAwake) keepAwake(true);
});

const vibrate = (pattern) => {
  // Los navegadores solo permiten vibrar después de que el usuario haya tocado la página
  if (!navigator.vibrate || (navigator.userActivation && !navigator.userActivation.hasBeenActive)) return;
  try { navigator.vibrate(pattern); } catch {}
};

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), Math.max(4000, msg.length * 80));
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cardHTML = (v, cls = '') => `<div class="card ${cls}" data-v="${v}"><div class="blob"></div><span>${v}</span></div>`;

// ---------- Portada ----------
$('#name').value = store.name;
const params = new URLSearchParams(location.search);
if (params.get('sala')) $('#code').value = params.get('sala').toUpperCase();

function getName() {
  const n = $('#name').value.trim();
  if (!n) { toast('Escribe tu nombre'); $('#name').focus(); return null; }
  store.name = n;
  return n;
}
$('#btn-create').onclick = () => { const name = getName(); if (name) socket.create(name); };
$('#btn-join').onclick = () => {
  const name = getName();
  const code = $('#code').value.trim().toUpperCase();
  if (!name) return;
  if (code.length !== 4) return toast('El código tiene 4 letras');
  socket.join(code, name);
};
$('#code').addEventListener('keydown', (e) => e.key === 'Enter' && $('#btn-join').click());

function goHome() {
  store.session = null;
  state = null;
  history.replaceState(null, '', location.pathname + keepParams());
  show('screen-home');
}
// Conserva parámetros técnicos (p. ej. ?peer=) al cambiar la URL
function keepParams(extra = {}) {
  const q = new URLSearchParams();
  if (params.get('peer')) q.set('peer', params.get('peer'));
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : '';
}

if (store.session) socket.resume(store.session, store.name);

socket.on('joined', ({ code, playerId, host }) => {
  store.session = { code, playerId, host: !!host };
  history.replaceState(null, '', location.pathname + keepParams({ sala: code }));
});
socket.on('errorMsg', (m) => toast(m));
socket.on('noRoom', goHome);
socket.on('closed', (m) => { toast(m); goHome(); });
socket.on('status', (m) => {
  const el = $('#status');
  el.textContent = m || '';
  el.classList.toggle('hidden', !m);
  document.querySelectorAll('#btn-create, #btn-join').forEach((b) => { b.disabled = !!m && !state; });
});
socket.on('state', (s) => { state = s; render(); });

// ---------- Sala ----------
$('#btn-leave').onclick = () => {
  if (socket.isHost && state.room.players.length > 1 && !confirm('Eres el anfitrión: si sales, la sala se cerrará para todos. ¿Salir?')) return;
  socket.leave();
  goHome();
};
$('#btn-copy').onclick = async () => {
  const url = `${location.origin}${location.pathname}${keepParams({ sala: state.room.code })}`;
  try { await navigator.clipboard.writeText(url); toast('¡Enlace copiado!'); } catch { toast(url); }
};
$('#btn-start').onclick = () => socket.emit('start');

const form = $('#settings');
form.addEventListener('change', () => {
  const fd = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    fd[el.name] = el.type === 'checkbox' ? el.checked : el.tagName === 'SELECT' ? el.value : Number(el.value);
  }
  socket.emit('settings', fd);
});

function renderLobby() {
  const { room, me } = state;
  const isHost = room.hostId === me;
  $('#lobby-code').textContent = room.code;
  $('#player-count').textContent = `(${room.players.length}/12)`;
  $('#lobby-players').innerHTML = room.players.map((p) => `
    <li class="${p.connected ? '' : 'offline'}">
      <span class="avatar">${p.avatar}</span> ${esc(p.name)} ${p.id === me ? '(tú)' : ''}
      ${p.id === room.hostId ? '<span class="tag">Anfitrión</span>' : ''}
    </li>`).join('');
  $('#btn-start').classList.toggle('hidden', !isHost);
  $('#lobby-host-note').classList.toggle('hidden', !socket.isHost);
  $('#btn-start').disabled = room.players.length < 2;
  $('#lobby-wait').classList.toggle('hidden', isHost);
  if (isHost && room.players.length < 2) { $('#lobby-wait').classList.remove('hidden'); $('#lobby-wait').textContent = 'Comparte el código: hacen falta al menos 2 jugadores.'; }
  else $('#lobby-wait').textContent = 'Esperando a que el anfitrión empiece…';

  const s = room.settings;
  for (const el of form.elements) {
    if (!el.name) continue;
    if (document.activeElement !== el) {
      if (el.type === 'checkbox') el.checked = !!s[el.name];
      else el.value = s[el.name];
    }
    el.disabled = !isHost || (s.auto && el.type === 'number');
  }
  const levels = Math.min(s.levels, room.maxLevel);
  $('#settings-note').textContent =
    `${isHost ? '' : 'Solo el anfitrión puede cambiar las reglas. '}Se jugarán ${levels} niveles` +
    (levels < s.levels ? ` (limitado por el mazo: ${s.deckSize} cartas / ${room.players.length} jugadores).` : '.');
}

// ---------- Partida ----------
$('#btn-ready').onclick = () => {
  const g = state.game;
  socket.emit('ready', !g.ready[state.me]);
};
$('#btn-star').onclick = () => socket.emit('proposeStar');
$('#btn-vote-yes').onclick = () => socket.emit('voteStar', true);
$('#btn-vote-no').onclick = () => socket.emit('voteStar', false);
$('#btn-lobby').onclick = () => socket.emit('backToLobby');
$('#hand').addEventListener('click', (e) => {
  const c = e.target.closest('.card.playable');
  if (c) socket.emit('play');
});

const nameOf = (id) => {
  const p = state.room.players.find((x) => x.id === id);
  return p ? `${p.avatar} ${p.name}` : 'Alguien';
};

function icons(n, max, sym, cls) {
  let h = '';
  for (let i = 0; i < Math.max(max, n); i++) h += `<span class="icon ${cls} ${i < n ? '' : 'off'}">${sym}</span>`;
  return h;
}

function setBanner(text, flash = false) {
  const b = $('#banner');
  b.innerHTML = esc(text).replace(/\d+/g, '<span class="num">$&</span>');
  b.classList.remove('flash');
  if (flash) { void b.offsetWidth; b.classList.add('flash'); }
}

function renderGame() {
  const { room, me, game: g } = state;
  $('#hud-level').textContent = g.level;
  $('#hud-levels').textContent = g.levels;
  $('#hud-lives').innerHTML = icons(g.lives, g.maxLives, '♥', 'heart');
  $('#hud-stars').innerHTML = g.settings.starsEnabled ? icons(g.stars, g.maxStars, '★', 'star') : '';
  $('#hud-stars').classList.toggle('hidden', !g.settings.starsEnabled);

  // Jugadores
  const inGame = Object.keys(g.counts);
  $('#opponents').innerHTML = room.players.filter((p) => inGame.includes(p.id)).map((p) => {
    const n = g.counts[p.id];
    const ready = (g.phase === 'sync' || g.phase === 'levelDone') && g.ready[p.id];
    const mini = n === null ? '<small>?</small>' : Array.from({ length: Math.min(n, 12) }, () => '<div class="mini-card"></div>').join('') + (n > 12 ? `<small>+${n - 12}</small>` : '');
    return `<div class="opp ${p.id === me ? 'me' : ''} ${ready ? 'ready' : ''} ${p.connected ? '' : 'offline'}">
      ${ready ? '<span class="hand-icon">✋</span>' : ''}
      <div class="name">${p.avatar} ${esc(p.name)}</div>
      <div class="mini">${mini}</div>
      <div class="status">${n === 0 ? '¡Sin cartas!' : n === null ? '' : n + (n === 1 ? ' carta' : ' cartas')}</div>
    </div>`;
  }).join('');

  // Pila (últimas 6)
  const ev = g.lastEvent;
  const pile = g.pile.slice(-6);
  $('#pile').innerHTML = pile.length
    ? pile.map((c, i) => {
        const top = i === pile.length - 1;
        const rot = ((c.value * 37) % 15) - 7;
        const bad = top && ev?.type === 'error' && ev.value === c.value;
        return `<div style="transform: rotate(${rot}deg)">${cardHTML(c.value, (top ? 'top ' : '') + (bad ? 'bad' : ''))}</div>`;
      }).join('')
    : '<div class="pile-empty">La pila empieza aquí</div>';
  $('#discards').innerHTML = g.discards.map((d) => `<span class="discard ${d.reason === 'star' ? 'star' : ''}" title="${esc(nameOf(d.playerId))}">${d.value}</span>`).join('');

  // Mano
  const myCards = g.myHand;
  const canPlay = g.phase === 'playing' && !g.vote;
  $('#hand').classList.toggle('locked', !canPlay);
  const hand = $('#hand');
  hand.style.setProperty('--n', myCards.length);
  // La carta más baja queda encima y entera; las demás se solapan detrás en pantallas estrechas
  hand.innerHTML = myCards.map((v, i) => cardHTML(v, canPlay && i === 0 ? 'playable' : '').replace('<div class="card', `<div style="z-index:${myCards.length - i}" class="card`)).join('');
  $('#hand-hint').textContent = !myCards.length ? 'No te quedan cartas. ¡Confía en tu equipo!' :
    canPlay ? 'Toca tu carta más baja cuando sientas que es el momento' : 'Mira tus cartas en silencio…';

  // Controles
  const syncing = g.phase === 'sync' || g.phase === 'levelDone';
  const iAmReady = !!g.ready[me];
  const rb = $('#btn-ready');
  rb.classList.toggle('hidden', !syncing);
  rb.classList.toggle('pressed', iAmReady);
  rb.textContent = g.phase === 'levelDone' ? (iAmReady ? '✋ Listo para el siguiente' : '➜ Siguiente nivel') : iAmReady ? '✋ ¡Mano puesta! (quitar)' : '✋ Mano en la mesa';
  rb.disabled = g.phase === 'sync' && !myCards.length;

  const sb = $('#btn-star');
  sb.classList.toggle('hidden', !g.settings.starsEnabled || !['playing', 'sync'].includes(g.phase) || !!g.vote);
  sb.disabled = g.stars <= 0 || !myCards.length;

  const vote = $('#vote');
  vote.classList.toggle('hidden', !g.vote);
  if (g.vote) {
    $('#vote-who').textContent = nameOf(g.vote.proposer);
    const voted = !!g.vote.yes[me];
    $('#btn-vote-yes').disabled = voted || !myCards.length;
    const waiting = room.players.filter((p) => inGame.includes(p.id) && g.counts[p.id] !== 0 && !g.vote.yes[p.id]).map((p) => p.avatar);
    $('#vote-status').textContent = waiting.length ? `Faltan: ${waiting.join(' ')}` : '';
  }

  // Banner según evento/fase
  const key = JSON.stringify(ev) + g.phase + g.level + g.pile.length;
  const isNew = key !== lastEventKey;
  lastEventKey = key;
  if (g.phase === 'sync') {
    if (ev?.type === 'error') {
      const lostCards = ev.lower.map((l) => l.value).join(', ');
      setBanner(`¡Ups! ${ev.value} era alto. −1 ♥ (${lostCards})`, isNew);
      if (isNew) vibrate([120, 60, 120]);
    } else if (ev?.type === 'restart') {
      setBanner(`💥 Sin vidas: ${ev.mode === 'restart' ? '¡vuelta al nivel 1!' : `repetís el nivel ${ev.level}`} · mano en la mesa`, isNew);
      if (isNew) vibrate([200, 80, 200]);
    } else if (g.vote) setBanner('Votación de estrella…');
    else if (ev?.type === 'star') setBanner(`★ Reveladas: ${ev.revealed.map((r) => r.value).join(', ')} · mano en la mesa`, isNew);
    else setBanner(`Nivel ${g.level}: poned la mano en la mesa`, false);
  } else if (g.phase === 'playing') {
    if (g.vote) setBanner('Votación de estrella…');
    else if (ev?.type === 'star') setBanner(`★ Reveladas: ${ev.revealed.map((r) => r.value).join(', ')}`, isNew);
    else if (ev?.type === 'starRejected') setBanner('Estrella rechazada', isNew);
    else if (ev?.type === 'play') setBanner('🤫 ¡Silencio!', false);
    else setBanner('🤫 ¡Adelante! Silencio absoluto', isNew);
  } else if (g.phase === 'levelDone') {
    const r = ev?.reward === 'life' ? ' ¡+1 ♥!' : ev?.reward === 'star' ? ' ¡+1 ★!' : '';
    setBanner(`¡Nivel ${g.level} superado!${r}`, isNew);
    if (isNew) vibrate(60);
  }

  // Fin
  const ended = g.phase === 'won' || g.phase === 'lost';
  $('#end').classList.toggle('hidden', !ended);
  if (ended) {
    const won = g.phase === 'won';
    $('#end-title').textContent = won ? '¡Mentes conectadas! 🎉' : 'Sin vidas… 💥';
    $('#end-text').textContent = won
      ? `Habéis superado los ${g.levels} niveles con ${g.lives} ♥ de sobra${g.retries ? ` (tras ${g.retries} ${g.retries === 1 ? 'reinicio' : 'reinicios'})` : ''}.`
      : `Llegasteis al nivel ${g.level} de ${g.levels}. ¡La próxima vez estaréis más sincronizados!`;
    const isHost = room.hostId === me;
    $('#btn-lobby').classList.toggle('hidden', !isHost);
    $('#end-wait').classList.toggle('hidden', isHost);
  }
}

function render() {
  if (!state) return show('screen-home');
  if (state.game) { show('screen-game'); renderGame(); }
  else { show('screen-lobby'); renderLobby(); }
}

// Atajo: espacio para jugar / poner la mano
document.addEventListener('keydown', (e) => {
  if (!state?.game || e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') {
    e.preventDefault();
    const g = state.game;
    if (g.phase === 'playing') socket.emit('play');
    else if (g.phase === 'sync' || g.phase === 'levelDone') $('#btn-ready').click();
  }
});
