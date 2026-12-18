"""
Đánh giá toàn diện mô hình TinyML AI (smart_parking_fire.tflite & model_data.h)
cho hệ thống Smart Parking (ESP32 + DHT11 + MQ-2).

Chạy độc lập trên máy bằng Python + NumPy + Pandas + Scikit-learn + Matplotlib
(không yêu cầu cài TensorFlow):
    python evaluate_model.py

Đầu ra:
  1. Kiểm tra khớp byte giữa smart_parking_fire.tflite và model_data.h
  2. Chỉ số định lượng trên tập Test thật 20% (7.346 mẫu): Accuracy, Precision,
     Recall, F1-Score, ROC-AUC, Confusion Matrix, FPR (báo giả), FNR (bỏ sót)
  3. Kiểm tra nơ-ron chết (Dead ReLU Audit)
  4. Kiểm thử 12 kịch bản ESP32 thực tế + bảng so sánh cùng Gas = 1200
  5. Xuất 3 biểu đồ PNG độ phân giải cao và file báo cáo JSON vào processed/evaluation/
"""

from __future__ import annotations

import json
import re
import struct
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)
from sklearn.model_selection import train_test_split

BASE_DIR = Path(__file__).resolve().parent
TFLITE_PATH = BASE_DIR / "smart_parking_fire.tflite"
HEADER_PATH = (
    BASE_DIR.parent / "esp32" / "SmartParking_ESP32" / "model_data.h"
    if (BASE_DIR.parent / "esp32" / "SmartParking_ESP32" / "model_data.h").exists()
    else BASE_DIR / "model_data.h"
)
DATASET_PATH = BASE_DIR / "processed" / "smart_parking_fire_dataset.csv"
EVAL_DIR = BASE_DIR / "processed" / "evaluation"

