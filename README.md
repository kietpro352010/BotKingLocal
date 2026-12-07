# BotKingLocal — KBOT KingMC Local Edition (v12.2)

**BotKingLocal** (`kbot-kingmc-local`) là hệ thống quản lý và treo AFK đa tài khoản Minecraft **chạy 100% cục bộ trực tiếp trên máy tính cá nhân** (Windows / macOS / Linux). Không cần thuê VPS, không cần database ngoài, không giới hạn số lượng Bot (`∞ Unlimited Local Bots`), tích hợp sẵn Web Dashboard thời gian thực, Auto-Login, tự điều hướng GUI vào cụm, sinh tồn tự động và kho Proxy SOCKS5.

---

## Mục lục

- [1. Tính năng nổi bật](#1-tính-năng-nổi-bật)
- [2. Yêu cầu hệ thống](#2-yêu-cầu-hệ-thống)
- [3. Cài đặt & Khởi chạy nhanh](#3-cài-đặt--khởi-chạy-nhanh)
- [4. Hướng dẫn sử dụng Dashboard từng bước](#4-hướng-dẫn-sử-dụng-dashboard-từng-bước)
- [5. Cấu hình biến môi trường (`.env`)](#5-cấu-hình-biến-môi-trường-env)
- [6. Sao lưu, khôi phục & Reset dữ liệu sạch](#6-sao-lưu-khôi-phục--reset-dữ-liệu-sạch)
- [7. Cấu trúc mã nguồn & Kiểm thử (`npm test`)](#7-cấu-trúc-mã-nguồn--kiểm-thử-npm-test)
- [8. Lưu ý bảo mật & Quyền riêng tư](#8-lưu-ý-bảo-mật--quyền-riêng-tư)

---

## 1. Tính năng nổi bật

- **Tạo & Quản lý Bot không giới hạn (`∞ LOCAL UNLIMITED`):**
  - Tạo nhanh 1 / 5 / 10 / 25 / 50 / 100 bot mỗi lượt (hoặc tạo nhiều lần tùy cấu hình RAM/CPU của PC).
  - Nhập danh sách tài khoản hàng loạt từ văn bản hoặc file `.txt` theo từng dòng:
    - `ten_nick:mat_khau`
    - `ten_nick|mat_khau`
    - `ten_nick:mat_khau:ip_proxy:port:proxy_user:proxy_pass`
  - Gắn nhãn (`#tags`), lọc/tìm kiếm, sắp xếp, đổi tên gợi nhớ (`alias`) và kéo-thả sắp xếp thứ tự thẻ Bot.

- **Luồng vào Game & Điều hướng GUI thông minh:**
  - Tự động phát hiện và trả lời AuthMe (`/register`, `/login`, `/dn`) ở cả sảnh đăng nhập KingMC lẫn server ngoài (non-KingMC).
  - Tự động mở menu chọn cụm bằng La bàn hoặc `/menu` và bấm đúng **Ô Menu vào Cụm (`Join Slot`, từ `0–53`, mặc định `24` cho KingSMP)** hoặc chạy **Lệnh vào Cụm tùy chọn (`Join Command`)**.
  - Hỗ trợ tùy chỉnh cho từng Bot: kết nối tới `kingmc.vn`, `ip:port` riêng, chọn phiên bản Minecraft (`1.20.1`, `1.20.4` hoặc `auto` tự dò).
  - Tự động che mật khẩu khỏi chat log & event log khi gửi lệnh `/login` hoặc `/dn`.

- **Động cơ Sinh tồn, Chống AFK & Tối ưu tài nguyên:**
  - **Auto-Totem:** Tự động lắp `Totem of Undying` vào tay phụ (`Offhand`) ngay khi vừa vào game, tụt máu hoặc vừa nổ Totem.
  - **Auto-Eat (`Anti-Hungry`):** Tự ăn đồ ăn khi đói (`food < 16`), ưu tiên thức ăn thường và giữ táo vàng khi máu còn cao.
  - **Anti-AFK & Eco Mode:** Xoay/vung tay định kỳ chống kick AFK, cắt giảm chunk/entity không cần thiết và gọi `pruneMemory()` kết hợp `--expose-gc` giúp giảm mạnh RAM/CPU khi treo số lượng lớn.
  - **Auto-Reconnect & Giãn cách thông minh:** Tự kết nối lại vô hạn khi mất mạng/văng, giãn cách khởi chạy theo từng đường truyền (`Proxy` riêng hoặc `Direct`) tránh nghẽn kết nối đồng loạt.
  - **Lịch nghỉ bảo trì & Auto-Resume:** Tùy chọn tạm nghỉ khung giờ bảo trì KingMC `04:30 – 05:30 (GMT+7)` cho từng Bot và tự khởi chạy lại các Bot đang hoạt động (`Auto-Resume`) khi mở lại app.

- **Web Dashboard Thời gian thực (SSE):**
  - Giao diện quản lý trực tiếp tại `http://127.0.0.1:3210` (mở trình duyệt là dùng ngay, không cần đăng nhập tài khoản Web).
  - **Túi đồ 36 ô + Giáp + Tay phụ:** Kéo-thả, trang bị/tháo giáp, lắp nhanh Totem tay phụ, vứt đồ (`Drop`) có kiểm soát xung đột `revision`.
  - **Cửa sổ GUI Server 54 ô (Remote GUI):** Xem trực tiếp menu rương/GUI của Bot và thao tác **Chuột trái**, **Chuột phải** hoặc **Shift + Click**.
  - **Nhật ký Chat & Sự kiện:** Bộ lọc theo loại, xem lịch sử vị trí/đổi thế giới, tự ẩn mật khẩu và xuất toàn bộ log ra tệp `.txt`.
  - **Tự động hóa nâng cao:** `Spawn Commands` khi vào cụm, `Auto Chat` (theo khoảng giây lặp lại hoặc giờ cố định `HH:mm`), và `Bot Schedules` (hẹn giờ bật/tắt/chạy lệnh hằng ngày GMT+7 hoặc theo chu kỳ phút có jitter chống bot).

- **Kho Proxy SOCKS5 Cục bộ (`Proxy Vault`):**
  - Nhập hàng loạt từ `.txt` / `.csv` / `.json`, xuất `.txt`, chỉnh sửa trực tiếp, kiểm tra ping TCP (`probe`) và gán 1 proxy cho nhiều Bot.
  - Hỗ trợ cả **Proxy công cộng** lẫn **Proxy nội bộ trên PC/LAN** (`127.0.0.1`, Clash, v2rayN, Proxy Box 4G).

- **Cảnh báo Webhook & Sao lưu JSON di động:**
  - Tùy chọn gửi thông báo qua **Discord Webhook** hoặc **Telegram Bot** khi Bot Offline lâu, Online lại, Sắp hết Totem, Máu thấp, Tử vong (`bot_death`) hoặc bị Ban / Giới hạn IP.
  - Lưu trữ toàn bộ cấu hình trong `data/state.json` (dễ đọc, tự động giữ tối đa 15 bản snapshot trong `data/backups/`), hỗ trợ tải file `.json` về mang sang máy khác chạy ngay.

---

## 2. Yêu cầu hệ thống

- **Hệ điều hành:** Windows 10/11, macOS hoặc Linux.
- **Node.js:** Phiên bản **v20.0.0 trở lên** (khuyến nghị Node.js LTS **v22** hoặc **v24**, dưới v25).
  - Tải tại: [https://nodejs.org](https://nodejs.org)
  - Trên Windows, nếu chưa cài Node.js, file `Chay-KBOT-Local.bat` có thể hỗ trợ gợi ý cài đặt tự động qua `winget`.

---

## 3. Cài đặt & Khởi chạy nhanh

### Cách 1 — Windows (Khởi chạy 1 chạm)

1. Tải mã nguồn về máy (tải ZIP rồi giải nén hoặc chạy lệnh `git clone https://github.com/kietpro352010/BotKingLocal.git`).
2. Nhấp đúp file **`Chay-KBOT-Local.bat`**:
   - Lần chạy đầu tiên, script sẽ tự chạy `npm.cmd install` để cài các thư viện cần thiết (`mineflayer`, `socks`, `express`, `dotenv`) và tối ưu dữ liệu `minecraft-data`.
   - Sau đó máy chủ cục bộ sẽ khởi động tại `http://127.0.0.1:3210` và tự mở trình duyệt web vào thẳng Dashboard.
   - Nhấn **`Ctrl + C`** trong cửa sổ dòng lệnh để tắt toàn bộ Bot an toàn.
3. Nếu ứng dụng đang chạy nền mà bạn lỡ đóng tab trình duyệt, nhấp đúp **`Mo-Dashboard-Web.bat`** để mở lại đúng tab Dashboard đang hoạt động (không tạo tiến trình trùng lặp).

### Cách 2 — macOS / Linux

```bash
git clone https://github.com/kietpro352010/BotKingLocal.git
cd BotKingLocal
chmod +x start.sh
./start.sh
```

### Cách 3 — Khởi chạy thủ công bằng Terminal / PowerShell

```bash
git clone https://github.com/kietpro352010/BotKingLocal.git
cd BotKingLocal
npm install
npm start
```

Mở trình duyệt và truy cập: `http://127.0.0.1:3210`

---

## 4. Hướng dẫn sử dụng Dashboard từng bước

### Bước 1: Tạo Bot & Nhập tài khoản
1. Trên màn hình chính (**Danh sách Bot**), bấm **＋ Tạo Bot** (hoặc dùng nút tạo nhanh số lượng lớn).
2. Chọn số lượng Bot muốn tạo hoặc dán danh sách tài khoản vào ô nhập hàng loạt (`ten_nick:mat_khau` hoặc kèm proxy SOCKS5 `ten_nick:mat_khau:ip:port:user:pass`).
3. Có thể bật tùy chọn **Tự động chạy ngay sau khi tạo** hoặc bấm **Bật** từng Bot trong trang chi tiết.

### Bước 2: Gán Proxy SOCKS5 (khuyên dùng khi treo nhiều nick)
1. Chuyển sang mục **Kho Proxy** trên thanh điều hướng.
2. Dán danh sách proxy SOCKS5 để **Import**, bấm **Test Ping TCP** để kiểm tra kết nối.
3. Chọn proxy và bấm **Gán cho Bot** (có thể tick chọn nhiều Bot cùng lúc hoặc cấu hình Proxy riêng trong từng Bot).

### Bước 3: Cấu hình Server, Join Slot & Tự động hóa
Mở trang **Chi tiết Bot** bất kỳ -> khu vực **Cấu hình Tự động & Server**:
- **Server Minecraft & Phiên bản MC:** Nhập `kingmc.vn` hoặc `ip:port` máy chủ muốn treo; nhập phiên bản (mặc định `1.20.1`) hoặc `auto`.
- **Ô Menu vào Cụm (`Join Slot`):** Mặc định `24` (KingSMP); đổi sang số ô `0–53` tương ứng với cụm bạn muốn Bot tự bấm khi mở `/menu`.
- **Lệnh vào Cụm tùy chọn:** Để trống nếu muốn dùng La bàn / `/menu` tự động, hoặc nhập lệnh riêng nếu server dùng lệnh chuyển cụm trực tiếp.
- **Spawn Commands:** Nhập danh sách lệnh (mỗi dòng 1 lệnh, ví dụ `/is warp farm`) để Bot tự chạy sau khi vào cụm thành công.
- **Cài đặt đồng loạt:** Dùng nút **Cài đặt hàng loạt** ở trang chủ để đồng bộ cấu hình, Server, `Join Slot`, Spawn Commands hoặc Hẹn giờ theo `#tag` hoặc toàn bộ Bot.

### Bước 4: Điều khiển In-Game trực tiếp & Theo dõi
- **Thanh Chat & Lệnh nhanh:** Gửi chat trực tiếp hoặc dùng nút nhanh `Vào Server (Slot ...)`, `/menu`, `/dn [MK]`, `/login [MK]`, `👋 Xoay / Vung tay`, `/spawn`, `/is`, `/hub`...
- **Cửa sổ GUI Server (/menu):** Khi Bot mở menu rương trong game, toàn bộ 54 ô GUI hiển thị trực tiếp để bạn bấm **Chuột trái**, **Chuột phải** hoặc **Shift + Click**.
- **Túi đồ & Sinh tồn:** Xem máu, độ no, số Totem/Táo vàng, kéo-thả hoặc chạm để di chuyển/trang bị/vứt vật phẩm, hoặc bấm **🛡️ Lắp Totem tay phụ**.
- **Lịch Auto Chat & Hẹn giờ Bot:** Thêm lịch gửi tin nhắn tự động (theo giây hoặc giờ cố định `HH:mm`) và lịch tự Bật/Tắt/Chạy lệnh hằng ngày (GMT+7).

---

## 5. Cấu hình biến môi trường (`.env`)

Nếu cần đổi cổng hoặc server mặc định, sao chép file [`.env.example`](.env.example) thành `.env` trong thư mục gốc và chỉnh lại giá trị:

| Biến môi trường | Mặc định | Mô tả |
| :--- | :--- | :--- |
| `PORT` | `3210` | Cổng Web Dashboard cục bộ (nếu không set cố định, app tự tìm cổng trống từ `3210` đến `3230`). |
| `AUTO_OPEN_BROWSER` | `true` | Đặt `false` nếu không muốn app tự mở tab trình duyệt mỗi khi khởi động. |
| `MC_HOST` | `kingmc.vn` | Máy chủ Minecraft mặc định áp dụng khi tạo Bot mới (có thể nhập nhiều host cách nhau dấu phẩy). |
| `MC_PORT` | `25565` | Cổng server Minecraft mặc định. |
| `MC_VERSION` | `1.20.1` | Phiên bản Minecraft mặc định (hoặc đặt `auto`). |
| `LOCAL_LAN_ACCESS` | `false` | Đặt `true` nếu muốn thiết bị khác trong cùng mạng Wi-Fi/LAN truy cập được Dashboard. *Chỉ bật trong mạng nội bộ tin cậy.* |
| `DATA_DIR` | `./data` | Đường dẫn thư mục lưu `state.json`, `backups/` và `running.json`. |

---

## 6. Sao lưu, khôi phục & Reset dữ liệu sạch

- **Sao lưu di động:** Vào mục **Sao lưu & Dữ liệu** trên Dashboard để tạo snapshot cục bộ hoặc tải về file JSON đầy đủ mang sang máy tính khác (dữ liệu lưu thuần JSON trong `data/state.json`, không bị khóa theo máy).
- **Xóa sạch dữ liệu cá nhân:** Để xóa toàn bộ Bot, tài khoản MC, kho Proxy và bản sao lưu trên máy, chạy **`Reset-Du-Lieu-Sach.bat`** trên Windows (nhập chính xác `XOA` khi được hỏi) hoặc xóa thư mục `data/`.

---

## 7. Cấu trúc mã nguồn & Kiểm thử (`npm test`)

```text
BotKingLocal/
├── public/                 # Tài nguyên tĩnh & icon/texture vật phẩm Minecraft cho Dashboard
├── scripts/
│   └── postinstall.js      # Script dọn dữ liệu Bedrock & recipes nặng thừa sau npm install
├── src/
│   ├── config/             # Phân tích & kiểm tra định dạng Proxy SOCKS5
│   ├── domain/             # Định nghĩa trạng thái worker/session
│   ├── game/               # Lõi Mineflayer: MinecraftSession, ServerAuth, LobbyNavigator, AfkController, ServerMonitor, tối ưu gói tin
│   ├── http/               # Express server, Local API routes (/api/manager/*, /api/admin/proxies*) và Dashboard HTML/CSS/JS + SSE
│   ├── services/           # LocalFleetManager, WorkerRuntime, ProxyVault, WebhookNotifier, LocalStore, MaintenanceWindow
│   ├── utils/              # Logger & chuẩn hóa log ẩn mật khẩu
│   └── index.js            # Điểm khởi chạy chính, quản lý single-instance (data/running.json) & shutdown an toàn
├── test/
│   └── local-edition.test.js # Suite kiểm thử E2E & luồng in-game với mock Mineflayer
├── Chay-KBOT-Local.bat     # Trình khởi chạy 1 chạm cho Windows
├── Mo-Dashboard-Web.bat    # Mở nhanh lại tab Dashboard đang chạy
├── Reset-Du-Lieu-Sach.bat  # Xóa sạch thư mục data/
├── start.sh                # Script khởi chạy cho macOS / Linux
├── .env.example            # Mẫu biến môi trường tùy chọn
└── package.json
```

Chạy toàn bộ kiểm thử tự động (dùng Node built-in test runner và mock Mineflayer cô lập, không đụng dữ liệu `data/`):

```bash
npm test
```

---

## 8. Lưu ý bảo mật & Quyền riêng tư

- Toàn bộ dữ liệu nhạy cảm của bạn (**tài khoản/mật khẩu Minecraft, Proxy SOCKS5, Discord/Telegram Webhook, lịch sử chat/log**) chỉ được lưu **cục bộ trên máy bạn** trong thư mục `data/` (`data/state.json`, `data/backups/`).
- Thư mục `data/`, khóa cục bộ và tệp `.env` đã được đưa vào `.gitignore` để **không bao giờ bị đẩy lên GitHub**.
- Khi chia sẻ mã nguồn cho người khác hoặc push commit mới, luôn đảm bảo không đưa thư mục `data/` hoặc file `.env` thật vào kho chứa công khai.
