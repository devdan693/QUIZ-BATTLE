import * as XLSX from "xlsx";

function norm(v) {
  return String(v ?? "").trim().toLowerCase().replace(/\s+/g, "_");
}

function pick(row, keys) {
  const map = {};
  for (const [k, v] of Object.entries(row)) map[norm(k)] = v;
  for (const k of keys) {
    const nk = norm(k);
    if (map[nk] !== undefined && map[nk] !== null && String(map[nk]).trim() !== "") return map[nk];
  }
  return undefined;
}

function parseAnswer(answerRaw, options) {
  const raw = String(answerRaw ?? "").trim();
  if (!raw) return 0;
  const letter = raw.toUpperCase();
  const letterMap = { A: 0, B: 1, C: 2, D: 3, "1": 0, "2": 1, "3": 2, "4": 3 };
  if (letterMap[letter] !== undefined) return letterMap[letter];
  const idx = options.findIndex((o) => String(o).trim().toLowerCase() === raw.toLowerCase());
  return idx >= 0 ? idx : 0;
}

function findHeaderRow(matrix) {
  // Find a row that looks like a header (contains "question"/"pertanyaan"/"soal" or option columns)
  const headerKeys = ["question", "pertanyaan", "soal", "option_a", "opsi_a", "pilihan_a", "a", "jawaban", "answer"];
  for (let i = 0; i < Math.min(matrix.length, 10); i++) {
    const row = matrix[i] || [];
    const cells = row.map((c) => norm(c));
    const hits = cells.filter((c) => headerKeys.includes(c)).length;
    if (hits >= 2) return i;
    // also accept if it has "question"/"pertanyaan"/"soal" alone
    if (cells.some((c) => ["question", "pertanyaan", "soal"].includes(c))) return i;
  }
  return 0;
}

function rowsFromSheet(sheet) {
  // Read as matrix first to detect header row (handles title/empty rows before header)
  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: false });
  if (!matrix.length) return [];
  const headerIdx = findHeaderRow(matrix);
  const header = (matrix[headerIdx] || []).map((h) => String(h ?? "").trim());
  const out = [];
  for (let i = headerIdx + 1; i < matrix.length; i++) {
    const r = matrix[i] || [];
    // skip fully empty rows
    if (r.every((c) => String(c ?? "").trim() === "")) continue;
    const obj = {};
    for (let c = 0; c < header.length; c++) {
      const key = header[c] || `col_${c}`;
      obj[key] = r[c] ?? "";
    }
    out.push(obj);
  }
  return out;
}

export async function parseQuestionsFile(file) {
  const name = (file.name || "").toLowerCase();
  let wb;
  if (name.endsWith(".csv")) {
    // Read as text first so we can handle delimiter/BOM issues reliably
    let text = await file.text();
    // strip BOM
    text = text.replace(/^\uFEFF/, "");
    // Detect delimiter: if semicolons appear more than commas in header line, normalize
    const firstLine = text.split(/\r?\n/)[0] || "";
    const commas = (firstLine.match(/,/g) || []).length;
    const semis = (firstLine.match(/;/g) || []).length;
    const tabs = (firstLine.match(/\t/g) || []).length;
    if (semis > commas && semis > 0) {
      // SheetJS can parse with FS option via CSV; easiest is to convert to CSV-like by letting XLSX read as csv with separator hint
      wb = XLSX.read(text, { type: "string", raw: false, FS: ";" });
    } else if (tabs > commas && tabs > 0) {
      wb = XLSX.read(text, { type: "string", raw: false, FS: "\t" });
    } else {
      wb = XLSX.read(text, { type: "string", raw: false });
    }
  } else {
    const buf = await file.arrayBuffer();
    wb = XLSX.read(buf, { type: "array" });
  }

  // Try all sheets, pick the one that yields the most valid questions
  let best = [];
  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName];
    const rows = rowsFromSheet(sheet);
    const questions = rows.map((row, i) => {
      const question = pick(row, ["question", "pertanyaan", "soal", "q"]);
      const a = pick(row, ["option_a", "a", "opsi_a", "pilihan_a", "option 1", "opsi 1", "pilihan 1"]);
      const b = pick(row, ["option_b", "b", "opsi_b", "pilihan_b", "option 2", "opsi 2", "pilihan 2"]);
      const c = pick(row, ["option_c", "c", "opsi_c", "pilihan_c", "option 3", "opsi 3", "pilihan 3"]);
      const d = pick(row, ["option_d", "d", "opsi_d", "pilihan_d", "option 4", "opsi 4", "pilihan 4"]);
      const options = [a, b, c, d].map((x, idx) => String(x ?? `Option ${idx + 1}`));
      const answerRaw = pick(row, ["answer", "jawaban", "correct", "kunci", "kunci_jawaban", "correct_answer"]);
      const time = Number(pick(row, ["time", "durasi", "timer", "seconds", "waktu"])) || 20;
      const points = Number(pick(row, ["points", "poin", "score", "nilai"])) || 100;
      const category = String(pick(row, ["category", "kategori", "topic", "topik"]) || "General");
      return {
        id: `import-${i + 1}`,
        question: String(question ?? "").trim(),
        options,
        answerIndex: parseAnswer(answerRaw, options),
        time: Math.max(5, Math.min(120, time)),
        points: Math.max(10, Math.min(1000, points)),
        category,
      };
    }).filter((q) => q.question);

    if (questions.length > best.length) best = questions;
  }

  if (!best.length) throw new Error("Tidak ada soal valid di file. Pastikan ada kolom 'question' dan opsi jawaban.");
  return best;
}
