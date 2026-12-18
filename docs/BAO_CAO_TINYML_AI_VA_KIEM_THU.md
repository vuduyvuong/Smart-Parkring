# NỘI DUNG BỔ SUNG BÁO CÁO ĐỒ ÁN: TINYML AI, BẢNG KIỂM THỬ & TÀI LIỆU THAM KHẢO

> **Hướng dẫn ghép vào báo cáo Word 35 trang hiện tại:**
> - **Phần 1** → Chèn vào **Chương 3 (thêm Mục 3.7: TinyML và Mạng Nơ-ron đa tầng MLP)**.
> - **Phần 2** → Cập nhật **Chương 4 (Mục 4.5, 4.6, 4.7)** để bổ sung các trường MQTT/Firestore của TinyML AI.
> - **Phần 3** → Chèn vào **Chương 7 (cập nhật Mục 7.4, 7.5.7 và thêm Mục 7.10: Tích hợp mô hình TinyML AI trên ESP32)**.
> - **Phần 4** → Thay thế **Chương 8 (Mục 8.2 & 8.4)** — đã mở rộng lên `TC-24` và sửa câu mâu thuẫn `TC-16`.
> - **Phần 5** → Chép thẳng vào mục **Tài liệu tham khảo (Trang 31)**.

---

## PHẦN 1 — BỔ SUNG CHƯƠNG 3: CƠ SỞ LÝ THUYẾT

### 3.7. TinyML và Mạng Nơ-ron đa tầng (MLP) cho phát hiện cháy tại biên

**TinyML (Tiny Machine Learning)** là hướng triển khai các mô hình học máy gọn nhẹ trực tiếp trên vi điều khiển (MCU) có tài nguyên hạn chế như ESP32 (bộ nhớ SRAM khoảng 320 KB, xung nhịp 240 MHz) mà không phụ thuộc kết nối đám mây. Khác với các mô hình thị giác máy tính nặng như YOLO (đòi hỏi camera và hàng chục MB bộ nhớ), bài toán giám sát môi trường bãi đỗ xe sử dụng dữ liệu dạng bảng từ 3 cảm biến có sẵn (**Nhiệt độ DHT11**, **Độ ẩm DHT11**, **Khí Gas MQ-2**) nên phù hợp với kiến trúc **Mạng Nơ-ron đa tầng (Multi-Layer Perceptron – MLP)**.

So với phương pháp đặt ngưỡng cứng truyền thống (`if (gas > 2000)`), mô hình MLP học được mối quan hệ phi tuyến giữa đồng thời cả 3 đại lượng môi trường:
- Khi nồng độ khí gas tăng ở mức trung bình (`ADC ~ 1.200`) nhưng nhiệt độ mát và độ ẩm bình thường (khí thải từ phương tiện nổ máy trong hầm xe), mô hình phân loại **An toàn** hoặc **Cảnh báo sớm**, tránh báo cháy giả.
- Khi cùng mức `Gas ~ 1.200` đi kèm nhiệt độ tăng và độ ẩm giảm (dấu hiệu đám cháy âm ỉ sinh nhiệt), mô hình dự đoán xác suất cháy tiến sát **100%**, giúp **phát hiện sớm hơn ngưỡng cứng** và kích hoạt thoát hiểm kịp thời.
- Đầu ra của hàm kích hoạt **Sigmoid** ở lớp cuối nằm liên tục trong đoạn `[0.0, 1.0]` (tương ứng `0% – 100%` nguy cơ cháy), cho phép hệ thống phân tầng phản ứng linh hoạt thành 3 cấp độ (**An toàn – Cảnh báo sớm – Cháy khẩn cấp**).

---

## PHẦN 2 — CẬP NHẬT CHƯƠNG 4: MQTT TOPICS, PAYLOAD VÀ FIRESTORE

### 4.5 & 4.6. Cập nhật cấu trúc payload MQTT có tích hợp TinyML AI

Các topic MQTT hiện hữu được giữ nguyên để đảm bảo tương thích ngược, chỉ bổ sung các trường đầu ra của mô hình AI (`ai_fire_prob`, `ai_level`, `ai_fire_alert`):

