# Tạo tệp mẫu Excel để tải lên hàng loạt câu hỏi: data/mau/mau-bo-sung-cau-hoi.xlsx
# Chạy lại mỗi khi đổi môn, chủ đề (data/catalog.json, data/question-spec.json): python3 tools/tao-mau-excel.py
# Cột phải khớp COLS, COLS_VAN trong src/hoc-lieu/question-rules.js.
import json
from pathlib import Path
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.utils import get_column_letter

ROOT = Path(__file__).resolve().parent.parent / "data"
catalog = json.loads((ROOT / "catalog.json").read_text(encoding="utf-8"))
spec = json.loads((ROOT / "question-spec.json").read_text(encoding="utf-8"))
on_tap = next(g for g in catalog["groups"] if g["id"] == "on-tap")["subjects"]
DANG = {"mcq": "Nhiều lựa chọn", "true_false": "Đúng/Sai", "short_answer": "Trả lời ngắn", "essay": "Tự luận", "essay_set": "Đề tự luận (trang Ngữ văn)"}

# Lớp = các nhóm của ÔN LUYỆN; chủ đề từng nhóm như buildSubjects() trong src/hoc-lieu/question-rules.js
# (không gồm chuyên đề thêm trên web: các chuyên đề đó vẫn được nhận khi tải lên).
GROUPS = [("on-tap", "Ôn tập"), ("lop-10", "Lớp 10"), ("lop-11", "Lớp 11"), ("lop-12", "Lớp 12")]
cat_groups = {g["id"]: g for g in catalog["groups"]}
subjects = []
for s in on_tap:
    sp = spec["subjects"].get(s["id"])
    if not sp:
        continue
    by = {}
    for gid, _ in GROUPS:
        num = "" if gid == "on-tap" else gid[4:]
        gs = next((x for x in cat_groups.get(gid, {"subjects": []})["subjects"] if x["id"] == (f"{s['id']}-{num}" if num else s["id"])), None)
        lst = []
        def add(t):
            tid = sp.get("alias", {}).get(t["id"], {}).get("to", t["id"])  # mã trùng chủ đề → mã chung
            if tid not in [x["id"] for x in lst]:
                lst.append({"id": tid, "name": t["name"]})
        for t in (gs or {}).get("topics", []):
            add(t)
        extra = (sp.get("topics", []) if not lst else []) if gid == "on-tap" else sp.get("groups", {}).get(gid, [])
        for t in extra:
            add(t)
        by[gid] = lst
    for gid, _ in GROUPS:
        if not by[gid]:
            by[gid] = list(by["on-tap"])
    subjects.append({"id": s["id"], "name": s["name"], "dang": sp["dang"], "groups": by})

COLS = ["STT", "Môn", "Lớp", "Chủ đề", "Mức độ", "Dạng", "Đề bài", "A / ý a", "B / ý b", "C / ý c", "D / ý d", "Đáp án", "Sai số", "Lời giải", "Phần đề (Tiếng Anh)", "Ghi chú", "Yêu cầu cần đạt", "Không trộn phương án"]
WIDTH = [5, 14, 6, 30, 12, 16, 50, 26, 26, 26, 26, 11, 8, 45, 20, 24, 40, 12]
COLS_VAN = ["Đề số", "Tên đề", "Thể loại", "Lớp", "Chủ đề", "Văn bản đọc hiểu", "Nguồn văn bản", "Câu", "Phần", "Điểm", "Yêu cầu", "Hướng dẫn chấm", "Ghi chú"]
WIDTH_VAN = [7, 22, 14, 6, 14, 55, 26, 6, 10, 7, 45, 50, 20]

HEAD_FILL = PatternFill("solid", fgColor="0E7C86")
HEAD_FONT = Font(bold=True, color="FFFFFF")
SOFT = PatternFill("solid", fgColor="E6F4F5")
thin = Side(style="thin", color="C9D6D8")
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)
WRAP = Alignment(wrap_text=True, vertical="top")
N = 1001  # số dòng có danh sách chọn


