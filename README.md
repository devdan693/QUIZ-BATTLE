# Quiz Battle Prototype

Prototype web app quiz battle realtime: hero vs boss / PvP, import soal XLSX, musik dinamis, dan cutscene.

## Struktur

- `client/` - React + Vite frontend
- `server/` - Node.js + Socket.IO realtime server

## Jalankan

Butuh **Node.js + npm** terpasang.

1. Install dependency:

```bash
cd server && npm install
cd ../client && npm install
```

2. Jalankan server (terminal 1):

```bash
cd server
npm run dev
```

3. Jalankan client (terminal 2):

```bash
cd client
npm run dev
```

4. Buka URL Vite (biasanya `http://localhost:5173`). Untuk uji realtime, buka beberapa tab/browser.

### Realtime antar perangkat (LAN)

- Jalankan server dan client dengan host terbuka (client sudah `--host`).
- Di client, set `VITE_SERVER_URL` ke alamat IP mesin server, contoh:

```bash
# client/.env
VITE_SERVER_URL=http://192.168.1.10:3001
```

- Pastikan port `3001` dan `5173` dapat diakses di jaringan lokal.

## Format XLSX

Baris pertama adalah header. Kolom yang didukung (fleksibel, case-insensitive):

| Kolom | Wajib | Contoh |
|---|---|---|
| `question` / `pertanyaan` | Ya | Ibukota Indonesia? |
| `option_a` / `a` | Ya | Jakarta |
| `option_b` / `b` | Ya | Bandung |
| `option_c` / `c` | Ya | Surabaya |
| `option_d` / `d` | Ya | Medan |
| `answer` / `jawaban` | Ya | A / Jakarta |
| `time` / `durasi` | Tidak | 20 |
| `points` / `poin` | Tidak | 100 |
| `category` / `kategori` | Tidak | Geografi |

## Fitur Prototype

- Lobby realtime (buat/join room, kode room, max 12 pemain)
- Import soal dari XLSX/CSV + download template CSV
- Battle quiz: jawaban benar = serang, salah/timeout = kena damage
- HP, skor, timer per soal, status jawab/KO
- Event acak: Boss Battle atau PvP Battle
- Musik/SFX placeholder via Web Audio API (normal/event/boss/cutscene)
- Cutscene setelah event dan setelah quiz selesai
- Leaderboard akhir

## Catatan

- Ini prototype: aturan battle dibuat sederhana agar flow utama bisa dicoba.
- Musik/SFX adalah placeholder yang di-generate (tanpa file aset eksternal).
- Untuk production, tambahkan auth, persistence, anti-cheat, reconnection state, dan aset audio/visual.
