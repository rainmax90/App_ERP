# Thiên Sơn ERP – Hướng dẫn (v0.3)

Hệ thống quản trị doanh nghiệp chung cho các phòng ban. Một tài khoản (email), một dữ liệu.
Đã có: khung (đăng nhập, trang chủ, phân quyền, danh mục chung, nhật ký), **phân hệ Ban Thi công** chuyển nguyên từ app BTC v3.1 và **Nhân sự đợt 1** (Hồ sơ, Chấm công & tăng ca, Nghỉ phép & công tác) chuyển từ app HRM V2.0.
Các phân hệ khác hiện "Đang xây dựng". **Chưa đưa lên mạng** – hoàn thiện từng phần trên máy trước.

## 1. Tạo kho dữ liệu Supabase (làm một lần)

1. Vào https://supabase.com, tạo **project mới riêng cho ERP** (không dùng chung project `ban-thi-cong` của BTC), khu vực **Singapore**. Nên dùng gói **Pro** để có sao lưu tự động.
2. **SQL Editor** → chạy lần lượt, mỗi file một lần: `001_core.sql` → `002_construction.sql` → `003_storage.sql` → `004_hr.sql` → `005_storage_hr.sql`.
3. **Authentication → Sign In / Providers**: giữ **Email** bật; **tắt** "Allow new users to sign up" (chỉ Quản trị tạo tài khoản).
4. **Authentication → URL Configuration**: Site URL = địa chỉ web (vd. `https://erp.thiensongroup.org`) để link "Quên mật khẩu" trong email mở đúng trang.
5. **Tạo Quản trị đầu tiên**: Authentication → Users → **Add user** → nhập email + mật khẩu, tích **Auto Confirm User**. Người đầu tiên tự động là Quản trị.
6. **Database → Replication**: bật Realtime cho bảng `audit_log` (để khối "Diễn biến trực tiếp" ở trang chủ tự cập nhật).

## 2. Cài chức năng máy chủ tạo tài khoản

Mở Command Prompt trong thư mục dự án:

```bat
npx supabase@latest login
npx supabase@latest link --project-ref <MÃ PROJECT>
npx supabase@latest functions deploy admin-users
```

`<MÃ PROJECT>` là đoạn chữ trong `https://<MÃ PROJECT>.supabase.co`. Nếu báo cần Docker, thêm `--use-api`.

## 3. Chạy web trên máy

```bat
cd web
copy .env.example .env.local
rem mở .env.local, điền VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY (Supabase → Project Settings → API)
npm install
npm run dev
```

Mở http://localhost:5173, đăng nhập bằng email Quản trị.

## 4. Quy tắc đã cài trong cơ sở dữ liệu

- **Tài khoản**: chỉ bằng email. Không có email thì không tạo được tài khoản. Quản trị tạo ở **Người dùng & phân quyền** (mật khẩu tạm, bắt buộc đổi lần đầu). Quên mật khẩu → link gửi qua email.
- **Phân quyền dạng tích** (giống app BTC): mỗi người có
  - **Dự án được làm việc** – chỉ cần cho phân hệ theo dự án (Thiết kế – BOQ, Thi công, Thanh quyết toán).
  - **Tích theo phân hệ**: Xem · Sửa (thêm, sửa) · Xóa · Duyệt. Tích Sửa / Xóa / Duyệt tự tích Xem; bỏ Xem thì bỏ hết quyền của phân hệ đó.
  - **Quản trị** toàn quyền. Người dùng & phân quyền chỉ Quản trị làm. Không tự bỏ quyền Quản trị của mình.
  - Người **ngừng hoạt động** mất mọi quyền ngay.
  - Quyền chặn ở cơ sở dữ liệu (RLS), không chỉ ẩn nút.
- **Danh mục chung** (Khách hàng & NCC, Dự án, Phòng ban, Đơn vị tính): nhập một nơi, phân hệ khác chọn từ đây. Sửa cần tích Sửa ở "Danh mục chung"; xóa cần tích Xóa. **Chưa phát sinh thì xóa được, đã phát sinh thì không** (ví dụ khách hàng đã gắn dự án `TS-Mas-004` thì không xóa được).
  - Đối tác phải là Khách hàng, Nhà cung cấp hoặc cả hai. Khách hàng có phân loại: CĐT, Tổng thầu, Kiến trúc sư, Đại lý, Khách lẻ.
  - Ai xem được đối tác: người có Xem ở Danh mục chung, Kinh doanh & Đấu thầu, Mua hàng – XNK hoặc Công nợ – Kế toán.
