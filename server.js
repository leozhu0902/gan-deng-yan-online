const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { GameRoom } = require('./game/engine');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingTimeout: 25000,
  pingInterval: 10000,
});

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

// 群友专属快捷口头禅列表（前后端统一）
const QUICK_PHRASES = [
  { id: 'gunduzi', text: '滚犊子', tag: '怼人', emoji: '😤' },
  { id: 'zhanan', text: '渣男，渣男', tag: '吐槽', emoji: '😏' },
  { id: 'nainaipai', text: '奶奶牌', tag: '调侃', emoji: '👵' },
];

const BOT_BOMB_LINES = ['滚犊子', '渣男，渣男'];
const BOT_PASS_LINES = ['奶奶牌', '滚犊子'];

/** @type {Map<string, GameRoom>} */
const rooms = new Map();
/** @type {Map<string, { roomCode: string, playerId: string }>} */
const socketMeta = new Map();
/** @type {Map<string, NodeJS.Timeout>} */
const botTimers = new Map();

function generateRoomCode() {
  for (let i = 0; i < 100; i++) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

function broadcastRoomState(room) {
  for (const p of room.players) {
    if (!p.isBot && p.socketId) {
      io.to(p.socketId).emit('room_state', room.getStateForPlayer(p.id));
    }
  }
}

function broadcastQuickPhrase(room, player, text, emoji = '💬') {
  io.to(room.roomCode).emit('chat_bubble', {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    playerId: player.id,
    playerName: player.name,
    avatar: player.avatar,
    text,
    emoji,
    ts: Date.now(),
  });
}

function clearBotTimer(roomCode) {
  const t = botTimers.get(roomCode);
  if (t) {
    clearTimeout(t);
    botTimers.delete(roomCode);
  }
}

function scheduleBotIfNeeded(room) {
  clearBotTimer(room.roomCode);
  if (room.status !== 'playing') return;
  const current = room.getCurrentPlayer();
  if (!current || !current.isBot) return;

  const delay = 950 + Math.floor(Math.random() * 650);
  const timer = setTimeout(() => {
    botTimers.delete(room.roomCode);
    if (!rooms.has(room.roomCode) || room.status !== 'playing') return;
    const cur = room.getCurrentPlayer();
    if (!cur || !cur.isBot) return;

    const decision = room.chooseBotAction(cur.id);
    if (!decision) return;

    if (decision.action === 'play') {
      const res = room.playCards(cur.id, decision.cardIds);
      if (res.ok) {
        if (res.resolved?.isBomb && Math.random() < 0.75) {
          const line = BOT_BOMB_LINES[Math.floor(Math.random() * BOT_BOMB_LINES.length)];
          broadcastQuickPhrase(room, cur, line, '💣');
        } else if (cur.hand.length === 1) {
          broadcastQuickPhrase(room, cur, '我就剩一张了，慌不慌？', '😏');
        }
      }
    } else {
      room.passTurn(cur.id);
      if (Math.random() < 0.28) {
        const line = BOT_PASS_LINES[Math.floor(Math.random() * BOT_PASS_LINES.length)];
        broadcastQuickPhrase(room, cur, line, '👀');
      }
    }

    broadcastRoomState(room);
    scheduleBotIfNeeded(room);
  }, delay);

  botTimers.set(room.roomCode, timer);
}

io.on('connection', (socket) => {
  socket.emit('quick_phrases', QUICK_PHRASES);

  socket.on('create_room', ({ playerId, name, avatar }, cb) => {
    const cleanName = String(name || '').trim().slice(0, 12) || '牌友';
    const pid = String(playerId || '').trim() || `p_${socket.id}`;
    const roomCode = generateRoomCode();

    const room = new GameRoom(roomCode, {
      id: pid,
      name: cleanName,
      avatar: avatar || '😎',
      socketId: socket.id,
    });
    rooms.set(roomCode, room);
    socketMeta.set(socket.id, { roomCode, playerId: pid });
    socket.join(roomCode);

    broadcastRoomState(room);
    if (typeof cb === 'function') {
      cb({ ok: true, roomCode, playerId: pid });
    }
  });

  socket.on('join_room', ({ roomCode, playerId, name, avatar }, cb) => {
    const code = String(roomCode || '').trim();
    const room = rooms.get(code);
    if (!room) {
      if (typeof cb === 'function') cb({ ok: false, error: `找不到房间【${code}】，请检查房间号` });
      return;
    }

    const cleanName = String(name || '').trim().slice(0, 12) || '牌友';
    const pid = String(playerId || '').trim() || `p_${socket.id}`;

    const res = room.addPlayer({
      id: pid,
      name: cleanName,
      avatar: avatar || '😎',
      socketId: socket.id,
    });
    if (!res.ok) {
      if (typeof cb === 'function') cb({ ok: false, error: res.error });
      return;
    }

    socketMeta.set(socket.id, { roomCode: code, playerId: pid });
    socket.join(code);
    broadcastRoomState(room);

    if (typeof cb === 'function') {
      cb({ ok: true, roomCode: code, playerId: pid, rejoined: res.rejoined });
    }
  });

  socket.on('add_bot', (_payload, cb) => {
    const meta = socketMeta.get(socket.id);
    if (!meta) return;
    const room = rooms.get(meta.roomCode);
    if (!room) return;
    if (room.hostId !== meta.playerId) {
      if (typeof cb === 'function') cb({ ok: false, error: '只有房主可以添加人机' });
      return;
    }
    const res = room.addBot();
    broadcastRoomState(room);
    if (typeof cb === 'function') cb(res);
  });

  socket.on('remove_bot', ({ botId }, cb) => {
    const meta = socketMeta.get(socket.id);
    if (!meta) return;
    const room = rooms.get(meta.roomCode);
    if (!room || room.hostId !== meta.playerId) return;
    const target = room.getPlayer(botId);
    if (!target || !target.isBot) return;
    room.removePlayer(botId);
    broadcastRoomState(room);
    if (typeof cb === 'function') cb({ ok: true });
  });

  socket.on('set_base_score', ({ baseScore }) => {
    const meta = socketMeta.get(socket.id);
    if (!meta) return;
    const room = rooms.get(meta.roomCode);
    if (!room || room.hostId !== meta.playerId || room.status === 'playing') return;
    room.setBaseScore(baseScore);
    broadcastRoomState(room);
  });

  socket.on('set_num_decks', ({ numDecks }) => {
    const meta = socketMeta.get(socket.id);
    if (!meta) return;
    const room = rooms.get(meta.roomCode);
    if (!room || room.hostId !== meta.playerId || room.status === 'playing') return;
    room.setNumDecks(Number(numDecks));
    broadcastRoomState(room);
  });

  socket.on('set_max_rounds', ({ maxRounds }) => {
    const meta = socketMeta.get(socket.id);
    if (!meta) return;
    const room = rooms.get(meta.roomCode);
    if (!room || room.hostId !== meta.playerId || room.status === 'playing') return;
    room.setMaxRounds(Number(maxRounds));
    broadcastRoomState(room);
  });

  socket.on('reset_match', (_payload, cb) => {
    const meta = socketMeta.get(socket.id);
    if (!meta) return;
    const room = rooms.get(meta.roomCode);
    if (!room || room.hostId !== meta.playerId) {
      if (typeof cb === 'function') cb({ ok: false, error: '只有房主可以重开牌局' });
      return;
    }
    clearBotTimer(room.roomCode);
    room.resetMatch();
    broadcastRoomState(room);
    if (typeof cb === 'function') cb({ ok: true });
  });

  socket.on('start_game', (_payload, cb) => {
    const meta = socketMeta.get(socket.id);
    if (!meta) return;
    const room = rooms.get(meta.roomCode);
    if (!room) return;
    if (room.hostId !== meta.playerId) {
      if (typeof cb === 'function') cb({ ok: false, error: '只有房主可以开始游戏' });
      return;
    }
    const res = room.startGame();
    if (!res.ok) {
      if (typeof cb === 'function') cb(res);
      return;
    }
    broadcastRoomState(room);
    scheduleBotIfNeeded(room);
    if (typeof cb === 'function') cb({ ok: true });
  });

  socket.on('play_cards', ({ cardIds }, cb) => {
    const meta = socketMeta.get(socket.id);
    if (!meta) return;
    const room = rooms.get(meta.roomCode);
    if (!room) return;

    const res = room.playCards(meta.playerId, cardIds);
    if (!res.ok) {
      if (typeof cb === 'function') cb(res);
      return;
    }
    broadcastRoomState(room);
    scheduleBotIfNeeded(room);
    if (typeof cb === 'function') cb({ ok: true, resolved: res.resolved });
  });

  socket.on('pass_turn', (_payload, cb) => {
    const meta = socketMeta.get(socket.id);
    if (!meta) return;
    const room = rooms.get(meta.roomCode);
    if (!room) return;

    const res = room.passTurn(meta.playerId);
    if (!res.ok) {
      if (typeof cb === 'function') cb(res);
      return;
    }
    broadcastRoomState(room);
    scheduleBotIfNeeded(room);
    if (typeof cb === 'function') cb({ ok: true });
  });

  socket.on('request_hint', (_payload, cb) => {
    const meta = socketMeta.get(socket.id);
    if (!meta) return;
    const room = rooms.get(meta.roomCode);
    if (!room) return;
    const hints = room.getHintsFor(meta.playerId);
    if (typeof cb === 'function') {
      cb({ ok: true, hints: hints.map((h) => h.cards.map((c) => c.id)) });
    }
  });

  socket.on('send_chat', ({ phraseId, text }) => {
    const meta = socketMeta.get(socket.id);
    if (!meta) return;
    const room = rooms.get(meta.roomCode);
    if (!room) return;
    const player = room.getPlayer(meta.playerId);
    if (!player) return;

    let finalText = '';
    let emoji = '💬';
    if (phraseId) {
      const found = QUICK_PHRASES.find((p) => p.id === phraseId);
      if (!found) return;
      finalText = found.text;
      emoji = found.emoji;
    } else {
      finalText = String(text || '').trim().slice(0, 40);
      if (!finalText) return;
    }

    broadcastQuickPhrase(room, player, finalText, emoji);
  });

  socket.on('leave_room', () => {
    handleLeave(socket, true);
  });

  socket.on('disconnect', () => {
    handleLeave(socket, false);
  });
});

function handleLeave(socket, explicitLeave) {
  const meta = socketMeta.get(socket.id);
  if (!meta) return;
  socketMeta.delete(socket.id);

  const room = rooms.get(meta.roomCode);
  if (!room) return;
  const player = room.getPlayer(meta.playerId);
  if (!player) return;

  // 防止重连时旧 socket 断开误伤新 socket
  if (player.socketId && player.socketId !== socket.id) return;

  socket.leave(meta.roomCode);

  if (explicitLeave && room.status !== 'playing') {
    room.removePlayer(meta.playerId);
  } else {
    player.connected = false;
    player.socketId = null;
  }

  // 如果房间里没有任何真人在线且在等待中，延迟清理
  const anyHuman = room.players.some((p) => !p.isBot && p.connected);
  if (!anyHuman && room.players.every((p) => p.isBot || !p.connected)) {
    // 保留房间 15 分钟方便掉线重连，不立即销毁
    room.touch();
  }

  if (room.players.length === 0) {
    clearBotTimer(room.roomCode);
    rooms.delete(room.roomCode);
    return;
  }

  broadcastRoomState(room);
}

// 每 5 分钟清理超过 2 小时无活动的房间
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (now - room.updatedAt > 2 * 60 * 60 * 1000) {
      clearBotTimer(code);
      rooms.delete(code);
    }
  }
}, 5 * 60 * 1000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`🃏 干瞪眼联机版服务已启动: http://localhost:${PORT}`);
});
