const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const G = require('./game');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => res.send('ok'));

// rooms: code -> { code, hostId, players: [{id, name, socketId, connected, avatar}], settings, game }
const rooms = new Map();

const AVATARS = ['🦊', '🐯', '🐙', '🦉', '🐸', '🐼', '🦁', '🐵'];

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do {
    code = Array.from({ length: 4 }, () => letters[crypto.randomInt(letters.length)]).join('');
  } while (rooms.has(code));
  return code;
}

const cleanName = (n) => String(n || '').replace(/[<>]/g, '').trim().slice(0, 16) || 'Jugador';

function publicRoom(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    players: room.players.map(({ id, name, connected, avatar }) => ({ id, name, connected, avatar })),
    settings: room.settings,
    maxLevel: G.maxPlayableLevel(room.settings, room.players.length),
    inGame: !!room.game,
  };
}

function broadcast(room) {
  const base = publicRoom(room);
  for (const p of room.players) {
    if (!p.socketId) continue;
    io.to(p.socketId).emit('state', {
      room: base,
      me: p.id,
      game: room.game ? G.viewFor(room.game, p.id) : null,
    });
  }
}

function findRoomOf(socket) {
  const { code, playerId } = socket.data;
  const room = code && rooms.get(code);
  if (!room) return {};
  return { room, player: room.players.find((p) => p.id === playerId) };
}

function refreshAutoSettings(room) {
  if (room.settings.auto) room.settings = G.sanitizeSettings({ auto: true }, room.settings, room.players.length);
}

function joinRoom(socket, room, name, playerId) {
  let player = playerId && room.players.find((p) => p.id === playerId);
  if (player) {
    player.socketId = socket.id;
    player.connected = true;
    if (name) player.name = cleanName(name);
  } else {
    if (room.game) return socket.emit('errorMsg', 'La partida ya ha empezado.');
    if (room.players.length >= G.MAX_PLAYERS) return socket.emit('errorMsg', 'La sala está llena (máx. 8).');
    const used = new Set(room.players.map((p) => p.avatar));
    player = {
      id: crypto.randomUUID(),
      name: cleanName(name),
      socketId: socket.id,
      connected: true,
      avatar: AVATARS.find((a) => !used.has(a)) || '🙂',
    };
    room.players.push(player);
    if (!room.hostId) room.hostId = player.id;
    refreshAutoSettings(room);
  }
  clearTimeout(room.cleanupTimer);
  socket.data.code = room.code;
  socket.data.playerId = player.id;
  socket.join(room.code);
  socket.emit('joined', { code: room.code, playerId: player.id });
  broadcast(room);
}

function leave(room, player) {
  room.players = room.players.filter((p) => p.id !== player.id);
  if (room.game) {
    G.removePlayer(room.game, player.id);
    if (room.game.players.length === 0) room.game = null;
  }
  if (room.hostId === player.id) room.hostId = room.players[0]?.id || null;
  refreshAutoSettings(room);
  if (room.players.length === 0) rooms.delete(room.code);
  else broadcast(room);
}

io.on('connection', (socket) => {
  socket.on('create', ({ name, settings } = {}) => {
    const code = newCode();
    const room = { code, hostId: null, players: [], settings: G.defaultSettings(1), game: null };
    rooms.set(code, room);
    joinRoom(socket, room, name);
  });

  socket.on('join', ({ code, name, playerId } = {}) => {
    const room = rooms.get(String(code || '').toUpperCase().trim());
    if (!room) return socket.emit('errorMsg', 'No existe esa sala.');
    joinRoom(socket, room, name, playerId);
  });

  socket.on('settings', (input = {}) => {
    const { room, player } = findRoomOf(socket);
    if (!room || room.game || room.hostId !== player?.id) return;
    room.settings = G.sanitizeSettings(input, room.settings, room.players.length);
    broadcast(room);
  });

  socket.on('start', () => {
    const { room, player } = findRoomOf(socket);
    if (!room || room.game || room.hostId !== player?.id) return;
    if (room.players.length < 2) return socket.emit('errorMsg', 'Hacen falta al menos 2 jugadores.');
    room.game = G.createGame(room.players.map((p) => p.id), room.settings);
    broadcast(room);
  });

  const action = (fn) => (...args) => {
    const { room, player } = findRoomOf(socket);
    if (!room?.game || !player) return;
    const res = fn(room.game, player.id, ...args);
    if (res?.error) socket.emit('errorMsg', res.error);
    broadcast(room);
  };

  socket.on('ready', action((g, id, v) => G.setReady(g, id, v !== false)));
  socket.on('play', action((g, id) => G.playCard(g, id)));
  socket.on('proposeStar', action((g, id) => G.proposeStar(g, id)));
  socket.on('voteStar', action((g, id, accept) => G.voteStar(g, id, !!accept)));

  socket.on('backToLobby', () => {
    const { room, player } = findRoomOf(socket);
    if (!room?.game || room.hostId !== player?.id) return;
    if (!['won', 'lost'].includes(room.game.phase)) return;
    room.game = null;
    broadcast(room);
  });

  socket.on('leave', () => {
    const { room, player } = findRoomOf(socket);
    if (!room || !player) return;
    socket.leave(room.code);
    socket.data = {};
    leave(room, player);
  });

  socket.on('disconnect', () => {
    const { room, player } = findRoomOf(socket);
    if (!room || !player || player.socketId !== socket.id) return;
    player.connected = false;
    player.socketId = null;
    broadcast(room);
    // Si nadie vuelve en 10 minutos, se borra la sala
    if (room.players.every((p) => !p.connected)) {
      room.cleanupTimer = setTimeout(() => rooms.delete(room.code), 10 * 60 * 1000);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Mente Sincro escuchando en http://localhost:${PORT}`));