- **Nhật ký**: mọi thay đổi ghi người làm và thời điểm. Không ai sửa / xóa được nhật ký. Xem cần tích Xem ở "Nhật ký hệ thống".

## 4b. Ban Thi công (chuyển từ app BTC v3.1)

- **Cơ sở dữ liệu**: lấy nguyên trạng thái cuối của BTC (migration 001→017): 5 luồng phiếu kho, PO, tài sản & CCDC, quỹ, tiến độ, khóa sổ, đánh số phiếu `12.26-NK-001`, năm tài chính, số dư đầu kỳ. Mọi quy tắc trong `D:\App_quanly_duan\HUONG_DAN.md` mục 4 giữ nguyên.
- **Khác BTC để liên kết hệ thống**:
  - Dùng chung tài khoản, phân quyền, dự án, đơn vị tính, nhật ký với toàn ERP. Phân hệ BTC (Dự án – vị trí – hạng mục, PO, Kho dự án, Tài sản & CCDC, Quỹ, Tiến độ, Báo cáo, Khóa sổ) nằm trong bảng tích ở **Người dùng & phân quyền**, nhóm "Ban Thi công", theo dự án.
  - Danh mục của BTC (vật tư, dự án – vị trí – hạng mục, tổ đội, lý do hủy, danh mục chi phí, kho, ĐVT) nằm ở **Danh mục chung**; menu Thi công vẫn có mục Danh mục trỏ tới đó.
  - Dự án có thêm ô **Khách hàng / CĐT** chọn từ Danh mục chung (ô "Chủ đầu tư" chữ tự do của BTC vẫn giữ làm ghi chú).
  - Xóa dự án chỉ qua quy tắc BTC (chưa phát sinh mới xóa được).
- **Giao diện**: thanh trên cùng ERP + hàng menu đúng như BTC (Tổng quan · Danh mục ▾ · Cấp vật tư (PO) · Kho dự án ▾ 5 luồng · Tài sản & CCDC ▾ · Tiến độ · Quỹ tiền mặt · Báo cáo ▾ · Hệ thống ▾), thanh chọn **Dự án / Năm** như BTC, thanh dưới cùng trên điện thoại. Màn nhập liệu, phím tắt, nhập Excel, in phiếu giữ nguyên.
- **Chưa làm**: chuyển dữ liệu thật từ Supabase `ban-thi-cong` sang ERP (làm ở bước riêng, có kế hoạch duyệt trước).

## 4c. Nhân sự (chuyển từ app HRM V2.0, đợt 1 – chưa có phần lương)

- **Màn hình** (menu Nhân sự): Tổng quan · Hồ sơ nhân viên · Chấm công & tăng ca · Nghỉ phép & công tác · Danh mục ▾ (Chức vụ, Địa điểm làm việc, Tham số phép năm, Phòng ban) · Của tôi. Màn nhập liệu, nhập / xuất Excel, đọc file máy chấm công (BCC Cán bộ, BCC Công nhân "BCC chi tiết NM"), bảng chi tiết ngày, ▾ sắp xếp / lọc cột, phím tắt giữ nguyên như HRM.
- **Quyền** (tích ở Người dùng & phân quyền, nhóm "Hành chính – Nhân sự"):
  | Phân hệ | Xem | Sửa | Xóa | Duyệt |
  |---|---|---|---|---|
  | Hồ sơ nhân viên | danh sách, hợp đồng | thêm / sửa hồ sơ, hợp đồng, chức vụ, nối tài khoản | xóa hồ sơ chưa phát sinh | – |
  | CCCD & ngân hàng | xem CCCD, ảnh CCCD, tài khoản ngân hàng | sửa | – | – |
  | Chấm công & tăng ca | xem kỳ | tạo kỳ, nhập BCC, xóa tăng ca | xóa chấm công, xóa kỳ đang nhập | **khóa kỳ / mở lại** |
  | Nghỉ phép & công tác | xem mọi đơn | lập đơn thay nhân viên | xóa đơn | **duyệt / từ chối** |