**1. Topic `smartparking/telemetry` (ESP32 → Broker → Backend/App, chu kỳ 2 giây):**
```json
{
  "temperature": 33.3,
  "humidity": 82.0,
  "gas": 389,
  "flame": false,
  "ai_fire_prob": 0.006,
  "ai_level": "SAFE",
  "ai_fire_alert": false
}
```

**2. Topic `smartparking/alert` (gửi ngay khi thay đổi trạng thái `gas_alert`, `flame_alert`, `ai_fire_alert` hoặc `ai_level`):**
```json
{
  "gas_alert": false,
  "flame_alert": false,
  "ai_fire_alert": true,
  "ai_level": "FIRE",
  "ai_fire_prob": 0.998
}
```

**3. Topic `smartparking/event` (bổ sung sự kiện mới):**
- `AI_EARLY_WARNING`: AI phát hiện nguy cơ ở Cấp 1 (`35% – 70%`), còi bíp nhẹ nhắc kiểm tra, chưa mở barie.
- `ENVIRONMENT_WARNING`: Cảnh báo khẩn cấp Cấp 2 (`ai_fire_alert`, `gas_alert` hoặc `flame_alert`), tự động mở cả 2 barie và khóa đóng từ App.
- `MANUAL_CLOSE_BLOCKED_ALERT`: ESP32 từ chối lệnh đóng cổng từ App khi đang trong trạng thái cảnh báo cháy.

### 4.7. Cập nhật trường lưu trữ trên Firebase Firestore
- Collection `telemetry_latest` (`current`) và `telemetry_logs`: bổ sung `aiFireProb` (`number`), `aiLevel` (`"SAFE" | "WARNING" | "FIRE"`), `aiFireAlert` (`boolean`). Backend tự động ghi log sớm hơn chu kỳ 30 giây (tối thiểu 5 giây/lần) khi `aiLevel` thay đổi hoặc `aiFireProb` biến động `>= 15%`.
- Collection `alerts`: hỗ trợ thêm loại cảnh báo `AI_FIRE_ALERT` (TinyML AI phát hiện cháy sớm) và `AI_AND_SENSOR_ALERT` (AI và cảm biến phần cứng đồng thời báo cháy), lưu kèm `aiFireAlert`, `aiFireProb`, `aiLevel`.

---

## PHẦN 3 — BỔ SUNG CHƯƠNG 7: XÂY DỰNG VÀ NHÚNG MÔ HÌNH TINYML AI LÊN ESP32

### 7.4. Cập nhật hằng số cấu hình môi trường & AI trong firmware ESP32

| Hằng số / Biến | Giá trị | Ý nghĩa theo chương trình mới |
| :--- | :---: | :--- |
| `GAS_THRESHOLD` | `3000` | Ngưỡng ADC dự phòng cực đại (fail-safe) của MQ-2; trong dải `0 – 3000` mô hình TinyML AI giữ vai trò quyết định chính. |
| `AI_WARNING_THRESHOLD` | `0.35` (`35%`) | Ngưỡng kích hoạt **Cấp 1 (`WARNING`)**: còi bíp ngắt quãng (`200 ms` kêu / `1.200 ms` nghỉ), OLED cảnh báo, barie giữ đóng. |
| `AI_FIRE_THRESHOLD` | `0.70` (`70%`) | Ngưỡng kích hoạt **Cấp 2 (`FIRE`)**: hú còi liên tục, tự động mở khẩn cấp 2 barie `90°` và khóa lệnh đóng từ App. |
| `AI_CONFIRM_COUNT` | `2` | Số chu kỳ đọc liên tiếp (`2 × 2s = 4s`) để xác nhận cháy từ AI, giúp lọc nhiễu đột biến của ADC/DHT11. |
| `AI_MIN_GAS_GUARD` / `AI_HIGH_TEMP_GUARD` | `800` / `45.0°C` | Bộ lọc an toàn tránh báo giả trong phòng điều hòa lạnh (`~20°C`) khi không khí hoàn toàn sạch. |
| `ALARM_CLEAR_DELAY` | `2000 ms` | Thời gian môi trường an toàn liên tục tối thiểu trước khi tự động đóng lại 2 barie sau chế độ khẩn cấp. |

### 7.10. Quy trình xây dựng, huấn luyện và nhúng mô hình TinyML AI