def header(ws, cols, widths):
    ws.append(cols)
    for i, w in enumerate(widths, 1):
        c = ws.cell(row=1, column=i)
        c.fill, c.font, c.border = HEAD_FILL, HEAD_FONT, BORDER
        c.alignment = Alignment(wrap_text=True, vertical="center", horizontal="center")
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.row_dimensions[1].height = 32
    ws.freeze_panes = "A2"


def text_cols(ws, letters, last=N):
    # Định dạng chữ để Excel không đổi "1/2" thành ngày, "0,5" thành số.
    for L in letters:
        for r in range(2, last + 1):
            ws[f"{L}{r}"].number_format = "@"
            ws[f"{L}{r}"].alignment = WRAP


def top_align(ws, ncols, last=N):
    for r in range(2, last + 1):
        for c in range(1, ncols + 1):
            ws.cell(row=r, column=c).alignment = WRAP


def dv(ws, formula, rng, title, prompt):
    v = DataValidation(type="list", formula1=formula, allow_blank=True, showErrorMessage=False)
    v.promptTitle, v.prompt = title, prompt
    v.showInputMessage = True
    ws.add_data_validation(v)
    v.add(rng)


wb = Workbook()

# ---------- Hướng dẫn ----------
hd = wb.active
hd.title = "Hướng dẫn"
hd.column_dimensions["A"].width = 110
lines = [
    ("MẪU BỔ SUNG CÂU HỎI HÀNG LOẠT – dayhocso.vn", "title"),
    ("Điền câu hỏi vào trang “Câu hỏi” (mọi môn trừ Ngữ văn) và trang “Ngữ văn”, rồi tải tệp lên ở Quản lý → Ngân hàng câu hỏi → Bổ sung câu hỏi → Tải lên hàng loạt.", ""),
    ("Hệ thống kiểm tra từng dòng trước khi lưu; dòng có lỗi được báo rõ và không được lưu. Câu giáo viên gửi chờ Quản trị hệ thống duyệt.", ""),
    ("Không đổi tên trang, không đổi dòng tiêu đề (dòng 1). Mỗi lần tải tối đa 1.000 câu. Xem các câu mẫu ở trang “Ví dụ”.", ""),
    ("", ""),
    ("TRANG “CÂU HỎI” – mỗi dòng một câu", "h"),
    ("Môn: chọn trong danh sách (hoặc ghi mã: toan, li, hoa, sinh, su, dia, ktpl, tin, cn, anh).", ""),
    ("Lớp: theo các nhóm của mục ÔN LUYỆN – Ôn tập (ôn thi tốt nghiệp), Lớp 10, Lớp 11, Lớp 12; để trống là Ôn tập.", ""),
    ("Chủ đề: ghi đúng tên hoặc mã chủ đề của môn ở lớp đó, xem trang “Danh mục” (lọc theo cột Môn, Lớp). Chuyên đề Quản trị thêm trong mục ÔN LUYỆN cũng dùng được.", ""),
    ("Mức độ: Nhận biết, Thông hiểu, Vận dụng. Dạng: Nhiều lựa chọn, Đúng/Sai, Trả lời ngắn (mỗi môn dùng dạng nào: xem trang “Danh mục”).", ""),
    ("Nhiều lựa chọn: điền 4 phương án vào cột A–D, cột Đáp án ghi A, B, C hoặc D.", ""),
    ("Đúng/Sai: Đề bài là phần dẫn; 4 ý a, b, c, d điền vào cột A–D; Đáp án ghi 4 giá trị theo thứ tự ý, ví dụ Đ,S,Đ,Đ (chấp nhận Đ/S, Đúng/Sai, D/S).", ""),
    ("Trả lời ngắn: Đáp án là đáp số, tối đa 4 kí tự kể cả dấu “-” và dấu phẩy (theo phiếu trả lời từ năm 2025). Nhiều đáp số được chấp nhận ngăn bằng dấu ;  Cột Sai số ghi nếu chấp nhận sai số.", ""),
    ("Tiếng Anh: chỉ nhận câu nhiều lựa chọn đơn lẻ. Cột “Phần đề (Tiếng Anh)” ghi “Sắp xếp câu” nếu câu dùng cho câu 13–17 của đề thi thử; để trống thì câu dùng cho Tự đánh giá.", ""),
    ("Lời giải: bắt buộc, học sinh xem sau khi làm bài. Cột Ghi chú (không bắt buộc): nguồn, ghi chú cho người duyệt.", ""),
    ("Yêu cầu cần đạt (không bắt buộc): yêu cầu cần đạt của chương trình môn học mà câu hỏi đánh giá, dùng khi lập ma trận đề. Không trộn phương án: ghi x nếu phương án nhắc tới phương án khác (ví dụ “Cả A và B”).", ""),
    ("", ""),
    ("TRANG “NGỮ VĂN” – mỗi dòng một câu của đề, các dòng cùng “Đề số” là một đề", "h"),
    ("Mỗi đề 7 dòng: câu 1–5 phần Đọc hiểu, câu 6–7 phần Viết; tổng điểm đúng 10 (mẫu thường dùng: 0,5 – 0,5 – 1 – 1 – 1 – 2 – 4).", ""),
    ("Tên đề, Thể loại, Lớp (Ôn tập, Lớp 10, 11, 12), Chủ đề, Văn bản đọc hiểu, Nguồn văn bản chỉ cần ghi ở dòng đầu của đề.", ""),
    ("Mỗi câu ghi Yêu cầu và Hướng dẫn chấm (biểu điểm).", ""),
    ("", ""),
    ("CÔNG THỨC, ĐỊNH DẠNG", "h"),
    ("Công thức viết giữa hai dấu $, ví dụ: $y = x^3 - 3x + 1$, $\\int_0^1 2x\\,dx$, $\\frac{1}{2}$. Xuống dòng trong ô: Alt + Enter.", ""),
    ("Chữ in đậm, nghiêng, gạch chân (Tiếng Anh): <b>…</b>, <i>…</i>, <u>…</u>.", ""),
    ("Chỉ dùng văn bản tự biên soạn hoặc được phép sử dụng.", ""),
]
for i, (t, kind) in enumerate(lines, 1):
    c = hd.cell(row=i, column=1, value=t)
    c.alignment = Alignment(wrap_text=True, vertical="top")
    if kind == "title":
        c.font = Font(bold=True, size=14, color="0E7C86")
    elif kind == "h":
        c.font = Font(bold=True, color="0E7C86")

