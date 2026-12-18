# HƯỚNG DẪN KIỂM THỬ HỆ THỐNG SMART PARKING (TỪ TINYML AI → PHẦN CỨNG ESP32 → BACKEND → APP)

> Tài liệu dành cho **Tester / Nhóm kiểm thử** tự thực hiện kiểm tra độc lập toàn bộ 4 tầng hệ thống mà không cần đọc mã nguồn. Mỗi bài test đều ghi rõ **Thao tác** và **Tiêu chí ĐẠT (PASS)**.

---

## PHẦN 0. CHUẨN BỊ MÔI TRƯỜNG & AN TOÀN TRƯỚC KHI TEST

### 0.1. Checklist an toàn phần cứng (bắt buộc kiểm tra trước khi cắm nguồn)
- [ ] **Hai Servo (GPIO26, GPIO27)** dùng nguồn **5V ngoài đủ dòng** (không lấy từ chân `3V3` của ESP32) và đã **nối chung GND** với ESP32.
- [ ] **RC522 RFID** dùng đúng nguồn **3.3V** (tuyệt đối không cấp 5V).
- [ ] Chân **ECHO của 2 HC-SR04 (GPIO33, GPIO35)** đã qua cầu phân áp/chuyển mức `5V → 3.3V`.
- [ ] Cáp USB nối ESP32 với máy tính nhận cổng **COM** (ví dụ: `COM7` – `USB-SERIAL CH340`).
- [ ] Máy tính chạy Broker/Backend, điện thoại chạy App Expo và ESP32 **cùng chung 1 mạng Wi-Fi** (`Smart_Parking`, IP máy chủ mặc định `192.168.137.1`).

### 0.2. Thứ tự khởi động chuẩn 4 tầng (khởi động đúng thứ tự 1 → 4)
1. **Khởi động MQTT Broker (HiveMQ / Mosquitto):** Đảm bảo mở đủ 2 cổng:
   - TCP `1883` (cho ESP32 và Backend)
   - WebSocket `8000` đường dẫn `/mqtt` (cho App React Native)
2. **Khởi động Backend Node.js + Firebase:**
   ```powershell
   cd D:\NAM4\LTUD-IoT\TinyML_Smart\Smart-Parkring\backend
   npm install
   # Tạo file .env từ .env.example (kiểm tra GAS_THRESHOLD=3000) và đặt file serviceAccountKey.json vào thư mục backend/
   npm run dev
   ```
   > **Dấu hiệu sẵn sàng:** Terminal in `[MQTT Worker] Connected to HiveMQ` và `[Backend] Smart Parking API running at http://0.0.0.0:3000`.
3. **Cấp nguồn / Nạp ESP32:** Mở [SmartParking_ESP32.ino](SmartParking_ESP32/SmartParking_ESP32.ino) trên Arduino IDE → chọn `ESP32 Dev Module` + cổng `COM7` (nếu chưa nạp thì bấm Upload) → mở **Serial Monitor**, đặt **`115200 baud`** và chọn **`Newline`** (hoặc **`Both NL & CR`**) ở góc phải khung Serial Monitor.
4. **Khởi động Mobile App (React Native / Expo):**
   ```powershell
   cd D:\NAM4\LTUD-IoT\TinyML_Smart\Smart-Parkring
   npm install
   npx expo start
   ```
   > Quét mã QR bằng ứng dụng **Expo Go** trên điện thoại (hoặc mở Android Emulator / Web).

