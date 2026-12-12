// Tệp cấu hình Safe Exam Browser (SEB) cho kì thi (Công văn 8709, Phụ lục IV mục 3b):
// học sinh làm bài trong SEB thì không mở được ứng dụng khác, không chuyển cửa sổ, không dùng màn hình phụ,
// không chạy trong máy ảo, không dùng phần mềm điều khiển từ xa; chỉ truy cập dayhocso.vn và dịch vụ của hệ thống.
// SEB miễn phí, mã nguồn mở (safeexambrowser.org), chạy trên Windows, macOS, iPadOS.
// Hàm thuần (kiểm thử bằng Node: node tools/test-seb.mjs).

const xml = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
function val(v) {
  if (typeof v === "boolean") return v ? "<true/>" : "<false/>";
  if (typeof v === "number") return `<integer>${Math.round(v)}</integer>`;
  if (Array.isArray(v)) return `<array>${v.map(val).join("")}</array>`;
  if (v && typeof v === "object") return `<dict>${Object.entries(v).map(([k, x]) => `<key>${xml(k)}</key>${val(x)}`).join("")}</dict>`;
  return `<string>${xml(v)}</string>`;
}

// Các địa chỉ hệ thống cần truy cập khi làm bài (trang, đăng nhập, cơ sở dữ liệu, chức năng máy chủ, công thức toán).
export const SEB_ALLOW = [
  "dayhocso.vn", "*.dayhocso.vn", "*.googleapis.com", "*.firebaseapp.com", "*.cloudfunctions.net", "*.run.app",
  "www.gstatic.com", "fonts.gstatic.com", "fonts.googleapis.com", "cdn.jsdelivr.net", "cdn.sheetjs.com"
];

export function sebConfig({ startURL = "https://dayhocso.vn/#/tham-gia-ki-thi", quitPasswordHash = "", examName = "" } = {}) {
  const rules = SEB_ALLOW.map(h => ({ active: true, regex: false, expression: h, action: 1 }));
  const s = {
    originatorVersion: "dayhocso.vn", startURL, sendBrowserExamKey: false,
    // Thoát SEB cần mật khẩu của giám thị.
    allowQuit: true, hashedQuitPassword: quitPasswordHash, quitURL: "", quitURLConfirm: true,
    // Chỉ cho truy cập địa chỉ của hệ thống.
    URLFilterEnable: true, URLFilterEnableContentFilter: false, URLFilterRules: rules,
    // Khóa máy khi làm bài.
    browserViewMode: 1, mainBrowserWindowWidth: "100%", mainBrowserWindowHeight: "100%", touchOptimized: false,
    enableRightMouse: false, allowSpellCheck: false, allowDictionaryLookup: false, enablePrintScreen: false, enableAltTab: false,
    enableAltF4: false, enableCtrlEsc: false, enableEsc: false, enableF1: false, enableF3: false, enableF5: true, enableF12: false,
    enableStartMenu: false, enableAltMouseWheel: false, allowVirtualMachine: false, allowDisplayMirroring: false,
    allowedDisplaysMaxNumber: 1, allowedDisplayBuiltin: true, allowScreenSharing: false, allowSiri: false, enableAppSwitcherCheck: true,
    forceAppFolderInstall: false, killExplorerShell: true, monitorProcesses: true, allowSwitchToApplications: false, allowFlashFullscreen: false,
    newBrowserWindowByLinkPolicy: 0, newBrowserWindowByScriptPolicy: 0, enableBrowserWindowToolbar: false, hideBrowserWindowToolbar: true,
    showMenuBar: false, showTaskBar: true, showReloadButton: true, showTime: true, showInputLanguage: true, enableZoomPage: true, enableZoomText: true,
    allowDownUploads: false, allowPDFPlugIn: false, enableJava: false, enablePlugIns: false, allowAudioCapture: false, allowVideoCapture: false,
    browserUserAgentWinDesktopMode: 0, browserWindowTitleSuffix: examName ? ` – ${examName}` : "",
    // Phần mềm điều khiển từ xa, ghi màn hình, nhắn tin bị đóng khi mở SEB (SEB có sẵn danh sách; thêm một số phổ biến ở Việt Nam).
    prohibitedProcesses: ["UltraViewer_Desktop.exe", "UltraViewer_Service.exe", "TeamViewer.exe", "AnyDesk.exe", "Zalo.exe", "Telegram.exe", "Discord.exe", "obs64.exe"]
      .map(p => ({ active: true, currentUser: true, executable: p, originalName: p, os: 1, strongKill: true }))
  };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">${val(s)}</plist>\n`;
}

export async function sha256Hex(text) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}

// Trang đang chạy trong Safe Exam Browser? (SEB thêm "SEB/…" vào User-Agent; máy chủ kiểm tra lại khi vào phòng thi.)
export const inSEB = (ua = (typeof navigator !== "undefined" ? navigator.userAgent : "")) => /\bSEB\//.test(ua) || (typeof window !== "undefined" && !!window.SafeExamBrowser);
