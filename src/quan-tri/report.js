import { db, collection, query, where, getDocs } from "../core/backend.js";
import { getCatalog, allSubjects, getBankSubjects } from "../core/data.js";
import { esc, downloadCSV } from "../core/util.js";
import { listDbLessons } from "../on-luyen/lessons.js";
import { topicProfile } from "../kiem-tra/grading.js";
import { radarSVG } from "../core/radar.js";

// Kĩ năng của bài thi tự luận Ngữ văn (không còn là chuyên đề của khóa học).
const SKILL = { "doc-hieu": "Đọc hiểu", "nghi-luan": "Viết nghị luận" };

// Báo cáo lớp: tiến độ học SCORM và điểm thi thử của từng học sinh.
export async function render(el, ctx) {
  const p = ctx.profile;
  // Phạm vi: Quản trị chọn mọi trường, cấp Sở chọn trường trong tỉnh, cán bộ trường xem trường mình.
  const sq = p.role === "admin" ? collection(db, "schools")
    : p.role === "province" ? query(collection(db, "schools"), where("provinceId", "==", p.provinceId)) : null;
  const schools = sq ? (await getDocs(sq)).docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, "vi")) : [];
  const scope = extra => p.role === "province" ? [where("provinceId", "==", p.provinceId), ...extra] : extra;
  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Quản trị</div><h1>Báo cáo</h1>
      <p class="muted">Tiến độ học bài (SCORM, video SCORM, tài liệu) và kết quả thi thử, kì thi của học sinh theo lớp.</p></div>
      <div class="row">${sq ? `<select id="sch" style="width:auto">${schools.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("") || "<option value=''>Chưa có trường</option>"}</select>` : ""}
      <select id="cls" style="width:auto"></select>
      <button class="btn ghost small" id="csv">Xuất CSV</button></div></div>
    <div id="body" class="card"><p class="muted">Đang tải…</p></div>
    <div id="radar" class="card" style="margin-top:18px;display:none"></div>`;
  const sel = el.querySelector("#cls"), sch = el.querySelector("#sch");
  const schoolId = () => sch ? sch.value : p.schoolId;
  let students = [];
  const loadSchool = async () => {
    if (!schoolId()) { students = []; sel.innerHTML = "<option value=''>Chưa có lớp</option>"; return load(); }
    const snap = await getDocs(query(collection(db, "users"), ...scope([where("schoolId", "==", schoolId()), where("role", "==", "student")])));
    students = snap.docs.map(d => ({ uid: d.id, ...d.data() }));
    const classes = [...new Set(students.map(s => s.className).filter(Boolean))].sort();
    const mine = p.role === "teacher" && classes.includes(p.className) ? p.className : classes[0];
    sel.innerHTML = classes.map(c => `<option ${c === mine ? "selected" : ""}>${esc(c)}</option>`).join("") || "<option value=''>Chưa có lớp</option>";
    load();
  };
  let lastRows = [];
  const load = async () => {
    const cls = sel.value;
    const body = el.querySelector("#body");
    if (!cls) { body.innerHTML = `<p class="muted">Chưa có học sinh nào được gán lớp.</p>`; return; }
    const [cat, banks, prog, att, dbl] = await Promise.all([
      getCatalog(),
      getBankSubjects(),
      getDocs(query(collection(db, "progress"), ...scope([where("schoolId", "==", schoolId()), where("className", "==", cls)]))),
      getDocs(query(collection(db, "attempts"), ...scope([where("schoolId", "==", schoolId()), where("className", "==", cls)]))),
      listDbLessons({ profile: { role: "" } }).catch(() => [])
    ]);
    // Bài trong danh mục và bài soạn trên web đã xuất bản (một bài dùng ở nhiều nhóm chỉ tính một lần).
    const lessons = [...new Map([...allSubjects(cat).flatMap(s => s.topics.flatMap(t => t.lessons || [])), ...dbl].map(l => [l.id, l])).values()];
    const ids = new Set(lessons.map(l => l.id));
    const P = prog.docs.map(d => d.data()), A = att.docs.map(d => d.data());
    const list = students.filter(s => s.className === cls).sort((a, b) => a.name.localeCompare(b.name, "vi"));
    const latestMock = (uid, sub) => {
      const xs = A.filter(a => a.uid === uid && a.subject === sub && a.kind === "mock").sort((a, b) => (b.submittedAt?.seconds || 0) - (a.submittedAt?.seconds || 0));
      if (!xs.length) return "–";
      return xs[0].pending ? "Chờ chấm" : xs[0].score10;
    };
    lastRows = [["Họ tên", "Tên đăng nhập", "Bài học hoàn thành", "Lượt tự đánh giá", ...banks.map(s => "Thi thử " + s.name)]];
    const isDone = p => p.status === "completed" || p.status === "passed";
    const rows = list.map(s => {
      const done = P.filter(p => p.uid === s.uid && ids.has(p.lessonId) && isDone(p)).length;
      const prac = A.filter(a => a.uid === s.uid && a.kind === "practice").length;
      const mocks = banks.map(sub => latestMock(s.uid, sub.id));
      lastRows.push([s.name, s.username, `${done}/${lessons.length}`, prac, ...mocks]);
      return `<tr><td><b>${esc(s.name)}</b><div class="small muted">${esc(s.username)}</div></td>
        <td><div class="progress" style="width:120px"><i style="width:${lessons.length ? done / lessons.length * 100 : 0}%"></i></div><span class="small">${done}/${lessons.length}</span></td>
        <td>${prac}</td>${mocks.map(m => `<td>${m}</td>`).join("")}</tr>`;
    });
    body.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Học sinh</th><th>Bài học hoàn thành</th><th>Lượt tự đánh giá</th>${banks.map(s => `<th>Thi thử ${esc(s.name)}</th>`).join("")}</tr></thead>
      <tbody>${rows.join("") || `<tr><td colspan="9" class="muted">Lớp chưa có học sinh.</td></tr>`}</tbody></table></div>`;
    drawRadar(el.querySelector("#radar"), banks, A.filter(a => !a.pending && list.some(s => s.uid === a.uid)), list, cls);
  };
  sel.onchange = load;
  if (sch) sch.onchange = loadSchool;
  el.querySelector("#csv").onclick = () => downloadCSV(`bao-cao-${sel.value || "lop"}.csv`, lastRows);
  loadSchool();
}