#### 7.10.1. Tiền xử lý và đồng bộ dữ liệu phần cứng (`preprocess_data.py`)
Để mô hình học được tín hiệu sát thực tế phần cứng ESP32 (DHT11 + MQ-2 đọc ADC 12-bit tại `GPIO34`), nhóm thực hiện đồng bộ 2 bộ dữ liệu cháy công khai bằng Python (`pandas`, `scikit-learn`):

1. **Bộ dữ liệu 1 – Kaggle Smoke Detection IoT Dataset (`smoke_detection_iot.csv`, 62.630 mẫu gốc):**
   - Ánh xạ cột `Temperature[C] → Temperature`, `Humidity[%] → Humidity`, `TVOC[ppb] → Gas_Value`, `Fire Alarm → Fire_Alarm`.
   - Loại bỏ `30.738` mẫu thuộc 2 phiên trùng lặp nhân tạo có nhiệt độ âm tới `-22,01°C` (nằm ngoài dải hoạt động của DHT11), `1.429` mẫu nhiễu bão hòa (`TVOC > 1.500 ppb` tới `60.000 ppb` nhưng nhãn bằng `0`), và `1.116` mẫu ngoài dải đo vật lý DHT11 (`0–50°C`, `20–90% RH`) → còn **`29.347` mẫu**.
2. **Bộ dữ liệu 2 – Mendeley Indoor Laboratory Fire Dataset (8 tệp CSV thí nghiệm cháy bìa carton, vải và thiết bị điện, 11.797 mẫu gốc):**
   - Chuẩn hóa tiêu đề cột không đồng nhất giữa các tệp (xóa khoảng trắng thừa, gộp `Humidity% → Humidity`), lấy `TVOC` cùng đơn vị `ppb` làm `Gas_Value`.
   - Ánh xạ cột trạng thái 3 mức `Status` sang nhãn nhị phân: `Status = 2` (cháy/báo cháy) → `Fire_Alarm = 1`; `Status ∈ {0, 1}` → `Fire_Alarm = 0` → giữ đủ **`11.797` mẫu**.
3. **Gộp dữ liệu và chuẩn hóa về dải ADC 12-bit ESP32 (`0 – 4095`):**
   - Sau khi gộp (`41.144` mẫu) và loại `4.416` mẫu trùng lặp hoàn toàn (`0` giá trị thiếu, `0` xung đột nhãn), thu được tập dữ liệu sạch gồm **`36.728` mẫu** (`12.861` mẫu Bình thường – `35,02%`; `23.867` mẫu Cháy – `64,98%`).
   - Áp dụng cắt trần ngoại lai `TVOC` tại phân vị thứ 95 (`2.147 ppb`, mô phỏng ngưỡng bão hòa ADC của MQ-2) rồi nội suy bằng **`MinMaxScaler(feature_range=(0, 4095))`**. Kết quả: trung vị `Gas_Value` của lớp Bình thường là **`185,01`** và lớp Cháy là **`2.140,00`**, khớp trực tiếp với biên độ `analogRead(34)` thực tế trên mạch (`~330–395` trong không khí sạch).

#### 7.10.2. Kiến trúc mô hình, huấn luyện và gộp chuẩn hóa trọng số
- **Phân chia dữ liệu:** Chia `80%` huấn luyện (`29.382` mẫu) / `20%` kiểm định độc lập (`7.346` mẫu) theo phương pháp phân tầng (`stratify=y`, `random_state=42`). Bổ sung nhóm nhỏ mẫu biên vật lý (vùng cháy nhiệt độ cao `35–50°C` và bãi xe nắng nóng không khói `25–42°C`) **chỉ vào tập huấn luyện** để khắc phục điểm mù ngoại suy; tập kiểm định (`7.346` mẫu) giữ nguyên 100% dữ liệu thật.
- **Kiến trúc mạng (TensorFlow / Keras):**
  - `Input(3)`: `[Temperature, Humidity, Gas_Value]`
  - `Dense(16, activation='relu')` (64 tham số)
  - `Dense(8, activation='relu')` (136 tham số)
  - `Dense(1, activation='sigmoid')` (9 tham số)
  - **Tổng số tham số:** `209` trọng số `FLOAT32`.
