// Khung Trợ lí AI cạnh bài H5P (bản thử, docs/tro-li-ai.md). Chỉ có trên máy chủ trong nước, cho tài khoản được mở.
// Nghe câu trả lời qua xAPI của trình phát H5P trong khung bài (cùng miền), không sửa gói bài.
import { call, DRIVER } from "../core/backend.js";
import { esc, toast } from "../core/util.js";

export async function attachTutor(el, ctx, lessonId) {
  if (DRIVER !== "vn" || !["admin", "teacher"].includes(ctx.profile.role)) return;
  const frame = el.querySelector("#frame"), player = el.querySelector(".player");
  if (!frame || !player) return;
  const st = await call("aiStatus", { lessonId }).catch(() => null);
  if (!st || !st.on || !frame.isConnected) return;

  player.classList.add("co-tro-li");
  player.insertAdjacentHTML("beforeend", `
    <button class="tl-mo" type="button" aria-expanded="false" aria-controls="troLi">Trợ lí AI</button>
    <aside class="tro-li" id="troLi" aria-label="Trợ lí AI">
      <header><div><b>Trợ lí AI</b> <span class="pill accent">Bản thử</span></div><button class="tl-dong" type="button" aria-label="Thu gọn trợ lí AI">×</button></header>
      <div class="tl-ds" role="log" aria-live="polite"></div>
      <div class="tl-sai hidden"></div>
      <form><label class="hidden" for="tlHoi">Câu hỏi về bài</label>
        <textarea id="tlHoi" rows="2" maxlength="500" placeholder="Hỏi về bài đang học…"></textarea><button class="btn small">Gửi</button></form>
      <p class="small muted">AI có thể sai, không dùng để chấm điểm. Đừng ghi họ tên, số điện thoại. Còn <span class="tl-con">${Number(st.left)}</span> lượt hôm nay.</p>
    </aside>`);
  const box = player.querySelector(".tro-li"), open = player.querySelector(".tl-mo"), list = box.querySelector(".tl-ds"), wrong = box.querySelector(".tl-sai");
  const input = box.querySelector("textarea"), send = box.querySelector("form button");
  const show = on => { player.classList.toggle("tl-an", !on); box.classList.toggle("hien", on); open.classList.remove("moi"); open.setAttribute("aria-expanded", String(on)); };
  open.onclick = () => { show(true); input.focus(); };
  box.querySelector(".tl-dong").onclick = () => { show(false); open.focus(); };

  const add = (cls, text) => { const d = document.createElement("div"); d.className = "tl-tin " + cls; d.textContent = text; list.append(d); list.scrollTop = list.scrollHeight; return d; };
  add("ai", "Chào em. Làm sai câu nào, em bấm “Gợi ý” để mình gợi mở từng bước. Em cũng có thể hỏi về nội dung bài này.");

  let busy = false, last = null;
  async function ask(payload, label) {
    if (busy) return null;
    busy = true; send.disabled = true; wrong.querySelectorAll("button").forEach(b => { b.disabled = true; });
    add("em", label);
    const wait = add("ai cho", "Đang nghĩ…");
    try {
      const r = await call("aiAsk", { lessonId, ...payload });
      wait.classList.remove("cho"); wait.textContent = r.answer;
      const bad = document.createElement("button");
      bad.type = "button"; bad.className = "tl-bao"; bad.textContent = "Báo câu trả lời sai";
      bad.onclick = async () => {
        const reason = prompt("Câu trả lời này sai ở đâu?");
        if (reason === null) return;
        try { await call("aiReport", { id: r.id, reason }); bad.disabled = true; bad.textContent = "Đã báo"; } catch (e) { toast(e.message); }
      };
      wait.append(bad);
      box.querySelector(".tl-con").textContent = r.left;
      return r;
    } catch (e) { wait.className = "tl-tin loi"; wait.textContent = e.message || "Trợ lí AI đang bận, em thử lại sau."; return null; }
    finally { busy = false; send.disabled = false; wrong.querySelectorAll("button").forEach(b => { b.disabled = false; }); list.scrollTop = list.scrollHeight; }
  }
  box.querySelector("form").onsubmit = async e => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || busy) return;
    input.value = "";
    if (!(await ask({ kind: "hoi", text }, text)) && !input.value) input.value = text;
  };
  input.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); box.querySelector("form").requestSubmit(); } };

  function offer(level) {
    const q = last, title = st.questions[q.id];
    wrong.innerHTML = `<span><b>${esc(title)}</b>: chưa đúng.</span><button class="btn small accent" type="button">${level ? "Gợi ý thêm" : "Gợi ý"}</button>`;
    wrong.classList.remove("hidden");
    wrong.querySelector("button").onclick = async () => {
      const r = await ask({ kind: "goi-y", questionId: q.id, response: q.response }, `Gợi ý ${title}`);
      if (last !== q || !r) return;
      if (r.more) offer(r.level); else wrong.classList.add("hidden");
    };
    if (!box.classList.contains("hien")) open.classList.add("moi");
  }
  function onXAPI(ev) {
    const s = ev?.data?.statement, res = s?.result;
    if (!res || !/\/answered$/.test(s.verb?.id || "")) return;
    const id = (/subContentId=([\w-]+)/.exec(s.object?.id || "") || [])[1];
    if (!id || !Object.hasOwn(st.questions, id)) return;
    const right = typeof res.success === "boolean" ? res.success : !!res.score && res.score.raw >= res.score.max;
    if (right) { if (last?.id === id) { last = null; wrong.classList.add("hidden"); } return; }
    last = { id, response: String(res.response ?? "") };
    offer(0);
  }
  // H5P được nạp sau khi khung tải xong; thử lại đến khi có.
  let tries = 0;
  const timer = setInterval(() => {
    if (!frame.isConnected || ++tries > 240) return clearInterval(timer);
    let d = null;
    try { d = frame.contentWindow.H5P?.externalDispatcher; } catch (e) { return clearInterval(timer); }
    if (d) { clearInterval(timer); d.on("xAPI", onXAPI); }
  }, 500);
  show(matchMedia("(min-width: 1100px)").matches);
}