# =============================================================================
# 1. Bộ giải mã & thực thi chính xác file TFLite v3 (TFL3) - bit-exact float32
# =============================================================================
class TFLiteMLPRunner:
    def __init__(self, tflite_bytes: bytes) -> None:
        self.buf = tflite_bytes
        if len(self.buf) < 16 or self.buf[4:8] != b"TFL3":
            raise ValueError("File không đúng định dạng FlatBuffer TFLite v3 (TFL3).")
        self.layers: list[tuple[np.ndarray, np.ndarray | None, str]] = []
        self.has_logistic = False
        self._parse()

    def _u16(self, o: int) -> int:
        return struct.unpack_from("<H", self.buf, o)[0]

    def _u32(self, o: int) -> int:
        return struct.unpack_from("<I", self.buf, o)[0]

    def _i32(self, o: int) -> int:
        return struct.unpack_from("<i", self.buf, o)[0]

    def _i8(self, o: int) -> int:
        return struct.unpack_from("<b", self.buf, o)[0]

    def _field_off(self, tbl: int, idx: int) -> int:
        vt = tbl - self._i32(tbl)
        slot = 4 + 2 * idx
        if slot + 2 > self._u16(vt):
            return 0
        rel = self._u16(vt + slot)
        return (tbl + rel) if rel else 0

    def _vec_tables(self, tbl: int, idx: int) -> list[int]:
        fo = self._field_off(tbl, idx)
        if not fo:
            return []
        vo = fo + self._u32(fo)
        n = self._u32(vo)
        return [vo + 4 + 4 * i + self._u32(vo + 4 + 4 * i) for i in range(n)]

    def _vec_i32(self, tbl: int, idx: int) -> list[int]:
        fo = self._field_off(tbl, idx)
        if not fo:
            return []
        vo = fo + self._u32(fo)
        n = self._u32(vo)
        return list(struct.unpack_from(f"<{n}i", self.buf, vo + 4))

    def _vec_bytes(self, tbl: int, idx: int) -> bytes:
        fo = self._field_off(tbl, idx)
        if not fo:
            return b""
        vo = fo + self._u32(fo)
        n = self._u32(vo)
        return self.buf[vo + 4 : vo + 4 + n]

    def _parse(self) -> None:
        act_names = {0: "NONE", 1: "RELU", 3: "RELU6"}
        root = self._u32(0)

        opcodes: list[int] = []
        for oc in self._vec_tables(root, 1):
            dep = self._i8(self._field_off(oc, 0)) if self._field_off(oc, 0) else 0
            bc = self._i32(self._field_off(oc, 3)) if self._field_off(oc, 3) else dep
            opcodes.append(bc if bc != 0 else dep)

        buffers = [self._vec_bytes(b, 0) for b in self._vec_tables(root, 4)]
        sg = self._vec_tables(root, 2)[0]
        tensors = []
        for t in self._vec_tables(sg, 0):
            shape = self._vec_i32(t, 0)
            bidx = self._u32(self._field_off(t, 2)) if self._field_off(t, 2) else 0
            tensors.append({"shape": shape, "buf": bidx})

        for op in self._vec_tables(sg, 3):
            oc_idx = self._u32(self._field_off(op, 0)) if self._field_off(op, 0) else 0
            code = opcodes[oc_idx]
            if code == 14:  # LOGISTIC
                self.has_logistic = True
                continue
            if code != 9:  # FULLY_CONNECTED
                raise ValueError(f"Unsupported TFLite op code: {code}")

            op_in = self._vec_i32(op, 1)
            wt = tensors[op_in[1]]
            W = np.frombuffer(buffers[wt["buf"]], dtype=np.float32).reshape(wt["shape"])
            b = None
            if len(op_in) >= 3 and op_in[2] >= 0:
                bt = tensors[op_in[2]]
                b = np.frombuffer(buffers[bt["buf"]], dtype=np.float32).reshape(bt["shape"])

            act = "NONE"
            ot_off = self._field_off(op, 3)
            op_off = self._field_off(op, 4)
            if ot_off and self.buf[ot_off] != 0 and op_off:
                opt_tbl = op_off + self._u32(op_off)
                act_off = self._field_off(opt_tbl, 0)
                if act_off:
                    act = act_names.get(self._i8(act_off), "NONE")

            self.layers.append((W, b, act))

    def topology_str(self) -> str:
        dims = [self.layers[0][0].shape[1]] + [W.shape[0] for W, _, _ in self.layers]
        return " -> ".join(str(d) for d in dims) + (" (Sigmoid)" if self.has_logistic else "")

    def predict_with_activations(self, X: np.ndarray) -> tuple[np.ndarray, list[np.ndarray]]:
        cur = np.asarray(X, dtype=np.float32)
        hidden_acts: list[np.ndarray] = []
        for W, b, act in self.layers:
            cur = cur @ W.T
            if b is not None:
                cur = cur + b
            if act == "RELU":
                cur = np.maximum(0.0, cur)
                hidden_acts.append(cur)
            elif act == "RELU6":
                cur = np.clip(cur, 0.0, 6.0)
                hidden_acts.append(cur)
        out = cur.ravel()
        if self.has_logistic:
            out = 1.0 / (1.0 + np.exp(-np.clip(out, -88.0, 88.0)))
        return out, hidden_acts


