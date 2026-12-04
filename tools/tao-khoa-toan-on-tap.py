# Khóa Ôn tập môn Toán: bài Video SCORM từ danh sách phát "Ôn thi THPT - môn Toán" (kênh @dayhocso8389),
# mỗi video 2 câu hỏi trắc nghiệm ở khoảng giữa video (40% và 60% thời lượng).
# Chạy: python3 tools/tao-khoa-toan-on-tap.py → data/khoa-hoc/toan-on-tap.json
# Nhập vào Firestore (lessons/, topics/) bằng tài khoản Quản trị: xem README, mục Khóa học.
import json, random
from pathlib import Path

# (bài, tên bài, chuyên đề, [(phần, mã YouTube, thời lượng "m:ss")])
VIDEOS = [
    (1, "Tính đơn điệu và cực trị của hàm số", "ung-dung-dao-ham", [("1/3", "WYw1CohdAXQ", "10:02"), ("2/3", "yEoTniuJhQs", "8:53"), ("3/3", "ywYk3L0m4ps", "12:34")]),
    (2, "Giá trị lớn nhất và giá trị nhỏ nhất của hàm số", "ung-dung-dao-ham", [("1/3", "oxbA32itmZQ", "11:31"), ("2/3", "icDbK1o3Tug", "8:50"), ("3/3", "dfXWyHKMUco", "14:46")]),
    (3, "Đường tiệm cận của đồ thị hàm số", "ung-dung-dao-ham", [("1/3", "RB5VxCwIt7A", "10:02"), ("2/3", "yQv2vnfJBcU", "9:06"), ("3/3", "9jZfV4UmqgE", "12:18")]),
    (4, "Khảo sát sự biến thiên và vẽ đồ thị của hàm số", "ung-dung-dao-ham", [("1/3", "VrO1Hqxykvc", "10:10"), ("2/3", "ygH_NfjuwLo", "9:29"), ("3/3", "WeK_EwNGcM0", "13:13")]),
    (5, "Ứng dụng đạo hàm giải quyết bài toán thực tiễn", "ung-dung-dao-ham", [("1/3", "1a2L8kzn-tM", "10:39"), ("2/3", "OuqieZqNd9o", "8:20"), ("3/3", "tpzDiW3omYw", "11:45")]),
    (6, "Vectơ trong không gian", "hinh-hoc-oxyz", [("1/3", "W7ahW9kkXD0", "10:04"), ("2/3", "_c0CD11SEqk", "8:43"), ("3/3", "6mnwK2fJ1UA", "11:48")]),
    (7, "Hệ trục tọa độ trong không gian Oxyz", "hinh-hoc-oxyz", [("1/2", "C91UWI9VHJI", "14:38"), ("2/2", "j0kpo1B0fMU", "13:00")]),
    (8, "Biểu thức tọa độ của các phép toán vectơ", "hinh-hoc-oxyz", [("1/2", "WXPzouc7vdQ", "14:53"), ("2/2", "0Kmq4BBVBbo", "13:06")]),
    (9, "Khoảng biến thiên và khoảng tứ phân vị (mẫu ghép nhóm)", "thong-ke", [("1/2", "EbLqypc3P4M", "13:09"), ("2/2", "qRUGggCmOps", "13:19")]),
    (10, "Phương sai và độ lệch chuẩn (mẫu ghép nhóm)", "thong-ke", [("1/2", "JmWgm0tWsB4", "13:31"), ("2/2", "IuIwsaDuTLg", "13:33")]),
    (11, "Nguyên hàm của các hàm số cơ bản", "nguyen-ham-tich-phan", [("1/2", "bzcB7l0NX3g", "15:09"), ("2/2", "9YDY4ITms9c", "13:23")]),
    (12, "Tích phân và các tính chất cơ bản", "nguyen-ham-tich-phan", [("1/2", "6hP8_fBQxQk", "13:29"), ("2/2", "LoKTXyxoxeY", "12:42")]),
    (13, "Ứng dụng hình học của tích phân", "nguyen-ham-tich-phan", [("1/2", "XXQN0XpNCOg", "13:48"), ("2/2", "pNiUeLke7AU", "14:00")]),
    (14, "Phương trình mặt phẳng trong không gian Oxyz", "hinh-hoc-oxyz", [("1/2", "w3jn_3fL2EU", "15:59"), ("2/2", "7qWztaKY3mc", "14:29")]),
    (15, "Phương trình đường thẳng trong không gian Oxyz", "hinh-hoc-oxyz", [("1/2", "-1XZhmOL0NI", "14:54"), ("2/2", "Mz1Ebl0Fl80", "14:24")]),
    (16, "Công thức tính góc trong không gian Oxyz", "hinh-hoc-oxyz", [("1/2", "y7WI6U-HrfI", "11:30"), ("2/2", "Gw0mpFJCgB0", "11:56")]),
    (17, "Phương trình mặt cầu trong không gian Oxyz", "hinh-hoc-oxyz", [("1/2", "S8H6YNLx_Y4", "10:31"), ("2/2", "ZuMQLYpw3Ys", "12:16")]),
    (18, "Xác suất có điều kiện", "xac-suat", [("1/2", "RzD7vaD3dWg", "10:59"), ("2/2", "w7_RZ5VQSgM", "10:54")]),
    (19, "Công thức xác suất toàn phần và công thức Bayes", "xac-suat", [("1/2", "CYCaZql7_-Q", "11:23"), ("2/2", "jEC1KGy7U9I", "10:10")]),
    (20, "Hàm số lượng giác và phương trình lượng giác cơ bản", "luong-giac", [("1/2", "THtoDI8rZN8", "10:54"), ("2/2", "TkJ6gKEU_eA", "10:35")]),
    (21, "Dãy số, cấp số cộng, cấp số nhân", "day-so", [("1/2", "4L64Ac-PC1E", "10:42"), ("2/2", "wPsY13EZDLo", "11:26")]),
    (22, "Hàm số mũ và hàm số lôgarit", "mu-logarit", [("1/2", "BssnJx-6Wnc", "7:35"), ("2/2", "rYyizT0qXOo", "8:02")]),
    (23, "Phương trình, bất phương trình mũ và lôgarit", "mu-logarit", [("1/2", "_uoBwIMk5MI", "8:39"), ("2/2", "prLznhHQwHc", "7:37")]),
    (24, "Quan hệ song song và vuông góc trong không gian", "hinh-khong-gian", [("1/2", "Dl-VCd6BTqA", "7:44"), ("2/2", "6UarLZEfpXY", "7:28")]),
    (25, "Góc và khoảng cách trong không gian (Hình học cổ điển)", "hinh-khong-gian", [("1/2", "Vu7x0P9Ukhk", "7:10"), ("2/2", "EGWowxrBOOs", "8:00")]),
    (26, "Quy tắc đếm, tổ hợp và xác suất cổ điển", "toan-to-hop-xac-suat", [("1/2", "hpJRtRXkNpI", "7:07"), ("2/2", "dsT6of9te14", "7:17")]),
    (27, "Bất phương trình bậc nhất hai ẩn và bài toán tối ưu", "toan-bpt-bac-nhat-hai-an", [("1/2", "k68lxH4ZvDc", "7:20"), ("2/2", "Be3kwH1yf5g", "7:07")]),
    (28, "Luyện đề tổng hợp số 1 (Cấu trúc 3 phần mới)", "toan-luyen-de", [("1/2", "d0gDEmyn3Wk", "7:01"), ("2/2", "6mR_TYgwnqE", "7:08")]),
    (29, "Luyện đề tổng hợp số 2 (Vận dụng thực tiễn)", "toan-luyen-de", [("1/2", "0iJBakxGKz8", "6:58"), ("2/2", "ntsbdsHkXL8", "7:33")]),
    (30, "Luyện đề tổng hợp số 3 (Thi thử chuẩn Bộ GD&ĐT)", "toan-luyen-de", [("1/2", "-SR-ZOS2Q4I", "6:40"), ("2/2", "hV2LpoIyTxc", "6:36")]),
]