- **Chiến lược huấn luyện & gộp `StandardScaler`:** Huấn luyện với bộ tối ưu **Adam** (`lr = 0,001`), hàm mất mát **Binary Cross-Entropy**, kèm `ReduceLROnPlateau` và `EarlyStopping(restore_best_weights=True)`. Sau khi huấn luyện trên đầu vào chuẩn hóa `StandardScaler`, nhóm **gộp trực tiếp tham số trung bình ($\mu$) và độ lệch chuẩn ($\sigma$) vào ma trận trọng số và bias của lớp `Dense(16)` đầu tiên**:
  $$W'_0 = \frac{W_0}{\sigma}, \qquad b'_0 = b_0 - \left(\frac{\mu}{\sigma}\right) W_0$$
  Nhờ kỹ thuật này, mô hình khắc phục hoàn toàn hiện tượng chết nơ-ron (Dead ReLU) do chênh lệch biên độ giữa `Temperature` (`0–50`) và `Gas_Value` (`0–4095`), đồng thời **ESP32 vẫn đưa thẳng giá trị cảm biến thô vào mô hình** mà không cần tính lại phép chuẩn hóa bên ngoài.

**Bảng 7.1. So sánh hiệu năng mô hình trước và sau khi tối ưu (trên tập Test thật 7.346 mẫu):**

| Chỉ số đánh giá | Bản cơ bản (chưa chuẩn hóa đầu vào) | Bản tối ưu (StandardScaler gộp trọng số + OOD-safe) | Mức cải thiện |
| :--- | :---: | :---: | :---: |
| **Test Accuracy** | `88,03%` | **`98,56%`** | `+10,53%` |
| **Precision (Lớp Cháy)** | `89,40%` | **`99,01%`** | `+9,61%` |
| **Recall (Lớp Cháy)** | `93,00%` | **`98,76%`** | `+5,76%` |
| **F1-Score (Lớp Cháy)** | `0,9092` | **`0,9889`** | `+0,0797` |
| **ROC-AUC** | `0,9366` | **`0,9985`** | Gần tiệm cận `1,0` |
| **Tỷ lệ báo giả (FPR)** | `20,46%` | **`1,83%`** (`47 / 2.572`) | Giảm hơn `11` lần |
| **Tỷ lệ bỏ sót cháy (FNR)** | `7,00%` | **`1,24%`** (`59 / 4.774`) | Giảm gần `6` lần |
| **Số nơ-ron chết Layer 1 (Dead ReLU)** | `5 / 16` | **`0 / 16`** | Triệt tiêu hoàn toàn |

#### 7.10.3. Đóng gói TensorFlow Lite và nhúng vào ESP32 (`model_data.h` & `fire_ai_model.h`)
- Mô hình Keras sau khi gộp trọng số được chuyển đổi bằng `TFLiteConverter` thành tệp nhị phân **`smart_parking_fire.tflite`** (dung lượng **`3.032 bytes`**, chỉ sử dụng 2 toán tử chuẩn `FULLY_CONNECTED` và `LOGISTIC`), rồi xuất thành mảng hằng số C++ trong tệp **`model_data.h`**.
- Để đảm bảo tương thích ổn định với **ESP32 Arduino Core 3.3.10** (vốn hay xung đột với các bản thư viện TFLite Micro cũ trên Arduino IDE), nhóm xây dựng tệp **`fire_ai_model.h`** hỗ trợ 2 chế độ biên dịch:
  - **Chế độ mặc định (`USE_TFLITE_MICRO = 0`):** Trình đọc FlatBuffer `TFL3` gọn nhẹ, nạp trực tiếp các tensor trọng số `FLOAT32` từ mảng `model_data[]` trong Flash (sử dụng `memcpy` an toàn căn chỉnh bộ nhớ cho kiến trúc Xtensa LX6) và thực thi suy luận mà không cấp phát bộ nhớ động (`0 bytes` heap).
  - **Chế độ tùy chọn (`USE_TFLITE_MICRO = 1`):** Sử dụng thư viện `Chirale_TensorFlowLite` (`tflite::MicroInterpreter`).
