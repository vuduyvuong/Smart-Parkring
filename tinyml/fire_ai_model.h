#ifndef FIRE_AI_MODEL_H
#define FIRE_AI_MODEL_H

#include <Arduino.h>
#include <math.h>
#include <stdint.h>
#include <string.h>

#include "model_data.h"

// ============================================================================
// Che do thuc thi TinyML tren ESP32:
//   0 (Mac dinh - Khuyen nghi cho ESP32 Core 3.x):
//       Doc va suy luan truc tiep file FlatBuffer TFLite v3 trong model_data.h
//       KHONG can cai them thu vien TFLite Micro ngoai, < 1 KB RAM, 0 heap.
//   1 (Tuy chon):
//       Dung thu vien Chirale_TensorFlowLite (cai tu Library Manager).
// ============================================================================
#ifndef USE_TFLITE_MICRO
#define USE_TFLITE_MICRO 0
#endif

#if USE_TFLITE_MICRO

#include <TensorFlowLite.h>
#include <tensorflow/lite/micro/micro_interpreter.h>
#include <tensorflow/lite/micro/micro_mutable_op_resolver.h>
#include <tensorflow/lite/schema/schema_generated.h>

namespace fire_ai_internal {
constexpr int kTensorArenaSize = 6 * 1024;
alignas(16) uint8_t tensorArena[kTensorArenaSize];

const tflite::Model* tflModel = nullptr;
tflite::MicroInterpreter* interpreter = nullptr;
TfLiteTensor* inputTensor = nullptr;
TfLiteTensor* outputTensor = nullptr;
bool initialized = false;
}  // namespace fire_ai_internal

inline bool initFireAI() {
  using namespace fire_ai_internal;
  tflModel = tflite::GetModel(model_data);
  if (tflModel == nullptr || tflModel->version() != TFLITE_SCHEMA_VERSION) {
    return false;
  }

  static tflite::MicroMutableOpResolver<2> resolver;
  resolver.AddFullyConnected();
  resolver.AddLogistic();

  static tflite::MicroInterpreter staticInterpreter(
      tflModel, resolver, tensorArena, kTensorArenaSize);
  interpreter = &staticInterpreter;

  if (interpreter->AllocateTensors() != kTfLiteOk) {
    return false;
  }

  inputTensor = interpreter->input(0);
  outputTensor = interpreter->output(0);
  if (inputTensor == nullptr || outputTensor == nullptr) {
    return false;
  }

  initialized = true;
  return true;
}

inline float predictFireProbability(float temperature, float humidity, float gasValue) {
  using namespace fire_ai_internal;
  if (!initialized || inputTensor == nullptr || outputTensor == nullptr) {
    return -1.0f;
  }

  inputTensor->data.f[0] = temperature;
  inputTensor->data.f[1] = humidity;
  inputTensor->data.f[2] = gasValue;

  if (interpreter->Invoke() != kTfLiteOk) {
    return -1.0f;
  }

  return outputTensor->data.f[0];
}

inline void printFireAIInfo() {
  Serial.print("TinyML Backend: TFLite Micro | Model size: ");
  Serial.print(model_data_len);
  Serial.println(" bytes");
}

#else

// ============================================================================
// Lightweight Native TFLite v3 (TFL3) FlatBuffer Runner cho ESP32
// - Tai truc tiep trong so FLOAT32 tu mang model_data[] trong Flash
// - Tu dong phan tich do thi FullyConnected (RELU/RELU6/NONE) + Logistic
// - An toan can chinh bo nho (memcpy) cho kien truc Xtensa LX6 / RISC-V
// ============================================================================