# ---------- Câu hỏi ----------
ws = wb.create_sheet("Câu hỏi")
header(ws, COLS, WIDTH)
top_align(ws, len(COLS))
text_cols(ws, ["D", "G", "H", "I", "J", "K", "L", "M", "N", "P", "Q"])
# Danh sách chọn
names_tn = [s["name"] for s in subjects if s["id"] != "van"]
dv(ws, '"' + ",".join(names_tn) + '"', f"B2:B{N}", "Môn", "Chọn môn (Ngữ văn soạn ở trang Ngữ văn)")
dv(ws, '"Ôn tập,Lớp 10,Lớp 11,Lớp 12"', f"C2:C{N}", "Lớp", "Theo mục ÔN LUYỆN: Ôn tập, Lớp 10, Lớp 11, Lớp 12 (trống = Ôn tập)")
dv(ws, "'Danh mục'!$G$2:$G$2000", f"D2:D{N}", "Chủ đề", "Chọn chủ đề đúng với môn và lớp (xem trang Danh mục)")
dv(ws, '"Nhận biết,Thông hiểu,Vận dụng"', f"E2:E{N}", "Mức độ", "Nhận biết, Thông hiểu hoặc Vận dụng")
dv(ws, '"Nhiều lựa chọn,Đúng/Sai,Trả lời ngắn"', f"F2:F{N}", "Dạng", "Xem trang Danh mục: môn nào dùng dạng nào")
v = DataValidation(allow_blank=True, showErrorMessage=False)
v.showInputMessage = True
v.promptTitle, v.prompt = "Đáp án", "Nhiều lựa chọn: A–D. Đúng/Sai: Đ,S,Đ,Đ. Trả lời ngắn: đáp số ≤ 4 kí tự."
ws.add_data_validation(v)
v.add(f"L2:L{N}")
dv(ws, '"Sắp xếp câu"', f"O2:O{N}", "Phần đề (Tiếng Anh)", "Chỉ với Tiếng Anh; để trống nếu chỉ dùng cho Tự đánh giá")
dv(ws, '"x"', f"R2:R{N}", "Không trộn phương án", "Ghi x nếu không được trộn thứ tự phương án A–D khi thi")

