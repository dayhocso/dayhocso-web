// Mã máy: chuỗi ngẫu nhiên lưu trong trình duyệt, không chứa thông tin phần cứng. Dùng khi thi (đổi máy) và khi đăng nhập.
export function deviceId() {
  try {
    let id = localStorage.getItem("dhs-device");
    if (!id) {
      const b = new Uint8Array(12); crypto.getRandomValues(b);
      id = Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
      localStorage.setItem("dhs-device", id);
    }
    return id;
  } catch (e) { return ""; }
}
