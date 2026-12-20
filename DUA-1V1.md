# SPEED 24 · Đua hai người

## Đua bằng mã phòng

Cả hai mở cùng trang game và chọn **Race a friend** trên menu **Pause**. Nếu đang lái tự do, nhấn **Esc** hoặc nút tạm dừng để mở lại menu.

1. **Chủ phòng** chọn **Create room** rồi gửi mã 6 chữ số cho bạn.
2. **Người chơi thứ hai** nhập hoặc dán mã vào ô **Join with code**. Khi đủ 6 số, cả hai xe tự vào vạch xuất phát và bắt đầu đếm ngược.

Nếu muốn đổi xe, chọn **My vehicle** trước khi tạo phòng hoặc nhập mã. Chủ phòng có thể đổi cự ly ở **Race length** từ 4 đến 24 km. Đích chung là Punta Stella.

Chủ phòng có thể dùng **Copy code** để sao chép mã. Người nhận cũng có thể quét QR hoặc mở liên kết mời rồi chọn **Join race** với mã đã điền sẵn. Mỗi phòng dành cho hai người. Chỉ gửi mã cho người bạn muốn đua cùng.

Bản web dùng [PeerJS](https://peerjs.com/client/getting-started) để kết nối hai trình duyệt qua Internet. Không cần cài Node.js hay dùng chung Wi-Fi. Giữ trang game mở trong lúc chờ bạn. Nếu không kết nối được, kiểm tra cả hai có mở cùng phiên bản game và còn kết nối Internet.

Trong cuộc đua, đồng hồ vẫn chạy khi một người mở menu. Để đua lại, cả hai cùng xác nhận.

## Một máy, một bàn phím

Chọn **Split screen**, chọn xe cho P1 và P2 rồi nhấn **Start race**. Chế độ này chạy ngay trên bản web tĩnh. Cả hai xe dùng số tự động.

| Thao tác | P1 bên trái | P2 bên phải |
| --- | --- | --- |
| Nhấn một lần để giữ ga | W | ↑ |
| Ngắt ga, phanh hoặc lùi | S | ↓ |
| Giữ để bốc đầu tới 60° trên mô tô | J | K |
| Rẽ | A, D | ←, → |
| Drift khi rẽ | Q | Phím dấu phẩy |
| Giữ nitro | E | Phím dấu chấm |
| Sửa xe | R | Backspace |

Khi đang chạy, nhấn phanh sẽ ngắt giữ ga. Muốn tăng tốc lại, nhấn tiến một lần nữa. Giữ phanh khi xe đã dừng để lùi. Tạm dừng hoặc sửa xe cũng ngắt giữ ga.

Cả ô tô và mô tô đều có thể bay qua dốc có mũi tên xanh. Minimap báo trước dốc ở bên nào. Để tập riêng, mở **Pause → Route map → Jump ramps** khi lái tự do và chọn một trong 52 điểm xuất phát.

Nhấn **Esc** để tạm dừng cả hai. Xe về đích trước thắng. Chọn **Race again** để đua lại.

## Chơi qua mạng nội bộ khi không có Internet

Trên một máy tính có Node.js, chạy `node race-server.mjs` trong thư mục chứa `index.html`. Cả hai thiết bị mở cùng địa chỉ Wi-Fi mà Terminal in ra, ví dụ `http://192.168.1.10:8080`, rồi tạo phòng và nhập mã như trên.

Phòng nội bộ chỉ dùng được trên cùng máy chủ. Địa chỉ `127.0.0.1` chỉ dùng trên máy chủ. Nhấn **Ctrl+C** trong Terminal để dừng máy chủ sau khi chơi.
