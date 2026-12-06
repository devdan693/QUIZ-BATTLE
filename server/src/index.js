import express from "express";
import cors from "cors";
import http from "http";
import { Server } from "socket.io";

const PORT = process.env.PORT || 3001;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "http://localhost:5173";

const app = express();
app.use(cors({ origin: CLIENT_ORIGIN }));
app.get("/health", (_req, res) => res.json({ ok: true }));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: CLIENT_ORIGIN, methods: ["GET", "POST"] },
});

const rooms = new Map();

function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(code) ? makeCode() : code;
}

function sanitizeQuestions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((q, i) => {
      const options = Array.isArray(q.options) ? q.options.slice(0, 4).map(String) : [];
      while (options.length < 4) options.push(`Option ${options.length + 1}`);
      const answerIndex = Number.isInteger(q.answerIndex) ? q.answerIndex : 0;
      return {
        id: String(q.id || `q-${i + 1}`),
        question: String(q.question || `Question ${i + 1}`),
        options,
        answerIndex: Math.max(0, Math.min(3, answerIndex)),
        time: Math.max(5, Math.min(120, Number(q.time) || 20)),
        points: Math.max(10, Math.min(1000, Number(q.points) || 100)),
        category: String(q.category || "General"),
      };
    })
    .filter((q) => q.question.trim());
}

function defaultQuestions() {
  return sanitizeQuestions([
    { question: "Ibukota Indonesia?", options: ["Jakarta", "Bandung", "Surabaya", "Medan"], answerIndex: 0, time: 15, points: 100 },
    { question: "2 + 2 x 2 = ?", options: ["6", "8", "4", "10"], answerIndex: 0, time: 15, points: 100 },
    { question: "Planet terdekat dari Matahari?", options: ["Merkurius", "Venus", "Bumi", "Mars"], answerIndex: 0, time: 15, points: 100 },
    { question: "Bahasa pemrograman untuk web styling?", options: ["CSS", "HTML", "Python", "SQL"], answerIndex: 0, time: 15, points: 100 },
    { question: "Simbol kimia air?", options: ["H2O", "O2", "CO2", "NaCl"], answerIndex: 0, time: 15, points: 100 },
  ]);
}

function createPlayer(socket, name) {
  return {
    id: socket.id,
    name: String(name || "Player").slice(0, 20),
    score: 0,
    connected: true,
    lastAnswer: null,
  };
}

function roomState(room) {
  const cq = room.currentQuestion;
  const safeQuestion = cq
    ? {
        id: cq.id,
        question: cq.question,
        options: cq.options,
        time: cq.time,
        points: cq.points,
        category: cq.category,
        number: cq.number,
        total: cq.total,
      }
    : null;

  return {
    code: room.code,
    hostId: room.hostId,
    phase: room.phase,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      connected: p.connected,
      lastAnswer: p.lastAnswer
        ? room.phase === "question"
          ? { answered: true }
          : { answerIndex: p.lastAnswer.answerIndex, correct: p.lastAnswer.correct }
        : null,
    })),
    questionsCount: room.questions.length,
    questionIndex: room.questionIndex,
    currentQuestion: safeQuestion,
    timer: room.timer,
    winner: room.winner,
    lastResults: room.lastResults,
  };
}

function emitRoom(room) {
  io.to(room.code).emit("room:state", roomState(room));
}

function clearTimer(room) {
  if (room.tickInterval) clearInterval(room.tickInterval);
  if (room.phaseTimeout) clearTimeout(room.phaseTimeout);
  room.tickInterval = null;
  room.phaseTimeout = null;
}

function getConnectedPlayers(room) {
  return room.players.filter((p) => p.connected);
}

