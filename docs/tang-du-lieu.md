# Tầng dữ liệu

Mọi trang giao diện chỉ dùng các tên do `src/core/backend.js` xuất ra. Không tệp nào khác được nạp thư viện Firebase (kiểm thử `tools/test-tang-du-lieu.mjs` chặn việc này trên GitHub Actions). Khi chuyển máy chủ, chỉ cần viết một bộ kết nối mới đúng hợp đồng dưới đây; giao diện giữ nguyên.

## Bộ kết nối

| Tệp | Dùng khi | Ghi chú |
| --- | --- | --- |
| `src/core/driver-firebase.js` | Bản thật, bản thử (mặc định) | Firebase Web SDK 10.12 |
| `src/core/driver-memory.js` | Kiểm thử; chạy thử không cần mạng | Bật bằng `?driver=memory` (chỉ trên localhost, dayhocso-dev). Nạp `data/mau/du-lieu-thu.json`; tài khoản `qt`, `so`, `ht`, `gv`, `hs1`, mật khẩu `thu12345` |
| `src/core/driver-vn.js` | Máy chủ trong nước (`server/`) | Bật theo tên miền trong `VN_HOSTS` (backend.js) hoặc `?driver=vn` trên bản thử; `onSnapshot` hỏi lại 4 giây/lần |

## Hợp đồng

Hợp đồng là tập con nhỏ của Firestore mà giao diện đang thực dùng (đếm 12/2026):

| Nhóm | Tên | Giao diện dùng |
| --- | --- | --- |
| Tham chiếu | `db`, `doc(db, ...đường dẫn)`, `doc(collectionRef)` (id tự sinh), `collection(db, ...)`, `collection(docRef, tên)` | `ref.id`, `ref.path` |
| Truy vấn | `query(ref, ...điều kiện)`, `where(trường, "==" \| "in", giá trị)`, `orderBy(trường, "asc"\|"desc")`, `limit(n)`, `startAfter(docSnap)` | chỉ `==` và `in` (bộ nhớ hỗ trợ thêm `!=`, `<`, `<=`, `>`, `>=`, `array-contains`) |
| Đọc | `getDoc(ref)` → `{ id, exists(), data(), ref }`; `getDocs(q)` → `{ docs, size, empty, forEach }` | 15 + 44 chỗ |
| Ghi | `setDoc(ref, data, { merge })`, `updateDoc(ref, data)` (khóa có dấu chấm = trường lồng), `addDoc(collRef, data)`, `deleteDoc(ref)`, `writeBatch(db)` → `set/update/delete/commit` | lỗi khi `updateDoc` tài liệu chưa có |
| Theo dõi | `onSnapshot(docRef \| query, next, error)` → hàm hủy | coi thi, vào phòng thi |
| Thời điểm | `serverTimestamp()`, `Timestamp` có `.seconds`, `.toMillis()`, `.toDate()`, `Timestamp.fromDate()`, `Timestamp.now()` | |
| Đăng nhập | `auth.currentUser`, `onAuthStateChanged(auth, cb)`, `login(tên, mật khẩu)`, `logout()`, `loginGoogle()`, `hasPendingGoogle()`, `linkPendingGoogle(user)`, `changePassword(cũ, mới)`, `updatePassword(user, mới)` | `user.uid`, `user.email`, `user.providerData[].providerId`, `user.metadata.creationTime/lastSignInTime`, `user.delete()` |
| Hàm máy chủ | `call(tên, dữ liệu)` → kết quả | 34 hàm (xem `functions/src/`) |

Bộ kết nối mới phải đạt toàn bộ `tools/test-tang-du-lieu.mjs` (đổi phần 2 sang bộ kết nối đó) và chạy 105 trang của kiểm thử giao diện không lỗi.

## Quyền truy cập

Trên Firebase, quyền đọc ghi do `firebase/firestore.rules` kiểm tra. Máy chủ trong nước phải kiểm tra lại đúng các quy tắc này ở phía máy chủ trước khi trả dữ liệu hay ghi; trình duyệt không bao giờ được tin cậy. Xem `docs/chuyen-may-chu.md`.