# ---------- Ngữ văn ----------
wv = wb.create_sheet("Ngữ văn")
header(wv, COLS_VAN, WIDTH_VAN)
top_align(wv, len(COLS_VAN), 400)
text_cols(wv, ["B", "C", "E", "F", "G", "K", "L", "M"], 400)
van = next((s for s in subjects if s["id"] == "van"), None)
if van:
    dv(wv, '"' + ",".join(t["name"] for t in van["groups"]["on-tap"]) + '"', "E2:E400", "Chủ đề", "Chủ đề của đề (ghi ở dòng đầu của đề)")
dv(wv, '"Đọc hiểu,Viết"', "I2:I400", "Phần", "Câu 1–5: Đọc hiểu; câu 6–7: Viết")
dv(wv, '"Ôn tập,Lớp 10,Lớp 11,Lớp 12"', "D2:D400", "Lớp", "Theo mục ÔN LUYỆN (ghi ở dòng đầu của đề)")

# ---------- Danh mục ----------
dm = wb.create_sheet("Danh mục")
dm.append(["Mã môn", "Môn", "Dạng câu dùng được", "", "Môn", "Lớp", "Chủ đề", "Mã chủ đề"])
for i, w in enumerate([10, 24, 48, 3, 22, 10, 52, 30], 1):
    dm.column_dimensions[get_column_letter(i)].width = w
    c = dm.cell(row=1, column=i)
    if i != 4:
        c.fill, c.font = HEAD_FILL, HEAD_FONT
for i, s in enumerate(subjects, 2):
    dm.cell(row=i, column=1, value=s["id"])
    dm.cell(row=i, column=2, value=s["name"])
    dm.cell(row=i, column=3, value=", ".join(DANG[d] for d in s["dang"]))
r = 2
for k, s in enumerate(subjects):
    for gid, gname in GROUPS:
        for t in s["groups"][gid]:
            for col, val in ((5, s["name"]), (6, gname), (7, t["name"]), (8, t["id"])):
                c = dm.cell(row=r, column=col, value=val)
                if k % 2 == 0:
                    c.fill = SOFT
            r += 1
dm.auto_filter.ref = f"E1:H{r - 1}"
dm.freeze_panes = "A2"

# ---------- Ví dụ ----------
vd = wb.create_sheet("Ví dụ")
vd.append(["Các dòng dưới đây minh họa cách điền. Sao chép sang trang “Câu hỏi” nếu muốn dùng; trang này không được đọc khi tải lên."])
vd["A1"].font = Font(italic=True, color="6B7B80")
vd.append(COLS)
for i, w in enumerate(WIDTH, 1):
    c = vd.cell(row=2, column=i)
    c.fill, c.font = HEAD_FILL, HEAD_FONT
    vd.column_dimensions[get_column_letter(i)].width = w
