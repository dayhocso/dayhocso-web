import { db, collection, query, where, getDocs } from "../firebase.js";
import { getCatalog, allSubjects, getBankSubjects } from "../data.js";
import { esc, downloadCSV } from "../util.js";
import { listDbLessons } from "../lessons.js";

// Báo cáo lớp: tiến độ học SCORM và điểm thi thử của từng học sinh.
export async function render(el, ctx) {
  const p = ctx.profile;
  // Phạm vi: Quản trị chọn mọi trường, cấp Sở chọn trường trong tỉnh, cán bộ trường xem trường mình.
  const sq = p.role === "admin" ? collection(db, "schools")
    : p.role === "province" ? query(collection(db, "schools"), where("provinceId", "==", p.provinceId)) : null;
  const schools = sq ? (await getDocs(sq)).docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, "vi")) : [];
  const scope = extra => p.role === "province" ? [where("provinceId", "==", p.provinceId), ...extra] : extra;
  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Quản lý</div><h1>Báo cáo</h1>
      <p class="muted">Tiến độ học bài (SCORM, video SCORM, tài liệu) và kết quả thi thử, kì thi của học sinh theo lớp.</p></div>
      <div class="row">${sq ? `<select id="sch" style="width:auto">${schools.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("") || "<option value=''>Chưa có trường</option>"}</select>` : ""}
      <select id="cls" style="width:auto"></select>
      <button class="btn ghost small" id="csv">Xuất CSV</button></div></div>
    <div id="body" class="card"><p class="muted">Đang tải…</p></div>`;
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
  };
  sel.onchange = load;
  if (sch) sch.onchange = loadSchool;
  el.querySelector("#csv").onclick = () => downloadCSV(`bao-cao-${sel.value || "lop"}.csv`, lastRows);
  loadSchool();
}
