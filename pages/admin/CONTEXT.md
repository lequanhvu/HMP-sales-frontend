# CONTEXT.md — Phân Hệ Quản Trị Hệ Thống (Admin Portal)

> **Mô đun**: `pages/admin/`  
> **Phiên làm việc**: #6 | **Ngày tạo**: 2026-11-22 | **Tác giả**: @antigravity  
> **Công nghệ**: HTML5, CSS3 (BEM), Modern ES6 Modules, SVG Data Visualization, Spring Boot 4 REST API.

---

## 1. Mục Đích & Bối Cảnh Nghiệp Vụ
Phân hệ Quản trị Hệ thống (`pages/admin/`) dành riêng cho Quản trị viên (`ADMIN`), cung cấp góc nhìn toàn diện về sức khỏe hệ thống, số lượng người dùng, quy mô danh mục sản phẩm, hiệu năng luồng xử lý đơn hàng và xu hướng doanh thu tổng thể của công ty HMP (Tôn Việt).

---

## 2. Thiết Kế Giao Diện & Các Trang Trong Phân Hệ (`pages/admin/`)
- **Bố cục chung (Không Sidebar, đồng bộ Header/Footer Khách hàng)**:
  - **Header riêng (`pages/components/admin/header.html`)**: Nạp qua `#site-header` (`data-role="admin"`), chứa logo HMP, menu điều hướng riêng cho Admin (Tổng quan, Đơn hàng, Sản phẩm, Danh mục, Người dùng, Nhật ký), icon Cài đặt (bánh răng cưa) sát bên icon Thông báo, và dropdown tài khoản Admin đồng bộ với Khách hàng (có nút Đăng xuất).
  - **Footer chung (`pages/components/common/footer.html`)**: Nạp qua `#site-footer`.
- **Trang Tổng Quan (`dashboard.html`)**: Banner xanh sử dụng `assets/images/manger/banner-user.png`, Breadcrumb, 4 Metric Cards, và 2 biểu đồ SVG.
- **Trang Quản Lý Sản Phẩm (`products.html` & `product-detail.html`)**:
  - `products.html`: Banner xanh đồng bộ `users.html` (`banner-user.png` + nút `+ Thêm sản phẩm`) và 3 thẻ thống kê (*Tổng sản phẩm*, *Sản phẩm đang bị khóa*, *Sản phẩm nổi bật*); cây danh mục lấy toàn bộ sản phẩm của cả danh mục cha/ông/cụ (`findAllDescendantIds`); cụm nút *Sửa / Khóa / Xóa* có icon SVG + bộ màu chuẩn (`#EFF6FF`, `#FFFBEB`, `#FEF2F2`) đồng bộ cả thẻ sản phẩm lẫn thanh công cụ Danh mục bên trái (Box view: 3 nút nằm trên nút *Xem chi tiết* rộng 100%; Line view: 3 nút xếp dọc bên phải).
  - `product-detail.html`: Bố cục giống `pages/product/detail.html` (gallery, biến thể, màu sắc, thông số kỹ thuật, bảng giá, bảng màu) lấy dữ liệu qua `GET /api/v1/manager/products/{id}` (xem được cả sản phẩm đang khóa `INACTIVE`); loại bỏ đặt hàng, giỏ hàng, liên hệ và nhập số liệu; thay bằng nút Khóa/Mở khóa và Xóa sản phẩm.
