const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer);
const rooms = new Map();
const PORT = Number(process.env.PORT) || 3000;
const MAX_PLAYERS = 8;
const QUOTE = "The quiet forest wakes slowly as warm sunlight slips between the branches. A small bird sings above the river, while the morning breeze carries the fresh scent of pine through the valley.";

app.use(express.static(__dirname, { index: false }));
app.get("*", (request, response) => response.sendFile(path.join(__dirname, "index.html")));

function createCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  let code;
  do {
    code = Array.from({ length: 5 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  } while (rooms.has(code));
  return code;
}

function safeRoom(room) {
  return {
    roomCode: room.code,
    hostId: room.hostId,
    status: room.status,
    players: [...room.players.values()].map(({ id, name, progress, wpm, accuracy, finished, finishTime }) => ({
      id, name, progress, wpm, accuracy, finished, finishTime
    }))
  };
}

function broadcastRoom(room) { io.to(room.code).emit("room:update", safeRoom(room)); }

function sendResults(room) {
  if (room.status !== "racing") return;
  room.status = "finished";
  clearTimeout(room.endTimer);
  const results = [...room.players.values()].sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    return (a.finishTime || Infinity) - (b.finishTime || Infinity) || b.wpm - a.wpm;
  });
  io.to(room.code).emit("race:results", results.map((player) => ({
    id: player.id, name: player.name, progress: player.progress, wpm: player.wpm,
    accuracy: player.accuracy, finished: player.finished, finishTime: player.finishTime
  })));
}

io.on("connection", (socket) => {
  socket.on("room:create", ({ name } = {}, callback = () => {}) => {
    if (typeof name !== "string" || !name.trim()) return callback({ ok: false, error: "Ismingizni kiriting." });
    const code = createCode();
    const room = { code, hostId: socket.id, status: "lobby", players: new Map(), endTimer: null };
    room.players.set(socket.id, { id: socket.id, name: name.trim().slice(0, 18), progress: 0, wpm: 0, accuracy: 100, finished: false, finishTime: null });
    rooms.set(code, room);
    socket.join(code);
    callback({ ok: true, roomCode: code, playerId: socket.id, hostId: room.hostId, players: safeRoom(room).players });
    broadcastRoom(room);
  });

  socket.on("room:join", ({ name, roomCode } = {}, callback = () => {}) => {
    if (typeof name !== "string" || !name.trim()) return callback({ ok: false, error: "Ismingizni kiriting." });
    if (typeof roomCode !== "string") return callback({ ok: false, error: "Xona kodi noto'g'ri." });
    const room = rooms.get(roomCode.toUpperCase());
    if (!room) return callback({ ok: false, error: "Bunday xona topilmadi. Kodni tekshirib ko'ring." });
    if (room.status !== "lobby") return callback({ ok: false, error: "Bu poyga allaqachon boshlangan." });
    if (room.players.size >= MAX_PLAYERS) return callback({ ok: false, error: "Xona to'lgan (eng ko'pi 8 o'yinchi)." });
    room.players.set(socket.id, { id: socket.id, name: name.trim().slice(0, 18), progress: 0, wpm: 0, accuracy: 100, finished: false, finishTime: null });
    socket.join(room.code);
    callback({ ok: true, roomCode: room.code, playerId: socket.id, hostId: room.hostId, players: safeRoom(room).players });
    broadcastRoom(room);
  });

  socket.on("room:start", ({ roomCode } = {}, callback = () => {}) => {
    const room = rooms.get(roomCode);
    if (!room || room.hostId !== socket.id) return callback({ ok: false, error: "Faqat tashkilotchi poygani boshlashi mumkin." });
    if (room.status !== "lobby") return callback({ ok: false, error: "Poyga allaqachon boshlangan." });
    room.status = "countdown";
    io.to(room.code).emit("race:countdown");
    callback({ ok: true });
    room.startTimer = setTimeout(() => {
      if (!rooms.has(room.code)) return;
      room.status = "racing";
      room.startedAt = Date.now();
      for (const player of room.players.values()) {
        player.progress = 0;
        player.wpm = 0;
        player.accuracy = 100;
        player.finished = false;
        player.finishTime = null;
      }
      io.to(room.code).emit("race:start", { quote: QUOTE, startedAt: room.startedAt, players: safeRoom(room).players });
      room.endTimer = setTimeout(() => sendResults(room), 120000);
    }, 3000);
  });

  socket.on("race:progress", ({ roomCode, progress, wpm, accuracy } = {}) => {
    const room = rooms.get(roomCode);
    const player = room && room.players.get(socket.id);
    if (!player || room.status !== "racing" || player.finished) return;
    player.progress = Math.max(0, Math.min(100, Number(progress) || 0));
    player.wpm = Math.max(0, Math.min(300, Math.round(Number(wpm) || 0)));
    player.accuracy = Math.max(0, Math.min(100, Math.round(Number(accuracy) || 0)));
    socket.to(room.code).emit("race:progress", { id: player.id, name: player.name, progress: player.progress, wpm: player.wpm, accuracy: player.accuracy });
  });

  socket.on("race:finish", ({ roomCode, wpm, accuracy } = {}) => {
    const room = rooms.get(roomCode);
    const player = room && room.players.get(socket.id);
    if (!player || room.status !== "racing" || player.finished) return;
    player.finished = true;
    player.progress = 100;
    player.wpm = Math.max(0, Math.min(300, Math.round(Number(wpm) || 0)));
    player.accuracy = Math.max(0, Math.min(100, Math.round(Number(accuracy) || 0)));
    player.finishTime = Date.now() - room.startedAt;
    io.to(room.code).emit("race:progress", { id: player.id, name: player.name, progress: 100, wpm: player.wpm, accuracy: player.accuracy });
    if ([...room.players.values()].every((entry) => entry.finished)) sendResults(room);
  });

  socket.on("room:leave", ({ roomCode } = {}) => {
    const room = rooms.get(roomCode);
    if (!room || !room.players.has(socket.id)) return;
    socket.leave(room.code);
    room.players.delete(socket.id);
    if (room.players.size === 0) {
      clearTimeout(room.startTimer);
      clearTimeout(room.endTimer);
      rooms.delete(room.code);
      io.to(room.code).emit("room:closed");
      return;
    }
    if (room.hostId === socket.id) room.hostId = room.players.keys().next().value;
    broadcastRoom(room);
  });

  socket.on("disconnect", () => {
    for (const room of rooms.values()) {
      if (!room.players.has(socket.id)) continue;
      room.players.delete(socket.id);
      if (room.players.size === 0) {
        clearTimeout(room.startTimer);
        clearTimeout(room.endTimer);
        rooms.delete(room.code);
      } else {
        if (room.hostId === socket.id) room.hostId = room.players.keys().next().value;
        broadcastRoom(room);
      }
    }
  });
});

httpServer.listen(PORT, () => console.log(`TypeRush is running at http://localhost:${PORT}`));
