# Minh Companion

Ứng dụng React/Vite kết nối hai model Ollama chạy cục bộ:

- **TOD:** `llama-tod-1b` (Llama 3.2 1B) trích xuất JSON từ lời kể.
- **Hội thoại:** `tien-companion` (Qwen2.5 3B) hỗ trợ phụ huynh bằng tiếng Việt.

Frontend chỉ gọi backend cùng máy; backend chỉ kết nối tới Ollama tại `localhost`. Không có API AI bên ngoài. TOD chỉ trích xuất quan sát, không chẩn đoán. Hội thoại không chẩn đoán, kê đơn hoặc đưa ra chỉ định điều trị. Các thông tin trích xuất cần được phụ huynh xem lại và xác nhận trước khi lưu.

## Yêu cầu

- Windows PowerShell
- Node.js 20 LTS trở lên
- Ollama đang chạy tại `http://localhost:11434`
- Hai model đã có trong Ollama:

```powershell
ollama list
```

Mặc định backend dùng `llama-tod-1b:latest` và `tien-companion:latest`. Có thể cấu hình lại trước khi khởi động backend:

```powershell
$env:OLLAMA_TOD_MODEL = "llama-tod-1b:latest"
$env:OLLAMA_CHAT_MODEL = "tien-companion:latest"
$env:OLLAMA_BASE_URL = "http://127.0.0.1:11434"
```

`OLLAMA_BASE_URL` chỉ chấp nhận localhost; dữ liệu không được gửi tới máy chủ AI bên ngoài.

## Khởi động

Mở PowerShell tại `D:\AI_Models\Giao diện Dashboard`. Chạy backend trong terminal thứ nhất:

```powershell
cd "D:\AI_Models\Giao diện Dashboard"
npm run backend
```

Chạy frontend trong terminal thứ hai:

```powershell
cd "D:\AI_Models\Giao diện Dashboard"
npm run dev
```

Mở URL Vite hiển thị (mặc định `http://127.0.0.1:5173`). Backend chỉ lắng nghe trên `127.0.0.1:3001`; Vite chuyển tiếp `/api` tới backend.

## Kiểm thử

```powershell
cd "D:\AI_Models\Giao diện Dashboard"
npm test
npm run build
```

## Lịch sử và tài nguyên

Hội thoại được lưu cục bộ trong `%LOCALAPPDATA%\MinhCompanion\conversations.json`, giới hạn 40 tin nhắn mỗi phiên và 100 phiên; có thể xóa lịch sử từ trang **Hồ sơ**. Nhật ký đã xác nhận tiếp tục được lưu trong `localStorage` như trước. Mỗi model xử lý tối đa một yêu cầu tại một thời điểm; hai model khác nhau có thể xử lý song song. Context và số token đầu ra được giới hạn để giảm dùng VRAM/RAM, thời gian chờ và thời gian giữ model trong bộ nhớ cũng có giới hạn.

Số liệu trên dashboard, bài tập, báo cáo và nhận xét giáo viên vẫn là dữ liệu minh họa. Bản này chưa có tài khoản/phân quyền hoặc cơ chế bảo vệ cho triển khai công khai; chỉ chạy trên máy cục bộ và không nhập dữ liệu nhạy cảm ngoài nhu cầu thử nghiệm.
