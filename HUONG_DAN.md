# Thiên Sơn ERP – Hướng dẫn (v0.4)

Hệ thống quản trị doanh nghiệp chung cho các phòng ban. Một tài khoản (email), một dữ liệu.
Đã có đủ các phân hệ: khung (đăng nhập, trang chủ, phân quyền, danh mục chung, nhật ký) · **Ban Thi công** (chuyển nguyên từ app BTC v3.1) · **Nhân sự** (Hồ sơ, Chấm công, Nghỉ phép từ HRM V2.0 + **Tính lương**) · **Kinh doanh & Đấu thầu** · **Thiết kế – BOQ** · **Thanh quyết toán** · **Mua hàng – XNK** · **Tổng kho** · **Nhà máy** · **Công nợ – Kế toán** (nhập Excel từ app kế toán) · **Trợ lý AI**.
**Chưa đưa lên mạng** – chạy thử trên máy. **Không chuyển dữ liệu cũ** từ app BTC / HRM: khi đưa vào dùng, nhập mới từ đầu trên ERP (danh mục, số dư đầu kỳ kho dự án, hồ sơ nhân viên).

## 1. Tạo kho dữ liệu Supabase (làm một lần)

1. Vào https://supabase.com, tạo **project mới riêng cho ERP** (không dùng chung project `ban-thi-cong` của BTC), khu vực **Singapore**. Nên dùng gói **Pro** để có sao lưu tự động.
2. **SQL Editor** → chạy lần lượt, mỗi file một lần, đúng thứ tự số: `001_core` → `002_construction` → `003_storage` → `004_hr` → `005_storage_hr` → `006_permissions_fix` → `007_business` → `008_finance` → `009_ai` → `010_payroll`.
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
npx supabase@latest functions deploy ai-assistant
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
- **Lưu phân quyền một lần**: họ tên, phòng ban, dấu tích, dự án ghi trong một giao dịch (hàm `set_user_access`) – lỗi giữa chừng thì không đổi gì.
- **Phân quyền dạng tích** (giống app BTC): mỗi người có
  - **Dự án được làm việc** – chỉ cần cho phân hệ theo dự án (Thiết kế – BOQ, Thi công, Thanh quyết toán).
  - **Tích theo phân hệ**: Xem · Sửa (thêm, sửa) · Xóa · Duyệt. Tích Sửa / Xóa / Duyệt tự tích Xem; bỏ Xem thì bỏ hết quyền của phân hệ đó.
  - **Quản trị** toàn quyền. Người dùng & phân quyền chỉ Quản trị làm. Không tự bỏ quyền Quản trị / tự ngừng hoạt động; luôn phải còn ít nhất một Quản trị đang hoạt động (chặn ở cơ sở dữ liệu).
  - Người **ngừng hoạt động** mất mọi quyền ngay.
  - Quyền chặn ở cơ sở dữ liệu (RLS), không chỉ ẩn nút.
- **Danh mục chung**: nhập một nơi, phân hệ khác chọn từ đây. Hai mã quyền:
  - "Danh mục chung" (`catalog`): Khách hàng & NCC, Phòng ban.
  - "Danh mục vật tư, ĐVT, tổ đội, chi phí" (`item`): vật tư / đá (loại VT, CCDC, TS, **TP – thành phẩm / hàng hóa**), đơn vị tính, tổ đội, lý do hủy, danh mục chi phí. Cán bộ công trường thêm mã vật tư mà không phải mở quyền khách hàng / NCC.
  - Sửa cần tích Sửa; xóa cần tích Xóa. **Chưa phát sinh thì xóa được, đã phát sinh thì không** (ví dụ khách hàng đã gắn dự án `TS-Mas-004` thì không xóa được).
  - Đối tác phải là Khách hàng, Nhà cung cấp hoặc cả hai. Khách hàng có phân loại: CĐT, Tổng thầu, Kiến trúc sư, Đại lý, Khách lẻ.
  - Ai xem được đối tác: người có Xem ở Danh mục chung, Kinh doanh & Đấu thầu, Mua hàng – XNK hoặc Công nợ – Kế toán.
