# Công cụ Ôn thi Học kì 1 Lớp 12 & Tự Kiểm Nghiệm Câu Hỏi — Chuẩn THPT 2025

Ứng dụng web học thuật hoạt động **100% Offline** (không phụ thuộc thư viện hay CDN bên ngoài, chạy trực tiếp qua cả giao thức `file://` lẫn `http://` / GitHub Pages) phục vụ ôn thi Học kì 1 Lớp 12 theo **Chương trình GDPT 2018 & cấu trúc đề thi tốt nghiệp THPT mới từ năm 2025** cho 3 môn:

- **Tiếng Anh 12** (*Global Success 12* — Đề cương Thi HK1 gồm Ngữ pháp & Từ vựng, 6 bài Cloze Test quảng cáo/tờ rơi, 25 câu Sắp xếp hội thoại/thư/luận, 4 bài Text Completion điền mệnh đề & 2 bài Reading Comprehension).
- **Lịch sử 12** (Tích hợp liền mạch 5 phân hệ gồm **Đề cương Ôn tập Cuối kì I [Bài 8–11]** kèm đối chiếu đáp án gạch chân gốc + **Hệ thống Câu hỏi Ôn tập 63 trang [Bài 6–11, Phần 1..4]**).
- **Giáo dục Kinh tế & Pháp luật 12** (**Bài 7: Quản lí thu, chi trong gia đình** — 50 câu Trắc nghiệm nhiều lựa chọn & 5 Tình huống Đúng/Sai = 20 mệnh đề).

---

## Tính năng Trọng tâm

### 1. Tổng quan (Dashboard)
- Thống kê trực quan tổng số câu hỏi (~890+ câu trắc nghiệm & tư liệu Đúng/Sai), tổng số ý/mệnh đề đã luyện, độ chính xác tích lũy, số câu trong **Ngân hàng câu sai**, và số phát hiện tại **Trung tâm Tự kiểm nghiệm đề**.
- 3 thẻ Không gian Môn học (**Tiếng Anh 12**, **Lịch sử 12**, **GDKT & Pháp luật 12**) hiển thị tiến độ từng chuyên đề kèm nút vào nhanh `Luyện theo chuyên đề`, `Thi thử chuẩn THPT 2025`, `Xem Kiểm nghiệm đề`.
- Gợi ý tự động các chuyên đề yếu nhất cần củng cố & công cụ **Sao lưu / Khôi phục / Đặt lại tiến độ** qua file `.json`.

### 2. Luyện tập Thông minh (Hỗ trợ đầy đủ mọi dạng thức đề THPT 2025)
- **Bộ lọc đa chiều**: Môn học, Nguồn tài liệu (`Đề cương CK1` vs `Hệ thống Ôn tập P1..P4`), Chuyên đề/Bài học, Dạng câu (`Trắc nghiệm A–D`, `Đúng/Sai 4 mệnh đề`, `Đọc điền / Đọc hiểu có bài đọc`, `Chỉ câu Đính chính / Lỗi đề`), Trạng thái (`Chưa làm`, `Hay sai`, `Đánh dấu ★`, `Nghi vấn ⚑`), Đảo câu (giữ nguyên nhóm bài đọc) và Đảo đáp án A–D (ánh xạ chính xác `answerIndex` & `refAnswerIndex`).
- **Khung Bài đọc Song song (Sticky Passage Split-View)**: Tự động hiển thị văn bản bài đọc Cloze / Text Completion / Reading bên cạnh câu hỏi, làm nổi bật ô trống đang xét `(1)______`, từ in đậm **bold** và từ/câu <u>gạch chân</u> ngay cả khi nhảy vào 1 câu lẻ từ Tìm kiếm hoặc Ngân hàng câu sai.
- **Tiện ích Đúng/Sai 4 mệnh đề (`a, b, c, d`) & Chấm điểm lũy tiến Bộ GD&ĐT 2025**:
  - Đúng **1/4** mệnh đề: **`0,10 điểm`**
  - Đúng **2/4** mệnh đề: **`0,25 điểm`**
  - Đúng **3/4** mệnh đề: **`0,50 điểm`**
  - Đúng **4/4** mệnh đề: **`1,00 điểm`**
  - Hiển thị giải thích riêng cho từng mệnh đề `a, b, c, d` và cảnh báo ngay nếu đáp án gạch chân tham khảo trong tài liệu gốc bị sai!

### 3. Trung tâm "Tự Kiểm Nghiệm Câu Hỏi & Đính Chính Đề"
- **Báo cáo Đính chính Đáp án gốc (`corrected_key`)**: Trình bày đối chiếu song song **Đáp án gạch chân trong file gốc (SAI)** vs **Đáp án chuẩn sau kiểm nghiệm độc lập (ĐÚNG)** kèm luận cứ trích dẫn SGK GDPT 2018 và đoạn tư liệu gốc.
- **Cảnh báo Lỗi chế bản / Lỗi đề gốc (`flawed_question`)**: Phát hiện và hướng dẫn xử lý các lỗi thực tế trong đề cương gốc (ví dụ: ghi nhầm `OPPOSITE` thay vì `CLOSEST` ở câu từ vựng `respiratory`, lỗi gõ nhầm từ, phương án khuyết hoặc mốc thời gian chưa chuẩn).
- **Chế độ Học sinh Tự Kiểm Nghiệm Mù & Ghi chú Cá nhân**: Cho phép ẩn đáp án chuẩn để học sinh tự chọn giả thuyết trước khi đối chiếu, đánh dấu `✓ Đã tự kiểm chứng` hoặc `⚑ Cần xem lại / Nghi vấn`, và lưu ghi chú lập luận cá nhân vào `localStorage`.

