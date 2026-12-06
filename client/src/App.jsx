import React, { useEffect, useMemo, useRef, useState } from "react";
import { socket } from "./socket";
import { parseQuestionsFile } from "./xlsx";
import { unlockAudio, setEnabled as setMusicEnabled, playPhase, stopMusic, setTrack, clearTrack, setVolume, getVolume } from "./audio";

function StatusPill({ text }) {
  return <span className="pill subtle">{text}</span>;
}

export default function App() {
  const [name, setName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [room, setRoom] = useState(null);
  const [me, setMe] = useState(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [uploading, setUploading] = useState(false);
  const [selectedAnswer, setSelectedAnswer] = useState(null);
  const [showMusic, setShowMusic] = useState(false);
  const [musicOn, setMusicOn] = useState(false);
  const [musicVolume, setMusicVolume] = useState(() => getVolume());
  const [musicFiles, setMusicFiles] = useState({ lobby: "", question: "", reveal: "", finished: "" });
  const musicUrlsRef = useRef({});
  const [showEditor, setShowEditor] = useState(false);
  const [draftQuestions, setDraftQuestions] = useState([]);
  const [savingQuestions, setSavingQuestions] = useState(false);
  const prevQuestionId = useRef(null);

  useEffect(() => {
    socket.on("connect", () => setMe(socket.id));
    socket.on("room:state", (state) => setRoom(state));
    socket.on("room:timer", (t) => setRoom((r) => (r ? { ...r, timer: t } : r)));
    return () => {
      socket.off("connect");
      socket.off("room:state");
      socket.off("room:timer");
    };
  }, []);

  useEffect(() => {
    if (socket.connected) setMe(socket.id);
  }, []);

  useEffect(() => {
    if (!room) return;
    const qid = room.currentQuestion?.id;
    if (qid && qid !== prevQuestionId.current) {
      prevQuestionId.current = qid;
      setSelectedAnswer(null);
    }
  }, [room]);

  useEffect(() => {
    const phase = room?.phase || "lobby";
    if (musicOn) playPhase(phase);
    else stopMusic();
  }, [room?.phase, musicOn]);

  useEffect(() => {
    return () => {
      Object.values(musicUrlsRef.current).forEach((u) => { if (u) URL.revokeObjectURL(u); });
    };
  }, []);

  const myPlayer = useMemo(() => room?.players?.find((p) => p.id === me), [room, me]);
  const isHost = room?.hostId === me;
  const q = room?.currentQuestion;
  const reveal = room?.lastResults;

  const act = (event, payload) =>
    new Promise((resolve) => {
      socket.emit(event, payload, (res) => {
        if (!res?.ok) setError(res?.error || "Terjadi kesalahan.");
        else setError("");
        resolve(res);
      });
    });

  const withUnlock = (fn) => async (...args) => {
    unlockAudio();
    return fn(...args);
  };

  const createRoom = async () => {
    if (!name.trim()) return setError("Nama wajib diisi.");
    unlockAudio();
    const res = await act("room:create", { name: name.trim() });
    if (res?.ok) setInfo("");
  };

  const joinRoom = async () => {
    if (!name.trim()) return setError("Nama wajib diisi.");
    if (!joinCode.trim()) return setError("Kode room wajib diisi.");
    unlockAudio();
    const res = await act("room:join", { name: name.trim(), code: joinCode.trim().toUpperCase() });
    if (res?.ok) setInfo("");
  };

  const startGame = () => { unlockAudio(); act("room:start", { code: room.code }); };
  const restart = () => {
    if (confirm("Hentikan kuis dan kembali ke lobby?")) act("room:restart", { code: room.code });
  };
  const leaveRoom = () => {
    if (!room) return;
    if (confirm("Keluar dari room ini?")) {
      socket.emit("room:leave", { code: room.code }, () => {
        setRoom(null);
        setInfo("");
        setError("");
        setSelectedAnswer(null);
        stopMusic();
        setMusicOn(false);
        setMusicEnabled(false);
      });
    }
  };

  const answer = (idx) => {
    if (!myPlayer?.lastAnswer && room?.phase === "question") {
      unlockAudio();
      setSelectedAnswer(idx);
      act("room:answer", { code: room.code, answerIndex: idx });
    }
  };

  const onUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !room) return;
    setUploading(true);
    setError("");
    setInfo("");
    try {
      const questions = await parseQuestionsFile(file);
      const res = await act("room:setQuestions", { code: room.code, questions });
      if (res?.ok) {
        setInfo(`${res.count} soal berhasil dimuat dari ${file.name}.`);
        if (showEditor) setDraftQuestions(questions);
      }
    } catch (err) {
      setError(err.message || "Gagal membaca file.");
    } finally {
      setUploading(false);
    }
  };

  const openEditor = async () => {
    if (!room) return;
    const res = await act("room:getQuestions", { code: room.code });
    if (res?.ok) {
      setDraftQuestions(Array.isArray(res.questions) ? res.questions.map((q) => ({ ...q, options: Array.isArray(q.options) ? [...q.options] : ["", "", "", ""] })) : []);
      setShowEditor(true);
    }
  };

  const updateDraft = (index, patch) => {
    setDraftQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  };
  const updateDraftOption = (qIndex, optIndex, value) => {
    setDraftQuestions((prev) => prev.map((q, i) => {
      if (i !== qIndex) return q;
      const options = [...(q.options || ["","","",""])];
      options[optIndex] = value;
      return { ...q, options };
    }));
  };
  const addDraftQuestion = () => {
    setDraftQuestions((prev) => ([
      ...prev,
      { id: `manual-${Date.now()}-${prev.length + 1}`, question: "", options: ["", "", "", ""], answerIndex: 0, time: 20, points: 100, category: "General" }
    ]));
  };
  const removeDraftQuestion = (index) => {
    setDraftQuestions((prev) => prev.filter((_, i) => i !== index));
  };
  const saveDraftQuestions = async () => {
    if (!room) return;
    setSavingQuestions(true);
    const cleaned = draftQuestions.map((q, i) => ({
      id: q.id || `manual-${i + 1}`,
      question: String(q.question || "").trim(),
      options: Array.isArray(q.options) ? q.options.slice(0,4).map((o) => String(o ?? "")) : ["","","",""],
      answerIndex: Math.max(0, Math.min(3, Number(q.answerIndex) || 0)),
      time: Math.max(5, Math.min(120, Number(q.time) || 20)),
      points: Math.max(10, Math.min(1000, Number(q.points) || 100)),
      category: String(q.category || "General"),
    })).filter((q) => q.question);
    const res = await act("room:setQuestions", { code: room.code, questions: cleaned });
    setSavingQuestions(false);
    if (res?.ok) {
      setInfo(`${res.count} soal berhasil disimpan.`);
      setDraftQuestions(cleaned);
    }
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      setInfo("Kode room disalin.");
    } catch {
      setInfo(`Kode room: ${room.code}`);
    }
  };

  const toggleMusic = () => {
    unlockAudio();
    const next = !musicOn;
    setMusicOn(next);
    setMusicEnabled(next);
    if (next) playPhase(room?.phase || "lobby");
  };

  const onMusicVolume = (e) => {
    const v = Number(e.target.value);
    setMusicVolume(v);
    setVolume(v);
  };

  const onPickMusic = (phase) => (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const prev = musicUrlsRef.current[phase];
    if (prev) URL.revokeObjectURL(prev);
    const url = URL.createObjectURL(file);
    musicUrlsRef.current[phase] = url;
    setTrack(phase, url);
    setMusicFiles((m) => ({ ...m, [phase]: file.name }));
    setInfo(`Musik ${phase} dipasang: ${file.name}`);
  };

  const onClearMusic = (phase) => () => {
    const prev = musicUrlsRef.current[phase];
    if (prev) URL.revokeObjectURL(prev);
    musicUrlsRef.current[phase] = "";
    clearTrack(phase);
    setMusicFiles((m) => ({ ...m, [phase]: "" }));
  };

  const downloadTemplate = () => {
    const csv = [
      "question,option_a,option_b,option_c,option_d,answer,time,points,category",
      "Ibukota Indonesia?,Jakarta,Bandung,Surabaya,Medan,A,15,100,Geografi",
      "2 + 2 x 2 = ?,6,8,4,10,A,15,100,Matematika",
      "Planet terdekat dari Matahari?,Merkurius,Venus,Bumi,Mars,A,15,100,Sains",
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "quiz-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const sortedPlayers = useMemo(() => {
    const list = room?.players ? [...room.players] : [];
    return list.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }, [room]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">Quiz Room</div>
        <div className="top-actions">
          {room && <span className="pill">Room: {room.code}</span>}
          {room?.phase && room.phase !== "lobby" && <StatusPill text={room.phase} />}
          {room?.phase === "lobby" && isHost && (
            <>
              <button className="btn ghost" onClick={toggleMusic}>{musicOn ? "🔊 Musik On" : "🔇 Musik Off"}</button>
              <button className="btn ghost" onClick={() => setShowMusic((v) => !v)}>⚙ Musik</button>
            </>
          )}
        </div>
      </header>

      {error && <div className="toast err">{error}</div>}
      {info && <div className="toast ok">{info}</div>}

      {showEditor && room?.phase === "lobby" && isHost && (
        <div className="panel editor-panel">
          <div className="music-head">
            <div>
              <h3 style={{margin:0}}>Editor Soal (Setelah Import)</h3>
              <p className="muted" style={{margin:"4px 0 0"}}>Edit cepat soal, opsi, jawaban benar, timer, dan poin tanpa upload ulang.</p>
            </div>
            <div className="actions-row">
              <button className="btn ghost" onClick={addDraftQuestion}>+ Tambah Soal</button>
              <button className="btn primary" onClick={saveDraftQuestions} disabled={savingQuestions}>{savingQuestions ? "Menyimpan..." : "Simpan Perubahan"}</button>
              <button className="btn ghost" onClick={() => setShowEditor(false)}>Tutup</button>
            </div>
          </div>
          <div className="editor-list">
            {draftQuestions.map((q, qi) => (
              <div key={q.id || qi} className="editor-item">
                <div className="editor-item-head">
                  <div className="editor-item-title">Soal #{qi + 1}</div>
                  <button className="btn small danger" onClick={() => removeDraftQuestion(qi)}>Hapus</button>
                </div>
                <div className="editor-grid">
                  <div className="field editor-field full">
                    <label>Pertanyaan</label>
                    <input value={q.question || ""} onChange={(e) => updateDraft(qi, { question: e.target.value })} placeholder="Tulis pertanyaan..." />
                  </div>
                  <div className="field editor-field">
                    <label>Kategori</label>
                    <input value={q.category || ""} onChange={(e) => updateDraft(qi, { category: e.target.value })} placeholder="Kategori" />
                  </div>
                  <div className="field editor-field">
                    <label>Waktu (detik)</label>
                    <input type="number" min="5" max="120" value={q.time ?? 20} onChange={(e) => updateDraft(qi, { time: Number(e.target.value) })} />
                  </div>
                  <div className="field editor-field">
                    <label>Poin</label>
                    <input type="number" min="10" max="1000" value={q.points ?? 100} onChange={(e) => updateDraft(qi, { points: Number(e.target.value) })} />
                  </div>
                  <div className="field editor-field">
                    <label>Jawaban Benar</label>
                    <select value={Number(q.answerIndex || 0)} onChange={(e) => updateDraft(qi, { answerIndex: Number(e.target.value) })}>
                      <option value={0}>A</option>
                      <option value={1}>B</option>
                      <option value={2}>C</option>
                      <option value={3}>D</option>
                    </select>
                  </div>
                  <div className="editor-options full">
                    {["A","B","C","D"].map((label, oi) => (
                      <div className="field editor-field" key={oi}>
                        <label>Opsi {label}</label>
                        <input value={(q.options && q.options[oi]) || ""} onChange={(e) => updateDraftOption(qi, oi, e.target.value)} placeholder={`Opsi ${label}`} />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}
            {draftQuestions.length === 0 && <div className="muted">Belum ada soal. Import file atau klik "Tambah Soal".</div>}
          </div>
        </div>
      )}

      {showMusic && room?.phase === "lobby" && isHost && (
        <div className="panel music-panel">
          <div className="music-head">
            <div>
              <h3 style={{margin:0}}>Pengaturan Musik</h3>
              <p className="muted" style={{margin:"4px 0 0"}}>Pilih file audio lokal untuk tiap fase kuis (disimpan sementara di browser).</p>
            </div>
            <button className="btn ghost" onClick={() => setShowMusic(false)}>Tutup</button>
          </div>
          <div className="music-grid">
            {[
              ["lobby", "Lobby"],
              ["question", "Soal / Question"],
              ["reveal", "Reveal Jawaban"],
              ["finished", "Selesai"],
            ].map(([key, label]) => (
              <div key={key} className="music-item">
                <div className="music-label">{label}</div>
                <div className="music-file">{musicFiles[key] || <span className="muted">Belum dipilih (pakai folder /audio/{key}.mp3 jika ada nanti manual)</span>}</div>
                <div className="music-actions">
                  <label className="btn small ghost file-btn">
                    <input type="file" accept="audio/*" onChange={onPickMusic(key)} />
                    Pilih File
                  </label>
                  {musicFiles[key] && <button className="btn small ghost" onClick={onClearMusic(key)}>Hapus</button>}
                </div>
              </div>
            ))}
          </div>
          <div className="music-volume">
            <label>Volume: {Math.round(musicVolume * 100)}%</label>
            <input type="range" min="0" max="1" step="0.05" value={musicVolume} onChange={onMusicVolume} />
          </div>
          <p className="muted" style={{margin:"10px 0 0", fontSize:12}}>
            Tips: kamu juga bisa menaruh file di <code>client/public/audio/</code> (contoh: lobby.mp3), lalu pilih manual lewat tombol di atas. Browser butuh klik/interaksi sebelum audio bisa diputar.
          </p>
        </div>
      )}

      {!room && (
        <main className="lobby">
          <div className="panel hero">
            <h1>Kuis Online</h1>
            <p>Buat room, bagikan kode, import soal, lalu mulai kuis bersama.</p>
            <div className="field">
              <label>Nama</label>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama peserta" maxLength={20} />
            </div>
            <div className="actions-row">
              <button className="btn primary" onClick={createRoom}>Buat Room</button>
            </div>
            <div className="divider">atau gabung</div>
            <div className="field">
              <label>Kode Room</label>
              <input value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} placeholder="ABCDE" maxLength={5} />
            </div>
            <button className="btn" onClick={joinRoom}>Join Room</button>
          </div>

          <div className="panel side">
            <h3>Cara Pakai</h3>
            <ul>
              <li>Host membuat room dan membagikan kode.</li>
              <li>Pemain lain join dengan kode room.</li>
              <li>Host bisa import soal XLSX/CSV (atau pakai soal default).</li>
              <li>Host mulai kuis, lalu semua menjawab dari perangkat masing-masing.</li>
            </ul>
            <div className="format-box">
              <div className="format-title">Format Soal</div>
              <code>question, option_a, option_b, option_c, option_d, answer, time, points, category</code>
            </div>
          </div>
        </main>
      )}

      {room && room.phase === "lobby" && (
        <main className="panel lobby-room">
          <div className="lobby-head">
            <div>
              <h2>Lobby Room <span className="code">{room.code}</span></h2>
              <p>Bagikan kode ke peserta. Host bisa import soal lalu mulai.</p>
            </div>
            <div className="actions-row">
              <button className="btn ghost" onClick={copyCode}>Salin Kode</button>
              {isHost && <button className="btn primary" onClick={startGame}>Mulai Kuis</button>}
              {isHost && <button className="btn ghost" onClick={restart}>Reset</button>}
            </div>
          </div>

          <div className="lobby-grid">
            <div>
              <h3>Peserta ({room.players.length})</h3>
              <div className="players">
                {room.players.map((p) => (
                  <div key={p.id} className={`player-card ${p.id === room.hostId ? "host" : ""} ${p.id === me ? "me" : ""}`}>
                    <div className="player-name">{p.name} {p.id === room.hostId ? "👑" : ""} {p.id === me ? "(kamu)" : ""}</div>
                    <div className={`status-dot ${p.connected ? "on" : "off"}`}>{p.connected ? "online" : "offline"}</div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h3>Soal</h3>
              <p className="muted">{room.questionsCount} soal siap dipakai.</p>
              {isHost ? (
                <>
                  <div className="upload-row">
                    <label className="upload">
                      <input type="file" accept=".xlsx,.xls,.csv" onChange={onUpload} disabled={uploading} />
                      <span>{uploading ? "Memproses..." : "Import XLSX/CSV"}</span>
                    </label>
                    <button className="btn ghost" onClick={downloadTemplate}>Template CSV</button>
                    <button className="btn ghost" onClick={openEditor}>Edit Soal</button>
                  </div>
                  <p className="muted" style={{marginTop:8, fontSize:12}}>Setelah import, kamu bisa edit cepat (timer, poin, jawaban, teks) tanpa upload ulang.</p>
                </>
              ) : (
                <p className="muted">Menunggu host memulai kuis.</p>
              )}
              <div className="format-box small">
                <div className="format-title">Kolom didukung</div>
                <code>question, option_a..d, answer, time, points, category</code>
              </div>
              <div className="format-box small" style={{marginTop:10}}>
                <div className="format-title">Aturan Waktu</div>
                <code>Timer per soal mengikuti kolom <b>time/durasi</b> di spreadsheet. Jika kosong/tidak valid, default 20 detik.</code>
              </div>
            </div>
          </div>
        </main>
      )}

      {room && room.phase !== "lobby" && (
        <main className="battle">
          <section className={`panel battle-main ${room.phase === "reveal" && reveal ? ((reveal.results?.find((r)=>r.playerId===me)?.correct) ? "flash-correct" : "flash-wrong") : ""}`}>
            <div className="battle-head">
              <div>
                <h2>{q ? `Soal ${q.number}/${q.total}` : room.phase === "finished" ? "Hasil Kuis" : "Kuis"}</h2>
                <p className="muted" style={{ margin: "6px 0 0" }}>
                  {room.phase === "question" ? "Pilih jawaban sebelum waktu habis." :
                   room.phase === "reveal" ? "Melihat jawaban benar..." :
                   room.phase === "finished" ? "Kuis selesai." : "Menunggu..."}
                </p>
              </div>
              <div className="battle-controls">
                <div className="timer">
                  <div className="timer-num">{room.timer?.remaining ?? "-"}</div>
                  <div className="timer-label">detik</div>
                </div>
                <div className="host-controls">
                  {room.phase !== "finished" && <button className="btn small danger" onClick={leaveRoom}>Keluar / Menyerah</button>}
                </div>
              </div>
            </div>

            {q && (room.phase === "question" || room.phase === "reveal") && (
              <>
                <div className="question-card">
                  <div className="q-meta">{q.category} • {q.points} poin • {q.time} detik</div>
                  <div className="q-text">{q.question}</div>
                  {myPlayer?.lastAnswer && room.phase === "question" && <div className="locked-banner">Jawaban terkunci. Menunggu peserta lain...</div>}
                </div>

                <div className="options">
                  {q.options.map((opt, i) => {
                    const revealed = room.phase === "reveal";
                    const correct = reveal?.correctIndex === i;
                    const selected = (myPlayer?.lastAnswer?.answerIndex ?? selectedAnswer) === i;
                    const wrongSelected = revealed && selected && !correct;
                    return (
                      <button
                        key={i}
                        className={`option ${selected ? "selected" : ""} ${revealed && correct ? "correct" : ""} ${wrongSelected ? "wrong" : ""}`}
                        disabled={!!myPlayer?.lastAnswer || room.phase !== "question"}
                        onClick={() => answer(i)}
                      >
                        <span className="opt-letter">{["A", "B", "C", "D"][i]}</span>
                        <span className="opt-text">{opt}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {room.phase === "reveal" && reveal && (() => {
              const mine = reveal.results?.find((r) => r.playerId === me);
              const isCorrect = !!mine?.correct;
              const myAns = mine?.answerIndex;
              return (
                <div className={`reveal-box feedback ${isCorrect ? "is-correct" : "is-wrong"}`}>
                  <div className="feedback-badge">{isCorrect ? "✅ Jawaban Kamu Benar!" : "❌ Jawaban Kamu Salah"}</div>
                  <div className="reveal-title">Jawaban benar: {["A","B","C","D"][reveal.correctIndex]}</div>
                  <p className="muted" style={{margin:"6px 0 0"}}>
                    {myAns === null || myAns === undefined ? "Kamu tidak memilih jawaban." : `Jawaban kamu: ${["A","B","C","D"][myAns]}`}
                  </p>
                  <ul>{reveal.summary?.map((s, i) => <li key={i}>{s}</li>)}</ul>
                </div>
              );
            })()}

            {room.phase === "finished" && (
              <div className="reveal-box winner-box">
                <div className="reveal-title">🏆 Hasil Akhir</div>
                <p className="muted" style={{ marginTop: 6 }}>{reveal?.reason || "Kuis selesai."}</p>
                <div className="leaderboard">
                  {sortedPlayers.map((p, i) => (
                    <div key={p.id} className={`leader-row ${p.id === me ? "me" : ""}`}>
                      <span>#{i + 1} {p.name}</span>
                      <span>{p.score} poin</span>
                    </div>
                  ))}
                </div>
                {isHost && <button className="btn primary" onClick={restart}>Kembali ke Lobby</button>}
              </div>
            )}
          </section>

          <aside className="panel players-panel">
            <h3>Papan Skor</h3>
            <div className="players battle-players">
              {sortedPlayers.map((p, i) => (
                <div key={p.id} className={`player-card ${p.id === me ? "me" : ""}`}>
                  <div className="player-top">
                    <div className="player-name">#{i + 1} {p.name} {p.id === room.hostId ? "👑" : ""}</div>
                    <div className="score">{p.score} pts</div>
                  </div>
                  <div className="player-meta">
                    <span>{p.connected ? "online" : "offline"}</span>
                    <span>{room.phase === "question" ? (p.lastAnswer ? "sudah jawab" : "belum jawab") : "—"}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="side-controls">
              {room.phase !== "finished" && <button className="btn danger full" onClick={leaveRoom}>Keluar / Menyerah</button>}
              {isHost && room.phase === "finished" && <button className="btn ghost full" onClick={restart}>Reset Lobby</button>}
            </div>
          </aside>
        </main>
      )}
    </div>
  );
}