function finishGame(room, reason) {
  clearTimer(room);
  const sorted = [...room.players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  room.winner = sorted[0] ? { id: sorted[0].id, name: sorted[0].name, score: sorted[0].score } : null;
  room.phase = "finished";
  room.currentQuestion = null;
  room.timer = null;
  room.lastResults = { reason: reason || "Kuis selesai.", standings: sorted.map((p, i) => ({ rank: i + 1, id: p.id, name: p.name, score: p.score })) };
  emitRoom(room);
}

function nextQuestion(room) {
  clearTimer(room);
  if (room.questionIndex >= room.questions.length) return finishGame(room, "Semua soal telah dijawab.");
  const q = room.questions[room.questionIndex];
  room.currentQuestion = { ...q, number: room.questionIndex + 1, total: room.questions.length };
  room.phase = "question";
  room.timer = { remaining: q.time, total: q.time };
  room.players.forEach((p) => {
    p.lastAnswer = null;
  });
  room.lastResults = null;
  emitRoom(room);

  room.tickInterval = setInterval(() => {
    room.timer.remaining -= 1;
    if (room.timer.remaining <= 0) {
      room.timer.remaining = 0;
      emitRoom(room);
      resolveQuestion(room);
    } else {
      io.to(room.code).emit("room:timer", { remaining: room.timer.remaining, total: room.timer.total });
    }
  }, 1000);
}

function resolveQuestion(room) {
  if (room.phase !== "question") return;
  clearTimer(room);
  const q = room.questions[room.questionIndex];
  if (!q) return finishGame(room);

  const connected = getConnectedPlayers(room);
  const results = [];
  for (const p of connected) {
    const correct = !!(p.lastAnswer && p.lastAnswer.answerIndex === q.answerIndex);
    if (p.lastAnswer) p.lastAnswer.correct = correct;
    if (correct) p.score += q.points;
    results.push({
      playerId: p.id,
      name: p.name,
      correct,
      answerIndex: p.lastAnswer ? p.lastAnswer.answerIndex : null,
      score: p.score,
    });
  }

  room.phase = "reveal";
  room.lastResults = {
    correctIndex: q.answerIndex,
    results,
    summary: [
      `${results.filter((r) => r.correct).length} dari ${results.length} pemain menjawab benar.`,
    ],
  };
  room.questionIndex += 1;
  emitRoom(room);

  room.phaseTimeout = setTimeout(() => {
    room.lastResults = null;
    if (room.questionIndex >= room.questions.length) finishGame(room, "Semua soal telah dijawab.");
    else nextQuestion(room);
  }, 3000);
}

function pauseRoom(room) {
  if (!room || room.paused) return false;
  if (!["question", "reveal"].includes(room.phase)) return false;
  room.paused = true;
  if (room.tickInterval) {
    clearInterval(room.tickInterval);
    room.tickInterval = null;
  }
  if (room.phaseTimeout) {
    clearTimeout(room.phaseTimeout);
    room.phaseTimeout = null;
  }
  return true;
}

function resumeRoom(room) {
  if (!room || !room.paused) return false;
  room.paused = false;
  if (room.phase === "question" && room.timer) {
    room.tickInterval = setInterval(() => {
      if (room.paused) return;
      room.timer.remaining -= 1;
      if (room.timer.remaining <= 0) {
        room.timer.remaining = 0;
        emitRoom(room);
        resolveQuestion(room);
      } else {
        io.to(room.code).emit("room:timer", { remaining: room.timer.remaining, total: room.timer.total });
      }
    }, 1000);
    return true;
  }
  if (room.phase === "reveal") {
    room.phaseTimeout = setTimeout(() => {
      if (room.paused) return;
      room.lastResults = null;
      if (room.questionIndex >= room.questions.length) finishGame(room, "Semua soal telah dijawab.");
      else nextQuestion(room);
    }, 2000);
    return true;
  }
  return true;
}

io.on("connection", (socket) => {
  socket.on("room:create", ({ name }, cb) => {
    const code = makeCode();
    const room = {
      code,
      hostId: socket.id,
      phase: "lobby",
      players: [createPlayer(socket, name)],
      questions: defaultQuestions(),
      questionIndex: 0,
      currentQuestion: null,
      timer: null,
      winner: null,
      tickInterval: null,
      phaseTimeout: null,
      lastResults: null,
    };
    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    emitRoom(room);
    cb?.({ ok: true, code });
  });

  socket.on("room:join", ({ code, name }, cb) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room) return cb?.({ ok: false, error: "Room tidak ditemukan." });
    const existing = room.players.find((p) => p.id === socket.id);
    if (existing) {
      socket.join(room.code);
      socket.data.roomCode = room.code;
      emitRoom(room);
      return cb?.({ ok: true, code: room.code });
    }
    if (room.phase !== "lobby") return cb?.({ ok: false, error: "Game sudah berjalan. Tunggu ronde selesai." });
    if (room.players.length >= 12) return cb?.({ ok: false, error: "Room penuh (maks 12 pemain)." });
    room.players.push(createPlayer(socket, name));
    socket.join(room.code);
    socket.data.roomCode = room.code;
    emitRoom(room);
    cb?.({ ok: true, code: room.code });
  });

  socket.on("room:getQuestions", ({ code }, cb) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room) return cb?.({ ok: false, error: "Room tidak ditemukan." });
    if (room.hostId !== socket.id) return cb?.({ ok: false, error: "Hanya host." });
    cb?.({ ok: true, questions: room.questions || [] });
  });

  socket.on("room:setQuestions", ({ code, questions }, cb) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room) return cb?.({ ok: false, error: "Room tidak ditemukan." });
    if (room.hostId !== socket.id) return cb?.({ ok: false, error: "Hanya host." });
    if (room.phase !== "lobby") return cb?.({ ok: false, error: "Edit/import soal hanya bisa saat lobby." });
    const clean = sanitizeQuestions(questions);
    if (!clean.length) return cb?.({ ok: false, error: "Soal tidak valid." });
    room.questions = clean;
    room.questionIndex = 0;
    emitRoom(room);
    cb?.({ ok: true, count: clean.length });
  });

  socket.on("room:start", ({ code }, cb) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room) return cb?.({ ok: false, error: "Room tidak ditemukan." });
    if (room.hostId !== socket.id) return cb?.({ ok: false, error: "Hanya host." });
    if (!room.questions.length) return cb?.({ ok: false, error: "Butuh soal." });
    const active = room.players.filter((p) => p.connected);
    if (active.length < 1) return cb?.({ ok: false, error: "Butuh minimal 1 pemain aktif." });
    clearTimer(room);
    room.players.forEach((p) => {
      p.score = 0;
      p.lastAnswer = null;
    });
    room.questionIndex = 0;
    room.currentQuestion = null;
    room.timer = null;
    room.winner = null;
    room.lastResults = null;
    nextQuestion(room);
    cb?.({ ok: true });
  });

  socket.on("room:leave", ({ code }, cb) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room) return cb?.({ ok: true });
    const idx = room.players.findIndex((p) => p.id === socket.id);
    if (idx >= 0) room.players.splice(idx, 1);
    socket.leave(room.code);
    socket.data.roomCode = null;
    if (!room.players.some((p) => p.connected)) {
      clearTimer(room);
      rooms.delete(room.code);
      return cb?.({ ok: true });
    }
    if (room.hostId === socket.id) {
      const next = room.players.find((p) => p.connected);
      if (next) room.hostId = next.id;
    }
    if (room.phase === "question") {
      const connected = getConnectedPlayers(room);
      if (connected.length > 0 && connected.every((pl) => pl.lastAnswer)) resolveQuestion(room);
      else emitRoom(room);
    } else {
      emitRoom(room);
    }
    cb?.({ ok: true });
  });

  socket.on("room:answer", ({ code, answerIndex }, cb) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || room.phase !== "question") return cb?.({ ok: false });
    const p = room.players.find((x) => x.id === socket.id);
    if (!p || p.lastAnswer) return cb?.({ ok: false });
    const idx = Number(answerIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx > 3) return cb?.({ ok: false });
    p.lastAnswer = { answerIndex: idx, at: Date.now() };
    cb?.({ ok: true });
    const connected = getConnectedPlayers(room);
    if (connected.length > 0 && connected.every((pl) => pl.lastAnswer)) resolveQuestion(room);
    else emitRoom(room);
  });

  socket.on("room:restart", ({ code }, cb) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room || room.hostId !== socket.id) return cb?.({ ok: false });
    clearTimer(room);
    Object.assign(room, {
      phase: "lobby",
      questionIndex: 0,
      currentQuestion: null,
      timer: null,
      winner: null,
      lastResults: null,
    });
    room.players.forEach((p) => {
      p.score = 0;
      p.lastAnswer = null;
    });
    emitRoom(room);
    cb?.({ ok: true });
  });

  socket.on("disconnect", () => {
    const code = socket.data.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    const p = room.players.find((x) => x.id === socket.id);
    if (p) p.connected = false;
    if (!room.players.some((x) => x.connected)) {
      clearTimer(room);
      rooms.delete(code);
      return;
    }
    if (room.hostId === socket.id) {
      const next = room.players.find((x) => x.connected);
      if (next) room.hostId = next.id;
    }
    if (room.phase === "question") {
      const connected = getConnectedPlayers(room);
      if (connected.length > 0 && connected.every((pl) => pl.lastAnswer)) resolveQuestion(room);
      else emitRoom(room);
    } else {
      emitRoom(room);
    }
  });
});

server.listen(PORT, () => console.log(`Quiz Battle server listening on http://localhost:${PORT}`));