### 4. Phòng Thi thử Chuẩn Cấu trúc Mới THPT 2025+
- **Đề chuẩn Tiếng Anh 12 (40 câu — 50 phút)**: 40 câu MCQ (`0,25đ/câu = 10,00đ`), rút mẫu phân tầng giữ trọn nhóm bài đọc (2 bài Cloze Test, Sắp xếp hội thoại/thư/luận, 1 bài Text Completion, 1 bài Reading Comprehension + Ngữ pháp HK1).
- **Đề chuẩn Lịch sử 12 THPT 2025 (28 câu — 50 phút)**: Phần I gồm `24 câu MCQ × 0,25đ = 6,00đ` + Phần II gồm `4 câu Đúng/Sai × tối đa 1,00đ [0,10 / 0,25 / 0,50 / 1,00đ] = 4,00đ` -> Tổng **`10,00 điểm`** (hỗ trợ cả đề toàn chương trình và đề trọng tâm Đề cương CK1, cùng đề luyện mở rộng **40 câu — 60 phút**).
- **Đề chuẩn GDKT & Pháp luật 12 Bài 7 (28 câu — 50 phút)**: `24 câu MCQ (6,00đ) + 4 câu Tình huống Đúng/Sai (4,00đ) = 10,00 điểm`.
- Đồng hồ đếm ngược, bảng điều hướng câu, gắn cờ `⚑`, hộp thoại xác nhận nộp sớm, phân tích chuyên đề mất điểm và xem lại toàn bộ lời giải sau thi.

### 5. Tóm tắt Chuyên đề, Ngân hàng Câu sai & Tìm kiếm Toàn cục (`⌘K` / `Ctrl + K`)
- Tra cứu tức thời **có dấu hoặc không dấu** (ví dụ gõ `dien bien phu`, `thu nhap thu dong`, `respiratory`, `doi moi`) trên toàn bộ câu hỏi, mệnh đề Đúng/Sai, lời giải và biên bản kiểm nghiệm.

---

## Cấu trúc Thư mục

```text
on-thi-hk1-12/
├── index.html          # Giao diện khung ứng dụng & thứ tự nạp 7 gói dữ liệu
├── styles.css          # Thiết kế giao diện Sáng / Tối, Split-View & Responsive
├── app.js              # Lõi xử lý dữ liệu, chấm điểm THPT 2025 & Tự kiểm nghiệm
├── README.md           # Tài liệu hướng dẫn sử dụng & kiến trúc dữ liệu
└── data/
    ├── anh12.js        # Tiếng Anh 12 — Đề cương Thi HK1 (order: 10)
    ├── su12-dc.js      # Lịch sử 12 — Đề cương Ôn tập Cuối kì I (order: 20)
    ├── su12-ht1.js     # Lịch sử 12 — Hệ thống Ôn tập Phần 1: Bài 6 & 7 (order: 21)
    ├── su12-ht2.js     # Lịch sử 12 — Hệ thống Ôn tập Phần 2: Bài 8 (order: 22)
    ├── su12-ht3.js     # Lịch sử 12 — Hệ thống Ôn tập Phần 3: Bài 9 & 10 (order: 23)
    ├── su12-ht4.js     # Lịch sử 12 — Hệ thống Ôn tập Phần 4: Bài 11 (order: 24)
    └── ktpl12.js       # GDKT & Pháp luật 12 — Bài 7: Quản lí thu, chi (order: 30)
```

---

## Cách Chạy Ứng Dụng

1. **Mở trực tiếp Offline (`file://`)**: Nhấp đúp mở file `index.html` trên bất kỳ trình duyệt hiện đại nào (Chrome, Safari, Edge, Firefox) — không cần cài đặt máy chủ hay kết nối Internet.
2. **Chạy qua máy chủ tĩnh cục bộ (`http://`)**:
   ```bash
   python3 -m http.server 8080
   # Truy cập http://127.0.0.1:8080/index.html
   ```

## Phím tắt Tiện lợi

| Phím tắt | Chức năng |
| :--- | :--- |
| `⌘K` / `Ctrl + K` | Mở / đóng hộp thoại Tìm kiếm toàn cục (hỗ trợ tiếng Việt không dấu) |
| `A`, `B`, `C`, `D` hoặc `1`–`4` | Chọn nhanh đáp án Trắc nghiệm (hoặc đảo `Đúng/Sai` mệnh đề `a`–`d`) |
| `Enter` | Chấm điểm câu Đúng/Sai 4 mệnh đề đang làm |
| `←` / `→` | Chuyển về câu trước / sang câu tiếp theo |
| `B` | Đánh dấu / bỏ đánh dấu `★` câu hỏi hiện tại |
| `Esc` | Đóng hộp thoại tìm kiếm hoặc cửa sổ xác nhận |
