"""
Tiền xử lý và đồng bộ dữ liệu (Data Preprocessing) cho hệ thống TinyML Smart Parking.

Đồng bộ 2 bộ dataset:
  1. Kaggle Smoke Detection IoT Dataset (archive/smoke_detection_iot.csv)
  2. Mendeley Indoor Laboratory Fire Dataset (f3mjnbm9b3-1/Indoor Laboratory Fire Dataset/*.csv)

Đầu ra:
  - DataFrame 4 cột chuẩn khớp phần cứng ESP32 (DHT11 + MQ-2 GPIO34):
      Features: Temperature (°C), Humidity (%), Gas_Value (0 - 4095)
      Label   : Fire_Alarm (0 = bình thường, 1 = cháy)
  - Lưu file CSV đã xử lý, đối tượng MinMaxScaler (.joblib), và metadata thống kê (.json).
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.preprocessing import MinMaxScaler

# =============================================================================
# Cấu hình đường dẫn & tham số phần cứng ESP32 (DHT11 + MQ-2 GPIO34)
# =============================================================================
BASE_DIR = Path(__file__).resolve().parent
DATASET1_PATH = BASE_DIR / "archive" / "smoke_detection_iot.csv"
DATASET2_DIR = BASE_DIR / "f3mjnbm9b3-1" / "Indoor Laboratory Fire Dataset"

OUTPUT_DIR = BASE_DIR / "processed"
OUTPUT_CSV = OUTPUT_DIR / "smart_parking_fire_dataset.csv"
OUTPUT_SCALER = OUTPUT_DIR / "gas_minmax_scaler.joblib"
OUTPUT_METADATA = OUTPUT_DIR / "preprocessing_metadata.json"

# Dải đo vật lý của cảm biến DHT11
DHT11_TEMP_MIN, DHT11_TEMP_MAX = 0.0, 50.0     # °C
DHT11_HUM_MIN, DHT11_HUM_MAX = 20.0, 90.0      # % RH

# Ngưỡng lọc nhiễu bão hòa TVOC nhưng nhãn báo cháy = 0 trong phiên lỗi của Dataset 1
DF1_ANOMALY_TVOC_THRESHOLD = 1500.0            # ppb

# Phân vị cắt trần ngoại lai TVOC trước khi scale về dải ADC 12-bit ESP32 (0 - 4095)
TVOC_CAP_QUANTILE = 0.95
ESP32_ADC_MIN, ESP32_ADC_MAX = 0.0, 4095.0

FINAL_COLUMNS = ["Temperature", "Humidity", "Gas_Value", "Fire_Alarm"]


def load_and_clean_dataset1(csv_path: Path) -> tuple[pd.DataFrame, dict[str, Any]]:
    """Đọc và làm sạch bộ 1 (smoke_detection_iot.csv)."""
    if not csv_path.exists():
        raise FileNotFoundError(f"Không tìm thấy Dataset 1 tại: {csv_path}")

    raw_df = pd.read_csv(csv_path)
    stats: dict[str, Any] = {"raw_rows": int(len(raw_df))}

    # Xác định các phiên đo dựa trên điểm reset của bộ đếm CNT
    df = raw_df.copy()
    df["session"] = (df["CNT"].diff().fillna(0) < 0).cumsum()

    # Loại 2 phiên trùng lặp nhân tạo có đường nhiệt độ âm xuống -22.01°C (Session 0 và 4)
    # (Session 0 trùng hệt sensor với Session 1; Session 4 trùng hệt sensor với Session 3)
    synthetic_cold_mask = df["session"].isin([0, 4])
    stats["removed_synthetic_cold_sessions"] = int(synthetic_cold_mask.sum())
    df = df.loc[~synthetic_cold_mask].copy()

    # Loại nhóm mẫu nghịch lý trong Session 3: TVOC tăng vọt > 1500 ppb (tới 60.000 ppb)
    # nhưng Fire Alarm vẫn bằng 0 (gây hỏng biên độ scaler và làm model học ngược)
    contradictory_mask = (df["Fire Alarm"] == 0) & (df["TVOC[ppb]"] > DF1_ANOMALY_TVOC_THRESHOLD)
    stats["removed_high_tvoc_non_alarm_anomalies"] = int(contradictory_mask.sum())
    df = df.loc[~contradictory_mask].copy()

    # Lọc về đúng dải đo vật lý của DHT11: Temperature [0, 50]°C và Humidity [20, 90]%
    dht11_mask = (
        df["Temperature[C]"].between(DHT11_TEMP_MIN, DHT11_TEMP_MAX)
        & df["Humidity[%]"].between(DHT11_HUM_MIN, DHT11_HUM_MAX)
    )
    stats["removed_outside_dht11_range"] = int((~dht11_mask).sum())
    df = df.loc[dht11_mask].copy()

    # Chọn và đổi tên 4 cột chuẩn (dùng TVOC[ppb] làm tín hiệu khí gas đồng nhất với bộ 2)
    clean_df = df[["Temperature[C]", "Humidity[%]", "TVOC[ppb]", "Fire Alarm"]].rename(
        columns={
            "Temperature[C]": "Temperature",
            "Humidity[%]": "Humidity",
            "TVOC[ppb]": "Gas_Value",
            "Fire Alarm": "Fire_Alarm",
        }
    )

    stats["cleaned_rows"] = int(len(clean_df))
    stats["class_counts"] = {
        str(k): int(v) for k, v in clean_df["Fire_Alarm"].value_counts().sort_index().items()
    }
    return clean_df, stats


def load_and_clean_dataset2(folder_path: Path) -> tuple[pd.DataFrame, dict[str, Any]]:
    """Đọc, chuẩn hóa tiêu đề cột không đồng nhất và ánh xạ nhãn cho bộ 2 (8 file CSV)."""
    csv_files = sorted(folder_path.glob("*.csv"))
    if not csv_files:
        raise FileNotFoundError(f"Không tìm thấy file CSV nào trong: {folder_path}")

    frames: list[pd.DataFrame] = []
    per_file_rows: dict[str, int] = {}

    for csv_file in csv_files:
        part = pd.read_csv(csv_file)
        # Xóa khoảng trắng thừa trong tên cột (ví dụ: 'Humidity ', ' Temperature  ', '  TVOC')
        part.columns = [col.strip() for col in part.columns]
        # Đồng nhất tên cột độ ẩm ('Humidity%' -> 'Humidity')
        if "Humidity%" in part.columns and "Humidity" not in part.columns:
            part = part.rename(columns={"Humidity%": "Humidity"})

        required = {"Temperature", "Humidity", "TVOC", "Status"}
        missing = required - set(part.columns)
        if missing:
            raise ValueError(f"File {csv_file.name} thiếu cột bắt buộc: {missing}")

        per_file_rows[csv_file.name] = int(len(part))
        frames.append(part[["Temperature", "Humidity", "TVOC", "Status"]])

    raw_df = pd.concat(frames, ignore_index=True)
    stats: dict[str, Any] = {
        "num_files": len(csv_files),
        "per_file_rows": per_file_rows,
        "raw_rows": int(len(raw_df)),
        "raw_status_counts": {
            str(k): int(v) for k, v in raw_df["Status"].value_counts().sort_index().items()
        },
    }

    # Lọc theo dải đo phần cứng DHT11 (đảm bảo nhất quán với bộ 1)
    dht11_mask = (
        raw_df["Temperature"].between(DHT11_TEMP_MIN, DHT11_TEMP_MAX)
        & raw_df["Humidity"].between(DHT11_HUM_MIN, DHT11_HUM_MAX)
    )
    stats["removed_outside_dht11_range"] = int((~dht11_mask).sum())
    df = raw_df.loc[dht11_mask].copy()

    # Ánh xạ cột nhãn Status (0: Bình thường, 1: Cảnh báo sớm / Detector OFF, 2: Cháy / Báo cháy)
    # -> Fire_Alarm nhị phân: Status == 2 -> 1 (Cháy), Status in {0, 1} -> 0 (Bình thường)
    clean_df = pd.DataFrame(
        {
            "Temperature": pd.to_numeric(df["Temperature"], errors="coerce"),
            "Humidity": pd.to_numeric(df["Humidity"], errors="coerce"),
            "Gas_Value": pd.to_numeric(df["TVOC"], errors="coerce"),
            "Fire_Alarm": (pd.to_numeric(df["Status"], errors="coerce") == 2).astype(int),
        }
    )

    stats["cleaned_rows"] = int(len(clean_df))
    stats["class_counts"] = {
        str(k): int(v) for k, v in clean_df["Fire_Alarm"].value_counts().sort_index().items()
    }
    return clean_df, stats


def merge_and_scale(
    df1: pd.DataFrame, df2: pd.DataFrame
) -> tuple[pd.DataFrame, MinMaxScaler, dict[str, Any]]:
    """Gộp 2 bộ dữ liệu, làm sạch NaN/trùng lặp, cắt trần ngoại lai TVOC và scale 0 - 4095."""
    merged = pd.concat([df1, df2], ignore_index=True)
    stats: dict[str, Any] = {"merged_rows_before_cleaning": int(len(merged))}

    # Ép kiểu số và loại giá trị thiếu (nếu có)
    for col in ["Temperature", "Humidity", "Gas_Value"]:
        merged[col] = pd.to_numeric(merged[col], errors="coerce")
    merged["Fire_Alarm"] = pd.to_numeric(merged["Fire_Alarm"], errors="coerce")

    na_rows = int(merged.isna().any(axis=1).sum())
    merged = merged.dropna().copy()
    merged["Fire_Alarm"] = merged["Fire_Alarm"].astype(int)
    stats["removed_missing_rows"] = na_rows

    # Kiểm tra xung đột nhãn (cùng bộ 3 feature nhưng khác Fire_Alarm)
    label_conflicts = int(
        merged.groupby(["Temperature", "Humidity", "Gas_Value"])["Fire_Alarm"].nunique().gt(1).sum()
    )
    stats["label_conflicts"] = label_conflicts

    # Loại các dòng trùng lặp hoàn toàn trên dữ liệu gốc TRƯỚC khi cắt trần bão hòa ADC
    # (không gom sau cắt trần để tránh làm mất trọng số các mẫu cháy nặng có TVOC khác nhau cùng chạm ngưỡng 4095)
    dup_rows = int(merged.duplicated().sum())
    merged = merged.drop_duplicates().reset_index(drop=True)
    stats["removed_duplicate_rows"] = dup_rows

    # Lưu thống kê TVOC trước khi cắt trần & chuẩn hóa
    raw_gas = merged["Gas_Value"].astype(float)
    tvoc_cap = float(raw_gas.quantile(TVOC_CAP_QUANTILE))
    capped_count = int((raw_gas > tvoc_cap).sum())

    stats["raw_tvoc_min"] = float(raw_gas.min())
    stats["raw_tvoc_max"] = float(raw_gas.max())
    stats["tvoc_cap_quantile"] = TVOC_CAP_QUANTILE
    stats["tvoc_cap_value_ppb"] = tvoc_cap
    stats["tvoc_capped_rows"] = capped_count

    # Cắt trần ngoại lai TVOC tại phân vị q95 (tương đương ngưỡng bão hòa ADC của MQ-2)
    merged["Gas_Value"] = raw_gas.clip(lower=0.0, upper=tvoc_cap)

    # Chuẩn hóa phần cứng bằng MinMaxScaler về đúng dải Analog 12-bit ESP32 GPIO34 (0 - 4095)
    scaler = MinMaxScaler(feature_range=(ESP32_ADC_MIN, ESP32_ADC_MAX))
    merged["Gas_Value"] = scaler.fit_transform(merged[["Gas_Value"]]).ravel()

    # Làm tròn sạch sẽ cho file CSV đầu ra (vẫn giữ chính xác biên độ 0.0 - 4095.0)
    merged["Temperature"] = merged["Temperature"].round(2)
    merged["Humidity"] = merged["Humidity"].round(2)
    merged["Gas_Value"] = merged["Gas_Value"].round(2)

    # Sắp xếp đúng thứ tự 4 cột yêu cầu
    merged = merged[FINAL_COLUMNS]

    stats["final_rows"] = int(len(merged))
    stats["final_class_counts"] = {
        str(k): int(v) for k, v in merged["Fire_Alarm"].value_counts().sort_index().items()
    }
    stats["final_class_ratio"] = {
        str(k): round(float(v) / len(merged), 4)
        for k, v in merged["Fire_Alarm"].value_counts().sort_index().items()
    }
    stats["scaler_params"] = {
        "feature_range": [ESP32_ADC_MIN, ESP32_ADC_MAX],
        "data_min_ppb": float(scaler.data_min_[0]),
        "data_max_ppb": float(scaler.data_max_[0]),
        "scale_factor": float(scaler.scale_[0]),
    }
    stats["summary_by_class"] = {
        str(label): {
            col: {
                "min": round(float(sub[col].min()), 2),
                "q25": round(float(sub[col].quantile(0.25)), 2),
                "median": round(float(sub[col].median()), 2),
                "q75": round(float(sub[col].quantile(0.75)), 2),
                "max": round(float(sub[col].max()), 2),
            }
            for col in ["Temperature", "Humidity", "Gas_Value"]
        }
        for label, sub in merged.groupby("Fire_Alarm")
    }

    return merged, scaler, stats


def main() -> None:
    print("=== BƯỚC 1: Đọc & làm sạch Dataset 1 (smoke_detection_iot.csv) ===")
    df1, stats1 = load_and_clean_dataset1(DATASET1_PATH)
    print(f"  Gốc: {stats1['raw_rows']:,} -> Sau làm sạch: {stats1['cleaned_rows']:,} | Nhãn: {stats1['class_counts']}")

    print("\n=== BƯỚC 2: Đọc & đồng bộ Dataset 2 (Indoor Laboratory Fire Dataset) ===")
    df2, stats2 = load_and_clean_dataset2(DATASET2_DIR)
    print(f"  Số file: {stats2['num_files']} | Gốc: {stats2['raw_rows']:,} -> Sau làm sạch: {stats2['cleaned_rows']:,} | Nhãn: {stats2['class_counts']}")

    print("\n=== BƯỚC 3: Gộp dữ liệu & chuẩn hóa Gas_Value về dải ESP32 GPIO34 (0 - 4095) ===")
    final_df, scaler, merge_stats = merge_and_scale(df1, df2)

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    final_df.to_csv(OUTPUT_CSV, index=False)
    joblib.dump(scaler, OUTPUT_SCALER)

    metadata = {
        "dataset1": stats1,
        "dataset2": stats2,
        "merged_and_scaled": merge_stats,
        "output_files": {
            "dataset_csv": str(OUTPUT_CSV.relative_to(BASE_DIR)),
            "scaler_joblib": str(OUTPUT_SCALER.relative_to(BASE_DIR)),
        },
    }
    OUTPUT_METADATA.write_text(json.dumps(metadata, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"  Tổng dòng cuối cùng : {merge_stats['final_rows']:,}")
    print(f"  Cột đầu ra          : {list(final_df.columns)}")
    print(f"  Phân bố Fire_Alarm  : {merge_stats['final_class_counts']} ({merge_stats['final_class_ratio']})")
    print(f"  Ngưỡng cắt TVOC q95 : {merge_stats['tvoc_cap_value_ppb']:.1f} ppb ({merge_stats['tvoc_capped_rows']:,} mẫu chạm trần -> 4095)")
    print(f"  Dải Temperature     : [{final_df['Temperature'].min():.2f}, {final_df['Temperature'].max():.2f}] °C")
    print(f"  Dải Humidity        : [{final_df['Humidity'].min():.2f}, {final_df['Humidity'].max():.2f}] %")
    print(f"  Dải Gas_Value (ADC) : [{final_df['Gas_Value'].min():.2f}, {final_df['Gas_Value'].max():.2f}]")
    print("\n=== 5 dòng đầu của DataFrame sau xử lý ===")
    print(final_df.head(5).to_string(index=False))
    print("\n=== Thống kê mô tả ===")
    print(final_df.describe().round(2).to_string())
    print(f"\nĐã lưu dataset tại : {OUTPUT_CSV}")
    print(f"Đã lưu scaler tại  : {OUTPUT_SCALER}")
    print(f"Đã lưu báo cáo tại : {OUTPUT_METADATA}")


if __name__ == "__main__":
    main()