- **Trang Thông Báo (`notifications.html`)**: Trang thông báo riêng cho Admin (`js/pages/admin-notifications.js`), phân nhóm theo mốc thời gian, lọc *Tất cả / Chưa đọc / Đơn hàng*, đánh dấu đã đọc và phân trang.
- **Trang Quản Lý Đơn Hàng (`orders.html` & `order-detail.html`)**: Dùng chung `role-orders.js` và `role-order-detail.js`, hỗ trợ 4 thẻ thống kê, 7 tabs trạng thái, tìm kiếm theo mã đơn/tên/SĐT/email/khoảng ngày, hiển thị cột `Đã trả`, bảng tính giá live preview đối chiếu `expected*` chống sửa giá trên trình duyệt, chốt giá, chuyển trạng thái tuần tự, hủy/hoàn tác hủy, và khối **Thông tin thanh toán & Công nợ** tích hợp trực tiếp.
- **Trang Quản Lý Công Nợ (`debts.html`)**: Dùng chung `role-debts.js`, khởi tạo công nợ cho đơn hàng (hỗ trợ `paidAmount >= 0`), ghi nhận thanh toán (`CASH` / `BANK_TRANSFER`) kèm tải ảnh chứng từ lên Cloudflare R2, và xem lịch sử thanh toán.
- **Trang Nhật Ký Hệ Thống (`system-logs.html` & `system-log-detail.html`)**:
  - `system-logs.html` ([`admin-system-logs.js`](file:///d:/HMP/sales-frontend/js/pages/admin-system-logs.js)): Hero banner, thanh bộ lọc ngang (`fromDate`–`toDate`, `actionGroup`, `actorId`, `entityType`, `keyword`, nút *Làm mới*), bảng 9 cột (`Thời gian`, `Người thực hiện`, `Hành động`, `Đối tượng` có link điều hướng, `Mô tả tóm tắt`, `Thiết bị`, `Địa chỉ IP`, `Kết quả`, `Thao tác`), phân trang dùng chung `pagination.js` + chọn số dòng/trang.
  - `system-log-detail.html` ([`admin-system-log-detail.js`](file:///d:/HMP/sales-frontend/js/pages/admin-system-log-detail.js)): Bố cục 2 cột (*Thông tin chung* + *Chi tiết sự kiện & Dữ liệu thay đổi*), bảng đối chiếu Data Diff (`Trường dữ liệu` | `Giá trị cũ` | `Giá trị mới`) hiển thị mặc định, khối JSON gốc thu gọn, bung/thu `User-Agent`, và nút *In biên bản* (`@media print`).
- **Trang Cài Đặt Hệ Thống (`settings.html`)**: Bố cục 2 cột với 5 tabs (*Danh mục bảng màu*, *Danh mục thương hiệu*, *Danh mục đơn vị*, *Thông số kỹ thuật*, *Quyền hạn*). Tab *Quyền hạn* (`js/pages/admin-permissions.js`) nạp động danh sách vai trò (`GET /api/v1/admin/roles`) và danh mục quyền hạn (`GET /api/v1/admin/permissions`), kết nối `GET/PUT /api/v1/admin/roles/{roleId}/permissions`, cho phép tìm kiếm & lọc theo phân hệ, bật/tắt nhanh `PRODUCT_PRICE_VIEW` cho Khách hàng, khóa bảo vệ `ROLE_PERMISSION_VIEW`/`ROLE_PERMISSION_UPDATE` của `ADMIN` chống tự khóa, và xác nhận replace-all khi lưu.
- **Trang Quản Lý Người Dùng (`users.html` & `user-detail.html`)**:
  - `users.html`: Banner xanh `banner-user.png` kèm nút `+ Thêm người dùng` (`POST /api/v1/admin/managers`), 3 thẻ thống kê, thanh tìm kiếm tổng hợp `keyword` (tên, email, SĐT) tích hợp dropdown gợi ý tức thời từ RAM Backend (`GET /api/v1/admin/users/suggestions`, giới hạn tối đa 7 mục, `debounce 300ms`, chọn để điền từ khóa lọc bảng), bộ lọc `role` & `status` xử lý tại Backend, bảng danh sách với thao tác Xem (chuyển sang `user-detail.html?id=...`), Sửa (tĩnh & ẩn `.hidden`), Khóa/Mở khóa (icon ổ khóa mở khi bị khóa), Xóa, phân trang dùng chung `js/components/pagination.js` + `pagination.css` (tối đa 4 nút desktop / 3 nút mobile, bật `showFirstLast: true` cho nút *"Về đầu"* / *"Về cuối"*) và ô nhập số lượng dòng/trang.
  - `user-detail.html`: Banner `banner-user.png` kèm nút `← Quay lại`, bố cục 2 cột (trái: avatar, vai trò, trạng thái, nút Khóa/Mở khóa và nút **Xóa người dùng** ngang hàng, Mã người dùng, Ngày tham gia; phải: 3 tabs *Thông tin chi tiết*, *Lịch sử đặt hàng* phân trang tối đa 4 nút desktop / 3 nút mobile, và *Địa chỉ đặt hàng* phân trang đồng bộ — riêng *Lịch sử đặt hàng*, *Địa chỉ đặt hàng* và dòng *Địa chỉ* chỉ hiển thị khi người dùng có vai trò `CUSTOMER`). Không hiển thị Đăng nhập cuối và Ghi chú.
- **Khối Thẻ Chỉ Số (Metric Cards Grid 4 Cột)**:
  1. **Sản phẩm**: Lấy động từ `GET /api/v1/products?size=1` (`totalElements`), icon hộp lưu kho.
  2. **Đơn hàng**: Lấy động từ `GET /api/v1/manager/orders?size=1` (`totalElements`), icon giỏ hàng.
  3. **Người dùng**: Lấy động từ `GET /api/v1/admin/users?size=1` (`totalElements`), icon nhóm người dùng.
  4. **Doanh thu**: Hiển thị tĩnh **2.8 tỷ** (hệ thống chưa có bảng doanh thu thực tế), icon đồng xu vàng.
- **Biểu Đồ Trực Quan Hóa (Data Visualizations)**:
  - **Doanh thu theo thời gian**: Line chart SVG responsive hiển thị 12 tháng (T1 - T12), đường vẽ spline mượt mà, gradient fill dịu mắt, điểm mốc tooltip Tháng 8 đạt mốc *"T8 2,1 tỷ"*.
  - **Đơn hàng theo trạng thái**: Donut chart SVG với tâm hiển thị tổng số đơn (580 Tổng đơn), phân bổ 3 lát màu: Chờ xác nhận (15% - Vàng), Đang xử lý (40% - Xanh lam), Đã giao (45% - Xanh lục).

---

## 3. Kiến Trúc Kỹ Thuật & Bảo Vệ Quyền Hạn
- **Xác thực & Điều hướng**: Bảo vệ bằng hàm `requireAdminAuth()` trong `js/auth/auth.guard.js`. Chỉ người dùng có role `ADMIN` mới được truy cập, người dùng chưa đăng nhập hoặc không đủ quyền được tự động chuyển hướng về `pages/auth/login.html`.
- **API & Dữ liệu động**: Giao tiếp qua `js/api/dashboard.api.js`. Nếu API gặp lỗi hoặc DB trống, controller tự động fallback số liệu mẫu chuẩn xác theo mockup mà không làm gãy giao diện.
- **Hình ảnh Avatar**: Tuân thủ quy định hệ thống, sử dụng ảnh đại diện thống nhất `assets/images/avatar-empty.jpg`.