- **Tài nguyên đo thực tế khi biên dịch cho `ESP32 Dev Module`:**
  - Khối TinyML AI (`fire_ai_model.h` + `model_data.h`): **`4.983 bytes` Flash** (đã bao gồm `3.032 bytes` model), **`128 bytes` RAM tĩnh**, **`0 bytes` heap**.
  - Toàn bộ chương trình `SmartParking_ESP32`: **`1.024.375 bytes` (`78%` Flash)** và **`49.372 bytes` (`15%` RAM)**.
  - Thời gian suy luận đo trực tiếp trên chip ESP32-D0WD-V3 (`COM7`): **`65 – 150 µs`** (`~0,12 ms`/lần).

#### 7.10.4. Cơ chế phản ứng 3 cấp độ và khóa đóng cổng an toàn 3 lớp
Hệ thống kết hợp TinyML AI làm bộ quyết định chính trong dải `0 – 3000` cùng cảm biến lửa (`GPIO15`) và ngưỡng cứng `Gas > 3000` làm lớp dự phòng tức thời (fail-safe):
- **Cấp 0 – `SAFE` (`AI < 35%`):** Vận hành bình thường, OLED hiển thị `AI: X% [OK]` và `SYSTEM NORMAL`.
- **Cấp 1 – `WARNING` (`35% ≤ AI < 70%`):** Buzzer kêu bíp ngắt quãng (`200 ms` kêu / `1.200 ms` nghỉ), OLED hiển thị `AI WARNING! CHECK`, App hiển thị thẻ vàng **CẢNH BÁO SỚM** và gửi sự kiện `AI_EARLY_WARNING`; **2 barie vẫn đóng** để tránh mở cổng ngoài ý muốn khi chỉ có khí thải xe.
- **Cấp 2 – `FIRE` (`AI ≥ 70%` xác nhận 2 chu kỳ, hoặc `Gas > 3000`, hoặc `Flame == LOW`):**
  1. **Tại ESP32:** Bật Buzzer liên tục, tự động mở khẩn cấp cả 2 servo lên `90°`, khóa không cho đóng từ App (gửi sự kiện `MANUAL_CLOSE_BLOCKED_ALERT` nếu nhận lệnh `close`) và chỉ tự động đóng lại sau khi môi trường an toàn liên tục đủ `2 giây`.
  2. **Tại Backend API:** `POST /api/gates/control` kiểm tra trạng thái cảnh báo (`ai_fire_alert || gas_alert || flame_alert`) và trả mã lỗi **HTTP `409 Conflict`** nếu có yêu cầu `close`.
  3. **Tại Mobile App React Native:** Tự động **khóa mờ toàn bộ 3 nút `🔒 Đóng`**, chặn thêm trong `sendGateCommand()`, bật thông báo đẩy khẩn cấp trên điện thoại và hiển thị thanh nguy cơ cháy AI (`0–100%`).

---

## PHẦN 4 — CẬP NHẬT CHƯƠNG 8: BẢNG KIỂM THỬ (`TC-01` → `TC-24`) & NHẬN XÉT

### 8.2. Bảng kịch bản và kết quả kiểm thử hệ thống

*(Ghi chú: Các ca kiểm thử phần cứng ESP32/AI và Backend đã đo trực tiếp trên mạch ESP32-D0WD-V3 cổng `COM7` được điền số liệu thực tế; các ca kiểm thử tích hợp thực địa RFID/Broker/Mobile App để sẵn mẫu để nhóm xác nhận sau lần chạy toàn hệ thống.)*