examples = [
    [1, "Toán", "Ôn tập", "Nguyên hàm và tích phân", "Nhận biết", "Nhiều lựa chọn", "Giá trị của $\\int_0^1 2x\\,dx$ bằng", "$0$", "$1$", "$2$", "$\\frac{1}{2}$", "B", "", "$\\int_0^1 2x\\,dx = x^2\\Big|_0^1 = 1$.", "", "Tự biên soạn"],
    [2, "Vật lí", "Lớp 12", "Khí lí tưởng", "Thông hiểu", "Đúng/Sai", "Một lượng khí lí tưởng được nén đẳng nhiệt từ thể tích 6 lít xuống 3 lít.", "Nhiệt độ của khí không đổi.", "Áp suất của khí giảm một nửa.", "Áp suất của khí tăng gấp đôi.", "Tích $pV$ của khí tăng gấp đôi.", "Đ,S,Đ,S", "", "Đẳng nhiệt: $T$ không đổi, $pV$ = hằng số; $V$ giảm 2 lần thì $p$ tăng 2 lần.", "", ""],
    [3, "Hóa học", "Lớp 12", "Ester – lipid", "Vận dụng", "Trả lời ngắn", "Xà phòng hóa hoàn toàn 8,8 gam ethyl acetate bằng dung dịch NaOH vừa đủ. Khối lượng muối thu được là bao nhiêu gam?", "", "", "", "", "8,2", "", "$n = 8{,}8 : 88 = 0{,}1$ mol; muối CH$_3$COONa: $0{,}1 \\cdot 82 = 8{,}2$ gam.", "", ""],
    [4, "Lịch sử", "Lớp 10", "Một số nền văn minh trên đất nước Việt Nam (trước 1858)", "Nhận biết", "Nhiều lựa chọn", "Nền văn minh Văn Lang – Âu Lạc hình thành chủ yếu trên lưu vực các con sông nào?", "Sông Hồng, sông Mã, sông Cả", "Sông Đồng Nai, sông Cửu Long", "Sông Thu Bồn, sông Trà Khúc", "Sông Mê Công, sông Chao Phraya", "A", "", "Văn minh Văn Lang – Âu Lạc hình thành trên lưu vực sông Hồng, sông Mã, sông Cả (Bắc Bộ, Bắc Trung Bộ).", "", "Ví dụ câu của Lớp 10"],
    [5, "Tiếng Anh", "Ôn tập", "Ngữ pháp", "Nhận biết", "Nhiều lựa chọn", "If I ______ more time, I would learn another language.", "have", "had", "will have", "am having", "B", "", "Câu điều kiện loại 2: If + quá khứ đơn, would + V.", "", ""],
]
for row in examples:
    vd.append(row)
for row in vd.iter_rows(min_row=3, max_row=vd.max_row):
    for c in row:
        c.alignment = WRAP
        c.number_format = "@"

vd.append([])
vd.append(["Trang “Ngữ văn” – một đề gồm 7 dòng (câu 1–5 Đọc hiểu, câu 6–7 Viết):"])
vd.cell(row=vd.max_row, column=1).font = Font(italic=True, color="6B7B80")
vd.append(COLS_VAN)
hr = vd.max_row
for i in range(1, len(COLS_VAN) + 1):
    c = vd.cell(row=hr, column=i)
    c.fill, c.font = HEAD_FILL, HEAD_FONT
van_rows = [
    [1, "Đề thi thử số 6", "Truyện ngắn", "Ôn tập", "Đọc hiểu", "(Dán văn bản đọc hiểu vào ô này, ở dòng đầu của đề)", "Tác giả, tác phẩm", 1, "Đọc hiểu", 0.5, "Xác định ngôi kể của văn bản.", "Ngôi thứ nhất.", ""],
    [1, "", "", "", "", "", "", 2, "Đọc hiểu", 0.5, "…", "…", ""],
    [1, "", "", "", "", "", "", 3, "Đọc hiểu", 1, "…", "…", ""],
    [1, "", "", "", "", "", "", 4, "Đọc hiểu", 1, "…", "…", ""],
    [1, "", "", "", "", "", "", 5, "Đọc hiểu", 1, "…", "…", ""],
    [1, "", "", "", "", "", "", 6, "Viết", 2, "Viết đoạn văn nghị luận (khoảng 200 chữ)…", "Biểu điểm…", ""],
    [1, "", "", "", "", "", "", 7, "Viết", 4, "Viết bài văn nghị luận (khoảng 600 chữ)…", "Biểu điểm…", ""],
]
for row in van_rows:
    vd.append(row)
    for c in vd[vd.max_row]:
        c.alignment = WRAP

wb.active = wb.sheetnames.index("Câu hỏi")
out = ROOT / "mau" / "mau-bo-sung-cau-hoi.xlsx"
out.parent.mkdir(exist_ok=True)
wb.save(out)
print("Đã tạo", out, "–", len(subjects), "môn,", sum(len(t) for s in subjects for t in s["groups"].values()), "chủ đề theo lớp")