- **Nhật ký**: mọi thay đổi ghi người làm và thời điểm. Không ai sửa / xóa được nhật ký. Xem cần tích riêng **"Nhật ký hệ thống" (`audit`)** – nhật ký chứa thay đổi của mọi phân hệ (kể cả hồ sơ nhân sự) nên chỉ tích cho Quản trị / người kiểm soát. Tích "Cài đặt thi công" (`system`: đánh số phiếu, số dư đầu kỳ) **không** còn đọc được nhật ký (sửa ở v0.4).

## 4b. Ban Thi công (chuyển từ app BTC v3.1)

- **Cơ sở dữ liệu**: lấy nguyên trạng thái cuối của BTC (migration 001→017): 5 luồng phiếu kho, PO, tài sản & CCDC, quỹ, tiến độ, khóa sổ, đánh số phiếu `12.26-NK-001`, năm tài chính, số dư đầu kỳ. Mọi quy tắc trong `D:\App_quanly_duan\HUONG_DAN.md` mục 4 giữ nguyên.
- **Khác BTC để liên kết hệ thống**:
  - Dùng chung tài khoản, phân quyền, dự án, đơn vị tính, nhật ký với toàn ERP. Phân hệ BTC (Dự án – vị trí – hạng mục, PO, Kho dự án, Tài sản & CCDC, Quỹ, Tiến độ, Báo cáo, Khóa sổ) nằm trong bảng tích ở **Người dùng & phân quyền**, nhóm "Ban Thi công", theo dự án.
  - Danh mục của BTC (vật tư, dự án – vị trí – hạng mục, tổ đội, lý do hủy, danh mục chi phí, kho, ĐVT) nằm ở **Danh mục chung** (quyền `item` / `zone`); menu Thi công vẫn có mục Danh mục trỏ tới đó. Màn Danh mục vật tư không bắt chọn dự án.
  - "Hệ thống" của BTC đổi tên **"Cài đặt thi công"** (mã `system`, theo dự án): Số dư đầu kỳ, Đánh số phiếu.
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
  | Chấm công & tăng ca | xem kỳ | tạo kỳ, nhập BCC, sửa tăng ca | xóa chấm công, xóa tăng ca, xóa kỳ đang nhập | **khóa kỳ / mở lại** |
  | Tính lương | bảng lương, lương nhân viên | nhập lương, tính bảng lương, thưởng / tạm ứng | xóa mức lương | **khóa / mở bảng lương** |
  | Nghỉ phép & công tác | xem mọi đơn | lập đơn thay nhân viên | xóa đơn | **duyệt / từ chối** |
- **Khác HRM**: đăng nhập bằng email ERP (không theo CCCD). Hồ sơ nối với tài khoản ở tab **Tài khoản ERP**; người được nối tự xem hồ sơ của mình và gửi / sửa / rút đơn ở **Của tôi** (menu tài khoản góc phải). Phòng ban dùng chung Danh mục chung (nhập Excel gặp phòng ban chưa có thì báo lỗi, không tự tạo). Kỳ công hiện chỉ có Nhập liệu → Đã khóa (bước Kế toán / Giám đốc duyệt thêm ở đợt lương).
- **Quy tắc ở cơ sở dữ liệu**: kỳ đã khóa không sửa / xóa được chấm công; trạng thái kỳ chỉ đổi bằng nút Khóa kỳ / Mở lại; đơn đã duyệt không sửa (chỉ xóa); người duyệt, giờ duyệt tự ghi; hồ sơ đã có chấm công hoặc đơn thì không xóa được (chuyển "Đã nghỉ việc"); CCCD đủ 12 số, không trùng.

## 4d. Tính lương (Nhân sự đợt 2 – v0.4)