// Biểu đồ mạng nhện năng lực lớp theo chủ đề của một môn: trung bình lớp, có thể chồng một học sinh để so sánh.
function drawRadar(box, banks, attempts, students, cls) {
  const has = banks.filter(b => attempts.some(a => a.subject === b.id));
  if (!has.length) { box.style.display = "none"; return; }
  box.style.display = "";
  box.innerHTML = `<div class="row" style="justify-content:space-between"><div><h3 style="margin:0">Biểu đồ năng lực lớp ${esc(cls)}</h3>
      <p class="small muted" style="margin:4px 0 0">Tỉ lệ điểm đạt theo chủ đề, gộp mọi lượt tự đánh giá, thi thử, kì thi đã chấm. Đường đứt nét là mốc 60%.</p></div>
    <div class="row"><select id="rSub" style="width:auto">${has.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join("")}</select>
      <select id="rStu" style="width:auto"><option value="">Chỉ trung bình lớp</option>${students.map(s => `<option value="${s.uid}">So với: ${esc(s.name)}</option>`).join("")}</select></div></div>
    <div id="rChart"></div><div class="table-wrap" id="rTable"></div>`;
  const draw = () => {
    const sub = banks.find(b => b.id === box.querySelector("#rSub").value);
    const uid = box.querySelector("#rStu").value;
    const xs = attempts.filter(a => a.subject === sub.id);
    const cp = topicProfile(xs);
    const order = id => { const i = sub.topics.findIndex(t => t.id === id); return i < 0 ? 999 : i; };
    const name = id => (sub.topics.find(t => t.id === id) || {}).name || SKILL[id] || id;
    const topics = cp.map(p => p.topic).sort((a, b) => order(a) - order(b));
    const stu = uid ? students.find(s => s.uid === uid) : null;
    const sp = stu ? topicProfile(xs.filter(a => a.uid === uid)) : [];
    const val = (prof, t) => { const p = prof.find(x => x.topic === t); return p ? p.ratio : null; };
    const takers = new Set(xs.map(a => a.uid)).size;
    const series = [{ name: "Trung bình lớp", values: topics.map(t => val(cp, t)) }];
    if (stu) series.push({ name: stu.name, values: topics.map(t => val(sp, t)), fill: 0.1 });
    box.querySelector("#rChart").innerHTML = topics.length >= 3
      ? radarSVG({ axes: topics.map(name), series, font: 13 })
      : `<p class="small muted">Môn này mới có dữ liệu ở ${topics.length} chủ đề, cần từ 3 chủ đề trở lên để vẽ mạng nhện. Xem bảng dưới.</p>`;
    box.querySelector("#rTable").innerHTML = `<table><thead><tr><th>Chủ đề</th><th>Trung bình lớp</th>${stu ? `<th>${esc(stu.name)}</th>` : ""}<th>Số câu đã làm</th></tr></thead><tbody>
      ${topics.map(t => { const c = val(cp, t), v = val(sp, t); return `<tr><td>${esc(name(t))}</td>
        <td><b style="color:${c < .6 ? "var(--accent-dark)" : "inherit"}">${Math.round(c * 100)}%</b></td>
        ${stu ? `<td>${v == null ? "–" : Math.round(v * 100) + "%"}</td>` : ""}<td class="small">${cp.find(x => x.topic === t).n}</td></tr>`; }).join("")}
      </tbody></table><p class="small muted">${takers} học sinh có bài làm môn ${esc(sub.name)}.</p>`;
  };
  box.querySelector("#rSub").onchange = draw;
  box.querySelector("#rStu").onchange = draw;
  draw();
}