| Mã | Chức năng | Thao tác kiểm thử | Kết quả mong đợi | Kết quả thực tế |
| :---: | :--- | :--- | :--- | :--- |
| **TC-01** | Khởi động ESP32 & nạp TinyML | Cấp nguồn mạch `COM7`, mở Serial Monitor `115200 baud`. | ESP32 khởi tạo ngoại vi, OLED, đọc thành công `model_data.h` (`3->16->8->1`), in `SMART PARKING READY`. | **Đạt** — Khởi động sạch; log in `TinyML Native TFL3 Runner \| Model: 3032 bytes \| Topology: 3->16->8->1 (Sigmoid)`. |
| **TC-02** | Đọc DHT11 | Quan sát nhiệt độ/độ ẩm trên Serial và OLED mỗi `2 giây`. | Giá trị nhiệt độ, độ ẩm hợp lệ, ổn định, không `NaN` kéo dài. | **Đạt** — Đọc ổn định `33,2–33,3°C`, độ ẩm `82,0%`, chu kỳ đúng `2s`. |
| **TC-03** | Đọc MQ-2 (GPIO34) | Quan sát giá trị ADC 12-bit trong không khí sạch sau làm nóng. | Giá trị ADC nằm trong nền sạch (`150–500`), phản ứng nhanh khi có khí gas/khói. | **Đạt** — Nền không khí sạch ổn định tại `331–393 / 4095`. |
| **TC-04** | Cảm biến lửa (`GPIO15`) | Kích hoạt đầu dò lửa theo hướng dẫn an toàn. | Mức `LOW` kích hoạt `flameAlert = true`, mở 2 barie và bật còi ngay lập tức. | `[Điền sau khi test cảm biến lửa]` |
| **TC-05** | Thẻ RFID hợp lệ | Quét thẻ UID trong `validCards[]` (`F587C705`, `6A9A4A01`). | Đọc đúng UID chữ hoa, phân loại đúng xe vào/ra theo danh sách active. | `[Điền sau khi test RFID]` |
| **TC-06** | Thẻ RFID không hợp lệ | Quét thẻ ngoài danh sách cho phép. | Không mở barie; gửi sự kiện `RFID_INVALID` lên MQTT. | `[Điền sau khi test RFID]` |
| **TC-07** | Luồng xe vào | Quét thẻ chưa active, đưa vật thể vào vùng `2–5 cm` của HC-SR04 vào rồi rút ra > `1s`. | Barie vào mở `90°`, tăng `occupied`, còi 2 bíp ngắn, gửi `CAR_ENTERED`, đóng barie `0°`. | `[Điền sau khi test mô hình]` |
| **TC-08** | Luồng xe ra | Quét thẻ đang active, cho xe đi qua HC-SR04 ra. | Barie ra mở `90°`, giảm `occupied`, còi 1 bíp dài, gửi `CAR_EXITED`, đóng barie `0°`. | `[Điền sau khi test mô hình]` |
| **TC-09** | Từ chối khi bãi đầy | Đưa `occupied = 10` và quét thẻ mới. | Từ chối mở cổng, OLED báo `PARKING FULL`, gửi `ENTRY_DENIED_FULL`. | `[Điền sau khi test mô hình]` |
| **TC-10** | Timeout không có xe | Mở barie bằng RFID nhưng không cho xe đi qua trong `30 giây`. | Sau `30s` barie tự đóng về `0°`, gửi sự kiện `*_TIMEOUT_NO_VEHICLE`. | `[Điền sau khi test mô hình]` |
| **TC-11** | Cảnh báo vượt ngưỡng cứng (`Gas > 3000` / Lửa) | Xì gas đậm vượt `3000` hoặc kích hoạt cảm biến lửa `DO = LOW`. | Còi hú liên tục, 2 servo mở `90°`, OLED báo khẩn cấp, MQTT bắn `alert` & `status`. | `[Điền sau khi test gas/lửa thật]` |
| **TC-12** | Khôi phục dữ liệu NVS | Lưu số xe active rồi nhấn reset / ngắt nguồn cấp lại cho ESP32. | `Preferences` khôi phục đúng số xe và danh sách UID sau khi khởi động lại. | **Đạt** — Khởi động lại tự động in `Khoi phuc so xe: 2`. |
| **TC-13** | Kết nối Wi-Fi & MQTT Broker | Chạy HiveMQ Broker cùng mạng LAN, kiểm tra kết nối ESP32. | ESP32 kết nối Wi-Fi, subscribe `smartparking/command`, gửi `SMART_PARKING_ONLINE`. | `[Điền sau khi test cùng Broker]` |
| **TC-14** | Tự kết nối lại khi mất mạng | Ngắt Wi-Fi/Broker tạm thời rồi bật lại. | ESP32 tự thử kết nối lại Wi-Fi (`10s`) / MQTT (`5s`) và tiếp tục publish dữ liệu. | `[Điền sau khi test ngắt mạng]` |
| **TC-15** | Mobile App nhận dữ liệu real-time | Mở App React Native kết nối WebSocket (`port 8000, /mqtt`). | Dashboard cập nhật số xe, cảm biến, thẻ **Nguy cơ cháy TinyML AI** và danh sách sự kiện. | `[Điền sau khi test trên App]` |
| **TC-16** | Điều khiển barie từ App | Gửi lệnh `open`/`close` (`entry`, `exit`, `both`) từ Dashboard App. | ESP32 nhận lệnh qua `mqttCallback()`, servo quay đúng góc, phản hồi `event` và `status`. | `[Điền sau khi test trên App]` |
| **TC-17** | Đồng bộ Backend & Firestore | Kiểm tra log Backend Node.js và dữ liệu các collection trên Firestore. | `parking_status`, `telemetry_logs`, `parking_sessions`, `events`, `alerts` lưu đầy đủ cả trường AI. | `[Điền sau khi test Backend]` |
| **TC-18** | Tính phí gửi xe | Thực hiện 1 cặp lượt `CAR_ENTERED` → `CAR_EXITED`. | Tính phí đúng công thức `max(1, ceil(giờ)) × 5.000 VND`, cập nhật doanh thu hôm nay trên App. | `[Điền sau khi test full luồng]` |
| **TC-19** | Tự đóng barie sau khi hết cháy | Đưa môi trường từ trạng thái cháy về an toàn (hoặc gõ `SIM OFF`). | Còi tắt ngay; sau `2 giây` an toàn liên tục 2 barie tự đóng về `0°`, cập nhật MQTT. | `[Điền sau khi test trên mạch]` |
| **TC-20** | Khóa liên động 2 cổng | Mở thủ công cổng vào rồi quét thẻ chiều ra. | Kiểm tra hành vi tránh mở đồng thời 2 cổng ngoài ý muốn (trừ lệnh `both` hoặc khẩn cấp). | `[Điền sau khi test mô hình]` |
| **TC-21** | **So sánh AI đa cảm biến vs ngưỡng cứng (`DEMO`)** | Gõ lệnh `DEMO` trên Serial Monitor để ESP32 tự suy luận 4 tình huống cùng `Gas = 1200`. | Cùng `Gas = 1200`: `25°C/65% → SAFE`, `30°C/75% → WARNING`, `36°C/55% → FIRE`, `40°C/45% → FIRE`; thời gian `< 1 ms`. | **Đạt** — Đo thật trên ESP32: `26,5% [SAFE]` (`128 µs`), `36,7% [WARNING]` (`65 µs`), `99,8% [FIRE]` (`65 µs`), `99,9% [FIRE]` (`66 µs`). |
| **TC-22** | **TinyML AI Cấp 1 (`WARNING 35–70%`)** | Gõ `SIM 30 75 1200` (hoặc tạo khí thải nhẹ). | Buzzer kêu bíp ngắt quãng, OLED hiện `AI WARNING! CHECK`, App hiện thẻ vàng **CẢNH BÁO SỚM**, **2 barie vẫn đóng** và chưa khóa nút Đóng. | **Đạt (Unit test Backend + ESP32)** — Backend không khóa đóng ở mức `WARNING`; `[Bổ sung ảnh OLED/App khi quay demo]`. |
| **TC-23** | **TinyML AI Cấp 2 (`FIRE ≥ 70%`) phát hiện cháy sớm** | Gõ `SIM 36 55 1200` (hoặc xì khí ga nhẹ `1500–1900` kèm nhiệt tăng). | Dù `Gas < 3000`, AI báo `FIRE (~99,8%)`, còi hú liên tục, **2 barie mở khẩn cấp `90°`**, OLED hiện `AI FIRE! 2 GATES OPEN`, App bật thông báo đẩy và lưu `AI_FIRE_ALERT` vào Firestore. | **Đạt (Suy luận ESP32 + Logic Backend)** — `[Bổ sung ảnh/video mở 2 barie & thông báo App]`. |
| **TC-24** | **Khóa không cho App đóng cổng khi báo cháy (3 lớp)** | Khi đang có `AI FIRE` (`SIM 36 55 1200`), `Gas > 3000` hoặc `Flame`, thử bấm nút `🔒 Đóng` trên App và gọi trực tiếp `POST /api/gates/control` (`close`). | Lớp 1 (App): khóa mờ 3 nút Đóng & chặn trong `sendGateCommand()`; Lớp 2 (Backend): trả HTTP `409 Conflict`; Lớp 3 (ESP32): từ chối đóng và gửi `MANUAL_CLOSE_BLOCKED_ALERT`. | **Đạt (5/5 unit test Backend & xác minh logic App/ESP32)** — Backend trả `409` cho `AI FIRE`, `Gas > 3000`, `Flame`; vẫn cho phép lệnh `open`. |