- **Màn hình** (menu Nhân sự → Tính lương): Bảng lương theo kỳ · Lương nhân viên (lịch sử theo ngày hiệu lực) · Tham số lương, bảo hiểm, thuế. Nhân viên xem **Phiếu lương** của mình (Của tôi) khi bảng lương đã khóa.
- **Quy trình**: Chấm công khóa kỳ → Tính lương → nhập thưởng / tạm ứng / khấu trừ (bấm vào dòng) → Khóa bảng lương (tích Duyệt) → xuất Excel cho kế toán.
- **Cách tính** (một nơi: hàm `payroll_calc` trong `010_payroll.sql`):
  - Ngày công hưởng lương = công thực tế + nghỉ lễ + phép năm + công tác. Lương thời gian = lương cơ bản × ngày công / công định mức (làm tròn đồng). Phụ cấp tính theo tỷ lệ ngày công.
  - Tăng ca: giờ CBNV (giờ thực) × đơn giá giờ × 150%; giờ CN, HCĐ (file máy chấm công đã nhân hệ số) × đơn giá giờ. Đơn giá giờ = lương cơ bản / công định mức / 8. Phần trả cao hơn giờ thường không tính thuế.
  - Bảo hiểm NLĐ 10,5% (BHXH 8 · BHYT 1,5 · BHTN 1), DN 21,5% (BHXH 17,5 · BHYT 3 · BHTN 1) + KPCĐ 2%. Trần BHXH, BHYT 20 × lương cơ sở (46.800.000 đ); BHTN 20 × lương tối thiểu vùng. Thử việc không trích.
  - Thuế TNCN 2026: giảm trừ 15.500.000 đ bản thân, 6.200.000 đ / người phụ thuộc; biểu 5 bậc: đến 10 tr 5% · 10–30 tr 10% · 30–60 tr 20% · 60–100 tr 30% · trên 100 tr 35%.
  - Ví dụ: lương 20 tr, 26/26 công, PC 1 tr + PC không thuế 0,73 tr, 10 giờ tăng ca CBNV, không người phụ thuộc → tổng thu nhập 23.172.308 · BH 2.100.000 · thuế 218.077 · thực lĩnh 20.854.231 đ.
- **Đổi luật**: thêm dòng mới ở Tham số (cùng mã, ngày hiệu lực mới); biểu thuế ở bảng `hr_tax_brackets`. Không sửa code.

## 4e. Khung chứng từ dùng chung (các phân hệ mới)

Mọi chứng từ mới (báo giá, BOQ, hợp đồng, đề nghị thanh toán, đơn mua, phiếu Tổng kho, lệnh sản xuất…) dùng chung **một khuôn**:
- **Số tự động** `TIỀN TỐ-YYMM-0001` (vd. `BG-2612-0001`, phiếu kho theo loại `NM-2612-0001`). Không đổi được số.
- **Trạng thái**: chỉ **Nháp** mới sửa / xóa được. Chuyển trạng thái bằng nút trên form; bước cần **Duyệt** ghi rõ dưới đây. Ai, lúc nào chuyển ghi ở Nhật ký.
- **Dòng chi tiết**: thành tiền = làm tròn (khối lượng × đơn giá) từng dòng rồi cộng. Nhập / xuất dòng bằng Excel (tiêu đề cột đúng tên cột trên bảng; cột danh mục ghi mã hoặc tên).
- **Phím**: F2 Sửa · F3 Ghi · F4 Tạo mới · F8 Xóa · Esc về danh sách · Enter sang ô tiếp theo (ô cuối = thêm dòng). Danh sách: ↑ ↓ Enter, F5 tìm, chip lọc trạng thái, Xuất Excel.
- Khai báo ở `web/src/docs/defs.tsx` (giao diện) + `doc_types` trong `007_business.sql` (quy tắc). Thêm chứng từ mới = thêm khai báo, không viết màn hình mới.