### 0.3. Thông số cấu hình chuẩn để đối chiếu khi test
| Hạng mục | Giá trị chuẩn của hệ thống |
| :--- | :--- |
| Sức chứa bãi xe (`PARKING_CAPACITY`) | `10` xe |
| Thẻ RFID hợp lệ mặc định (`validCards`) | `F587C705`, `6A9A4A01` |
| Vùng phát hiện xe siêu âm (`HC-SR04`) | `2 cm – 5 cm`; trống liên tục `1 giây` để hoàn tất lượt |
| Thời gian tự đóng khi không có xe (`GATE_TIMEOUT`) | `30 giây` |
| Chu kỳ đọc môi trường & chạy AI (`SENSOR_INTERVAL`) | `2 giây` |
| Ngưỡng **Cấp 1 – AI WARNING** | `35% ≤ AI < 70%` (bíp nhẹ ngắt quãng, **không mở barie**) |
| Ngưỡng **Cấp 2 – AI FIRE** | `AI ≥ 70%` (xác nhận 2 chu kỳ = `4s`, hoặc tức thì trong `SIM`) + lọc `(Gas ≥ 800 hoặc Temp ≥ 45°C)` |
| Ngưỡng cứng dự phòng (`GAS_THRESHOLD` / `Flame`) | `Gas > 3000` (MQ-2) hoặc `Flame GPIO15 == LOW` |
| Thời gian an toàn trước khi tự đóng 2 barie (`ALARM_CLEAR_DELAY`) | `2 giây` liên tục |
| Đơn giá gửi xe | `5.000 VND / giờ` (làm tròn lên, tối thiểu `1 giờ`) |

---

## PHẦN 1. TEST TẦNG DỮ LIỆU & MÔ HÌNH TINYML AI (TRÊN MÁY TÍNH)

| Mã | Mục tiêu | Thao tác thực hiện | Tiêu chí ĐẠT (PASS) | KQ |
| :---: | :--- | :--- | :--- | :---: |
| **T1.1** | Tiền xử lý & chuẩn hóa `0–4095` | Mở PowerShell tại `D:\NAM4\LTUD-IoT\TinyML_Smart`, chạy:<br>`python preprocess_data.py` | - Lệnh thoát mã `0` không lỗi.<br>- Xuất đủ `36,728` dòng trong `processed/smart_parking_fire_dataset.csv`.<br>- Đúng 4 cột `Temperature, Humidity, Gas_Value, Fire_Alarm`.<br>- `Temperature ∈ [0, 50]`, `Humidity ∈ [20, 90]`, `Gas_Value ∈ [0.00, 4095.00]`. | ☐ |
| **T1.2** | Đánh giá toàn diện model TinyML AI & xuất biểu đồ | Chạy lệnh đánh giá 1 dòng tại thư mục gốc:<br>`python evaluate_model.py` | - Khớp 100% byte giữa `smart_parking_fire.tflite` và `SmartParking_ESP32/model_data.h` (`3,032 bytes`).<br>- Tập Test thật 20% (`7,346` mẫu): `Test Accuracy >= 98%`, `ROC-AUC >= 0.99`, `FPR < 3%`, `FNR < 2%`.<br>- Đạt `12/12` kịch bản ESP32 thực tế.<br>- Xuất đủ 3 biểu đồ vào `processed/evaluation/` (`confusion_matrix.png`, `roc_curve.png`, `gas_sensitivity_curve.png`). | ☐ |
| **T1.3** | Đảm bảo không lỗi biên dịch firmware | Mở `SmartParking_ESP32/SmartParking_ESP32.ino` trên Arduino IDE, bấm **Verify (✓)**. | Biên dịch `0` lỗi; bộ nhớ quanh `~78% Flash`, `~15% RAM`. | ☐ |

---

## PHẦN 2. TEST PHẦN CỨNG ESP32 & TINYML AI TRÊN MẠCH THẬT

> Mở **Serial Monitor (`115200 baud`, chế độ `Newline`)** trên cổng `COM7`.