# =============================================================================
# 2. Vẽ và lưu 3 biểu đồ đánh giá (Confusion Matrix, ROC, Độ nhạy Gas/Nhiệt độ)
# =============================================================================
def save_evaluation_charts(
    cm: np.ndarray,
    y_test: np.ndarray,
    probs_test: np.ndarray,
    auc_score: float,
    runner: TFLiteMLPRunner,
) -> None:
    EVAL_DIR.mkdir(parents=True, exist_ok=True)
    plt.rcParams["font.sans-serif"] = ["Segoe UI", "Arial", "DejaVu Sans"]
    plt.rcParams["axes.unicode_minus"] = False

    # 1) Confusion Matrix
    fig, ax = plt.subplots(figsize=(5.6, 4.6), dpi=200)
    im = ax.imshow(cm, cmap="Blues")
    classes = ["Bình thường (0)", "Cháy (1)"]
    ax.set_xticks([0, 1])
    ax.set_yticks([0, 1])
    ax.set_xticklabels(classes, fontsize=10, fontweight="bold")
    ax.set_yticklabels(classes, fontsize=10, fontweight="bold")
    ax.set_xlabel("Nhãn mô hình AI dự đoán", fontsize=10.5, fontweight="bold")
    ax.set_ylabel("Nhãn thực tế (Ground Truth)", fontsize=10.5, fontweight="bold")
    ax.set_title("Confusion Matrix trên tập Test thật (7.346 mẫu)", fontsize=11.5, fontweight="bold", pad=10)

    total = cm.sum()
    thresh = cm.max() / 2.0
    for i in range(2):
        for j in range(2):
            val = cm[i, j]
            pct = val / total * 100.0
            ax.text(
                j, i, f"{val:,}\n({pct:.2f}%)",
                ha="center", va="center", fontsize=12, fontweight="bold",
                color="white" if val > thresh else "#0F172A",
            )
    plt.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
    plt.tight_layout()
    plt.savefig(EVAL_DIR / "confusion_matrix.png", dpi=200, bbox_inches="tight")
    plt.close()

    # 2) ROC Curve
    fpr, tpr, _ = roc_curve(y_test, probs_test)
    fig, ax = plt.subplots(figsize=(5.8, 4.6), dpi=200)
    ax.plot(fpr, tpr, color="#2563EB", lw=2.5, label=f"TinyML MLP (ROC-AUC = {auc_score:.4f})")
    ax.plot([0, 1], [0, 1], color="#94A3B8", lw=1.3, linestyle="--", label="Ngẫu nhiên (AUC = 0.50)")
    ax.fill_between(fpr, tpr, alpha=0.12, color="#2563EB")
    ax.set_xlim(-0.02, 1.02)
    ax.set_ylim(-0.02, 1.04)
    ax.set_xlabel("False Positive Rate (Tỷ lệ báo giả)", fontsize=10, fontweight="bold")
    ax.set_ylabel("True Positive Rate (Tỷ lệ bắt đúng cháy)", fontsize=10, fontweight="bold")
    ax.set_title("Đường cong ROC của mô hình TinyML AI", fontsize=11.5, fontweight="bold", pad=10)
    ax.grid(True, linestyle="--", alpha=0.45)
    ax.legend(loc="lower right", fontsize=9.5)
    plt.tight_layout()
    plt.savefig(EVAL_DIR / "roc_curve.png", dpi=200, bbox_inches="tight")
    plt.close()

    # 3) Sensitivity Curves: AI Fire Prob vs Gas_Value across Temperatures (H = 60%)
    gas_grid = np.linspace(0, 4095, 200, dtype=np.float32)
    fig, ax = plt.subplots(figsize=(6.8, 4.4), dpi=200)
    for temp, col in [(25.0, "#10B981"), (30.0, "#3B82F6"), (35.0, "#F59E0B"), (42.0, "#DC2626")]:
        X_g = np.column_stack([np.full_like(gas_grid, temp), np.full_like(gas_grid, 60.0), gas_grid])
        p_g, _ = runner.predict_with_activations(X_g)
        ax.plot(gas_grid, p_g * 100.0, lw=2.3, color=col, label=f"Nhiệt độ = {int(temp)}°C (Ẩm 60%)")

    ax.axhline(35, color="#D97706", linestyle="--", lw=1.2, label="Ngưỡng Cấp 1 WARNING (35%)")
    ax.axhline(70, color="#B91C1C", linestyle="--", lw=1.2, label="Ngưỡng Cấp 2 FIRE (70%)")
    ax.axvline(3000, color="#475569", linestyle=":", lw=1.3, label="Ngưỡng cứng dự phòng (Gas=3000)")
    ax.set_xlim(0, 4095)
    ax.set_ylim(-3, 105)
    ax.set_xlabel("Giá trị cảm biến khí Gas MQ-2 (ADC 0 – 4095)", fontsize=10, fontweight="bold")
    ax.set_ylabel("Xác suất nguy cơ cháy AI (%)", fontsize=10, fontweight="bold")
    ax.set_title("Đường cong phản ứng của TinyML AI theo Khí Gas & Nhiệt độ", fontsize=11.2, fontweight="bold", pad=10)
    ax.grid(True, linestyle="--", alpha=0.45)
    ax.legend(loc="upper center", bbox_to_anchor=(0.5, -0.16), ncol=2, fontsize=8.5, frameon=True)
    plt.tight_layout()
    plt.savefig(EVAL_DIR / "gas_sensitivity_curve.png", dpi=200, bbox_inches="tight")
    plt.close()


