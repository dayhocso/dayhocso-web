// Chấm điểm theo định dạng đề thi tốt nghiệp THPT (QĐ 764/QĐ-BGDĐT).
// Hàm thuần, không phụ thuộc trình duyệt, để kiểm thử được bằng Node.

// Phần II – Đúng/Sai: đúng 1 ý 0,1; 2 ý 0,25; 3 ý 0,5; 4 ý 1 điểm.
const TF_SCALE = [0, 0.1, 0.25, 0.5, 1];

function normalizeShort(s) {
  return String(s ?? "").trim().toLowerCase().replace(/\s+/g, "").replace(/,/g, ".");
}

function gradeQuestion(q, response) {
  if (q.dang === "mcq") {
    const ok = response !== undefined && response !== null && Number(response) === Number(q.dap_an);
    return { correct: ok, fraction: ok ? 1 : 0 };
  }
  if (q.dang === "true_false") {
    const n = (q.y || []).filter((it, i) => response && response[i] !== undefined && response[i] !== null && Boolean(response[i]) === Boolean(it.dung)).length;
    const total = (q.y || []).length || 4;
    // Tỉ lệ theo thang Bộ cho câu 4 ý; câu khác 4 ý thì chia đều.
    const fraction = total === 4 ? TF_SCALE[n] : n / total;
    return { correct: n === total, fraction, rightItems: n };
  }
  if (q.dang === "short_answer") {
    const given = normalizeShort(response);
    if (!given) return { correct: false, fraction: 0 };
    const accepted = (Array.isArray(q.dap_an) ? q.dap_an : [q.dap_an]).map(normalizeShort);
    const tol = Number(q.sai_so || 0);
    const ok = accepted.some(a => {
      const x = Number(a), y = Number(given);
      if (a !== "" && !Number.isNaN(x) && !Number.isNaN(y)) return Math.abs(x - y) <= tol + 1e-9;
      return a === given;
    });
    return { correct: ok, fraction: ok ? 1 : 0 };
  }
  // Tự luận: chờ giáo viên chấm.
  return { correct: null, fraction: null };
}

// Chấm một bài thi theo các phần của bản mô tả đề.
// parts: [{ dang, points, items: [q, ...] }]; responses: { [qid]: response }
function gradeExam(parts, responses) {
  let earned = 0, max = 0, pending = false;
  const detail = [];
  for (const part of parts) {
    for (const q of part.items) {
      const pts = part.dang === "true_false" ? 1 * (part.pointsPerQuestion || 1) : (part.points || 0);
      const r = gradeQuestion(q, responses[q.id]);
      if (r.fraction === null) {
        // Tự luận: điểm tối đa của câu (q.diem) tính vào thang điểm, điểm đạt chờ giáo viên chấm.
        const qmax = q.dang === "essay" ? Number(q.diem) || part.points || part.maxPoints || 1 : part.maxPoints || 0;
        pending = true;
        max += qmax;
        detail.push({ id: q.id, chu_de: q.chu_de, dang: q.dang, earned: null, max: qmax });
        continue;
      }
      const got = r.fraction * pts;
      earned += got;
      max += pts;
      detail.push({ id: q.id, chu_de: q.chu_de, dang: q.dang, earned: round(got), max: pts, correct: r.correct });
    }
  }
  return { earned: round(earned), max: round(max), score10: max ? round(earned / max * 10) : 0, pending, detail };
}

// Tổng hợp tỉ lệ đúng theo chủ đề từ nhiều lượt làm bài.
function topicProfile(attempts) {
  const acc = {};
  for (const a of attempts) {
    for (const d of a.detail || []) {
      if (d.earned === null || d.earned === undefined || !d.max) continue;
      const k = d.chu_de || "khac";
      acc[k] = acc[k] || { earned: 0, max: 0, n: 0 };
      acc[k].earned += d.earned;
      acc[k].max += d.max;
      acc[k].n += 1;
    }
  }
  return Object.entries(acc)
    .map(([topic, v]) => ({ topic, ratio: v.max ? v.earned / v.max : 0, n: v.n }))
    .sort((a, b) => a.ratio - b.ratio);
}

function round(x) { return Math.round(x * 100) / 100; }

module.exports = { TF_SCALE, normalizeShort, gradeQuestion, gradeExam, topicProfile };