### 2A. Kiểm tra khởi động, cảm biến & siêu âm
| Mã | Mục tiêu | Thao tác thực hiện | Tiêu chí ĐẠT (PASS) | KQ |
| :---: | :--- | :--- | :--- | :---: |
| **T2.1** | Khởi động mạch & nạp TinyML | Nhấn nút **EN/RST** trên ESP32 và quan sát Serial + OLED. | - Serial in đủ:<br>`TinyML Native TFL3 Runner \| Model: 3032 bytes \| Topology: 3->16->8->1 (Sigmoid)`<br>`RFID READY`, `SMART PARKING READY`.<br>- OLED sáng rõ, đủ 8 dòng không bị cắt chữ. | ☐ |
| **T2.2** | Cảm biến DHT11 & nền MQ-2 sạch | Chờ **1–2 phút** cho MQ-2 làm nóng ổn định trong không khí sạch. | - Cứ mỗi `2s` in khối `===== ENVIRONMENT =====`.<br>- `Temperature` và `Humidity` có số hợp lệ (không `nan`).<br>- `Gas` ổn định quanh `150–500`, `Flame alert: NO`.<br>- `AI Fire Prob < 10% \| Level: SAFE \| Infer: ~65–200 us`.<br>- OLED hiện `AI: 0% [OK]` (hoặc `<10%`) và `SYSTEM NORMAL`. | ☐ |
| **T2.3** | Hai cảm biến siêu âm HC-SR04 | Đưa bàn tay hoặc mô hình xe lại gần cảm biến siêu âm cổng vào (`2–5 cm`), rồi làm tương tự với cổng ra. | Serial in `Entry distance:` và `Exit distance:` giảm đúng về khoảng `2.0 – 5.0 cm` khi có vật cản, tăng lại khi rút tay ra. | ☐ |

### 2B. Kiểm tra nghiệp vụ bãi đỗ xe (RFID, Servo, Buzzer, NVS)
| Mã | Mục tiêu | Thao tác thực hiện | Tiêu chí ĐẠT (PASS) | KQ |
| :---: | :--- | :--- | :--- | :---: |
| **T2.4** | Xe vào bãi (RFID + Siêu âm) | 1. Quét thẻ hợp lệ (`F587C705`) chưa có trong bãi.<br>2. Đưa xe vào vùng `2–5 cm` của HC-SR04 cổng vào.<br>3. Rút xe ra khỏi vùng quét và chờ `1 giây`. | - Barie vào mở `90°`, Serial in `MO BARIE VAO`.<br>- Khi xe vào vùng quét: in `CONG VAO: DA PHAT HIEN XE`.<br>- Sau khi xe qua `1s`: Buzzer kêu **2 tiếng bíp ngắn**, barie đóng về `0°`, số xe trên OLED tăng `+1`, Serial in event `CAR_ENTERED`. | ☐ |
| **T2.5** | Xe ra bãi (RFID + Siêu âm) | 1. Quét lại đúng thẻ `F587C705` đang ở trong bãi.<br>2. Đưa xe qua vùng `2–5 cm` của HC-SR04 cổng ra rồi rút ra `1s`. | - Barie ra mở `90°` (`MO BARIE RA`).<br>- Khi xe qua xong: Buzzer kêu **1 tiếng bíp dài**, barie đóng `0°`, số xe giảm `-1`, Serial in event `CAR_EXITED`. | ☐ |
| **T2.6** | Thẻ RFID không hợp lệ | Quét 1 thẻ RFID lạ (không nằm trong `F587C705`, `6A9A4A01`). | Barie **không mở**, Serial in `THE KHONG HOP LE` và gửi `RFID_INVALID`. | ☐ |
| **T2.7** | Tự đóng khi hết `30s` chờ xe | Quét thẻ hợp lệ để barie mở nhưng **không đưa xe đi qua**, chờ `30 giây`. | Đúng `30s`, barie tự đóng `0°`, số xe không đổi, Serial in `TIMEOUT: KHONG CO XE`. | ☐ |
| **T2.8** | Lưu trạng thái chống mất điện (NVS) | Cho ít nhất 1 xe vào bãi (`Cars: 1/10`), sau đó **rút điện / nhấn nút EN/RST** trên ESP32. | Khi khởi động lại, Serial in đúng `Khoi phuc so xe: 1` (khớp số xe trước khi tắt điện) và OLED hiển thị lại đúng số xe đó. | ☐ |

