# dayhocso.vn – Nền tảng Dạy học số

Ôn luyện, kiểm tra – đánh giá cho trường phổ thông. "Dạy mọi nơi – Học mọi lúc".

Nền tảng chia 4 khối: **ÔN LUYỆN**, **KIỂM TRA – ĐÁNH GIÁ**, **HỌC LIỆU**, **QUẢN TRỊ**. Mỗi khối có thư mục mã riêng trong `src/` và `functions/src/`.

## Tài liệu

| Tệp | Nội dung |
| --- | --- |
| [docs/kien-truc.md](docs/kien-truc.md) | 4 khối, cấu trúc thư mục, đường dẫn |
| [docs/chuc-nang.md](docs/chuc-nang.md) | Mô tả chi tiết chức năng |
| [docs/phan-quyen.md](docs/phan-quyen.md) | Tài khoản 4 cấp, phạm vi xem, hạn mức |
| [docs/cv-8709.md](docs/cv-8709.md) | Kiểm tra, đánh giá trên máy tính theo CV 8709 |
| [docs/noi-dung.md](docs/noi-dung.md) | Khóa học, nội dung trên Google Drive |
| [docs/tang-du-lieu.md](docs/tang-du-lieu.md) | Tầng dữ liệu: hợp đồng, bộ kết nối Firebase và bộ nhớ |
| [docs/chuyen-may-chu.md](docs/chuyen-may-chu.md) | Phương án chuyển về máy chủ trong nước, xuất/nạp dữ liệu |
| [docs/may-chu-trong-nuoc.md](docs/may-chu-trong-nuoc.md) | Máy chủ Node.js + PostgreSQL thay Firebase: cài đặt, kiểm thử, ngày chuyển |
| [docs/trien-khai.md](docs/trien-khai.md) | Triển khai, quy tắc Firestore, cập nhật phiên bản |
| [data/README.md](data/README.md) | Định dạng dữ liệu |

## Kiểm thử

```
for f in tools/test-*.mjs; do node "$f"; done
```

`test-chat-luong.mjs` và `test-xuat-word.mjs` cần bản sao ngân hàng câu hỏi ở `bank-private/` (không đưa lên GitHub) nên chỉ chạy trên máy có bản sao.

## Cập nhật giao diện

Mỗi lần đẩy mã, tăng `VERSION` trong `src/app.js` (và `?v=` của `app.css` trong `index.html`).
