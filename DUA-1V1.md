# SPEED 24 · Đua hai người

Khi đang lái tự do, nhấn **Esc** hoặc nút tạm dừng rồi chọn **Race a friend**. Chọn **Race length** để thay đổi vạch xuất phát, từ chặng cuối 4 km đến toàn tuyến 24 km. Đích chung là Punta Stella.

## Một máy, một bàn phím

Chọn **Split screen**, chọn xe cho P1 và P2 rồi nhấn **Start race**. Chế độ này chạy ngay trên bản web tĩnh. Cả hai xe dùng số tự động.

| Thao tác | P1 bên trái | P2 bên phải |
| --- | --- | --- |
| Ga, phanh hoặc lùi | W, S | ↑, ↓ |
| Rẽ | A, D | ←, → |
| Drift khi rẽ | Q | Phím dấu phẩy |
| Giữ nitro | E | Phím dấu chấm |
| Sửa xe | R | Backspace |

Nhấn **Esc** để tạm dừng cả hai. Xe về đích trước thắng. Chọn **Race again** để đua lại.

## Hai thiết bị cùng mạng Wi-Fi

1. Trên máy tính có Node.js, mở Terminal tại thư mục chứa `index.html` và chạy `node race-server.mjs`. Giữ cửa sổ này mở.
2. Mở địa chỉ mạng nội bộ mà Terminal in ra, ví dụ `http://192.168.1.10:8080`. Chọn **Race a friend → Wi-Fi room → Create room** sau khi chọn xe và cự ly.
3. Người thứ hai quét mã QR trên màn hình chủ phòng, chọn xe và nhấn **Join race**. Cũng có thể mở cùng địa chỉ trên máy thứ hai, chọn **Wi-Fi room → Join with code** rồi nhập mã phòng.
4. Khi thấy đủ hai xe, chủ phòng nhấn **Start race**. Mỗi người dùng phím hoặc các nút cảm ứng như khi chơi một mình.

Đồng hồ vẫn chạy khi một người mở menu. Máy chủ ghi nhận xe báo về đích trước. Rời phòng trong cuộc đua hoặc mất kết nối quá 15 giây sẽ bị xử thua. Để đua lại, cả hai cùng xác nhận.

Dùng mạng nội bộ tin cậy. Nếu có nhiều địa chỉ, chọn địa chỉ Wi-Fi mà cả hai thiết bị cùng mở được. Địa chỉ `127.0.0.1` chỉ dùng trên máy chủ. Dừng máy chủ bằng **Ctrl+C** sau khi chơi.