### 2C. Kiểm tra TinyML AI 3 cấp độ & Cảm biến cháy thật (Trọng tâm!)
| Mã | Mục tiêu | Thao tác thực hiện | Tiêu chí ĐẠT (PASS) | KQ |
| :---: | :--- | :--- | :--- | :---: |
| **T2.9** | So sánh AI vs ngưỡng cứng (`DEMO`) | Tại ô nhập Serial Monitor, gõ **`DEMO`** rồi nhấn Enter. | ESP32 in bảng 4 tình huống **cùng `Gas = 1200`** (ngưỡng cũ `>2000` đều là `NO`):<br>- `25°C, 65%` → `26.5% [SAFE]`<br>- `30°C, 75%` → `36.7% [WARNING]`<br>- `36°C, 55%` → `99.8% [FIRE]`<br>- `40°C, 45%` → `99.9% [FIRE]`<br>- Thời gian suy luận `~60–160 us`. | ☐ |
| **T2.10** | Test thử công thức AI (`TEST`) | Gõ **`TEST 28 60 300`** rồi gõ **`TEST 42 40 2800`**. | - `TEST 28 60 300` → `~0.0% [SAFE]`<br>- `TEST 42 40 2800` → `~100.0% [FIRE]`<br>- **Không** làm còi kêu hay mở barie (chỉ tính thử). | ☐ |
| **T2.11** | AI Cấp 1 – `WARNING` (`SIM`) | Gõ **`SIM 30 75 1200`** rồi Enter. | - Serial in `[SIM MODE]`, `AI Fire Prob: 36.7% \| Level: WARNING`.<br>- Buzzer kêu **bíp ngắt quãng** (`tít... tít...`).<br>- OLED hiện `AI*:37% [WARN]` và `AI WARNING! CHECK`.<br>- **Cả 2 barie VẪN ĐÓNG (`0°`)**. | ☐ |
| **T2.12** | AI Cấp 2 – `FIRE` (`SIM`) | Gõ **`SIM 36 55 1200`** rồi Enter. *(Lưu ý: `Gas = 1200` nhỏ hơn ngưỡng cứng `3000`!)* | - Serial in `AI Fire Prob: 99.8% \| Level: FIRE` và `CANH BAO CHAY (AI/LUA/GAS): TU DONG MO CA 2 CUA!`.<br>- Buzzer **hú liên tục**.<br>- **Cả 2 Servo lập tức mở `90°`**.<br>- OLED hiện `AI*:100% [FIRE]` và `AI FIRE! 2 GATES OPEN`.<br>- Thử quét thẻ RFID lúc này → bị từ chối (`CANH BAO MOI TRUONG`). | ☐ |
| **T2.13** | Tự động đóng 2 barie khi an toàn | Gõ **`SIM OFF`** rồi Enter. | - Serial in `[SIM] Da tat gia lap` và quay về đọc DHT11/MQ-2 thật (`SAFE`).<br>- Buzzer **tắt ngay lập tức**.<br>- Đúng **`2 giây`** sau, **cả 2 Servo tự đóng về `0°`** (`MOI TRUONG AN TOAN: DONG CA 2 CUA!`), OLED về `SYSTEM NORMAL`. | ☐ |
| **T2.14** | Test cảm biến khí gas thật (MQ-2) | Dùng **bật lửa ga KHÔNG ĐÁNH LỬA** (chỉ ấn xì khí ga nhẹ cách đầu MQ-2 `2–5 cm`) hoặc khói nhang để `Gas` tăng lên **`1.500 – 2.500`** trong `4 giây`, sau đó đưa ra xa và quạt nhẹ. | - Chu kỳ 1 (`2s`): `AI Fire Prob` vọt lên `> 90%`, `Level: WARNING` (còi bíp trước).<br>- Chu kỳ 2 (`4s`): xác nhận `Level: FIRE` → còi hú liên tục, **2 barie mở `90°`** dù chưa vượt ngưỡng cứng `3000`.<br>- Khi quạt hết gas (`Gas < 800`): còi tắt và sau `2s` 2 barie tự đóng `0°`. | ☐ |
| **T2.15** | Test lớp bảo vệ cứng (`Gas > 3000` / Lửa) | Xì gas đậm cho `Gas > 3000`, hoặc bật lửa nhỏ trước mắt cảm biến lửa `GPIO15` (cách an toàn `15–20 cm`). | Kích hoạt báo cháy **ngay lập tức** (không cần chờ 2 chu kỳ AI), còi hú và mở cả 2 barie `90°`; khi tắt lửa/hết gas thì đóng sau `2s`. | ☐ |