# Chuyên đề thêm trên web cho các bài ngoài danh mục có sẵn của Toán (Ôn tập).
NEW_TOPICS = {
    "toan-to-hop-xac-suat": ("Quy tắc đếm, tổ hợp và xác suất cổ điển", 100),
    "toan-bpt-bac-nhat-hai-an": ("Bất phương trình bậc nhất hai ẩn, bài toán tối ưu", 101),
    "toan-luyen-de": ("Luyện đề tổng hợp", 102),
}

# Câu hỏi: (bài, phần) → [(câu hỏi, đáp án đúng, [3 phương án sai], lời giải)]
Q = {
    (1, "1/3"): [
        ("Hàm số $y = f(x)$ có $f'(x) > 0$ với mọi $x \\in (a;b)$. Khẳng định nào sau đây đúng?", "Hàm số đồng biến trên $(a;b)$", ["Hàm số nghịch biến trên $(a;b)$", "Hàm số không đổi trên $(a;b)$", "Hàm số đạt cực đại trên $(a;b)$"], "Đạo hàm dương trên một khoảng thì hàm số đồng biến trên khoảng đó."),
        ("Hàm số $y = x^3 - 3x$ nghịch biến trên khoảng nào?", "$(-1;1)$", ["$(1;+\\infty)$", "$(-\\infty;-1)$", "$(-\\infty;+\\infty)$"], "$y' = 3x^2 - 3 < 0 \\iff -1 < x < 1$."),
    ],
    (1, "2/3"): [
        ("Hàm số $y = x^3 - 3x^2 + 1$ đạt cực đại tại điểm nào?", "$x = 0$", ["$x = 2$", "$x = 1$", "$x = -2$"], "$y' = 3x^2 - 6x = 0 \\iff x = 0$ hoặc $x = 2$; $y'$ đổi dấu từ dương sang âm tại $x = 0$."),
        ("Nếu $f'(x_0) = 0$ và $f'(x)$ đổi dấu từ âm sang dương khi $x$ đi qua $x_0$ thì", "$x_0$ là điểm cực tiểu của hàm số", ["$x_0$ là điểm cực đại của hàm số", "hàm số không có cực trị tại $x_0$", "hàm số đồng biến tại $x_0$"], "Đạo hàm đổi dấu từ âm sang dương: hàm số giảm rồi tăng, nên $x_0$ là điểm cực tiểu."),
    ],
    (1, "3/3"): [
        ("Hàm số $y = f(x)$ có $f'(x) = (x-1)^2(x+2)$. Số điểm cực trị của hàm số là", "$1$", ["$0$", "$2$", "$3$"], "$f'$ chỉ đổi dấu khi qua $x = -2$; tại $x = 1$ (nghiệm kép) $f'$ không đổi dấu."),
        ("Giá trị cực tiểu của hàm số $y = x^3 - 3x + 2$ là", "$0$", ["$4$", "$1$", "$-1$"], "$y' = 3x^2 - 3 = 0 \\iff x = \\pm 1$; hàm số đạt cực tiểu tại $x = 1$, $y(1) = 0$."),
    ],
    (2, "1/3"): [
        ("Để tìm giá trị lớn nhất của hàm số liên tục $f(x)$ trên đoạn $[a;b]$, ta so sánh các giá trị của $f$ tại", "các điểm trong $(a;b)$ mà $f'$ bằng $0$ hoặc không xác định, và hai đầu mút $a$, $b$", ["chỉ hai đầu mút $a$ và $b$", "chỉ các điểm mà $f'(x) = 0$", "mọi điểm thuộc đoạn $[a;b]$"], "Giá trị lớn nhất, nhỏ nhất trên đoạn đạt tại điểm tới hạn bên trong hoặc tại đầu mút."),
        ("Hàm số $y = f(x)$ liên tục trên đoạn $[a;b]$. Khẳng định nào sau đây đúng?", "Hàm số luôn có giá trị lớn nhất và giá trị nhỏ nhất trên $[a;b]$", ["Hàm số luôn có cực đại trên $[a;b]$", "Giá trị lớn nhất luôn đạt tại $x = b$", "Hàm số có thể không có giá trị nhỏ nhất trên $[a;b]$"], "Hàm số liên tục trên một đoạn thì đạt giá trị lớn nhất và nhỏ nhất trên đoạn đó."),
    ],
    (2, "2/3"): [
        ("Giá trị lớn nhất của hàm số $y = x^3 - 3x + 1$ trên đoạn $[0;2]$ là", "$3$", ["$1$", "$-1$", "$8$"], "$y' = 0 \\iff x = \\pm 1$; xét $y(0) = 1$, $y(1) = -1$, $y(2) = 3$."),
        ("Giá trị nhỏ nhất của hàm số $y = x + \\dfrac{4}{x}$ trên khoảng $(0;+\\infty)$ là", "$4$", ["$2$", "$5$", "$0$"], "$y' = 1 - \\dfrac{4}{x^2} = 0 \\iff x = 2$; $y(2) = 4$ là giá trị nhỏ nhất."),
    ],
    (2, "3/3"): [
        ("Hai số dương có tổng bằng $10$. Tích của chúng lớn nhất bằng", "$25$", ["$20$", "$24$", "$100$"], "Tích $x(10 - x)$ lớn nhất khi $x = 5$, bằng $25$."),
        ("Từ tấm bìa hình vuông cạnh $12$ cm, cắt ở bốn góc bốn hình vuông cạnh $x$ cm rồi gập thành hộp không nắp. Thể tích hộp lớn nhất khi $x$ bằng", "$2$", ["$1$", "$3$", "$4$"], "$V = x(12 - 2x)^2$, $V' = (12 - 2x)(12 - 6x) = 0 \\iff x = 2$ (với $0 < x < 6$)."),
    ],
    (3, "1/3"): [
        ("Đường thẳng $y = b$ là tiệm cận ngang của đồ thị hàm số $y = f(x)$ nếu", "$\\lim\\limits_{x \\to +\\infty} f(x) = b$ hoặc $\\lim\\limits_{x \\to -\\infty} f(x) = b$", ["$\\lim\\limits_{x \\to b} f(x) = \\infty$", "$f(b) = 0$", "$\\lim\\limits_{x \\to 0} f(x) = b$"], "Tiệm cận ngang xét giới hạn của hàm số khi $x \\to \\pm\\infty$."),
        ("Tiệm cận ngang của đồ thị hàm số $y = \\dfrac{2x + 1}{x - 1}$ là", "$y = 2$", ["$y = 1$", "$x = 1$", "$y = -1$"], "$\\lim\\limits_{x \\to \\pm\\infty} \\dfrac{2x + 1}{x - 1} = 2$."),
    ],
    (3, "2/3"): [
        ("Tiệm cận đứng của đồ thị hàm số $y = \\dfrac{2x + 1}{x - 1}$ là", "$x = 1$", ["$x = -1$", "$y = 2$", "$x = 2$"], "Khi $x \\to 1$, mẫu dần tới $0$, tử dần tới $3 \\ne 0$ nên $y \\to \\infty$."),
        ("Đồ thị hàm số $y = \\dfrac{x - 2}{x^2 - 4}$ có bao nhiêu tiệm cận đứng?", "$1$", ["$0$", "$2$", "$3$"], "$y = \\dfrac{1}{x + 2}$ với $x \\ne 2$; tại $x = 2$ giới hạn hữu hạn, chỉ $x = -2$ là tiệm cận đứng."),
    ],
    (3, "3/3"): [
        ("Tiệm cận xiên của đồ thị hàm số $y = x + 1 + \\dfrac{1}{x - 2}$ là", "$y = x + 1$", ["$y = x$", "$x = 2$", "$y = x - 2$"], "$\\lim\\limits_{x \\to \\pm\\infty} \\left[y - (x + 1)\\right] = \\lim \\dfrac{1}{x - 2} = 0$."),
        ("Đồ thị hàm số $y = \\dfrac{3x - 1}{x + 2}$ có tổng cộng bao nhiêu đường tiệm cận đứng và ngang?", "$2$", ["$1$", "$3$", "$0$"], "Tiệm cận đứng $x = -2$, tiệm cận ngang $y = 3$."),
    ],
    (4, "1/3"): [
        ("Bước đầu tiên trong sơ đồ khảo sát sự biến thiên và vẽ đồ thị hàm số là", "Tìm tập xác định của hàm số", ["Tính đạo hàm $y'$", "Lập bảng biến thiên", "Vẽ đồ thị"], "Sơ đồ khảo sát: tập xác định → sự biến thiên → vẽ đồ thị."),
        ("Hàm số $y = ax^3 + bx^2 + cx + d$ với $a > 0$. Khi $x \\to +\\infty$ thì", "$y \\to +\\infty$", ["$y \\to -\\infty$", "$y \\to 0$", "$y \\to a$"], "Số hạng $ax^3$ quyết định dấu của giới hạn; $a > 0$ nên $y \\to +\\infty$."),
    ],
    (4, "2/3"): [
        ("Đồ thị hàm số $y = x^4 - 2x^2$ có bao nhiêu điểm cực trị?", "$3$", ["$1$", "$2$", "$4$"], "$y' = 4x^3 - 4x = 4x(x^2 - 1) = 0$ có ba nghiệm đơn $x = 0$, $x = \\pm 1$."),
        ("Tâm đối xứng của đồ thị hàm số $y = x^3 - 3x + 1$ là điểm", "$(0;1)$", ["$(1;-1)$", "$(-1;3)$", "$(0;0)$"], "$y'' = 6x = 0 \\iff x = 0$, $y(0) = 1$: tâm đối xứng $I(0;1)$."),
    ],
    (4, "3/3"): [
        ("Tâm đối xứng của đồ thị hàm số $y = \\dfrac{x + 1}{x - 1}$ là", "$(1;1)$", ["$(-1;1)$", "$(1;-1)$", "$(0;-1)$"], "Tâm đối xứng là giao điểm hai tiệm cận $x = 1$ và $y = 1$."),
        ("Đồ thị hàm số nào sau đây đi qua gốc tọa độ $O$?", "$y = x^3 - 3x$", ["$y = x^3 + 1$", "$y = \\dfrac{x + 1}{x - 1}$", "$y = x^4 - 1$"], "Thay $x = 0$: chỉ $y = x^3 - 3x$ cho $y = 0$."),
    ],
    (5, "1/3"): [
        ("Một vật chuyển động có quãng đường $s(t) = t^3 - 3t^2 + 5$ (m), $t$ tính bằng giây. Vận tốc của vật tại $t = 3$ s là", "$9$ m/s", ["$5$ m/s", "$27$ m/s", "$0$ m/s"], "$v(t) = s'(t) = 3t^2 - 6t$, $v(3) = 27 - 18 = 9$."),
        ("Với chuyển động $s(t) = t^3 - 3t^2 + 5$ (m), gia tốc của vật tại $t = 2$ s là", "$6$ m/s²", ["$0$ m/s²", "$12$ m/s²", "$3$ m/s²"], "$a(t) = s''(t) = 6t - 6$, $a(2) = 6$."),
    ],
    (5, "2/3"): [
        ("Một mảnh vườn hình chữ nhật có chu vi $40$ m. Diện tích lớn nhất của mảnh vườn là", "$100$ m²", ["$80$ m²", "$96$ m²", "$400$ m²"], "$S = x(20 - x)$ lớn nhất khi $x = 10$, $S = 100$."),
        ("Chi phí sản xuất $x$ sản phẩm là $C(x) = x^2 - 20x + 500$ (nghìn đồng). Chi phí nhỏ nhất khi sản xuất bao nhiêu sản phẩm?", "$10$", ["$20$", "$5$", "$25$"], "$C'(x) = 2x - 20 = 0 \\iff x = 10$; $C$ đổi dấu đạo hàm từ âm sang dương tại đó."),
    ],
    (5, "3/3"): [
        ("Lợi nhuận khi bán $x$ sản phẩm là $P(x) = -x^2 + 40x - 300$ (triệu đồng). Để lợi nhuận lớn nhất cần bán bao nhiêu sản phẩm?", "$20$", ["$10$", "$30$", "$40$"], "$P'(x) = -2x + 40 = 0 \\iff x = 20$."),
        ("Với $P(x) = -x^2 + 40x - 300$ (triệu đồng), lợi nhuận lớn nhất là", "$100$ triệu đồng", ["$300$ triệu đồng", "$400$ triệu đồng", "$80$ triệu đồng"], "$P(20) = -400 + 800 - 300 = 100$."),
    ],
    (6, "1/3"): [
        ("Cho hình hộp $ABCD.A'B'C'D'$. Vectơ nào sau đây bằng vectơ $\\overrightarrow{AB}$?", "$\\overrightarrow{D'C'}$", ["$\\overrightarrow{BA}$", "$\\overrightarrow{C'D'}$", "$\\overrightarrow{AD}$"], "$\\overrightarrow{D'C'}$ cùng hướng và cùng độ dài với $\\overrightarrow{DC} = \\overrightarrow{AB}$."),
        ("Hai vectơ khác $\\vec 0$ được gọi là cùng phương khi", "giá của chúng song song hoặc trùng nhau", ["chúng có cùng độ dài", "chúng có cùng điểm đầu", "giá của chúng vuông góc với nhau"], "Định nghĩa: hai vectơ cùng phương khi giá của chúng song song hoặc trùng nhau."),
    ],
    (6, "2/3"): [
        ("Cho hình hộp $ABCD.A'B'C'D'$. Theo quy tắc hình hộp, $\\overrightarrow{AB} + \\overrightarrow{AD} + \\overrightarrow{AA'}$ bằng", "$\\overrightarrow{AC'}$", ["$\\overrightarrow{AC}$", "$\\overrightarrow{AB'}$", "$\\overrightarrow{BD'}$"], "Tổng ba vectơ cạnh xuất phát từ $A$ bằng vectơ đường chéo $\\overrightarrow{AC'}$."),
        ("$G$ là trọng tâm tam giác $ABC$, $O$ là điểm bất kì. Khi đó $\\overrightarrow{OA} + \\overrightarrow{OB} + \\overrightarrow{OC}$ bằng", "$3\\overrightarrow{OG}$", ["$\\overrightarrow{OG}$", "$\\vec 0$", "$2\\overrightarrow{OG}$"], "Từ $\\overrightarrow{GA} + \\overrightarrow{GB} + \\overrightarrow{GC} = \\vec 0$ suy ra tổng bằng $3\\overrightarrow{OG}$."),
    ],
    (6, "3/3"): [
        ("Cho $|\\vec a| = 2$, $|\\vec b| = 3$ và góc giữa hai vectơ bằng $60^\\circ$. Tích vô hướng $\\vec a \\cdot \\vec b$ bằng", "$3$", ["$6$", "$3\\sqrt 3$", "$1$"], "$\\vec a \\cdot \\vec b = 2 \\cdot 3 \\cdot \\cos 60^\\circ = 3$."),
        ("Hai vectơ $\\vec a$, $\\vec b$ khác $\\vec 0$ có $\\vec a \\cdot \\vec b = 0$ khi và chỉ khi", "$\\vec a$ vuông góc với $\\vec b$", ["$\\vec a$ cùng hướng với $\\vec b$", "$\\vec a = \\vec b$", "$\\vec a$ ngược hướng với $\\vec b$"], "$\\vec a \\cdot \\vec b = |\\vec a||\\vec b|\\cos(\\vec a, \\vec b) = 0 \\iff \\cos = 0$."),
    ],
    (7, "1/2"): [
        ("Trong không gian $Oxyz$, vectơ $\\vec u = 2\\vec i - \\vec j + 3\\vec k$ có tọa độ là", "$(2;-1;3)$", ["$(2;1;3)$", "$(-1;2;3)$", "$(2;-1;-3)$"], "Hệ số của $\\vec i$, $\\vec j$, $\\vec k$ lần lượt là hoành độ, tung độ, cao độ."),
        ("Hình chiếu vuông góc của điểm $M(1;2;3)$ trên mặt phẳng $(Oxy)$ là", "$(1;2;0)$", ["$(0;0;3)$", "$(1;0;3)$", "$(0;2;3)$"], "Chiếu lên $(Oxy)$ giữ nguyên hoành độ, tung độ và cho cao độ bằng $0$."),
    ],
    (7, "2/2"): [
        ("Cho $A(1;2;3)$, $B(3;0;-1)$. Tọa độ vectơ $\\overrightarrow{AB}$ là", "$(2;-2;-4)$", ["$(4;2;2)$", "$(-2;2;4)$", "$(2;2;-4)$"], "$\\overrightarrow{AB} = (x_B - x_A; y_B - y_A; z_B - z_A)$."),
        ("Cho $A(1;2;3)$, $B(3;0;-1)$. Trung điểm của đoạn $AB$ là", "$(2;1;1)$", ["$(4;2;2)$", "$(1;-1;-2)$", "$(2;1;2)$"], "Trung điểm có tọa độ bằng trung bình cộng tọa độ hai đầu mút."),
    ],
    (8, "1/2"): [
        ("Cho $\\vec a = (1;2;-1)$, $\\vec b = (3;0;2)$. Tọa độ $\\vec a + \\vec b$ là", "$(4;2;1)$", ["$(4;2;-3)$", "$(-2;2;-3)$", "$(3;0;-2)$"], "Cộng từng tọa độ tương ứng."),
        ("Cho $\\vec a = (1;2;-1)$, $\\vec b = (3;0;2)$. Tọa độ $2\\vec a - \\vec b$ là", "$(-1;4;-4)$", ["$(5;4;0)$", "$(-1;4;0)$", "$(1;4;-4)$"], "$2\\vec a = (2;4;-2)$, trừ $\\vec b$: $(-1;4;-4)$."),
    ],
    (8, "2/2"): [
        ("Cho $\\vec a = (1;2;-1)$, $\\vec b = (3;0;2)$. Tích vô hướng $\\vec a \\cdot \\vec b$ bằng", "$1$", ["$5$", "$3$", "$-1$"], "$1 \\cdot 3 + 2 \\cdot 0 + (-1) \\cdot 2 = 1$."),
        ("Độ dài của vectơ $\\vec u = (2;-1;2)$ là", "$3$", ["$9$", "$\\sqrt 5$", "$5$"], "$|\\vec u| = \\sqrt{4 + 1 + 4} = 3$."),
    ],
    (9, "1/2"): [
        ("Mẫu số liệu ghép nhóm có các nhóm $[40;45), [45;50), \\dots, [60;65)$. Khoảng biến thiên của mẫu là", "$25$", ["$20$", "$5$", "$65$"], "$R = 65 - 40 = 25$ (đầu mút phải nhóm cuối trừ đầu mút trái nhóm đầu)."),
        ("Khoảng biến thiên của mẫu số liệu ghép nhóm được tính bằng", "đầu mút phải của nhóm cuối trừ đầu mút trái của nhóm đầu", ["tần số lớn nhất trừ tần số nhỏ nhất", "$Q_3 - Q_1$", "giá trị đại diện nhóm cuối trừ giá trị đại diện nhóm đầu"], "Với mẫu ghép nhóm, $R = a_{k+1} - a_1$."),
    ],
    (9, "2/2"): [
        ("Khoảng tứ phân vị của mẫu số liệu được tính bằng công thức", "$\\Delta_Q = Q_3 - Q_1$", ["$\\Delta_Q = Q_3 + Q_1$", "$\\Delta_Q = Q_2 - Q_1$", "$\\Delta_Q = \\dfrac{Q_3 - Q_1}{2}$"], "Khoảng tứ phân vị là hiệu tứ phân vị thứ ba và thứ nhất."),
        ("Mẫu số liệu ghép nhóm có $Q_1 = 12{,}5$ và $Q_3 = 20$. Khoảng tứ phân vị là", "$7{,}5$", ["$32{,}5$", "$16{,}25$", "$3{,}75$"], "$\\Delta_Q = 20 - 12{,}5 = 7{,}5$."),
    ],
    (10, "1/2"): [
        ("Trong mẫu số liệu ghép nhóm, giá trị đại diện của nhóm $[a;b)$ là", "$\\dfrac{a + b}{2}$", ["$a$", "$b$", "$b - a$"], "Giá trị đại diện là trung điểm của nhóm."),
        ("Phương sai của mẫu số liệu ghép nhóm (cỡ mẫu $n$, giá trị đại diện $x_i$, tần số $n_i$, số trung bình $\\bar x$) là", "$s^2 = \\dfrac{1}{n}\\sum n_i (x_i - \\bar x)^2$", ["$s^2 = \\dfrac{1}{n}\\sum n_i (x_i - \\bar x)$", "$s^2 = \\sum n_i x_i^2$", "$s^2 = \\dfrac{1}{n}\\sum (x_i - \\bar x)$"], "Phương sai là trung bình có trọng số của bình phương độ lệch so với số trung bình."),
    ],
    (10, "2/2"): [
        ("Mẫu số liệu có phương sai $s^2 = 6{,}25$. Độ lệch chuẩn của mẫu là", "$2{,}5$", ["$6{,}25$", "$39{,}0625$", "$3{,}125$"], "$s = \\sqrt{6{,}25} = 2{,}5$."),
        ("Độ lệch chuẩn của mẫu số liệu càng lớn thì", "số liệu càng phân tán quanh số trung bình", ["số liệu càng tập trung quanh số trung bình", "số trung bình càng lớn", "cỡ mẫu càng lớn"], "Độ lệch chuẩn đo mức độ phân tán của số liệu."),
    ],
    (11, "1/2"): [
        ("Hàm số $F(x)$ là một nguyên hàm của $f(x)$ trên khoảng $K$ nếu", "$F'(x) = f(x)$ với mọi $x \\in K$", ["$f'(x) = F(x)$ với mọi $x \\in K$", "$F(x) = f(x) + C$", "$F'(x) = f'(x)$ với mọi $x \\in K$"], "Định nghĩa nguyên hàm."),
        ("$\\displaystyle\\int (2x + 1)\\,dx$ bằng", "$x^2 + x + C$", ["$2x^2 + x + C$", "$x^2 + C$", "$2 + C$"], "$\\int 2x\\,dx = x^2$, $\\int 1\\,dx = x$."),
    ],
    (11, "2/2"): [
        ("$\\displaystyle\\int \\cos x\\,dx$ bằng", "$\\sin x + C$", ["$-\\sin x + C$", "$\\cos x + C$", "$-\\cos x + C$"], "$(\\sin x)' = \\cos x$."),
        ("Với $x \\ne 0$, $\\displaystyle\\int \\dfrac{1}{x}\\,dx$ bằng", "$\\ln|x| + C$", ["$-\\dfrac{1}{x^2} + C$", "$\\ln x^2 + C$", "$e^x + C$"], "$(\\ln|x|)' = \\dfrac{1}{x}$."),
    ],
    (12, "1/2"): [
        ("$\\displaystyle\\int_0^2 3x^2\\,dx$ bằng", "$8$", ["$12$", "$6$", "$4$"], "$\\int_0^2 3x^2\\,dx = x^3\\Big|_0^2 = 8$."),
        ("Nếu $F(x)$ là một nguyên hàm của $f(x)$ trên $[a;b]$ thì $\\displaystyle\\int_a^b f(x)\\,dx$ bằng", "$F(b) - F(a)$", ["$F(a) - F(b)$", "$f(b) - f(a)$", "$F(b) + F(a)$"], "Công thức Newton – Leibniz."),
    ],
    (12, "2/2"): [
        ("Biết $\\displaystyle\\int_0^1 f(x)\\,dx = 2$ và $\\displaystyle\\int_1^3 f(x)\\,dx = 5$. Khi đó $\\displaystyle\\int_0^3 f(x)\\,dx$ bằng", "$7$", ["$3$", "$10$", "$-3$"], "Tính chất cộng đoạn: $2 + 5 = 7$."),
        ("Biết $\\displaystyle\\int_0^2 f(x)\\,dx = 4$. Khi đó $\\displaystyle\\int_0^2 \\left[3f(x) + 1\\right]dx$ bằng", "$14$", ["$13$", "$12$", "$7$"], "$3 \\cdot 4 + \\int_0^2 1\\,dx = 12 + 2 = 14$."),
    ],
    (13, "1/2"): [
        ("Diện tích hình phẳng giới hạn bởi $y = x^2$, trục $Ox$ và hai đường thẳng $x = 0$, $x = 3$ là", "$9$", ["$27$", "$3$", "$6$"], "$S = \\int_0^3 x^2\\,dx = \\dfrac{x^3}{3}\\Big|_0^3 = 9$."),
        ("Diện tích hình phẳng giới hạn bởi đồ thị $y = f(x)$, $y = g(x)$ và hai đường thẳng $x = a$, $x = b$ ($a < b$) là", "$\\displaystyle\\int_a^b |f(x) - g(x)|\\,dx$", ["$\\displaystyle\\int_a^b \\left[f(x) - g(x)\\right]dx$", "$\\displaystyle\\pi\\int_a^b |f(x) - g(x)|\\,dx$", "$\\displaystyle\\int_a^b \\left[f(x) + g(x)\\right]dx$"], "Diện tích luôn lấy trị tuyệt đối của hiệu hai hàm."),
    ],
    (13, "2/2"): [
        ("Thể tích khối tròn xoay tạo thành khi quay hình phẳng giới hạn bởi $y = f(x)$, trục $Ox$, $x = a$, $x = b$ quanh trục $Ox$ là", "$V = \\pi\\displaystyle\\int_a^b f^2(x)\\,dx$", ["$V = \\displaystyle\\int_a^b f^2(x)\\,dx$", "$V = \\pi\\displaystyle\\int_a^b f(x)\\,dx$", "$V = 2\\pi\\displaystyle\\int_a^b f(x)\\,dx$"], "Mỗi thiết diện vuông góc với $Ox$ là hình tròn bán kính $|f(x)|$."),
        ("Quay hình phẳng giới hạn bởi $y = \\sqrt x$, trục $Ox$ và $x = 4$ quanh trục $Ox$. Thể tích khối tròn xoay là", "$8\\pi$", ["$16\\pi$", "$4\\pi$", "$8$"], "$V = \\pi\\int_0^4 x\\,dx = \\pi \\cdot \\dfrac{x^2}{2}\\Big|_0^4 = 8\\pi$."),
    ],
    (14, "1/2"): [
        ("Mặt phẳng $(P): 2x - y + 3z - 1 = 0$ có một vectơ pháp tuyến là", "$(2;-1;3)$", ["$(2;1;3)$", "$(-1;3;-1)$", "$(2;-1;-1)$"], "Vectơ pháp tuyến là bộ hệ số $(A;B;C)$ của $x$, $y$, $z$."),
        ("Mặt phẳng đi qua $M(1;0;2)$ và có vectơ pháp tuyến $\\vec n = (1;2;-1)$ có phương trình", "$x + 2y - z + 1 = 0$", ["$x + 2y - z - 1 = 0$", "$x + 2z - 1 = 0$", "$x + 2y - z + 3 = 0$"], "$1(x - 1) + 2(y - 0) - 1(z - 2) = 0 \\iff x + 2y - z + 1 = 0$."),
    ],
    (14, "2/2"): [
        ("Khoảng cách từ gốc tọa độ $O$ đến mặt phẳng $(P): 2x + y - 2z + 6 = 0$ là", "$2$", ["$6$", "$3$", "$1$"], "$d = \\dfrac{|6|}{\\sqrt{4 + 1 + 4}} = 2$."),
        ("Mặt phẳng đi qua $A(2;0;0)$, $B(0;3;0)$, $C(0;0;1)$ có phương trình", "$\\dfrac{x}{2} + \\dfrac{y}{3} + \\dfrac{z}{1} = 1$", ["$\\dfrac{x}{2} + \\dfrac{y}{3} + \\dfrac{z}{1} = 0$", "$2x + 3y + z = 1$", "$\\dfrac{x}{3} + \\dfrac{y}{2} + z = 1$"], "Phương trình mặt phẳng theo đoạn chắn $\\dfrac{x}{a} + \\dfrac{y}{b} + \\dfrac{z}{c} = 1$."),
    ],
    (15, "1/2"): [
        ("Đường thẳng $d: \\begin{cases} x = 1 + 2t \\\\ y = -t \\\\ z = 3 + t \\end{cases}$ có một vectơ chỉ phương là", "$(2;-1;1)$", ["$(1;0;3)$", "$(2;1;1)$", "$(1;-1;3)$"], "Vectơ chỉ phương là bộ hệ số của $t$."),
        ("Đường thẳng đi qua $A(1;2;3)$ và có vectơ chỉ phương $\\vec u = (1;-1;2)$ có phương trình tham số là", "$x = 1 + t,\\ y = 2 - t,\\ z = 3 + 2t$", ["$x = 1 + t,\\ y = -1 + 2t,\\ z = 2 + 3t$", "$x = 1 - t,\\ y = 2 - t,\\ z = 3 - 2t$", "$x = t,\\ y = -t,\\ z = 2t$"], "$x = x_0 + at$, $y = y_0 + bt$, $z = z_0 + ct$."),
    ],
    (15, "2/2"): [
        ("Đường thẳng $\\dfrac{x - 1}{2} = \\dfrac{y + 1}{3} = \\dfrac{z - 2}{-1}$ đi qua điểm nào sau đây?", "$(1;-1;2)$", ["$(2;3;-1)$", "$(-1;1;-2)$", "$(1;1;2)$"], "Phương trình chính tắc đi qua điểm $(x_0;y_0;z_0)$ ở các tử số."),
        ("Hai đường thẳng có vectơ chỉ phương $(1;2;-1)$ và $(2;4;-2)$, không có điểm chung. Vị trí tương đối của chúng là", "song song", ["cắt nhau", "chéo nhau", "trùng nhau"], "Hai vectơ chỉ phương cùng phương và không có điểm chung nên hai đường thẳng song song."),
    ],
    (16, "1/2"): [
        ("Góc $\\varphi$ giữa hai đường thẳng có vectơ chỉ phương $\\vec u_1$, $\\vec u_2$ được tính bởi", "$\\cos\\varphi = \\dfrac{|\\vec u_1 \\cdot \\vec u_2|}{|\\vec u_1| \\cdot |\\vec u_2|}$", ["$\\sin\\varphi = \\dfrac{|\\vec u_1 \\cdot \\vec u_2|}{|\\vec u_1| \\cdot |\\vec u_2|}$", "$\\cos\\varphi = \\vec u_1 \\cdot \\vec u_2$", "$\\cos\\varphi = \\dfrac{|\\vec u_1| \\cdot |\\vec u_2|}{\\vec u_1 \\cdot \\vec u_2}$"], "Góc giữa hai đường thẳng thuộc $[0^\\circ;90^\\circ]$ nên lấy trị tuyệt đối tích vô hướng."),
        ("Góc giữa hai đường thẳng có vectơ chỉ phương $(1;0;0)$ và $(1;1;0)$ bằng", "$45^\\circ$", ["$30^\\circ$", "$60^\\circ$", "$90^\\circ$"], "$\\cos\\varphi = \\dfrac{1}{1 \\cdot \\sqrt 2}$ nên $\\varphi = 45^\\circ$."),
    ],
    (16, "2/2"): [
        ("Góc $\\alpha$ giữa đường thẳng (vectơ chỉ phương $\\vec u$) và mặt phẳng (vectơ pháp tuyến $\\vec n$) thỏa mãn", "$\\sin\\alpha = \\dfrac{|\\vec u \\cdot \\vec n|}{|\\vec u| \\cdot |\\vec n|}$", ["$\\cos\\alpha = \\dfrac{|\\vec u \\cdot \\vec n|}{|\\vec u| \\cdot |\\vec n|}$", "$\\tan\\alpha = \\vec u \\cdot \\vec n$", "$\\sin\\alpha = \\vec u \\cdot \\vec n$"], "Góc giữa đường thẳng và mặt phẳng phụ với góc giữa $\\vec u$ và $\\vec n$."),
        ("Góc giữa hai mặt phẳng $(P): z - 1 = 0$ và $(Q): y + z - 2 = 0$ bằng", "$45^\\circ$", ["$30^\\circ$", "$60^\\circ$", "$90^\\circ$"], "$\\vec n_P = (0;0;1)$, $\\vec n_Q = (0;1;1)$; $\\cos\\varphi = \\dfrac{1}{\\sqrt 2}$."),
    ],
    (17, "1/2"): [
        ("Mặt cầu $(x - 1)^2 + (y + 2)^2 + z^2 = 9$ có tâm $I$ và bán kính $R$ là", "$I(1;-2;0)$, $R = 3$", ["$I(-1;2;0)$, $R = 3$", "$I(1;-2;0)$, $R = 9$", "$I(1;2;0)$, $R = 3$"], "Phương trình $(x - a)^2 + (y - b)^2 + (z - c)^2 = R^2$ có tâm $(a;b;c)$."),
        ("Mặt cầu tâm $I(0;1;-1)$, bán kính $2$ có phương trình", "$x^2 + (y - 1)^2 + (z + 1)^2 = 4$", ["$x^2 + (y + 1)^2 + (z - 1)^2 = 4$", "$x^2 + (y - 1)^2 + (z + 1)^2 = 2$", "$x^2 + (y - 1)^2 + (z - 1)^2 = 4$"], "Thay tâm và $R^2 = 4$ vào phương trình chính tắc."),
    ],
    (17, "2/2"): [
        ("Mặt cầu $x^2 + y^2 + z^2 - 2x + 4y - 6z - 2 = 0$ có bán kính bằng", "$4$", ["$16$", "$2$", "$\\sqrt{14}$"], "Tâm $(1;-2;3)$, $R^2 = 1 + 4 + 9 + 2 = 16$."),
        ("Phương trình $x^2 + y^2 + z^2 - 2ax - 2by - 2cz + d = 0$ là phương trình mặt cầu khi và chỉ khi", "$a^2 + b^2 + c^2 - d > 0$", ["$a^2 + b^2 + c^2 + d > 0$", "$d > 0$", "$a^2 + b^2 + c^2 - d < 0$"], "Khi đó $R = \\sqrt{a^2 + b^2 + c^2 - d}$."),
    ],
    (18, "1/2"): [
        ("Với $P(B) > 0$, xác suất có điều kiện của $A$ khi biết $B$ là", "$P(A|B) = \\dfrac{P(A \\cap B)}{P(B)}$", ["$P(A|B) = \\dfrac{P(A \\cap B)}{P(A)}$", "$P(A|B) = P(A) \\cdot P(B)$", "$P(A|B) = P(A) + P(B)$"], "Định nghĩa xác suất có điều kiện."),
        ("Cho $P(B) = 0{,}5$ và $P(A \\cap B) = 0{,}2$. Khi đó $P(A|B)$ bằng", "$0{,}4$", ["$0{,}1$", "$0{,}7$", "$2{,}5$"], "$P(A|B) = 0{,}2 : 0{,}5 = 0{,}4$."),
    ],
    (18, "2/2"): [
        ("Công thức nhân xác suất là", "$P(A \\cap B) = P(B) \\cdot P(A|B)$", ["$P(A \\cap B) = P(A) + P(B)$", "$P(A \\cap B) = P(A|B) : P(B)$", "$P(A \\cap B) = P(A) \\cdot P(A|B)$"], "Suy ra trực tiếp từ định nghĩa xác suất có điều kiện."),
        ("Hộp có $3$ bi đỏ và $2$ bi xanh. Lấy lần lượt $2$ bi, không hoàn lại. Xác suất cả hai bi đều đỏ là", "$\\dfrac{3}{10}$", ["$\\dfrac{9}{25}$", "$\\dfrac{3}{5}$", "$\\dfrac{1}{2}$"], "$\\dfrac{3}{5} \\cdot \\dfrac{2}{4} = \\dfrac{3}{10}$."),
    ],
    (19, "1/2"): [
        ("Công thức xác suất toàn phần (với $0 < P(B) < 1$) là", "$P(A) = P(B)P(A|B) + P(\\bar B)P(A|\\bar B)$", ["$P(A) = P(A|B) + P(A|\\bar B)$", "$P(A) = P(B)P(A|B)$", "$P(A) = P(B) + P(\\bar B)$"], "Chia $A$ thành $A \\cap B$ và $A \\cap \\bar B$ rồi dùng công thức nhân."),
        ("Cho $P(B) = 0{,}6$, $P(A|B) = 0{,}5$, $P(A|\\bar B) = 0{,}25$. Khi đó $P(A)$ bằng", "$0{,}4$", ["$0{,}75$", "$0{,}3$", "$0{,}35$"], "$0{,}6 \\cdot 0{,}5 + 0{,}4 \\cdot 0{,}25 = 0{,}3 + 0{,}1 = 0{,}4$."),
    ],
    (19, "2/2"): [
        ("Công thức Bayes là", "$P(B|A) = \\dfrac{P(B) \\cdot P(A|B)}{P(A)}$", ["$P(B|A) = \\dfrac{P(A) \\cdot P(A|B)}{P(B)}$", "$P(B|A) = P(A|B)$", "$P(B|A) = P(A) \\cdot P(B)$"], "Từ $P(A \\cap B) = P(B)P(A|B) = P(A)P(B|A)$."),
        ("Cho $P(B) = 0{,}6$, $P(A|B) = 0{,}5$ và $P(A) = 0{,}4$. Khi đó $P(B|A)$ bằng", "$0{,}75$", ["$0{,}3$", "$0{,}5$", "$0{,}48$"], "$P(B|A) = \\dfrac{0{,}6 \\cdot 0{,}5}{0{,}4} = 0{,}75$."),
    ],
    (20, "1/2"): [
        ("Chu kì tuần hoàn của hàm số $y = \\sin x$ là", "$2\\pi$", ["$\\pi$", "$\\dfrac{\\pi}{2}$", "$4\\pi$"], "$\\sin(x + 2\\pi) = \\sin x$ và $2\\pi$ là số dương nhỏ nhất có tính chất này."),
        ("Tập giá trị của hàm số $y = \\cos x$ là", "$[-1;1]$", ["$\\mathbb R$", "$[0;1]$", "$(-1;1)$"], "$-1 \\le \\cos x \\le 1$ với mọi $x$."),
    ],
    (20, "2/2"): [
        ("Phương trình $\\sin x = \\dfrac{1}{2}$ có nghiệm là", "$x = \\dfrac{\\pi}{6} + k2\\pi$ và $x = \\dfrac{5\\pi}{6} + k2\\pi$ ($k \\in \\mathbb Z$)", ["$x = \\pm\\dfrac{\\pi}{6} + k2\\pi$ ($k \\in \\mathbb Z$)", "$x = \\dfrac{\\pi}{6} + k\\pi$ ($k \\in \\mathbb Z$)", "$x = \\pm\\dfrac{\\pi}{3} + k2\\pi$ ($k \\in \\mathbb Z$)"], "$\\sin x = \\sin\\alpha \\iff x = \\alpha + k2\\pi$ hoặc $x = \\pi - \\alpha + k2\\pi$."),
        ("Phương trình $\\tan x = 1$ có nghiệm là", "$x = \\dfrac{\\pi}{4} + k\\pi$ ($k \\in \\mathbb Z$)", ["$x = \\dfrac{\\pi}{4} + k2\\pi$ ($k \\in \\mathbb Z$)", "$x = \\pm\\dfrac{\\pi}{4} + k2\\pi$ ($k \\in \\mathbb Z$)", "$x = \\dfrac{\\pi}{2} + k\\pi$ ($k \\in \\mathbb Z$)"], "Hàm $\\tan$ có chu kì $\\pi$: $\\tan x = \\tan\\dfrac{\\pi}{4} \\iff x = \\dfrac{\\pi}{4} + k\\pi$."),
    ],
    (21, "1/2"): [
        ("Cấp số cộng có $u_1 = 2$ và công sai $d = 3$. Số hạng $u_{10}$ bằng", "$29$", ["$32$", "$30$", "$27$"], "$u_{10} = u_1 + 9d = 2 + 27 = 29$."),
        ("Cấp số nhân có $u_1 = 3$ và công bội $q = 2$. Số hạng $u_5$ bằng", "$48$", ["$96$", "$30$", "$24$"], "$u_5 = u_1 q^4 = 3 \\cdot 16 = 48$."),
    ],
    (21, "2/2"): [
        ("Cấp số cộng có $u_1 = 1$ và công sai $d = 2$. Tổng $10$ số hạng đầu $S_{10}$ bằng", "$100$", ["$90$", "$110$", "$55$"], "$S_n = \\dfrac{n\\left[2u_1 + (n - 1)d\\right]}{2}$, $S_{10} = \\dfrac{10(2 + 18)}{2} = 100$."),
        ("Cấp số nhân có $u_1 = 1$ và công bội $q = 2$. Tổng $5$ số hạng đầu $S_5$ bằng", "$31$", ["$32$", "$16$", "$63$"], "$S_n = u_1 \\cdot \\dfrac{q^n - 1}{q - 1}$, $S_5 = \\dfrac{2^5 - 1}{2 - 1} = 31$."),
    ],
    (22, "1/2"): [
        ("Hàm số $y = a^x$ ($a > 0$, $a \\ne 1$) đồng biến trên $\\mathbb R$ khi", "$a > 1$", ["$0 < a < 1$", "$a < 0$", "với mọi $a > 0$"], "Hàm số mũ đồng biến khi cơ số lớn hơn $1$, nghịch biến khi cơ số thuộc $(0;1)$."),
        ("Giá trị của $2^3 \\cdot 2^{-1}$ là", "$4$", ["$2$", "$8$", "$-8$"], "$2^3 \\cdot 2^{-1} = 2^{3 - 1} = 4$."),
    ],
    (22, "2/2"): [
        ("Tập xác định của hàm số $y = \\log_2(x - 1)$ là", "$(1;+\\infty)$", ["$[1;+\\infty)$", "$\\mathbb R$", "$(0;+\\infty)$"], "Điều kiện $x - 1 > 0 \\iff x > 1$."),
        ("Giá trị của $\\log_2 8 + \\log_3 9$ là", "$5$", ["$6$", "$17$", "$4$"], "$\\log_2 8 = 3$, $\\log_3 9 = 2$."),
    ],
    (23, "1/2"): [
        ("Nghiệm của phương trình $2^x = 8$ là", "$x = 3$", ["$x = 4$", "$x = 2$", "$x = 16$"], "$8 = 2^3$ nên $x = 3$."),
        ("Nghiệm của phương trình $\\log_3(x + 1) = 2$ là", "$x = 8$", ["$x = 5$", "$x = 9$", "$x = 7$"], "$x + 1 = 3^2 = 9 \\iff x = 8$ (thỏa mãn $x + 1 > 0$)."),
    ],
    (23, "2/2"): [
        ("Tập nghiệm của bất phương trình $3^x > 9$ là", "$(2;+\\infty)$", ["$(-\\infty;2)$", "$(3;+\\infty)$", "$[2;+\\infty)$"], "Cơ số $3 > 1$: $3^x > 3^2 \\iff x > 2$."),
        ("Tập nghiệm của bất phương trình $\\log_{\\frac12} x > 1$ là", "$\\left(0;\\dfrac12\\right)$", ["$\\left(\\dfrac12;+\\infty\\right)$", "$(0;2)$", "$(2;+\\infty)$"], "Cơ số thuộc $(0;1)$ nên đổi chiều: $0 < x < \\dfrac12$."),
    ],
    (24, "1/2"): [
        ("Đường thẳng $a$ song song với mặt phẳng $(P)$ nếu", "$a$ không nằm trong $(P)$ và song song với một đường thẳng nằm trong $(P)$", ["$a$ song song với mọi đường thẳng nằm trong $(P)$", "$a$ và $(P)$ có đúng một điểm chung", "$a$ vuông góc với một đường thẳng nằm trong $(P)$"], "Điều kiện để đường thẳng song song với mặt phẳng."),
        ("Hai mặt phẳng $(P)$ và $(Q)$ song song với nhau nếu", "$(P)$ chứa hai đường thẳng cắt nhau cùng song song với $(Q)$", ["$(P)$ chứa một đường thẳng song song với $(Q)$", "$(P)$ và $(Q)$ cùng vuông góc với một mặt phẳng", "$(P)$ chứa hai đường thẳng song song cùng song song với $(Q)$"], "Điều kiện để hai mặt phẳng song song."),
    ],
    (24, "2/2"): [
        ("Đường thẳng $d$ vuông góc với mặt phẳng $(P)$ nếu", "$d$ vuông góc với hai đường thẳng cắt nhau nằm trong $(P)$", ["$d$ vuông góc với một đường thẳng nằm trong $(P)$", "$d$ vuông góc với hai đường thẳng song song nằm trong $(P)$", "$d$ không có điểm chung với $(P)$"], "Điều kiện để đường thẳng vuông góc với mặt phẳng."),
        ("Hình chóp $S.ABCD$ có đáy là hình vuông và $SA \\perp (ABCD)$. Khẳng định nào sau đây đúng?", "$BC \\perp (SAB)$", ["$BC \\perp (SAC)$", "$BD \\perp (SAB)$", "$AC \\perp (SBC)$"], "$BC \\perp AB$ (đáy hình vuông) và $BC \\perp SA$ nên $BC \\perp (SAB)$."),
    ],
    (25, "1/2"): [
        ("Góc giữa đường thẳng $d$ (không vuông góc với $(P)$) và mặt phẳng $(P)$ là", "góc giữa $d$ và hình chiếu vuông góc của $d$ trên $(P)$", ["góc giữa $d$ và một đường thẳng bất kì trong $(P)$", "góc giữa $d$ và pháp tuyến của $(P)$", "luôn bằng $90^\\circ$"], "Định nghĩa góc giữa đường thẳng và mặt phẳng."),
        ("Hình chóp $S.ABCD$ có đáy là hình vuông cạnh $a$, $SA \\perp (ABCD)$ và $SA = a\\sqrt 2$. Góc giữa $SC$ và mặt phẳng $(ABCD)$ bằng", "$45^\\circ$", ["$30^\\circ$", "$60^\\circ$", "$90^\\circ$"], "Hình chiếu của $SC$ là $AC = a\\sqrt 2$; $\\tan\\widehat{SCA} = \\dfrac{SA}{AC} = 1$."),
    ],
    (25, "2/2"): [
        ("Hình chóp $S.ABC$ có $SA \\perp (ABC)$, tam giác $ABC$ vuông tại $B$. Khoảng cách từ $A$ đến mặt phẳng $(SBC)$ bằng độ dài đoạn", "$AH$, với $H$ là hình chiếu vuông góc của $A$ trên $SB$", ["$AB$", "$SA$", "$AH$, với $H$ là hình chiếu vuông góc của $A$ trên $SC$"], "$BC \\perp (SAB)$ nên $(SBC) \\perp (SAB)$; hạ $AH \\perp SB$ thì $AH \\perp (SBC)$."),
        ("Hình lập phương $ABCD.A'B'C'D'$ có cạnh $a$. Khoảng cách giữa hai mặt phẳng $(ABCD)$ và $(A'B'C'D')$ bằng", "$a$", ["$a\\sqrt 2$", "$a\\sqrt 3$", "$\\dfrac{a}{2}$"], "Hai mặt phẳng song song cách nhau bằng độ dài cạnh bên $AA' = a$."),
    ],
    (26, "1/2"): [
        ("Số cách chọn $2$ học sinh từ một nhóm $10$ học sinh là", "$45$", ["$90$", "$20$", "$100$"], "$C_{10}^2 = \\dfrac{10 \\cdot 9}{2} = 45$."),
        ("Số cách xếp $5$ bạn ngồi vào $5$ ghế xếp thành hàng ngang là", "$120$", ["$25$", "$60$", "$5$"], "Số hoán vị $P_5 = 5! = 120$."),
    ],
    (26, "2/2"): [
        ("Gieo một con xúc xắc cân đối, đồng chất. Xác suất xuất hiện mặt có số chấm chẵn là", "$\\dfrac{1}{2}$", ["$\\dfrac{1}{3}$", "$\\dfrac{1}{6}$", "$\\dfrac{2}{3}$"], "Có $3$ kết quả thuận lợi $\\{2;4;6\\}$ trong $6$ kết quả."),
        ("Chọn ngẫu nhiên $2$ học sinh từ $5$ nam và $3$ nữ. Xác suất chọn được $2$ nữ là", "$\\dfrac{3}{28}$", ["$\\dfrac{3}{8}$", "$\\dfrac{5}{14}$", "$\\dfrac{1}{4}$"], "$\\dfrac{C_3^2}{C_8^2} = \\dfrac{3}{28}$."),
    ],
    (27, "1/2"): [
        ("Cặp số nào sau đây là một nghiệm của bất phương trình $2x + y < 4$?", "$(1;1)$", ["$(2;1)$", "$(0;5)$", "$(3;0)$"], "$2 \\cdot 1 + 1 = 3 < 4$; các cặp còn lại cho $5$, $5$, $6$."),
        ("Miền nghiệm của bất phương trình $x + y \\le 2$ là nửa mặt phẳng (kể cả bờ) có bờ là đường thẳng $x + y = 2$ và chứa điểm", "$O(0;0)$", ["$(2;2)$", "$(3;0)$", "$(1;2)$"], "$0 + 0 = 0 \\le 2$ nên miền nghiệm chứa gốc tọa độ."),
    ],
    (27, "2/2"): [
        ("Biểu thức $F = ax + by$ trên miền nghiệm là một đa giác lồi đạt giá trị lớn nhất tại", "một đỉnh của đa giác", ["trung điểm một cạnh", "tâm của đa giác", "gốc tọa độ"], "Giá trị lớn nhất, nhỏ nhất của $F$ đạt tại các đỉnh của miền đa giác."),
        ("Miền nghiệm là tam giác $OAB$ với $O(0;0)$, $A(4;0)$, $B(0;3)$. Giá trị lớn nhất của $F = 2x + 3y$ là", "$9$", ["$8$", "$17$", "$0$"], "$F(O) = 0$, $F(A) = 8$, $F(B) = 9$."),
    ],
    (28, "1/2"): [
        ("Đề thi tốt nghiệp THPT môn Toán từ năm 2025 gồm mấy phần?", "$3$ phần: nhiều lựa chọn, Đúng/Sai, trả lời ngắn", ["$2$ phần: trắc nghiệm và tự luận", "$1$ phần trắc nghiệm nhiều lựa chọn", "$4$ phần"], "Cấu trúc mới: Phần I nhiều lựa chọn, Phần II Đúng/Sai, Phần III trả lời ngắn."),
        ("Ở câu trắc nghiệm Đúng/Sai, học sinh chọn đúng $3$ trong $4$ ý được bao nhiêu điểm?", "$0{,}5$ điểm", ["$0{,}75$ điểm", "$0{,}25$ điểm", "$1$ điểm"], "Thang điểm: đúng 1 ý 0,1; 2 ý 0,25; 3 ý 0,5; 4 ý 1 điểm."),
    ],
    (28, "2/2"): [
        ("Mỗi câu trắc nghiệm trả lời ngắn môn Toán làm đúng được bao nhiêu điểm?", "$0{,}5$ điểm", ["$0{,}25$ điểm", "$1$ điểm", "$0{,}1$ điểm"], "Phần III gồm 6 câu, mỗi câu 0,5 điểm."),
        ("$\\displaystyle\\int_1^e \\dfrac{1}{x}\\,dx$ bằng", "$1$", ["$e$", "$0$", "$e - 1$"], "$\\ln x\\Big|_1^e = 1 - 0 = 1$."),
    ],
    (29, "1/2"): [
        ("Nước chảy vào bể với tốc độ $v(t) = 2t + 1$ (lít/phút). Lượng nước chảy vào bể trong $3$ phút đầu là", "$12$ lít", ["$7$ lít", "$9$ lít", "$10$ lít"], "$\\int_0^3 (2t + 1)\\,dt = (t^2 + t)\\Big|_0^3 = 12$."),
        ("Gửi $100$ triệu đồng, lãi kép $6\\%$/năm. Sau $2$ năm, số tiền cả gốc và lãi là", "$112{,}36$ triệu đồng", ["$112$ triệu đồng", "$106$ triệu đồng", "$136$ triệu đồng"], "$100 \\cdot 1{,}06^2 = 112{,}36$."),
    ],
    (29, "2/2"): [
        ("Hai xạ thủ bắn độc lập, xác suất trúng lần lượt là $0{,}8$ và $0{,}7$. Xác suất cả hai cùng trúng là", "$0{,}56$", ["$1{,}5$", "$0{,}75$", "$0{,}06$"], "Hai biến cố độc lập: $0{,}8 \\cdot 0{,}7 = 0{,}56$."),
        ("Một hộp không nắp dạng hình hộp chữ nhật, đáy hình vuông, thể tích $32$ dm³. Để tốn ít vật liệu nhất, cạnh đáy bằng", "$4$ dm", ["$2$ dm", "$8$ dm", "$\\sqrt{32}$ dm"], "Cạnh đáy $x$, chiều cao $\\dfrac{32}{x^2}$; $S = x^2 + \\dfrac{128}{x}$, $S' = 2x - \\dfrac{128}{x^2} = 0 \\iff x = 4$."),
    ],
    (30, "1/2"): [
        ("Hàm số $y = \\dfrac{x - 1}{x + 1}$", "đồng biến trên từng khoảng $(-\\infty;-1)$ và $(-1;+\\infty)$", ["nghịch biến trên từng khoảng xác định", "đồng biến trên $\\mathbb R$", "có một điểm cực đại"], "$y' = \\dfrac{2}{(x + 1)^2} > 0$ với mọi $x \\ne -1$."),
        ("Trong không gian $Oxyz$, mặt phẳng $(Oxy)$ có phương trình", "$z = 0$", ["$x = 0$", "$y = 0$", "$x + y = 0$"], "Mọi điểm thuộc $(Oxy)$ có cao độ bằng $0$."),
    ],
    (30, "2/2"): [
        ("Cấp số nhân có $u_1 = 2$, công bội $q = 3$. Tổng ba số hạng đầu là", "$26$", ["$18$", "$54$", "$11$"], "$2 + 6 + 18 = 26$."),
        ("Hai biến cố $A$, $B$ độc lập với $P(A) = 0{,}3$, $P(B) = 0{,}5$. Khi đó $P(A \\cap B)$ bằng", "$0{,}15$", ["$0{,}8$", "$0{,}2$", "$0{,}35$"], "$P(A \\cap B) = P(A) \\cdot P(B) = 0{,}15$."),
    ],
}