namespace fire_ai_internal {

constexpr int kMaxLayers = 6;
constexpr int kMaxNeurons = 64;
constexpr int kOpFullyConnected = 9;
constexpr int kOpLogistic = 14;
constexpr int kTensorFloat32 = 0;

struct DenseLayerView {
  int inDim = 0;
  int outDim = 0;
  int8_t activation = 0;  // 0: NONE, 1: RELU, 3: RELU6
  const uint8_t* weightBytes = nullptr;
  const uint8_t* biasBytes = nullptr;
};

DenseLayerView layers[kMaxLayers];
int numLayers = 0;
bool hasFinalLogistic = false;
bool initialized = false;

inline uint16_t readU16(const uint8_t* buf, uint32_t off) {
  uint16_t v = 0;
  memcpy(&v, buf + off, sizeof(v));
  return v;
}

inline uint32_t readU32(const uint8_t* buf, uint32_t off) {
  uint32_t v = 0;
  memcpy(&v, buf + off, sizeof(v));
  return v;
}

inline int32_t readI32(const uint8_t* buf, uint32_t off) {
  int32_t v = 0;
  memcpy(&v, buf + off, sizeof(v));
  return v;
}

inline int8_t readI8(const uint8_t* buf, uint32_t off) {
  return static_cast<int8_t>(buf[off]);
}

inline float readF32(const uint8_t* ptr) {
  float v = 0.0f;
  memcpy(&v, ptr, sizeof(v));
  return v;
}

inline uint32_t fieldOffset(const uint8_t* buf, uint32_t len, uint32_t tbl, uint32_t fieldIdx) {
  if (tbl + 4u > len) return 0;
  int32_t vrel = readI32(buf, tbl);
  int32_t vposSigned = static_cast<int32_t>(tbl) - vrel;
  if (vposSigned < 0 || static_cast<uint32_t>(vposSigned) + 4u > len) return 0;
  uint32_t vtbl = static_cast<uint32_t>(vposSigned);
  uint16_t vsize = readU16(buf, vtbl);
  uint32_t slot = 4u + 2u * fieldIdx;
  if (slot + 2u > vsize || vtbl + slot + 2u > len) return 0;
  uint16_t rel = readU16(buf, vtbl + slot);
  if (rel == 0 || tbl + rel >= len) return 0;
  return tbl + rel;
}

inline bool readVectorHeader(
    const uint8_t* buf,
    uint32_t len,
    uint32_t tbl,
    uint32_t fieldIdx,
    uint32_t& dataStart,
    uint32_t& count) {
  uint32_t fo = fieldOffset(buf, len, tbl, fieldIdx);
  if (fo == 0 || fo + 4u > len) return false;
  uint32_t vo = fo + readU32(buf, fo);
  if (vo + 4u > len) return false;
  count = readU32(buf, vo);
  dataStart = vo + 4u;
  return dataStart <= len;
}

inline uint32_t readTableVecElem(const uint8_t* buf, uint32_t len, uint32_t vecStart, uint32_t idx) {
  uint32_t p = vecStart + 4u * idx;
  if (p + 4u > len) return 0;
  uint32_t target = p + readU32(buf, p);
  return (target < len) ? target : 0;
}

inline bool getBufferData(
    const uint8_t* buf,
    uint32_t len,
    uint32_t buffersVecStart,
    uint32_t buffersCount,
    uint32_t bufIdx,
    const uint8_t*& outPtr,
    uint32_t& outLen) {
  if (bufIdx >= buffersCount) return false;
  uint32_t bTbl = readTableVecElem(buf, len, buffersVecStart, bufIdx);
  if (bTbl == 0) return false;
  uint32_t dStart = 0;
  uint32_t dLen = 0;
  if (!readVectorHeader(buf, len, bTbl, 0, dStart, dLen)) {
    outPtr = nullptr;
    outLen = 0;
    return true;
  }
  if (dStart + dLen > len) return false;
  outPtr = buf + dStart;
  outLen = dLen;
  return true;
}

}  // namespace fire_ai_internal