### 8.4. Nhận xét kết quả kiểm thử *(thay thế đoạn cũ bị mâu thuẫn ở Trang 28)*

Các ca kiểm thử từ `TC-01` đến `TC-24` bao phủ toàn bộ 4 tầng của hệ thống: cảm biến & TinyML AI trên ESP32, truyền thông MQTT, xử lý nghiệp vụ Backend/Firestore và giao diện điều khiển trên ứng dụng React Native. Trong phiên bản firmware mới (`SmartParking_ESP32.ino`), luồng nhận lệnh điều khiển qua `smartparking/command` (`mqtt.subscribe(TOPIC_COMMAND)` và `mqttCallback()`) đã được hoàn thiện đầy đủ nên ca kiểm thử `TC-16` đã sẵn sàng vận hành đồng bộ với ứng dụng di động.

Kết quả đo trực tiếp trên mạch ESP32-D0WD-V3 (`COM7`) chứng minh mô hình TinyML MLP (`3.032 bytes`, độ chính xác kiểm định `98,56%`) chạy ổn định ở tốc độ `65 – 150 µs`/lần suy luận mà không gây ảnh hưởng đến chu kỳ đo siêu âm, đọc RFID hay truyền tin MQTT. Cơ chế phản ứng 3 cấp độ (`SAFE / WARNING / FIRE`) kết hợp khóa đóng cổng an toàn 3 lớp (App UI – Backend API `HTTP 409` – ESP32 phần cứng) khắc phục rõ rệt nhược điểm báo giả hoặc bỏ sót cháy sớm của phương pháp đặt ngưỡng khí gas cố định.

