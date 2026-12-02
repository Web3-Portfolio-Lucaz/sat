# SAT Bluebook Self-Study (PWA)

Web app tự học SAT (chạy trên cả **PC** và **điện thoại**), không cần cài Node.js hay server backend.

## 1. Chạy ngay trên máy tính (Windows)
- Nhấp đúp vào file `START_APP.bat` trong `D:\sat-prep`.
- Trình duyệt sẽ mở `http://localhost:8765`.

## 2. Lấy Gemini API Key miễn phí
1. Truy cập https://aistudio.google.com/apikey và đăng nhập Google.
2. Bấm **Create API Key** → copy key.
3. Mở tab **Cài đặt** trong app → dán key và bấm **Kiểm tra & Tải model** (mặc định dùng `gemini-flash-lite-latest`, app sẽ tự tải các model khả dụng và tự dự phòng khi quá tải).

## 3. Đưa lên mạng miễn phí để dùng trên cả điện thoại & PC (PWA)
Vì app là file tĩnh 100%, bạn chỉ cần kéo thả cả thư mục `D:\sat-prep` lên một trong hai dịch vụ miễn phí sau:
- **Netlify Drop**: vào https://app.netlify.com/drop → kéo thả thư mục `D:\sat-prep` → nhận ngay link HTTPS.
- **Cloudflare Pages**: tạo project Direct Upload → tải lên thư mục `D:\sat-prep`.

Sau khi có link HTTPS:
- **Trên iPhone (Safari)**: mở link → nút **Share** → **Add to Home Screen**.
- **Trên Android (Chrome)** / **PC (Chrome/Edge)**: mở link → bấm **Install app / Cài đặt ứng dụng**.

## 4. Đồng bộ dữ liệu giữa PC và điện thoại
- Vào tab **Cài đặt** → **Xuất file sao lưu (.json)** trên máy vừa tách PDF, rồi gửi file đó qua điện thoại và bấm **Nhập file sao lưu (.json)**.