---

## PHẦN 3. TEST TẦNG SERVER: MQTT BROKER, BACKEND API & FIREBASE

| Mã | Mục tiêu | Thao tác thực hiện | Tiêu chí ĐẠT (PASS) | KQ |
| :---: | :--- | :--- | :--- | :---: |
| **T3.1** | Kiểm tra trạng thái Backend | Chạy trên PowerShell:<br>`Invoke-RestMethod http://192.168.137.1:3000/api/health` | JSON trả về: `ok: True`, `mqttConnected: True`, `firebaseReady: True`, `espOnline: True`. | ☐ |
| **T3.2** | Kiểm tra dữ liệu AI trong Overview | Chạy:<br>`Invoke-RestMethod http://192.168.137.1:3000/api/overview` | `telemetry` có đủ `temperature`, `humidity`, `gas`, `flame`, `ai_fire_prob`, `ai_level`, `ai_fire_alert`; `alertState` khớp ESP32. | ☐ |
| **T3.3** | Kiểm tra Backend **chặn đóng cổng HTTP `409`** khi AI báo cháy | 1. Trên Serial ESP32, gõ **`SIM 36 55 1200`**.<br>2. Chạy lệnh thử đóng cổng qua API:<br>`try { Invoke-RestMethod -Method Post -Uri http://192.168.137.1:3000/api/gates/control -ContentType "application/json" -Body '{"gate":"both","action":"close"}' } catch { $_.Exception.Response.StatusCode.value__; $_.ErrorDetails.Message }`<br>3. Thử lại với `"action":"open"`.<br>4. Gõ **`SIM OFF`** trên ESP32. | - Lệnh `close` bị từ chối với mã lỗi **`409`** và thông báo: *"Đang có cảnh báo cháy (AI/Lửa/Khí Gas) — hệ thống khóa lệnh đóng cổng..."*.<br>- Lệnh `open` vẫn trả về `ok: True`.<br>- Sau `SIM OFF`, lệnh `close` hoạt động lại bình thường. | ☐ |
| **T3.4** | Kiểm tra dữ liệu lưu trên Firebase Firestore | Mở **Firebase Console → Firestore Database**, kiểm tra 6 collections sau khi chạy xong `T2.4`, `T2.5`, `T2.12`. | - `parking_status/current` và `telemetry_latest/current` cập nhật mới nhất.<br>- `telemetry_logs` có lưu `aiFireProb`, `aiLevel`, `aiFireAlert`.<br>- `parking_sessions` có phiên `Completed` kèm `fee: 5000` VND.<br>- `alerts` có bản ghi `AI_FIRE_ALERT`. | ☐ |

---

## PHẦN 4. TEST ỨNG DỤNG DI ĐỘNG REACT NATIVE (EXPO) — END-TO-END