inline bool initFireAI() {
  using namespace fire_ai_internal;
  initialized = false;
  numLayers = 0;
  hasFinalLogistic = false;

  const uint8_t* buf = model_data;
  const uint32_t len = model_data_len;

  // Kiem tra header FlatBuffer TFLite v3 ("TFL3")
  if (len < 16u || buf[4] != 'T' || buf[5] != 'F' || buf[6] != 'L' || buf[7] != '3') {
    return false;
  }

  uint32_t root = readU32(buf, 0);
  if (root >= len) return false;

  // 1. Doc bang OperatorCodes (Model field 1)
  uint32_t opCodesStart = 0, opCodesCount = 0;
  if (!readVectorHeader(buf, len, root, 1, opCodesStart, opCodesCount) || opCodesCount == 0) {
    return false;
  }
  if (opCodesCount > 32u) return false;
  int32_t opCodes[32];
  for (uint32_t i = 0; i < opCodesCount; ++i) {
    uint32_t ocTbl = readTableVecElem(buf, len, opCodesStart, i);
    if (ocTbl == 0) return false;
    uint32_t depOff = fieldOffset(buf, len, ocTbl, 0);
    uint32_t bcOff = fieldOffset(buf, len, ocTbl, 3);
    int32_t dep = depOff ? static_cast<int32_t>(readI8(buf, depOff)) : 0;
    int32_t bc = bcOff ? readI32(buf, bcOff) : dep;
    if (bc == 0 && dep != 0) bc = dep;
    opCodes[i] = bc;
  }

  // 2. Doc bang Buffers (Model field 4)
  uint32_t buffersStart = 0, buffersCount = 0;
  if (!readVectorHeader(buf, len, root, 4, buffersStart, buffersCount) || buffersCount == 0) {
    return false;
  }

  // 3. Doc SubGraph 0 (Model field 2)
  uint32_t sgVecStart = 0, sgCount = 0;
  if (!readVectorHeader(buf, len, root, 2, sgVecStart, sgCount) || sgCount == 0) {
    return false;
  }
  uint32_t sgTbl = readTableVecElem(buf, len, sgVecStart, 0);
  if (sgTbl == 0) return false;

  uint32_t tensorsStart = 0, tensorsCount = 0;
  uint32_t opsStart = 0, opsCount = 0;
  if (!readVectorHeader(buf, len, sgTbl, 0, tensorsStart, tensorsCount)) return false;
  if (!readVectorHeader(buf, len, sgTbl, 3, opsStart, opsCount)) return false;

  // 4. Duyet danh sach Operators va trích xuat cac lop FullyConnected + Logistic
  for (uint32_t oi = 0; oi < opsCount; ++oi) {
    uint32_t opTbl = readTableVecElem(buf, len, opsStart, oi);
    if (opTbl == 0) return false;

    uint32_t ocIdxOff = fieldOffset(buf, len, opTbl, 0);
    uint32_t ocIdx = ocIdxOff ? readU32(buf, ocIdxOff) : 0;
    if (ocIdx >= opCodesCount) return false;
    int32_t code = opCodes[ocIdx];

    if (code == kOpLogistic) {
      if (numLayers == 0) return false;
      hasFinalLogistic = true;
      continue;
    }

    if (code != kOpFullyConnected) {
      return false;  // Chi ho tro MLP (FullyConnected + Logistic)
    }
    if (numLayers >= kMaxLayers) return false;

    // Doc danh sach input tensor cua FullyConnected: [input, weights, bias(optional)]
    uint32_t inVecStart = 0, inCount = 0;
    if (!readVectorHeader(buf, len, opTbl, 1, inVecStart, inCount) || inCount < 2u) {
      return false;
    }
    if (inVecStart + inCount * 4u > len) return false;

    int32_t wTensorIdx = readI32(buf, inVecStart + 4u);
    int32_t bTensorIdx = (inCount >= 3u) ? readI32(buf, inVecStart + 8u) : -1;
    if (wTensorIdx < 0 || static_cast<uint32_t>(wTensorIdx) >= tensorsCount) return false;

    // Doc Tensor weights (shape [outDim, inDim], type FLOAT32)
    uint32_t wTbl = readTableVecElem(buf, len, tensorsStart, static_cast<uint32_t>(wTensorIdx));
    if (wTbl == 0) return false;

    uint32_t wTypeOff = fieldOffset(buf, len, wTbl, 1);
    int8_t wType = wTypeOff ? readI8(buf, wTypeOff) : 0;
    if (wType != kTensorFloat32) return false;

    uint32_t wShapeStart = 0, wShapeCount = 0;
    if (!readVectorHeader(buf, len, wTbl, 0, wShapeStart, wShapeCount) || wShapeCount != 2u) {
      return false;
    }
    int32_t outDim = readI32(buf, wShapeStart);
    int32_t inDim = readI32(buf, wShapeStart + 4u);
    if (inDim <= 0 || outDim <= 0 || inDim > kMaxNeurons || outDim > kMaxNeurons) {
      return false;
    }

    uint32_t wBufIdxOff = fieldOffset(buf, len, wTbl, 2);
    uint32_t wBufIdx = wBufIdxOff ? readU32(buf, wBufIdxOff) : 0;
    const uint8_t* wBytes = nullptr;
    uint32_t wBytesLen = 0;
    if (!getBufferData(buf, len, buffersStart, buffersCount, wBufIdx, wBytes, wBytesLen)) {
      return false;
    }
    if (wBytes == nullptr || wBytesLen != static_cast<uint32_t>(inDim * outDim) * 4u) {
      return false;
    }

    // Doc Tensor bias (neu co)
    const uint8_t* bBytes = nullptr;
    if (bTensorIdx >= 0) {
      if (static_cast<uint32_t>(bTensorIdx) >= tensorsCount) return false;
      uint32_t bTbl = readTableVecElem(buf, len, tensorsStart, static_cast<uint32_t>(bTensorIdx));
      if (bTbl == 0) return false;
      uint32_t bTypeOff = fieldOffset(buf, len, bTbl, 1);
      int8_t bType = bTypeOff ? readI8(buf, bTypeOff) : 0;
      if (bType != kTensorFloat32) return false;

      uint32_t bBufIdxOff = fieldOffset(buf, len, bTbl, 2);
      uint32_t bBufIdx = bBufIdxOff ? readU32(buf, bBufIdxOff) : 0;
      uint32_t bBytesLen = 0;
      if (!getBufferData(buf, len, buffersStart, buffersCount, bBufIdx, bBytes, bBytesLen)) {
        return false;
      }
      if (bBytes == nullptr || bBytesLen != static_cast<uint32_t>(outDim) * 4u) {
        return false;
      }
    }

    // Doc fused_activation_function tu FullyConnectedOptions (Operator field 3 & 4)
    int8_t activation = 0;
    uint32_t optTypeOff = fieldOffset(buf, len, opTbl, 3);
    uint32_t optTblOff = fieldOffset(buf, len, opTbl, 4);
    if (optTypeOff && buf[optTypeOff] != 0 && optTblOff) {
      uint32_t optTbl = optTblOff + readU32(buf, optTblOff);
      uint32_t actOff = fieldOffset(buf, len, optTbl, 0);
      if (actOff) {
        activation = readI8(buf, actOff);
      }
    }

    DenseLayerView& layer = layers[numLayers++];
    layer.inDim = inDim;
    layer.outDim = outDim;
    layer.activation = activation;
    layer.weightBytes = wBytes;
    layer.biasBytes = bBytes;
  }

  // Xac minh kich thuoc dau vao = 3 (Temp, Humidity, Gas) va dau ra = 1 (Fire Prob)
  if (numLayers == 0 || layers[0].inDim != 3 || layers[numLayers - 1].outDim != 1) {
    return false;
  }
  for (int l = 1; l < numLayers; ++l) {
    if (layers[l].inDim != layers[l - 1].outDim) {
      return false;
    }
  }

  initialized = true;
  return true;
}

