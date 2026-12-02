window.LESSON = {
  subject: "Toán 12 · Ứng dụng đạo hàm",
  title: "Tính đơn điệu và cực trị của hàm số",
  slides: [
    { type: "content", title: "Mục tiêu bài học", html: String.raw`
      <p>Sau bài này, em có thể:</p>
      <ul>
        <li>Dùng dấu của đạo hàm để xét hàm số đồng biến, nghịch biến.</li>
        <li>Tìm điểm cực đại, cực tiểu của hàm số từ bảng biến thiên.</li>
        <li>Nhận ra cách hỏi về hai nội dung này trong đề thi tốt nghiệp THPT.</li>
      </ul>
      <div class="box">Thời lượng khoảng 15 phút. Sau mỗi phần có câu hỏi chặn: trả lời đúng mới học tiếp.</div>` },
    { type: "content", title: "1. Dấu của đạo hàm và tính đơn điệu", html: String.raw`
      <p>Cho hàm số $y = f(x)$ có đạo hàm trên khoảng $K$.</p>
      <ul>
        <li>Nếu $f'(x) > 0$ với mọi $x \in K$ thì $f$ <b>đồng biến</b> trên $K$.</li>
        <li>Nếu $f'(x) < 0$ với mọi $x \in K$ thì $f$ <b>nghịch biến</b> trên $K$.</li>
      </ul>
      <div class="box warm">Nếu $f'(x) \ge 0$ trên $K$ và $f'(x) = 0$ chỉ tại hữu hạn điểm thì $f$ vẫn đồng biến trên $K$.</div>` },
    { type: "content", title: "2. Các bước xét tính đơn điệu", html: String.raw`
      <ol>
        <li>Tìm tập xác định.</li>
        <li>Tính $f'(x)$, tìm các điểm làm $f'(x) = 0$ hoặc không xác định.</li>
        <li>Lập bảng xét dấu $f'(x)$.</li>
        <li>Kết luận các khoảng đồng biến, nghịch biến.</li>
      </ol>
      <p><b>Ví dụ.</b> $y = x^3 - 3x^2 + 2$. Ta có $y' = 3x^2 - 6x = 3x(x-2)$.</p>
      <table class="t"><tr><th>$x$</th><td>$-\infty$</td><td>$0$</td><td>$2$</td><td>$+\infty$</td></tr>
      <tr><th>$y'$</th><td colspan="2">$+$ &nbsp;&nbsp; $0$</td><td colspan="2">$-$ &nbsp;&nbsp; $0$ &nbsp;&nbsp; $+$</td></tr></table>
      <p>Hàm số đồng biến trên $(-\infty;0)$ và $(2;+\infty)$, nghịch biến trên $(0;2)$.</p>` },
    { type: "quiz", question: String.raw`Hàm số $y = x^3 - 3x^2 + 2$ nghịch biến trên khoảng nào?`,
      options: [String.raw`$(-\infty;0)$`, String.raw`$(0;2)$`, String.raw`$(2;+\infty)$`, String.raw`$(-1;1)$`],
      answer: 1, explain: String.raw`Trên $(0;2)$ ta có $y' = 3x(x-2) < 0$.` },
    { type: "content", title: "3. Cực trị của hàm số", html: String.raw`
      <p>Giả sử $f'$ đổi dấu khi $x$ đi qua $x_0$:</p>
      <ul>
        <li>Từ $+$ sang $-$: $x_0$ là <b>điểm cực đại</b>, $f(x_0)$ là giá trị cực đại.</li>
        <li>Từ $-$ sang $+$: $x_0$ là <b>điểm cực tiểu</b>, $f(x_0)$ là giá trị cực tiểu.</li>
      </ul>
      <p><b>Ví dụ trên:</b> $y'$ đổi dấu từ $+$ sang $-$ tại $x = 0$ nên cực đại $y(0) = 2$; đổi dấu từ $-$ sang $+$ tại $x = 2$ nên cực tiểu $y(2) = -2$.</p>
      <div class="box warm">Chú ý: $f'(x_0) = 0$ nhưng $f'$ không đổi dấu (ví dụ $y = x^3$ tại $x = 0$) thì $x_0$ <b>không</b> phải điểm cực trị.</div>` },
    { type: "quiz", question: String.raw`Hàm số $y = x^4 - 2x^2$ có bao nhiêu điểm cực trị?`,
      options: ["1", "2", "3", "0"], answer: 2,
      explain: String.raw`$y' = 4x(x^2 - 1)$ có 3 nghiệm đơn $0, \pm 1$ và đổi dấu qua cả ba nghiệm.` },
    { type: "content", title: "4. Trong đề thi tốt nghiệp THPT", html: String.raw`
      <p>Hai nội dung này thường xuất hiện ở cả ba phần của đề Toán:</p>
      <ul>
        <li><b>Phần I</b> (nhiều lựa chọn): đọc bảng biến thiên, chọn khoảng đồng biến hoặc số điểm cực trị.</li>
        <li><b>Phần II</b> (Đúng/Sai): bốn mệnh đề về cùng một hàm số – đạo hàm, khoảng đơn điệu, cực đại, giá trị cực tiểu.</li>
        <li><b>Phần III</b> (trả lời ngắn): tính giá trị cực trị hoặc bài toán thực tế tìm giá trị tốt nhất.</li>
      </ul>
      <div class="box">Mẹo Phần II: mỗi ý được chấm riêng, đúng 3/4 ý vẫn được 0,5 điểm – đừng bỏ trống ý nào.</div>` },
    { type: "quiz", question: String.raw`Giá trị cực tiểu của hàm số $y = x^3 - 3x + 1$ bằng bao nhiêu?`,
      options: ["$3$", "$1$", "$-1$", "$-3$"], answer: 2,
      explain: String.raw`$y' = 3x^2 - 3$, đổi dấu từ $-$ sang $+$ tại $x = 1$; $y(1) = -1$.` },
    { type: "content", title: "Tổng kết", html: String.raw`
      <ul>
        <li>$f' > 0$: đồng biến; $f' < 0$: nghịch biến.</li>
        <li>$f'$ đổi dấu $+ \to -$: cực đại; $- \to +$: cực tiểu.</li>
        <li>Luôn lập bảng xét dấu trước khi kết luận.</li>
      </ul>
      <div class="box">Em đã hoàn thành bài. Quay lại trang chuyên đề và bấm <b>Tự đánh giá chuyên đề</b> để luyện thêm.</div>` }
  ]
};