| Mã | Mục tiêu | Thao tác thực hiện | Tiêu chí ĐẠT (PASS) | KQ |
| :---: | :--- | :--- | :--- | :---: |
| **T4.1** | Kết nối App ↔ HiveMQ ↔ Backend | Mở App → tab **Quản lý → MQTT & Cài đặt** → nhập Host LAN (`192.168.137.1`), Backend Port `3000`, WS Port `8000`, Path `/mqtt` → bấm **Kết nối HiveMQ & Backend**. | Quay về tab **Tổng quan (`/`)**: thấy chấm xanh `● MQTT Connected`, `Firebase OK`, `ESP32 Online`. | ☐ |
| **T4.2** | Hiển thị real-time & Sơ đồ ô đỗ | Quan sát Dashboard (`/`) và chuyển sang tab **Bãi xe (`/slots`)** khi quẹt thẻ xe vào/ra ở mạch thật. | Số xe `Occupied / Available`, thanh 10 ô đỗ, nhiệt độ/độ ẩm/gas và thẻ **🤖 Nguy cơ cháy TinyML AI (`0% • AN TOÀN`)** tự nhảy sau `≤ 2 giây` không cần reload App. | ☐ |
| **T4.3** | Điều khiển Mở/Đóng cổng thủ công | Trong trạng thái an toàn, bấm lần lượt: `🔓 Mở` Cổng vào → `🔒 Đóng` Cổng vào → `🔓 Mở cả 2 cửa` → `🔒 Đóng cả 2 cửa`. | - Servo trên mạch quay đúng góc `90° / 0°`.<br>- Badge trên App đổi đúng `OPEN / CLOSED`.<br>- Hiện thông báo xanh `✓ Đã gửi lệnh...` và ghi lịch sử `MANUAL_*` trong danh sách sự kiện. | ☐ |
| **T4.4** | Hiển thị **Cấp 1 (`WARNING`)** trên App | Trên Serial ESP32 gõ **`SIM 30 75 1200`**. | - Thẻ AI trên App đổi màu **vàng** (`37% • CẢNH BÁO SỚM`).<br>- Mục *Cảnh báo Môi trường & AI* hiện banner vàng cảnh báo sớm.<br>- **Cả 3 nút `🔒 Đóng` vẫn bấm được** (không khóa oan khi chưa cháy). | ☐ |
| **T4.5** | Hiển thị **Cấp 2 (`FIRE`)**, Thông báo đẩy & **KHÓA ĐÓNG CỔNG** | Trên Serial ESP32 gõ **`SIM 36 55 1200`** *(hoặc xì gas vào MQ-2 cho AI báo cháy)*. | - Thẻ AI đổi màu **đỏ** (`100% • BÁO CHÁY`), thanh tiến trình đầy 100%.<br>- Thanh trạng thái điện thoại bật **thông báo đẩy kèm chuông & rung** (`🤖🔥 TINYML AI BÁO CHÁY SỚM`).<br>- Trạng thái 2 cổng trên App tự nhảy sang **`OPEN`**.<br>- **Cả 3 nút `🔒 Đóng` (Cổng vào, Cổng ra, Cả 2 cửa) bị KHÓA MỜ không bấm được**, kèm dòng chữ đỏ giải thích lý do.<br>- Nút `🔓 Mở` vẫn cho bấm.<br>- Vào tab **Quản lý → Cảnh báo** thấy mục `TinyML AI Báo Cháy Sớm`, bấm **✓ Xác nhận** đổi thành `Đã xác nhận`. | ☐ |
| **T4.6** | Tự động mở khóa App khi hết cháy | Gõ **`SIM OFF`** trên Serial ESP32 (hoặc quạt tan khí gas). | - Thẻ AI quay về màu **xanh (`AN TOÀN`)**.<br>- Sau `2 giây`, 2 cổng trên App tự đổi về `CLOSED`.<br>- **Cả 3 nút `🔒 Đóng` tự động sáng lại và điều khiển bình thường**. | ☐ |
| **T4.7** | Kiểm thử doanh thu & lịch sử phiên | Thực hiện 1 lượt xe vào (`T2.4`) và 1 lượt xe ra (`T2.5`), sau đó xem mục *Lịch sử Xe vào/ra* trên Dashboard và tab **Quản lý → Doanh thu**. | Xuất hiện phiên gửi xe trạng thái `Đã ra`, hiển thị giờ vào, giờ ra, thời gian đỗ và phí `5.000 VND`; tổng `Doanh thu` tăng đúng `5.000 VND`. | ☐ |
| **T4.8** | Phục hồi khi mất mạng / Mở App giữa lúc cháy | 1. Tắt Wi-Fi trên điện thoại `5s` rồi bật lại.<br>2. Để ESP32 ở `SIM 36 55 1200`, tắt hẳn App rồi mở lại. | - Khi tắt Wi-Fi: App báo `Disconnected / Reconnecting`, bật lại tự nối thành công.<br>- Khi mở lại App giữa lúc đang cháy: App kéo trạng thái từ Backend và **vẫn khóa nút `🔒 Đóng`** ngay lập tức. | ☐ |

