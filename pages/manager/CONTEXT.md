# CONTEXT.md — Phân Hệ Điều Hành Kinh Doanh (Manager Portal)

> **Mô đun**: `pages/manager/`  
> **Phiên làm việc**: #6 | **Ngày tạo**: 2026-11-22 | **Tác giả**: @antigravity  
> **Công nghệ**: HTML5, CSS3 (BEM), Modern ES6 Modules, SVG Data Visualization, Spring Boot 4 REST API.

---

## 1. Mục Đích & Bối Cảnh Nghiệp Vụ
Phân hệ Điều hành Kinh doanh (`pages/manager/`) dành cho Quản lý (`MANAGER`), phục vụ trực tiếp công tác điều phối đơn hàng gia công tôn, theo dõi tiến độ phê duyệt - gia công - giao hàng, và nắm bắt số lượng đơn đặt mới nhất hàng ngày.

---

## 2. Thiết Kế Giao Diện & Các Trang Trong Phân Hệ (`pages/manager/`)
- **Bố cục chung (Không Sidebar, đồng bộ Header/Footer Khách hàng)**:
  - **Header riêng (`pages/components/manager/header.html`)**: Nạp qua `#site-header` (`data-role="manager"`), chứa logo HMP, menu điều hướng riêng cho Quản lý (Tổng quan, Đơn hàng, Sản phẩm, Khách hàng), chuông thông báo và dropdown tài khoản Quản lý đồng bộ với Khách hàng (có nút Đăng xuất).
  - **Footer chung (`pages/components/common/footer.html`)**: Nạp qua `#site-footer`.
- **Trang Tổng Quan (`dashboard.html`)**: Banner xanh sử dụng `assets/images/manger/banner-user.png`, Breadcrumb, 3 Metric Cards, biểu đồ Bar chart SVG và danh sách đơn hàng mới nhất.
- **Trang Quản Lý Sản Phẩm (`products.html` & `product-detail.html`)**:
  - `products.html`: Bố cục giống `pages/product/catalog.html` nhưng bổ sung quản trị Danh mục và Sản phẩm (Thêm/Sửa/Khóa/Mở khóa/Xóa).
  - `product-detail.html`: Bố cục giống `pages/product/detail.html` nhưng loại bỏ phần đặt hàng, giỏ hàng, liên hệ và nhập số liệu kích thước; thay bằng nút Khóa/Mở khóa và Xóa sản phẩm.
- **Trang Thông Báo (`notifications.html`)**: Trang thông báo riêng cho Quản lý (`js/pages/manager-notifications.js`), phân nhóm theo mốc thời gian, lọc *Tất cả / Chưa đọc / Đơn hàng*, đánh dấu đã đọc và phân trang.
- **Trang Quản Lý Đơn Hàng (`orders.html` & `order-detail.html`)**: Dùng chung `role-orders.js` và `role-order-detail.js` với giao diện bảng, bộ lọc đa tiêu chí, tính giá live preview đối chiếu `expected*`, chốt giá, chuyển trạng thái, hủy/hoàn tác hủy và tích hợp công nợ ngay trong chi tiết đơn.
- **Trang Quản Lý Công Nợ (`debts.html`)**: Dùng chung `role-debts.js` để khởi tạo công nợ (`paidAmount >= 0`), ghi nhận thanh toán (`CASH` / `BANK_TRANSFER`) và upload ảnh chứng từ R2.
- **Khối Thẻ Chỉ Số Trạng Thái Đơn Hàng (Metric Cards Grid 3 Cột)**:
  1. **Đơn chờ xác nhận**: Thẻ nền cam nhạt, lấy động từ `GET /api/v1/manager/orders?status=PENDING&size=1` (`totalElements`), icon đồng hồ cát.
  2. **Đang xử lý**: Thẻ nền đỏ/hồng nhạt, lấy động từ `GET /api/v1/manager/orders?status=PROCESSING&size=1` (`totalElements`), icon cuộn tôn/xưởng sản xuất.
  3. **Đã hoàn thành**: Thẻ nền xanh lục nhạt, lấy động từ `GET /api/v1/manager/orders?status=COMPLETED&size=1` (`totalElements`), icon xe giao hàng thành công.
- **Biểu Đồ & Danh Sách Nghiệp Vụ**:
  - **Doanh thu 30 ngày gần nhất**: Cột Bar chart SVG responsive xanh dương thể hiện doanh số 12 chu kỳ, dữ liệu tĩnh theo mockup khi BE chưa có module tài chính.
  - **Đơn hàng mới nhất**: Danh sách bảng hiển thị mã đơn hàng (ví dụ `#DH2026119001`) và ngày tạo, lấy động 4 đơn gần nhất từ `GET /api/v1/manager/orders?size=4`, có fallback trực quan khi dữ liệu backend trống.

---

## 3. Kiến Trúc Kỹ Thuật & Bảo Vệ Quyền Hạn
- **Xác thực & Phân quyền**: Được kiểm soát bằng `requireManagerAuth()` trong `js/auth/auth.guard.js` (Chấp nhận role `MANAGER` hoặc `ADMIN`).
- **Giao tiếp API**: Tận dụng `dashboard.api.js` (`getOrdersCountByStatus`, `getLatestOrders`).
- **Avatar Thống Nhất**: Dùng ảnh `assets/images/avatar-empty.jpg` cho hồ sơ quản lý và top navigation.