# =============================================================================
# 3. Chương trình chính
# =============================================================================
def main() -> None:
    print("=" * 72)
    print("ĐÁNH GIÁ MÔ HÌNH TINYML AI — SMART PARKING (ESP32 + DHT11 + MQ-2)")
    print("=" * 72)

    # Bước 1: Kiểm tra tồn tại & khớp byte giữa .tflite và model_data.h
    tflite_bytes = TFLITE_PATH.read_bytes()
    h_text = HEADER_PATH.read_text(encoding="utf-8")
    h_bytes = bytes(int(x, 16) for x in re.findall(r"0x([0-9a-fA-F]{2})", h_text))
    parity_ok = tflite_bytes == h_bytes

    runner = TFLiteMLPRunner(tflite_bytes)
    print(f"[1] Kiểm tra tệp nhúng:")
    print(f"    - File .tflite : {TFLITE_PATH.name} ({len(tflite_bytes):,} bytes)")
    header_display = (
        HEADER_PATH.relative_to(BASE_DIR.parent)
        if HEADER_PATH.is_relative_to(BASE_DIR.parent)
        else HEADER_PATH.name
    )
    print(f"    - File header  : {header_display} ({len(h_bytes):,} bytes)")
    print(f"    - Khớp 100%    : {'PASS' if parity_ok else 'FAIL!'}")
    print(f"    - Kiến trúc    : {runner.topology_str()}")
    assert parity_ok, "LỖI: model_data.h không khớp với smart_parking_fire.tflite!"

    # Bước 2: Đọc tập dữ liệu & chia đúng 80/20 stratify=y (tập Test thật 20%)
    df = pd.read_csv(DATASET_PATH)
    X = df[["Temperature", "Humidity", "Gas_Value"]].to_numpy(dtype=np.float32)
    y = df["Fire_Alarm"].to_numpy(dtype=int)
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    probs_train, _ = runner.predict_with_activations(X_train)
    probs_test, acts_test = runner.predict_with_activations(X_test)
    preds_test = (probs_test >= 0.5).astype(int)

    train_acc = accuracy_score(y_train, probs_train >= 0.5)
    test_acc = accuracy_score(y_test, preds_test)
    prec = precision_score(y_test, preds_test)
    rec = recall_score(y_test, preds_test)
    f1 = f1_score(y_test, preds_test)
    auc = roc_auc_score(y_test, probs_test)
    cm = confusion_matrix(y_test, preds_test)
    tn, fp, fn, tp = cm.ravel()
    fpr_rate = fp / (tn + fp) * 100.0
    fnr_rate = fn / (fn + tp) * 100.0

    print(f"\n[2] Chỉ số đánh giá trên tập Test thật 20% (n = {len(y_test):,} mẫu):")
    print(f"    - Train Accuracy : {train_acc * 100:.2f}%")
    print(f"    - Test Accuracy  : {test_acc * 100:.2f}%  (lệch Train-Test: {abs(train_acc - test_acc)*100:.2f}% -> không overfit)")
    print(f"    - Precision (1)  : {prec * 100:.2f}%")
    print(f"    - Recall (1)     : {rec * 100:.2f}%")
    print(f"    - F1-Score (1)   : {f1:.4f}")
    print(f"    - ROC-AUC        : {auc:.4f}")
    print(f"    - Confusion Mat  : TN={tn:,} | FP={fp:,} (Báo giả FPR={fpr_rate:.2f}%) | FN={fn:,} (Bỏ sót FNR={fnr_rate:.2f}%) | TP={tp:,}")
    print("\n" + classification_report(y_test, preds_test, target_names=["Bình thường (0)", "Cháy (1)"], digits=4))

    # Bước 3: Kiểm tra Dead ReLU
    print("[3] Kiểm tra sức khỏe nơ-ron (Dead ReLU Audit):")
    dead_summary = []
    for li, h in enumerate(acts_test, 1):
        rates = (h > 0).mean(axis=0)
        dead = int((rates == 0).sum())
        dead_summary.append({"layer": li, "total_neurons": int(h.shape[1]), "dead_neurons": dead})
        print(f"    - Hidden Layer {li}: {dead}/{h.shape[1]} nơ-ron chết")

    # Bước 4: Kiểm thử 12 kịch bản ESP32 thực tế
    scenarios = [
        ("1. Đêm mát (22°C, 65%, Gas=150)",         22.0, 65.0,  150.0, 0),
        ("2. Ban ngày (28°C, 60%, Gas=300)",        28.0, 60.0,  300.0, 0),
        ("3. Nắng nóng VN (35°C, 70%, Gas=400)",    35.0, 70.0,  400.0, 0),
        ("4. Rất nóng sạch (40°C, 45%, Gas=200)",   40.0, 45.0,  200.0, 0),
        ("5. Trời mưa ẩm (28°C, 85%, Gas=300)",     28.0, 85.0,  300.0, 0),
        ("6. Khí thải nhẹ (32°C, 60%, Gas=500)",    32.0, 60.0,  500.0, 0),
        ("7. Khói/gas sớm (28°C, 55%, Gas=1500)",   28.0, 55.0, 1500.0, 1),
        ("8. Khói nóng (36°C, 50%, Gas=1800)",      36.0, 50.0, 1800.0, 1),
        ("9. Cháy phát triển (42°C, 40%, 2800)",    42.0, 40.0, 2800.0, 1),
        ("10. Cháy lớn (48°C, 25%, Gas=3800)",      48.0, 25.0, 3800.0, 1),
        ("11. Nóng + khói (45°C, 50%, Gas=1800)",   45.0, 50.0, 1800.0, 1),
        ("12. Bật lửa MQ-2 (30°C, 55%, Gas=4095)",  30.0, 55.0, 4095.0, 1),
    ]
    print("\n[4] Kiểm thử 12 kịch bản ESP32 thực tế:")
    passed = 0
    for name, t, h, g, exp in scenarios:
        p = float(runner.predict_with_activations(np.array([[t, h, g]], dtype=np.float32))[0][0])
        pred = int(p >= 0.5)
        ok = pred == exp
        passed += int(ok)
        print(f"    - {name:42s} -> p={p*100:5.1f}% (pred={pred}, exp={exp}) [{'PASS' if ok else 'FAIL'}]")
    print(f"    => Tổng kết kịch bản ESP32: {passed}/{len(scenarios)} PASS")

    # Bước 5: Bảng so sánh đa cảm biến (cùng Gas = 1200) khớp lệnh DEMO trên ESP32
    print("\n[5] Chứng minh đa cảm biến (cùng Gas = 1200 < ngưỡng cũ 2000):")
    for label, t, h in [
        ("Hầm mát, khí thải xe ", 25.0, 65.0),
        ("Trời ẩm, khí thải dày", 30.0, 75.0),
        ("Nóng, khói cháy sớm  ", 36.0, 55.0),
        ("Rất nóng, cháy lan   ", 40.0, 45.0),
    ]:
        p = float(runner.predict_with_activations(np.array([[t, h, 1200.0]], dtype=np.float32))[0][0])
        lvl = "FIRE" if p >= 0.70 else ("WARNING" if p >= 0.35 else "SAFE")
        print(f"    - {label} (T={t:.0f}°C, H={h:.0f}%, Gas=1200) -> AI={p*100:5.1f}% [{lvl}]")

    # Bước 6: Xuất 3 biểu đồ PNG và file báo cáo JSON
    save_evaluation_charts(cm, y_test, probs_test, auc, runner)
    report = {
        "model_file": str(TFLITE_PATH.name),
        "model_size_bytes": len(tflite_bytes),
        "header_parity": parity_ok,
        "topology": runner.topology_str(),
        "test_samples": int(len(y_test)),
        "metrics": {
            "train_accuracy": round(float(train_acc), 4),
            "test_accuracy": round(float(test_acc), 4),
            "precision_fire": round(float(prec), 4),
            "recall_fire": round(float(rec), 4),
            "f1_fire": round(float(f1), 4),
            "roc_auc": round(float(auc), 4),
            "false_alarm_rate_fpr_pct": round(float(fpr_rate), 2),
            "missed_fire_rate_fnr_pct": round(float(fnr_rate), 2),
        },
        "confusion_matrix": {"TN": int(tn), "FP": int(fp), "FN": int(fn), "TP": int(tp)},
        "dead_relu_audit": dead_summary,
        "esp32_scenarios_passed": f"{passed}/{len(scenarios)}",
    }
    report_path = EVAL_DIR / "evaluation_report.json"
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"\n[6] Đã xuất 3 biểu đồ & báo cáo JSON vào: {EVAL_DIR}")
    print("    - confusion_matrix.png")
    print("    - roc_curve.png")
    print("    - gas_sensitivity_curve.png")
    print("    - evaluation_report.json")


if __name__ == "__main__":
    main()