inline float predictFireProbability(float temperature, float humidity, float gasValue) {
  using namespace fire_ai_internal;
  if (!initialized) {
    return -1.0f;
  }

  float bufA[kMaxNeurons];
  float bufB[kMaxNeurons];
  bufA[0] = temperature;
  bufA[1] = humidity;
  bufA[2] = gasValue;

  float* cur = bufA;
  float* nxt = bufB;

  for (int l = 0; l < numLayers; ++l) {
    const DenseLayerView& layer = layers[l];
    for (int o = 0; o < layer.outDim; ++o) {
      float acc = layer.biasBytes ? readF32(layer.biasBytes + static_cast<uint32_t>(o) * 4u) : 0.0f;
      const uint8_t* wRow =
          layer.weightBytes + static_cast<uint32_t>(o * layer.inDim) * 4u;
      for (int i = 0; i < layer.inDim; ++i) {
        acc += cur[i] * readF32(wRow + static_cast<uint32_t>(i) * 4u);
      }
      if (layer.activation == 1) {
        if (acc < 0.0f) acc = 0.0f;  // ReLU
      } else if (layer.activation == 3) {
        if (acc < 0.0f) acc = 0.0f;  // ReLU6
        else if (acc > 6.0f) acc = 6.0f;
      }
      nxt[o] = acc;
    }
    float* tmp = cur;
    cur = nxt;
    nxt = tmp;
  }

  float out = cur[0];
  if (hasFinalLogistic) {
    if (out > 88.0f) out = 88.0f;
    if (out < -88.0f) out = -88.0f;
    out = 1.0f / (1.0f + expf(-out));
  }
  return out;
}

inline void printFireAIInfo() {
  using namespace fire_ai_internal;
  Serial.print("TinyML Native TFL3 Runner | Model: ");
  Serial.print(model_data_len);
  Serial.print(" bytes | Topology: 3");
  for (int l = 0; l < numLayers; ++l) {
    Serial.print("->");
    Serial.print(layers[l].outDim);
  }
  Serial.println(hasFinalLogistic ? " (Sigmoid)" : "");
}

#endif  // USE_TFLITE_MICRO
#endif  // FIRE_AI_MODEL_H