def secs(s):
    m, x = s.split(":")
    return int(m) * 60 + int(x)


rnd = random.Random(2026)
# Phần bổ sung sau khi khóa đã nhập lên web: xáo phương án riêng để các bài khác giữ nguyên thứ tự đáp án.
LATE = {(21, "2/2")}
lessons = []
for bai, ten, topic, parts in VIDEOS:
    for k, (phan, yt, dur) in enumerate(parts):
        d = secs(dur)
        qs = Q[(bai, phan)]
        assert len(qs) == 2, (bai, phan)
        questions = []
        for j, (text, right, wrong, explain) in enumerate(qs):
            assert len(wrong) == 3 and right not in wrong and len(set(wrong)) == 3, (bai, phan, j)
            opts = [right] + wrong
            (random.Random(f"{bai}-{phan}-{j}") if (bai, phan) in LATE else rnd).shuffle(opts)
            at = round(d * (0.4 if j == 0 else 0.6))
            questions.append({"id": f"q{j + 1}", "at": at, "text": text, "options": opts, "answer": opts.index(right), "explain": explain})
        lessons.append({
            "id": f"toan-ot-b{bai:02d}-p{k + 1}",
            "type": "video", "group": "on-tap", "subjectId": "toan", "topicId": topic,
            "title": f"Bài {bai}. {ten}" + (f" (Phần {phan})" if len(parts) > 1 else ""),
            "status": "published", "order": bai * 10 + k + 1,
            "youtube": yt, "duration": d, "minWatch": 90, "minutes": max(1, round(d / 60)),
            "questions": questions,
        })

out = Path(__file__).resolve().parent.parent / "data" / "khoa-hoc" / "toan-on-tap.json"
out.parent.mkdir(exist_ok=True)
data = {
    "title": "Khóa Ôn tập môn Toán",
    "source": "https://www.youtube.com/@dayhocso8389 – danh sách phát “Ôn thi THPT - môn Toán”",
    "topics": [{"id": k, "subjectId": "toan", "group": "on-tap", "name": v[0], "order": v[1]} for k, v in NEW_TOPICS.items()],
    "lessons": lessons,
}
out.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
keys = [0, 0, 0, 0]
for l in lessons:
    for q in l["questions"]:
        keys[q["answer"]] += 1
print(f"{len(lessons)} bài, {sum(len(l['questions']) for l in lessons)} câu hỏi, đáp án A/B/C/D: {keys} → {out}")