---

## PHẦN 5 — TÀI LIỆU THAM KHẢO *(chèn vào Trang 31)*

1. **Espressif Systems**, *ESP32 Series Datasheet & Technical Reference Manual*, Espressif Documentation. Truy cập tại: https://docs.espressif.com/projects/esp-idf/en/latest/esp32/
2. **TensorFlow Authors**, *TensorFlow Lite for Microcontrollers (TinyML) Documentation*, Google AI. Truy cập tại: https://www.tensorflow.org/lite/microcontrollers
3. **S. Blattmann**, *Smoke Detection Dataset (IoT Sensor Readings)*, Kaggle Dataset, 2022. Truy cập tại: https://www.kaggle.com/datasets/deepcontractor/smoke-detection-dataset
4. **A. Nazir, H. Hejazi, A. Al-Kuwari et al.**, *Indoor Laboratory Fire Dataset*, Mendeley Data, V1, 2021, DOI: `10.17632/f3mjnbm9b3.1`. Truy cập tại: https://data.mendeley.com/datasets/f3mjnbm9b3/1
5. **F. Pedregosa et al.**, *Scikit-learn: Machine Learning in Python*, Journal of Machine Learning Research, vol. 12, pp. 2825–2830, 2011. Truy cập tại: https://scikit-learn.org/
6. **OASIS Standard**, *MQTT Version 3.1.1 / 5.0 Specification* và **HiveMQ** *MQTT Essentials Documentation*. Truy cập tại: https://www.hivemq.com/mqtt-essentials/
7. **Meta Open Source & Expo**, *React Native and Expo Router Official Documentation*. Truy cập tại: https://docs.expo.dev/
8. **Google Firebase**, *Cloud Firestore & Firebase Admin Node.js SDK Documentation*. Truy cập tại: https://firebase.google.com/docs/firestore
9. **OpenJS Foundation**, *Node.js & Express.js Web Framework Documentation*. Truy cập tại: https://expressjs.com/
10. **Hanwei Electronics / Aosong Electronics / NXP Semiconductors**, *Technical Datasheets: MQ-2 Semiconductor Gas Sensor, DHT11 Temperature & Humidity Sensor, HC-SR04 Ultrasonic Sensor, MFRC522 Contactless Reader IC*.
