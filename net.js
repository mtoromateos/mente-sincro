// Red P2P sin servidor propio: el navegador del anfitrión hace de servidor y
// los demás se conectan a él por WebRTC (PeerJS). Así el juego funciona en
// cualquier hosting estático, como GitHub Pages.
//
// Expone `Net`, con una interfaz parecida a la de un socket:
//   Net.on(evento, fn)  ·  Net.emit(evento, datos)
//   Net.create(nombre)  ·  Net.join(código, nombre, playerId)  ·  Net.leave()
(function () {
  'use strict';

  const PREFIX = 'mente-sincro-v1-';
  const AVATARS = ['🦊', '🐯', '🐙', '🦉', '🐸', '🐼', '🦁', '🐵', '🐨', '🐧', '🐷', '🐰'];
  const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const SAVE_KEY = 'ms-host-room';
  const PING_MS = 3000;
  const TIMEOUT_MS = 12000;

  // Permite usar otro servidor de señalización: ?peer=host:puerto (para pruebas)
  function peerOptions() {
    const p = new URLSearchParams(location.search).get('peer');
    if (!p) return { debug: 0 };
    const [host, port] = p.split(':');
    return { host, port: Number(port) || 9000, path: '/', secure: location.protocol === 'https:' && host !== 'localhost', debug: 0 };
  }

  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
  const randomCode = () => Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
  const cleanName = (n) => String(n || '').replace(/[<>]/g, '').trim().slice(0, 16) || 'Jugador';

  // ---------- Eventos hacia la interfaz ----------
  const handlers = {};
  function fire(ev, data) { (handlers[ev] || []).forEach((fn) => fn(data)); }

  let mode = null; // 'host' | 'guest' | null
  let peer = null;

  // =====================================================================
  //  ANFITRIÓN: guarda la sala y aplica las reglas (antes era el servidor)
  // =====================================================================
  let room = null;
  const clients = new Map(); // clientId -> { send(ev, data), playerId, conn, lastSeen }

  function publicRoom() {
    return {
      code: room.code,
      hostId: room.hostId,
      players: room.players.map(({ id, name, connected, avatar }) => ({ id, name, connected, avatar })),
      settings: room.settings,
      maxLevel: G.maxPlayableLevel(room.settings, room.players.length),
      inGame: !!room.game,
    };
  }

  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ room, at: Date.now() })); } catch {}
  }

  function broadcast() {
    if (!room) return;
    save();
    const base = publicRoom();
    for (const c of clients.values()) {
      if (!c.playerId) continue;
      c.send('state', { room: base, me: c.playerId, game: room.game ? G.viewFor(room.game, c.playerId) : null });
    }
  }

  function refreshAutoSettings() {
    if (room.settings.auto) room.settings = G.sanitizeSettings({ auto: true }, room.settings, room.players.length);
  }

  function playerOf(clientId) {
    const c = clients.get(clientId);
    return c && room && room.players.find((p) => p.id === c.playerId);
  }

  function hostJoin(clientId, { name, playerId } = {}) {
    const c = clients.get(clientId);
    let player = playerId && room.players.find((p) => p.id === playerId);
    if (player) {
      // Si ese jugador seguía conectado desde otra pestaña, la antigua deja de recibir
      for (const [id, other] of clients) if (id !== clientId && other.playerId === player.id) other.playerId = null;
      player.connected = true;
      if (name) player.name = cleanName(name);
    } else {
      if (room.game) return c.send('errorMsg', 'La partida ya ha empezado: espera a que vuelvan a la sala para entrar.');
      if (room.players.length >= G.MAX_PLAYERS) return c.send('errorMsg', `La sala está llena (máx. ${G.MAX_PLAYERS} jugadores).`);
      const used = new Set(room.players.map((p) => p.avatar));
      player = { id: uuid(), name: cleanName(name), connected: true, avatar: AVATARS.find((a) => !used.has(a)) || '🙂' };
      room.players.push(player);
      if (!room.hostId) room.hostId = player.id;
      refreshAutoSettings();
    }
    c.playerId = player.id;
    c.send('joined', { code: room.code, playerId: player.id, host: clientId === 'local' });
    broadcast();
  }

  function hostRemovePlayer(player) {
    room.players = room.players.filter((p) => p.id !== player.id);
    if (room.game) {
      G.removePlayer(room.game, player.id);
      if (room.game.players.length === 0) room.game = null;
    }
    refreshAutoSettings();
    broadcast();
  }

  function hostDisconnect(clientId) {
    const c = clients.get(clientId);
    if (!c) return;
    clients.delete(clientId);
    const player = c.playerId && room.players.find((p) => p.id === c.playerId);
    if (player && ![...clients.values()].some((o) => o.playerId === player.id)) {
      // En la sala de espera se libera el hueco; en partida se le espera por si vuelve
      if (!room.game) return hostRemovePlayer(player);
      player.connected = false;
      broadcast();
    }
  }

  function hostHandle(clientId, ev, data) {
    const c = clients.get(clientId);
    if (!c || !room) return;
    c.lastSeen = Date.now();
    if (ev === 'ping') return;
    if (ev === 'join') return hostJoin(clientId, data);

    const player = playerOf(clientId);
    if (!player) return;
    const isHost = room.hostId === player.id;

    if (ev === 'settings') {
      if (room.game || !isHost) return;
      room.settings = G.sanitizeSettings(data || {}, room.settings, room.players.length);
      return broadcast();
    }
    if (ev === 'start') {
      if (room.game || !isHost) return;
      if (room.players.length < 2) return c.send('errorMsg', 'Hacen falta al menos 2 jugadores.');
      room.game = G.createGame(room.players.map((p) => p.id), room.settings);
      return broadcast();
    }
    if (ev === 'backToLobby') {
      if (!room.game || !isHost || !['won', 'lost'].includes(room.game.phase)) return;
      room.game = null;
      return broadcast();
    }
    if (ev === 'leave') {
      c.playerId = null;
      return hostRemovePlayer(player);
    }
    const actions = {
      ready: (g, id) => G.setReady(g, id, data !== false),
      play: (g, id) => G.playCard(g, id),
      proposeStar: (g, id) => G.proposeStar(g, id),
      voteStar: (g, id) => G.voteStar(g, id, !!data),
    };
    if (actions[ev] && room.game) {
      const res = actions[ev](room.game, player.id);
      if (res && res.error) c.send('errorMsg', res.error);
      broadcast();
    }
  }

  function acceptConnection(conn) {
    const clientId = conn.connectionId || uuid();
    const send = (ev, data) => { if (conn.open) try { conn.send({ ev, data }); } catch {} };
    conn.on('open', () => clients.set(clientId, { send, playerId: null, conn, lastSeen: Date.now() }));
    conn.on('data', (msg) => msg && typeof msg.ev === 'string' && hostHandle(clientId, msg.ev, msg.data));
    conn.on('close', () => hostDisconnect(clientId));
    conn.on('error', () => hostDisconnect(clientId));
  }

  // Detecta jugadores que se han ido sin avisar (cerrar pestaña, perder red…)
  let watchdog = null;
  function startWatchdog() {
    clearInterval(watchdog);
    watchdog = setInterval(() => {
      const now = Date.now();
      for (const [id, c] of clients) {
        if (id === 'local') continue;
        if (now - c.lastSeen > TIMEOUT_MS) { try { c.conn.close(); } catch {} hostDisconnect(id); }
        else c.send('ping');
      }
    }, PING_MS);
  }

  // Abre el "servidor" con el código dado; reintenta si el id aún está ocupado
  function openHostPeer(code, { retries = 0, onTaken } = {}) {
    return new Promise((resolve, reject) => {
      const p = new Peer(PREFIX + code, peerOptions());
      let settled = false;
      p.on('open', () => { settled = true; resolve(p); });
      p.on('error', (err) => {
        if (settled) return handlePeerError(err);
        settled = true;
        p.destroy();
        if (err.type === 'unavailable-id') {
          if (onTaken) return resolve(onTaken());
          if (retries > 0) return setTimeout(() => openHostPeer(code, { retries: retries - 1 }).then(resolve, reject), 2000);
        }
        reject(err);
      });
    });
  }

  function becomeHost(p, r) {
    mode = 'host';
    peer = p;
    room = r;
    clients.clear();
    const localSend = (ev, data) => setTimeout(() => fire(ev, data), 0);
    clients.set('local', { send: localSend, playerId: null, lastSeen: Infinity });
    peer.on('connection', acceptConnection);
    peer.on('disconnected', () => { if (mode === 'host' && !peer.destroyed) peer.reconnect(); });
    startWatchdog();
  }

  async function createRoom(name) {
    const tryCode = async (attempt) => {
      const code = randomCode();
      return openHostPeer(code, { onTaken: () => (attempt < 5 ? tryCode(attempt + 1) : Promise.reject(new Error('taken'))) })
        .then((p) => (p instanceof Peer ? { p, code } : p));
    };
    const { p, code } = await tryCode(0);
    becomeHost(p, { code, hostId: null, players: [], settings: G.defaultSettings(1), game: null });
    hostHandle('local', 'join', { name });
  }

  async function restoreRoom(code, playerId, name) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch {}
    if (!saved || !saved.room || saved.room.code !== code || Date.now() - saved.at > 6 * 3600e3) return false;
    const p = await openHostPeer(code, { retries: 8 });
    saved.room.players.forEach((pl) => { pl.connected = false; });
    becomeHost(p, saved.room);
    hostHandle('local', 'join', { name, playerId });
    return true;
  }

  // =====================================================================
  //  INVITADO: se conecta al navegador del anfitrión
  // =====================================================================
  let conn = null;
  let guestPing = null;
  let lastHostMsg = 0;

  function connectToHost(code, joinData) {
    return new Promise((resolve, reject) => {
      const p = new Peer(peerOptions());
      peer = p;
      mode = 'guest';
      let opened = false;
      const fail = (msg) => {
        if (opened) return;
        opened = true;
        p.destroy();
        reject(new Error(msg));
      };
      const timer = setTimeout(() => fail('timeout'), 15000);
      p.on('error', (err) => {
        if (err.type === 'peer-unavailable') return fail('no-room');
        if (!opened) return fail(err.type || 'error');
        handlePeerError(err);
      });
      p.on('open', () => {
        const c = p.connect(PREFIX + code, { reliable: true });
        conn = c;
        c.on('open', () => {
          opened = true;
          clearTimeout(timer);
          lastHostMsg = Date.now();
          c.send({ ev: 'join', data: joinData });
          clearInterval(guestPing);
          guestPing = setInterval(() => {
            if (Date.now() - lastHostMsg > TIMEOUT_MS) return hostLost(code, joinData);
            try { c.send({ ev: 'ping' }); } catch {}
          }, PING_MS);
          resolve();
        });
        c.on('data', (msg) => {
          lastHostMsg = Date.now();
          if (!msg || !msg.ev || msg.ev === 'ping') return;
          if (msg.ev === 'closed') { mode = null; clearInterval(guestPing); }
          fire(msg.ev, msg.data);
        });
        c.on('close', () => hostLost(code, joinData));
      });
    });
  }

  // Si se pierde la conexión con el anfitrión, se intenta volver a entrar
  let reconnecting = false;
  async function hostLost(code, joinData) {
    if (mode !== 'guest' || reconnecting) return;
    reconnecting = true;
    clearInterval(guestPing);
    try { peer && peer.destroy(); } catch {}
    fire('status', 'Conexión perdida con el anfitrión. Reconectando…');
    for (let i = 0; i < 10 && mode === 'guest'; i++) {
      try {
        const session = JSON.parse(localStorage.getItem('ms-session') || 'null');
        await connectToHost(code, { ...joinData, playerId: session && session.playerId });
        reconnecting = false;
        fire('status', null);
        return;
      } catch { await new Promise((r) => setTimeout(r, 3000)); }
    }
    reconnecting = false;
    if (mode === 'guest') {
      mode = null;
      fire('status', null);
      fire('closed', 'Se ha perdido la conexión con el anfitrión.');
    }
  }

  function handlePeerError(err) {
    if (err && (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error')) {
      if (peer && !peer.destroyed && peer.disconnected) setTimeout(() => peer && !peer.destroyed && peer.reconnect(), 2000);
    }
  }

  const errorText = (e) => ({
    'no-room': 'No existe esa sala (o el anfitrión ha cerrado la pestaña).',
    timeout: 'No se pudo conectar con la sala. Inténtalo de nuevo.',
    'browser-incompatible': 'Tu navegador no admite partidas online (WebRTC).',
    network: 'No se pudo contactar con el servidor de conexión. Revisa tu red.',
    'server-error': 'El servidor de conexión no responde. Inténtalo en un rato.',
    taken: 'No se pudo crear la sala. Inténtalo de nuevo.',
  }[e && e.message] || 'No se pudo conectar. Inténtalo de nuevo.');

  function reset() {
    mode = null;
    clearInterval(watchdog);
    clearInterval(guestPing);
    try { peer && peer.destroy(); } catch {}
    peer = null;
    conn = null;
    room = null;
    clients.clear();
  }

  // =====================================================================
  //  API pública
  // =====================================================================
  window.Net = {
    on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); },

    get isHost() { return mode === 'host'; },

    emit(ev, data) {
      if (mode === 'host') hostHandle('local', ev, data);
      else if (mode === 'guest' && conn && conn.open) conn.send({ ev, data });
    },

    async create(name) {
      reset();
      fire('status', 'Creando sala…');
      try { await createRoom(name); fire('status', null); }
      catch (e) { reset(); fire('status', null); fire('errorMsg', errorText(e)); }
    },

    async join(code, name, playerId) {
      reset();
      fire('status', 'Conectando con la sala…');
      try { await connectToHost(code, { name, playerId }); fire('status', null); }
      catch (e) { reset(); fire('status', null); fire('errorMsg', errorText(e)); fire('noRoom'); }
    },

    // Al recargar la página: el anfitrión recupera su sala; el invitado vuelve a entrar
    async resume({ code, playerId, host }, name) {
      if (host) {
        reset();
        fire('status', 'Recuperando tu sala…');
        try {
          if (await restoreRoom(code, playerId, name)) return fire('status', null);
        } catch {}
        reset();
        fire('status', null);
        fire('errorMsg', 'No se pudo recuperar la sala.');
        return fire('noRoom');
      }
      return this.join(code, name, playerId);
    },

    leave() {
      if (mode === 'host') {
        for (const [id, c] of clients) if (id !== 'local') c.send('closed', 'El anfitrión ha cerrado la sala.');
        try { localStorage.removeItem(SAVE_KEY); } catch {}
        setTimeout(reset, 300);
        mode = null;
      } else {
        this.emit('leave');
        setTimeout(reset, 300);
        mode = null;
      }
    },
  };
})();