---

## PHẦN 5. XỬ LÝ NHANH CÁC LỖI THƯỜNG GẶP KHI TEST

| Hiện tượng gặp phải | Nguyên nhân | Cách khắc phục ngay |
| :--- | :--- | :--- |
| Nạp ESP32 báo `Could not open COM7: Access is denied` | Serial Monitor hoặc phần mềm khác đang mở giữ `COM7`. | Đóng khung Serial Monitor rồi nạp lại. |
| Gõ `DEMO` hoặc `SIM ...` trên Serial Monitor không phản hồi | Chưa bật ký tự xuống dòng cuối lệnh. | Ở góc phải dưới/trên Serial Monitor, đổi `No line ending` thành **`Newline`** hoặc **`Both NL & CR`**. |
| Mới cấp nguồn `Gas:` cao bất thường (`> 800`) | Cảm biến MQ-2 chưa đủ nhiệt làm nóng hoặc chiết áp vặn sát. | Chờ **1–3 phút** cho MQ-2 ổn định; nếu vẫn `> 800` trong không khí sạch, chỉnh nhẹ chiết áp trên module MQ-2. |
| App báo `MQTT Disconnected` hoặc không nối Backend | Sai IP LAN hoặc khác mạng Wi-Fi / Firewall Windows chặn port `8000`, `3000`. | Chạy `ipconfig` trên máy chủ để lấy đúng IPv4, nhập vào màn hình *Cài đặt* của App và mở Inbound Firewall cho TCP `1883`, `3000`, `8000`. |
| Bấm `🔒 Đóng` trên App không được / API báo lỗi `409` | **ĐÂY LÀ TÍNH NĂNG ĐÚNG** khi đang có `AI FIRE`, `Gas > 3000`, `Flame` hoặc quên tắt `SIM` mode. | Kiểm tra thẻ AI/cảm biến; nếu vừa test giả lập thì gõ **`SIM OFF`** trên Serial Monitor, chờ `2 giây` sẽ mở khóa lại. |
| Rút bật lửa khỏi MQ-2 nhưng 2 barie vẫn mở thêm `10–20s` | Khí ga còn đọng bên trong lưới cảm biến MQ-2. | Thổi/quạt nhẹ quanh đầu MQ-2 để `Gas` tụt xuống dưới `800`, `2 giây` sau 2 barie sẽ tự đóng. |

---

## PHẦN 6. BIÊN BẢN KẾT QUẢ KIỂM THỬ (TESTER ĐIỀN)

- **Ngày test:** `____ / ____ / 2026`
- **Người test (Tester):** `______________________________`
- **Tổng số ca kiểm thử:** `29` ca (`T1.1–T1.3`, `T2.1–T2.15`, `T3.1–T3.4`, `T4.1–T4.8`)
- **Số ca ĐẠT (PASS):** `____ / 29`  |  **Số ca LỖI (FAIL):** `____`
- **Ghi chú lỗi phát sinh (nếu có):**
  - `..................................................................................`
  - `..................................................................................`