| Phân hệ (mã quyền) | Chứng từ | Sửa | Cần **Duyệt** |
|---|---|---|---|
| Kinh doanh & Đấu thầu (`sales`) | Dự án tiềm năng (giai đoạn Tiếp cận → Thắng / Thua), nhật ký chăm sóc, người liên hệ, báo giá / hồ sơ dự thầu | lập, sửa | gửi báo giá, chốt thắng / thua; **tạo dự án thi công** khi thắng (gắn CĐT) |
| Thiết kế – BOQ (`design`, theo dự án) | BOQ theo dự án, nhiều lần | lập | duyệt BOQ, mở lại, đánh dấu đã thay thế |
| Thanh quyết toán (`settlement`, theo dự án) | Hợp đồng CĐT (lấy dòng từ BOQ đã duyệt), nghiệm thu – đề nghị thanh toán từng đợt (lấy KL còn lại, lũy kế theo hợp đồng; đợt cuối = quyết toán), thanh toán tổ đội | lập, gửi CĐT | HĐ hiệu lực / đóng; CĐT xác nhận (nhập giá trị, thu hồi tạm ứng, giữ lại BH); đã thu / đã chi |
| Mua hàng – XNK (`purchase`) | Đơn mua trong nước / nhập khẩu (nguyên tệ, tỷ giá), lô hàng nhập khẩu (B/L, container, tờ khai, chi phí) | lập | duyệt đơn, đặt NCC, hoàn thành, hủy đơn đã duyệt |
| Tổng kho (`warehouse`) | Phiếu: nhập mua (theo đơn), nhập TP sản xuất, nhập trả lại, xuất cho dự án (theo PO cấp vật tư BTC), xuất cho SX, xuất bán, xuất hủy, chuyển kho, kiểm kê | lập, **ghi sổ** | **bỏ ghi sổ** |
| Nhà máy (`factory`) | Lệnh sản xuất, sản lượng theo ca – công đoạn (đạt / hỏng) | lập, ghi sản lượng | phát lệnh, mở lại lệnh đã xong |

- **Tổng kho** chỉ quản lý **số lượng** (số lô / kiện, số tấm); giá vốn tính ở app kế toán. Ghi sổ không cho tồn âm theo kho + mã + số lô; bỏ ghi sổ làm tồn âm cũng bị chặn. Báo cáo: Tồn kho & thẻ kho.
- **Xem chéo (chỉ đọc)** để làm việc nối tiếp: thủ kho thấy đơn mua đã duyệt, PO cấp vật tư đã gửi Tổng kho, lệnh SX đã phát; mua hàng thấy phiếu nhập theo đơn của mình; nhà máy thấy phiếu kho theo lệnh SX.
- **Nối giữa các phân hệ**: Dự án tiềm năng → báo giá → (thắng) dự án thi công → BOQ → hợp đồng CĐT → đề nghị thanh toán. Đơn mua → phiếu nhập kho (lấy hàng còn thiếu) → tiến độ nhận hàng. Lệnh SX → phiếu xuất nguyên liệu / nhập thành phẩm. PO cấp vật tư BTC → phiếu xuất cho dự án.

## 4f. Công nợ – Kế toán (nhập Excel từ app kế toán)

- App kế toán riêng là **sổ chính thức**; ERP chỉ **nhập dữ liệu** để xem báo cáo quản trị, không hạch toán.
- Theo **Thông tư 99/2025/TT-BTC** (hiệu lực 01/01/2026, thay Thông tư 200/2014): hệ thống tài khoản **nhập từ app kế toán** (không gõ sẵn) để khớp tài khoản chi tiết công ty dùng; định khoản kép Nợ = Có; chỉ hạch toán tài khoản chi tiết; số dư đầu năm Nợ = Có; tài khoản theo dõi đối tượng (131, 331, 141…) trình bày số dư hai bên theo từng đối tượng.
- **Nhập** (Công nợ – Kế toán → Nhập từ Excel, có file mẫu): ① Danh mục tài khoản → ② Số dư đầu năm → ③ Bút toán (nên theo tháng). Trước khi ghi hệ thống kiểm tra và liệt kê dòng lỗi; còn lỗi thì không ghi. Nhập lại một khoảng ngày = **thay** toàn bộ bút toán khoảng đó (một giao dịch).
- **Báo cáo**: Bảng cân đối số phát sinh (cấp 1 / 2 / chi tiết) · Sổ chi tiết tài khoản (lọc đối tượng) · Tổng hợp công nợ theo đối tượng · Chi phí – doanh thu theo công trình (Nợ 621, 622, 623, 627; doanh thu 511; giá vốn 632; bỏ bút toán kết chuyển 911) · Trang tổng quan: tiền, phải thu, phải trả, doanh thu năm.
- **Mã đối tượng / công trình** nên trùng mã ở ERP (khách hàng `KH-001`, dự án `TS-Mas-004`) để hiện tên và nối với phân hệ khác.
- Quyền `finance`: Xem báo cáo · Sửa nhập file · Xóa lần nhập.