- **Khác HRM**: đăng nhập bằng email ERP (không theo CCCD). Hồ sơ nối với tài khoản ở tab **Tài khoản ERP**; người được nối tự xem hồ sơ của mình và gửi / sửa / rút đơn ở **Của tôi** (menu tài khoản góc phải). Phòng ban dùng chung Danh mục chung (nhập Excel gặp phòng ban chưa có thì báo lỗi, không tự tạo). Kỳ công hiện chỉ có Nhập liệu → Đã khóa (bước Kế toán / Giám đốc duyệt thêm ở đợt lương).
- **Quy tắc ở cơ sở dữ liệu**: kỳ đã khóa không sửa / xóa được chấm công; trạng thái kỳ chỉ đổi bằng nút Khóa kỳ / Mở lại; đơn đã duyệt không sửa (chỉ xóa); người duyệt, giờ duyệt tự ghi; hồ sơ đã có chấm công hoặc đơn thì không xóa được (chuyển "Đã nghỉ việc"); CCCD đủ 12 số, không trùng.
- **Chưa làm (đợt Tính lương, cần anh duyệt trước)**: lương cơ bản, lương BHXH, phụ cấp, người phụ thuộc, lịch sử lương, mức lương trên hợp đồng, bảng lương, thuế TNCN, phiếu lương. Chuyển dữ liệu thật từ Supabase của HRM.

## 5. Giao diện và phím tắt

- **Trang chủ** (Phương án 5): dải xanh có ô **Hỏi, tìm hoặc ra lệnh** (Ctrl+K) – hiện tìm phân hệ, đối tác, dự án; trợ lý AI cắm vào đây ở giai đoạn sau. Ô phân hệ xếp theo đơn vị, chỉ hiện phân hệ được tích Xem.
- **3 mẫu màn hình chuẩn**: ① Trang phân hệ ② Danh sách ③ Hồ sơ (thanh trạng thái + nhật ký).
- **Phím tắt** (bộ phím của BTC, dùng chung toàn ERP – `web/src/hotkeys.tsx`): F1 Xem · F2 Sửa · F3 Ghi / Lưu · F4 Tạo mới · F5 Lọc / tìm · F8 Xóa mục đã tích · F10 Khóa / mở sổ · Esc thoát (hỏi nếu chưa ghi) · bảng: ↑ ↓ chọn dòng, Space tích, Enter mở · form: Enter sang ô tiếp theo · Ctrl+K tìm toàn hệ thống. Đang mở hộp thoại thì phím của trang không chạy.

## 6. Kiểm tra quy tắc không cần Supabase

```bat
cd supabase\test
npm install
npm test
```

## 7. Chưa có (giai đoạn sau)

Chuyển dữ liệu thật từ BTC và HRM; Nhân sự đợt 2 – Tính lương (bảng lương, thuế TNCN, phiếu lương); Kinh doanh & Đấu thầu, Thiết kế – BOQ, Thanh quyết toán, Mua hàng, Tổng kho, Nhà máy, Công nợ; Cài đặt trợ lý AI; cảnh báo tự động.

## 8. Phiên bản

| Phiên bản | Ngày | Nội dung |
|---|---|---|
| v0.3.0 | 19/12/2026 | Nhân sự đợt 1 từ HRM V2.0: Hồ sơ nhân viên (thông tin, CCCD & ngân hàng, hợp đồng, nối tài khoản ERP, nhập / xuất Excel), Chấm công & tăng ca (kỳ công, nhập BCC Cán bộ / Công nhân, chi tiết ngày, khóa kỳ), Nghỉ phép & công tác (duyệt / từ chối, phép năm còn lại), Của tôi, Danh mục nhân sự. Migration 004 (bảng + quyền tích hr / hr_private / timesheet / leave), 005 (quyền tải file). Kiểm tra: 54/54 bài cơ sở dữ liệu; 12 màn hình mở không lỗi. |
| v0.2.0 | 19/12/2026 | Ban Thi công: chuyển toàn bộ app BTC v3.1 vào ERP (menu, màn nhập liệu, phím tắt, báo cáo, in phiếu). Migration 002 (cấu trúc + quy tắc BTC 001→017, dữ liệu khởi tạo), 003 (kho ảnh). Phím tắt BTC dùng chung toàn ERP. Danh mục chung gộp danh mục BTC; dự án chọn Khách hàng / CĐT. Kiểm tra: 29/29 bài cơ sở dữ liệu; 30 màn hình mở không lỗi. |
| v0.1.0 | 19/12/2026 | Khung: đăng nhập email, trang chủ Phương án 5, thanh trên cùng, 3 mẫu màn hình, phân quyền tích, Danh mục chung (đối tác, dự án, phòng ban, đơn vị tính), Người dùng & phân quyền, Nhật ký. Migration 001. |
