# Sonora

A local music player for macOS. Find Vietnamese song titles with or without accents, build playlists, and pick up where you left off.

**Rust · Tauri · JavaScript · IndexedDB**

<img src="docs/preview.png" width="100%" alt="Sonora web interface before importing music">

## From file to playback

The [JavaScript player](src/main.js) keeps imported audio in IndexedDB and restores the queue and playback position on launch. The [Rust layer](src-tauri/src/) provides the native macOS menu. Playback waits for you to press Play.

On macOS, install Rust, Xcode Command Line Tools, and Node.js with npm. Run `npm ci` followed by `npm run dev`, then press **⌘O** to choose a local audio file.

## Hướng dẫn tiếng Việt

Sonora là ứng dụng nghe nhạc macOS đầu tiên của Minh, viết phần vỏ ứng dụng bằng Rust/Tauri. Giao diện dùng HTML/CSS/JavaScript, còn Rust quản lý ứng dụng desktop và các chức năng hệ thống.

### Mốc 1: trình phát nhạc cá nhân

- Giao diện desktop tối, thư viện và trình phát cố định ở cuối cửa sổ; có thanh menu native macOS tạo bằng Rust/Tauri.
- Thêm tệp nhạc từ máy; phát, tạm dừng, tua, âm lượng, lặp lại và chuyển bài. Sonora báo kết quả nhập, số tệp trùng, tệp không hỗ trợ và lỗi phát nhạc.
- Đọc tiêu đề, nghệ sĩ, album và ảnh bìa nhúng từ metadata của tệp; dùng tên tệp nếu thiếu tag.
- Sắp xếp thư viện theo lần nghe gần đây, thời điểm thêm, tên bài, nghệ sĩ, album hoặc thời lượng; thời điểm nghe và tùy chọn sắp xếp được ghi nhớ trên máy.
- Hàng đợi phát được lưu giữa các lần mở app: thêm bài từ thư viện, xem thứ tự, phát ngay một bài, xóa từng bài hoặc xóa toàn bộ. Hết hàng đợi sẽ tiếp tục theo playlist đang phát.
- Nút bài trước/bài tiếp giữ đúng phạm vi playlist hoặc kết quả tìm kiếm đang phát.
- Thư viện được lưu cục bộ giữa các lần mở app; có thể xóa bài khỏi thư viện.
- Ghi nhớ bài gần nhất, vị trí nghe, âm lượng, chế độ lặp và phát ngẫu nhiên; khi mở lại app sẽ chờ bạn bấm phát.
- Đánh dấu bài yêu thích từ player hoặc ngay tại dòng bài hát; mục Yêu thích cập nhật tức thì và giữ trạng thái sau khi mở lại.
- Tạo playlist cục bộ, thêm bài đang phát hoặc thêm trực tiếp bài bất kỳ từ thư viện, mở và xóa playlist; danh sách playlist được lưu trên thiết bị. Có thể kéo thả hoặc dùng `Alt + ↑/↓` để sắp xếp bài.
- Phát ngẫu nhiên qua nút trộn bài; lặp một bài hoặc lặp toàn bộ danh sách.
- Tìm theo tên bài, nghệ sĩ hoặc album; tìm kiếm không phân biệt dấu tiếng Việt.
- Phím tắt: `⌘ K` tìm, `⌘ O` chọn nhạc, `⌘ ⇧ N` tạo playlist, `Space` phát/tạm dừng, `N` bài tiếp, `P` bài trước, `M` tắt tiếng, phím mũi tên trái/phải tua 5 giây.
- Giao diện và lời giải thích tiếng Việt; số phiên bản trong app được đọc từ Rust khi khởi động.

Định dạng phát được phụ thuộc codec mà WebView của macOS hỗ trợ. Tệp được lưu trong IndexedDB cục bộ của ứng dụng, không gửi lên máy chủ. Bản chạy trong chế độ phát triển và bản đóng gói có vùng lưu WebView riêng.

### Chạy trên macOS

Cần Rust (rustup), Xcode Command Line Tools và Node.js/npm.

```sh
npm install
npm run dev
```

Đóng cửa sổ app để dừng chế độ phát triển. Để tạo ứng dụng `.app`:

```sh
npm run build:mac-app
```

Ứng dụng được tạo tại `src-tauri/target/release/bundle/macos/Sonora.app`. `npm run build` đóng gói cả DMG; nếu chỉ cần chạy app trên Mac thì dùng lệnh ở trên.

### Tích hợp dịch vụ nhạc

Mốc hiện tại **chưa đăng nhập Spotify/YouTube Music**. Spotify cần ứng dụng OAuth do chủ dự án đăng ký và quyền/thiết lập phù hợp cho phát nhạc; Premium không tự cấp quyền tải mọi bài thành tệp. YouTube Music không cung cấp API công khai cho ứng dụng bên thứ ba để phát toàn bộ catalog và tải tùy ý. Vì vậy Sonora không bỏ quảng cáo, trích xuất luồng hay tải nội dung được bảo vệ. Tích hợp sau này chỉ dùng API/SDK và quyền truy cập chính thức, giữ yêu cầu gói Premium của nhà cung cấp.

### Mã nguồn

- `src-tauri/`: ứng dụng và lệnh nền Rust.
- `src/`: giao diện, logic phát nhạc.
- `GHI_CHU_HOC_RUST.md`: ghi chú cá nhân, được `.gitignore` loại khỏi Git.