## 4g. Trợ lý AI

- Quản trị vào **Trợ lý AI** → chọn nhà cung cấp (Gemini / ChatGPT / Claude), ghi tên model, dán khóa API, bật. Khóa gửi thẳng lên máy chủ (Edge Function `ai-assistant`), web không đọc lại được. Gemini có gói miễn phí giới hạn lượt.
- Người có tích Xem ở "Trợ lý AI" hỏi đáp cách dùng phần mềm, quy trình. Ô **Hỏi, tìm hoặc ra lệnh** (Ctrl+K) có thêm dòng "Hỏi trợ lý AI". Trợ lý **không đọc dữ liệu ERP** ở giai đoạn này.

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

Trợ lý AI đọc dữ liệu ERP (cần duyệt phạm vi dữ liệu); gửi cảnh báo qua email / Zalo.

## 7c. In chứng từ, việc cần xử lý (v0.4.1)

- **In**: nút **In** trên form báo giá / hồ sơ dự thầu, BOQ, hợp đồng CĐT (phụ lục khối lượng – đơn giá), đề nghị thanh toán / quyết toán, thanh toán tổ đội, đơn đặt hàng, lệnh sản xuất, phiếu Tổng kho. Phiếu nhập / xuất Tổng kho theo mẫu **01-VT / 02-VT** (Thông tư 99/2025/TT-BTC); chứng từ khác là mẫu nội bộ, có thuế GTGT, tổng cộng, số tiền bằng chữ, chỗ ký. Tên công ty in ở đầu trang lấy từ `VITE_COMPANY_NAME` (để trống = tên đầy đủ của công ty). Kế toán / pháp chế xác nhận mẫu trước khi dùng chính thức.
- **Việc cần xử lý** (trang chủ): mỗi người thấy việc thuộc quyền mình – đơn nghỉ chờ duyệt, đơn mua chờ duyệt, lệnh SX chờ phát lệnh, thanh toán tổ đội chờ duyệt, đề nghị thanh toán chờ CĐT, hợp đồng CĐT đến hạn trong 30 ngày, phiếu Tổng kho nháp, PO cấp vật tư chờ Tổng kho, đơn mua quá ngày về, lô hàng chờ thông quan, việc chăm sóc khách đến hạn, HĐLĐ hết hạn trong 30 ngày, bảng lương chờ khóa. Bấm vào dòng để mở danh sách đã lọc.


## 7b. Giả định đã được anh duyệt (20/12/2026)

- Tính lương: ngày công hưởng lương = công thực tế + lễ + phép + công tác (chưa tính **công khoán** của công nhân); hệ số tăng ca CBNV 150%; hệ số bình quân tăng ca CN / HCĐ 150% chỉ dùng để tách phần miễn thuế; lương tối thiểu vùng I (5.310.000 đ). Lao động hợp đồng dưới 3 tháng (khấu trừ 10%) chưa có.
- Kế toán: báo cáo công trình lấy đầu tài khoản 621 / 622 / 623 / 627 / 511 / 632 – nếu app kế toán dùng tài khoản chi tiết khác cho công trình thì báo để chỉnh.
- Tổng kho: Tổng kho = kho loại "central" (Tổng kho nhà máy có sẵn; thêm kho ở Danh mục khác → Kho, chỉ Quản trị).

## 8. Phiên bản

| Phiên bản | Ngày | Nội dung |
|---|---|---|
| v0.4.2 | 20/12/2026 | Quyết định **không chuyển dữ liệu cũ** từ BTC / HRM – bắt đầu nhập mới trên ERP. Bỏ công cụ `tools/migrate` và hướng dẫn chuyển dữ liệu. |
| v0.4.1 | 20/12/2026 | Duyệt 3 giả định (mục 7b). Mẫu in cho chứng từ mới (01-VT / 02-VT cho phiếu Tổng kho). Khối "Việc cần xử lý" ở trang chủ theo quyền. Công cụ chuyển dữ liệu BTC → ERP (giữ mật khẩu, mã, số phiếu, nhật ký), HRM → ERP, ảnh đính kèm (`tools/migrate`, mục 9). Kiểm tra: chuyển thử trên Postgres thật (BTC mẫu → ERP: tồn kho khớp, đăng nhập thủ kho được, số phiếu nối tiếp 12.26-NK-002; HRM mẫu → ERP: phòng ban khớp theo tên); 100/100 bài CSDL. |
| v0.4.0 | 20/12/2026 | **Đủ các phân hệ.** Sửa phân quyền sau rà soát (006): Nhật ký tách quyền `audit`, Danh mục vật tư tách quyền `item`, chặn tự bỏ / bỏ hết Quản trị ở DB, lưu phân quyền một giao dịch; xóa tăng ca cần tích Xóa (sửa tài liệu cho khớp). Khung chứng từ dùng chung (007) + Kinh doanh & Đấu thầu, Thiết kế – BOQ, Thanh quyết toán, Mua hàng – XNK, Tổng kho, Nhà máy. Công nợ – Kế toán nhập Excel theo TT99/2025 (008). Trợ lý AI (009 + Edge Function `ai-assistant`). Tính lương (010). Web tải theo màn hình (gói ban đầu ~390 KB nén, thư viện Excel chỉ tải khi dùng); sửa ngày mặc định lệch giờ quốc tế; ô khối lượng nhập 1.234,56. Kiểm tra: 100/100 bài CSDL; 81 màn hình mở thử, không lỗi; thử luồng tạo báo giá và nhập Excel kế toán. |
| v0.3.0 | 19/12/2026 | Nhân sự đợt 1 từ HRM V2.0: Hồ sơ nhân viên (thông tin, CCCD & ngân hàng, hợp đồng, nối tài khoản ERP, nhập / xuất Excel), Chấm công & tăng ca (kỳ công, nhập BCC Cán bộ / Công nhân, chi tiết ngày, khóa kỳ), Nghỉ phép & công tác (duyệt / từ chối, phép năm còn lại), Của tôi, Danh mục nhân sự. Migration 004 (bảng + quyền tích hr / hr_private / timesheet / leave), 005 (quyền tải file). Kiểm tra: 54/54 bài cơ sở dữ liệu; 12 màn hình mở không lỗi. |
| v0.2.0 | 19/12/2026 | Ban Thi công: chuyển toàn bộ app BTC v3.1 vào ERP (menu, màn nhập liệu, phím tắt, báo cáo, in phiếu). Migration 002 (cấu trúc + quy tắc BTC 001→017, dữ liệu khởi tạo), 003 (kho ảnh). Phím tắt BTC dùng chung toàn ERP. Danh mục chung gộp danh mục BTC; dự án chọn Khách hàng / CĐT. Kiểm tra: 29/29 bài cơ sở dữ liệu; 30 màn hình mở không lỗi. |
| v0.1.0 | 19/12/2026 | Khung: đăng nhập email, trang chủ Phương án 5, thanh trên cùng, 3 mẫu màn hình, phân quyền tích, Danh mục chung (đối tác, dự án, phòng ban, đơn vị tính), Người dùng & phân quyền, Nhật ký. Migration 001. |
