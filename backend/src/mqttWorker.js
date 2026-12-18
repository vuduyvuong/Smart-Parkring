const mqtt = require('mqtt');
const { getFirestoreDb, isFirebaseReady } = require('./firebase');

const TOPICS = [
  'smartparking/telemetry',
  'smartparking/status',
  'smartparking/event',
  'smartparking/alert',
];
const COMMAND_TOPIC = 'smartparking/command';

const EVENT_META_MAP = {
  SMART_PARKING_ONLINE: { label: 'ESP32 kết nối hệ thống', category: 'system' },
  ENTRY_GATE_OPEN: { label: 'Cổng vào mở', category: 'gate' },
  EXIT_GATE_OPEN: { label: 'Cổng ra mở', category: 'gate' },
  MANUAL_ENTRY_OPEN: { label: 'Mở cổng vào từ App', category: 'gate' },
  MANUAL_ENTRY_CLOSE: { label: 'Đóng cổng vào từ App', category: 'gate' },
  MANUAL_EXIT_OPEN: { label: 'Mở cổng ra từ App', category: 'gate' },
  MANUAL_EXIT_CLOSE: { label: 'Đóng cổng ra từ App', category: 'gate' },
  MANUAL_BOTH_OPEN: { label: 'Mở cả 2 cổng từ App', category: 'gate' },
  MANUAL_BOTH_CLOSE: { label: 'Đóng cả 2 cổng từ App', category: 'gate' },
  MANUAL_CLOSE_BLOCKED_ALERT: {
    label: 'Chặn đóng cổng từ App do đang có cảnh báo',
    category: 'denied',
  },
  CAR_ENTERED: { label: 'Xe đã vào bãi thành công', category: 'vehicle' },
  CAR_EXITED: { label: 'Xe đã ra khỏi bãi thành công', category: 'vehicle' },
  ENTRY_DENIED_FULL: { label: 'Từ chối xe vào vì bãi đầy', category: 'denied' },
  EXIT_DENIED_EMPTY: { label: 'Không có xe để ra', category: 'denied' },
  ENTRY_DENIED_GAS_ALERT: { label: 'Từ chối xe vào do cảnh báo khí gas', category: 'denied' },
  EXIT_DENIED_GAS_ALERT: { label: 'Từ chối xe ra do cảnh báo khí gas', category: 'denied' },
  RFID_INVALID: { label: 'Thẻ RFID không hợp lệ', category: 'denied' },
  ENTRY_TIMEOUT_NO_VEHICLE: { label: 'Hết thời gian chờ xe vào', category: 'denied' },
  EXIT_TIMEOUT_NO_VEHICLE: { label: 'Hết thời gian chờ xe ra', category: 'denied' },
  ENVIRONMENT_WARNING: { label: 'Môi trường có cảnh báo', category: 'environment' },
  AI_EARLY_WARNING: { label: 'AI cảnh báo sớm nguy cơ cháy (35%–70%)', category: 'environment' },
  ENVIRONMENT_NORMAL: { label: 'Môi trường trở lại bình thường', category: 'environment' },
};

const TELEMETRY_LOG_INTERVAL_MS = Math.max(
  5000,
  Number(process.env.TELEMETRY_LOG_INTERVAL_MS) || 30000
);
const STATUS_HEARTBEAT_MS = 60000;
const GAS_THRESHOLD = Number(process.env.GAS_THRESHOLD) || 3000;
const PARKING_CURRENCY = process.env.PARKING_CURRENCY || 'VND';
const PARKING_HOURLY_RATE = Number(process.env.PARKING_HOURLY_RATE) || 5000;

const state = {
  mqttConnected: false,
  mqttBrokerUrl: process.env.MQTT_BROKER_URL || 'mqtt://127.0.0.1:1883',
  mqttStatusText: 'Initializing...',
  espOnline: false,
  lastSeenAt: null,
  status: {
    capacity: 10,
    occupied: 0,
    available: 10,
    entry_gate: 'UNKNOWN',
    exit_gate: 'UNKNOWN',
    updatedAt: null,
    updatedAtMs: 0,
  },
  telemetry: {
    temperature: null,
    humidity: null,
    gas: null,
    flame: null,
    ai_fire_prob: null,
    ai_level: 'SAFE',
    ai_fire_alert: false,
    updatedAt: null,
    updatedAtMs: 0,
  },
  alertState: {
    gas_alert: false,
    flame_alert: false,
    ai_fire_alert: false,
    ai_level: 'SAFE',
    ai_fire_prob: null,
    updatedAt: null,
    updatedAtMs: 0,
  },
  events: [],
  sessions: [],
  telemetryLogs: [],
  alerts: [],
  stats: {
    totalMessagesReceived: 0,
    firestoreWritesCount: 0,
  },
};

let client = null;
let lastStatusWritten = null;
let lastStatusWriteMs = 0;
let lastTelemetryLogged = null;
let lastTelemetryWriteMs = 0;
let sessionQueue = Promise.resolve();

function isRecord(val) {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function parseNum(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function normalizeGate(val) {
  if (typeof val !== 'string') return 'UNKNOWN';
  const upper = val.trim().toUpperCase();
  if (upper === 'OPEN' || upper === 'CLOSED') return upper;
  return 'UNKNOWN';
}

function normalizeAILevel(val, fallback = 'SAFE') {
  if (typeof val !== 'string') return fallback;
  const upper = val.trim().toUpperCase();
  if (upper === 'SAFE' || upper === 'WARNING' || upper === 'FIRE') return upper;
  return fallback;
}

function hasActiveCriticalAlert() {
  return Boolean(
    state.alertState.gas_alert ||
      state.alertState.flame_alert ||
      state.alertState.ai_fire_alert ||
      state.telemetry.flame === true ||
      state.telemetry.ai_fire_alert === true ||
      (state.telemetry.gas !== null && state.telemetry.gas > GAS_THRESHOLD)
  );
}

function formatDuration(minutes) {
  const safeMins = Math.max(0, Math.round(minutes));
  if (safeMins < 1) return 'Dưới 1 phút';
  if (safeMins < 60) return `${safeMins} phút`;
  const hrs = Math.floor(safeMins / 60);
  const mins = safeMins % 60;
  return mins > 0 ? `${hrs} giờ ${mins} phút` : `${hrs} giờ`;
}

function calculateParkingFee(durationMinutes) {
  const billableHours = Math.max(1, Math.ceil(Math.max(1, durationMinutes) / 60));
  return billableHours * PARKING_HOURLY_RATE;
}

function isSameLocalDay(ms, referenceDate = new Date()) {
  if (!ms) return false;
  const d = new Date(ms);
  return (
    d.getFullYear() === referenceDate.getFullYear() &&
    d.getMonth() === referenceDate.getMonth() &&
    d.getDate() === referenceDate.getDate()
  );
}

function computeTodayStats() {
  const now = new Date();
  const activeSessions = state.sessions.filter((s) => s.status === 'Active');
  const enteredToday = state.sessions.filter((s) =>
    isSameLocalDay(s.entryTimeMs || s.createdAtMs, now)
  ).length;
  const completedToday = state.sessions.filter(
    (s) => s.status === 'Completed' && isSameLocalDay(s.exitTimeMs || s.updatedAtMs, now)
  );
  const revenueToday = completedToday.reduce((sum, s) => sum + (Number(s.fee) || 0), 0);

  return {
    vehiclesEnteredToday: enteredToday,
    activeVehiclesCount: activeSessions.length,
    completedTodayCount: completedToday.length,
    revenueToday,
    currency: PARKING_CURRENCY,
    hourlyRate: PARKING_HOURLY_RATE,
  };
}

function shouldPersistTelemetry(next) {
  const nowMs = next.updatedAtMs;
  if (lastTelemetryWriteMs === 0 || !lastTelemetryLogged) return true;
  const elapsed = nowMs - lastTelemetryWriteMs;
  if (elapsed >= TELEMETRY_LOG_INTERVAL_MS) return true;

  // Khi có biến động bất thường hoặc vượt ngưỡng khí gas thì ghi nhanh hơn (cách tối thiểu 5s)
  if (elapsed >= 5000) {
    const crossedThreshold =
      (next.gas !== null && next.gas > GAS_THRESHOLD) !==
      (lastTelemetryLogged.gas !== null && lastTelemetryLogged.gas > GAS_THRESHOLD);
    const bigGasJump =
      next.gas !== null &&
      lastTelemetryLogged.gas !== null &&
      Math.abs(next.gas - lastTelemetryLogged.gas) >= 200;
    const bigTempJump =
      next.temperature !== null &&
      lastTelemetryLogged.temperature !== null &&
      Math.abs(next.temperature - lastTelemetryLogged.temperature) >= 1.5;
    const bigHumJump =
      next.humidity !== null &&
      lastTelemetryLogged.humidity !== null &&
      Math.abs(next.humidity - lastTelemetryLogged.humidity) >= 5.0;
    const aiLevelChanged = next.ai_level !== lastTelemetryLogged.ai_level;
    const bigAiProbJump =
      next.ai_fire_prob !== null &&
      lastTelemetryLogged.ai_fire_prob !== null &&
      Math.abs(next.ai_fire_prob - lastTelemetryLogged.ai_fire_prob) >= 0.15;

    if (
      crossedThreshold ||
      bigGasJump ||
      bigTempJump ||
      bigHumJump ||
      next.flame === true ||
      next.ai_fire_alert === true ||
      aiLevelChanged ||
      bigAiProbJump
    ) {
      return true;
    }
  }

  return false;
}

function shouldPersistStatus(next) {
  if (!lastStatusWritten || lastStatusWriteMs === 0) return true;
  if (
    lastStatusWritten.capacity !== next.capacity ||
    lastStatusWritten.occupied !== next.occupied ||
    lastStatusWritten.available !== next.available ||
    lastStatusWritten.entry_gate !== next.entry_gate ||
    lastStatusWritten.exit_gate !== next.exit_gate
  ) {
    return true;
  }
  return next.updatedAtMs - lastStatusWriteMs >= STATUS_HEARTBEAT_MS;
}

async function handleTelemetry(data, nowIso, nowMs) {
  const temperature = parseNum(data.temperature);
  const humidity = parseNum(data.humidity);
  const gas = parseNum(data.gas);
  const flame = typeof data.flame === 'boolean' ? data.flame : false;
  const aiFireProb = parseNum(data.ai_fire_prob);
  const aiFireAlert =
    typeof data.ai_fire_alert === 'boolean'
      ? data.ai_fire_alert
      : state.telemetry.ai_fire_alert;
  const aiLevel = normalizeAILevel(
    data.ai_level,
    aiFireAlert ? 'FIRE' : state.telemetry.ai_level || 'SAFE'
  );

  const snapshot = {
    temperature: temperature ?? state.telemetry.temperature,
    humidity: humidity ?? state.telemetry.humidity,
    gas: gas ?? state.telemetry.gas,
    flame,
    ai_fire_prob: aiFireProb ?? state.telemetry.ai_fire_prob,
    ai_level: aiLevel,
    ai_fire_alert: aiFireAlert,
    updatedAt: nowIso,
    updatedAtMs: nowMs,
  };
  state.telemetry = snapshot;

  // Dong bo trang thai canh bao tuc thi tu telemetry neu goi alert chua kip den
  if (typeof data.ai_fire_alert === 'boolean' || data.ai_level !== undefined) {
    state.alertState = {
      ...state.alertState,
      ai_fire_alert: aiFireAlert,
      ai_level: aiLevel,
      ai_fire_prob: aiFireProb ?? state.alertState.ai_fire_prob,
    };
  }

  if (!shouldPersistTelemetry(snapshot)) return;

  lastTelemetryLogged = { ...snapshot };
  lastTelemetryWriteMs = nowMs;

  const logItem = {
    id: `TEL-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    temperature: snapshot.temperature,
    humidity: snapshot.humidity,
    gas: snapshot.gas,
    flame: snapshot.flame,
    gasAlert: snapshot.gas !== null ? snapshot.gas > GAS_THRESHOLD : false,
    aiFireProb: snapshot.ai_fire_prob,
    aiLevel: snapshot.ai_level,
    aiFireAlert: snapshot.ai_fire_alert,
    createdAt: nowIso,
    createdAtMs: nowMs,
  };
  state.telemetryLogs = [logItem, ...state.telemetryLogs].slice(0, 100);

  if (!isFirebaseReady()) return;
  const db = getFirestoreDb();
  try {
    await Promise.all([
      db.collection('telemetry_latest').doc('current').set(snapshot, { merge: true }),
      db.collection('telemetry_logs').doc(logItem.id).set(logItem),
    ]);
    state.stats.firestoreWritesCount += 2;
  } catch (err) {
    console.error('[Firestore] Error saving telemetry:', err.message);
  }
}

async function handleStatus(data, nowIso, nowMs) {
  const capacity = parseNum(data.capacity);
  const occupied = parseNum(data.occupied);
  const available = parseNum(data.available);
  const entryGate = normalizeGate(data.entry_gate);
  const exitGate = normalizeGate(data.exit_gate);

  const nextCap = capacity !== null && capacity > 0 ? capacity : state.status.capacity;
  const nextOcc = occupied !== null && occupied >= 0 ? occupied : state.status.occupied;
  const nextAvail =
    available !== null && available >= 0 ? available : Math.max(0, nextCap - nextOcc);

  const snapshot = {
    capacity: nextCap,
    occupied: nextOcc,
    available: nextAvail,
    entry_gate: entryGate !== 'UNKNOWN' ? entryGate : state.status.entry_gate,
    exit_gate: exitGate !== 'UNKNOWN' ? exitGate : state.status.exit_gate,
    updatedAt: nowIso,
    updatedAtMs: nowMs,
  };
  state.status = snapshot;

  if (!shouldPersistStatus(snapshot)) return;

  lastStatusWritten = { ...snapshot };
  lastStatusWriteMs = nowMs;

  if (!isFirebaseReady()) return;
  const db = getFirestoreDb();
  try {
    await db.collection('parking_status').doc('current').set(snapshot, { merge: true });
    state.stats.firestoreWritesCount += 1;
  } catch (err) {
    console.error('[Firestore] Error saving status:', err.message);
  }
}

async function recordVehicleEntry(uid, occupied, available, nowIso, nowMs) {
  const db = isFirebaseReady() ? getFirestoreDb() : null;

  // Đóng phiên Active cũ của cùng UID nếu bị sót do mất kết nối trước đó
  for (let i = 0; i < state.sessions.length; i += 1) {
    const existing = state.sessions[i];
    if (existing.uid === uid && existing.status === 'Active') {
      const closed = {
        ...existing,
        status: 'Completed',
        exitTime: nowIso,
        exitTimeMs: nowMs,
        durationMinutes: Math.max(
          0,
          Math.round((nowMs - (existing.entryTimeMs || nowMs)) / 60000)
        ),
        durationText: 'Đóng tự động khi vào lại',
        fee: existing.fee || PARKING_HOURLY_RATE,
        updatedAt: nowIso,
        updatedAtMs: nowMs,
      };
      state.sessions[i] = closed;
      if (db) {
        try {
          await db.collection('parking_sessions').doc(closed.id).set(closed, { merge: true });
          state.stats.firestoreWritesCount += 1;
        } catch (err) {
          console.error('[Firestore] Error auto-closing stale session:', err.message);
        }
      }
    }
  }

  const newSession = {
    id: `SES-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    uid,
    status: 'Active',
    entryTime: nowIso,
    entryTimeMs: nowMs,
    exitTime: null,
    exitTimeMs: null,
    durationMinutes: 0,
    durationText: 'Đang gửi',
    fee: 0,
    currency: PARKING_CURRENCY,
    occupiedAfter: occupied,
    availableAfter: available,
    createdAt: nowIso,
    createdAtMs: nowMs,
    updatedAt: nowIso,
    updatedAtMs: nowMs,
  };

  state.sessions = [newSession, ...state.sessions].slice(0, 100);

  if (db) {
    try {
      await db.collection('parking_sessions').doc(newSession.id).set(newSession);
      state.stats.firestoreWritesCount += 1;
    } catch (err) {
      console.error('[Firestore] Error creating parking session:', err.message);
    }
  }
}

async function recordVehicleExit(uid, occupied, available, nowIso, nowMs) {
  const db = isFirebaseReady() ? getFirestoreDb() : null;
  const activeIndex = state.sessions.findIndex(
    (s) => s.uid === uid && s.status === 'Active'
  );

  if (activeIndex !== -1) {
    const active = state.sessions[activeIndex];
    const startMs = active.entryTimeMs || active.createdAtMs || nowMs;
    const durationMinutes = Math.max(0, Math.round((nowMs - startMs) / 60000));
    const fee = calculateParkingFee(durationMinutes);

    const updated = {
      ...active,
      status: 'Completed',
      exitTime: nowIso,
      exitTimeMs: nowMs,
      durationMinutes,
      durationText: formatDuration(durationMinutes),
      fee,
      currency: PARKING_CURRENCY,
      occupiedAfter: occupied,
      availableAfter: available,
      updatedAt: nowIso,
      updatedAtMs: nowMs,
    };

    state.sessions[activeIndex] = updated;

    if (db) {
      try {
        await db.collection('parking_sessions').doc(updated.id).set(updated, { merge: true });
        state.stats.firestoreWritesCount += 1;
      } catch (err) {
        console.error('[Firestore] Error completing parking session:', err.message);
      }
    }
    return;
  }

  // Trường hợp Backend khởi động sau khi xe đã vào trước đó
  const fallbackSession = {
    id: `SES-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    uid,
    status: 'Completed',
    entryTime: null,
    entryTimeMs: null,
    exitTime: nowIso,
    exitTimeMs: nowMs,
    durationMinutes: 0,
    durationText: 'Vào trước khi bật Backend',
    fee: PARKING_HOURLY_RATE,
    currency: PARKING_CURRENCY,
    occupiedAfter: occupied,
    availableAfter: available,
    createdAt: nowIso,
    createdAtMs: nowMs,
    updatedAt: nowIso,
    updatedAtMs: nowMs,
  };

  state.sessions = [fallbackSession, ...state.sessions].slice(0, 100);
  if (db) {
    try {
      await db.collection('parking_sessions').doc(fallbackSession.id).set(fallbackSession);
      state.stats.firestoreWritesCount += 1;
    } catch (err) {
      console.error('[Firestore] Error saving fallback exit session:', err.message);
    }
  }
}

async function handleEvent(data, nowIso, nowMs) {
  const rawEvent =
    typeof data.event === 'string' && data.event.trim()
      ? data.event.trim().toUpperCase()
      : 'UNKNOWN_EVENT';
  const meta = EVENT_META_MAP[rawEvent] || { label: rawEvent, category: 'system' };
  const uid = typeof data.uid === 'string' && data.uid.trim() ? data.uid.trim() : null;
  const occupied = parseNum(data.occupied);
  const available = parseNum(data.available);

  const eventDoc = {
    id: `EVT-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    event: rawEvent,
    label: meta.label,
    category: meta.category,
    uid,
    occupied,
    available,
    createdAt: nowIso,
    createdAtMs: nowMs,
  };

  state.events = [eventDoc, ...state.events].slice(0, 100);

  // Đồng bộ tức thì state tổng quát từ event trong RAM
  if (rawEvent === 'ENTRY_GATE_OPEN' || rawEvent === 'MANUAL_ENTRY_OPEN') {
    state.status = { ...state.status, entry_gate: 'OPEN', updatedAt: nowIso, updatedAtMs: nowMs };
  } else if (rawEvent === 'EXIT_GATE_OPEN' || rawEvent === 'MANUAL_EXIT_OPEN') {
    state.status = { ...state.status, exit_gate: 'OPEN', updatedAt: nowIso, updatedAtMs: nowMs };
  } else if (rawEvent === 'MANUAL_BOTH_OPEN') {
    state.status = {
      ...state.status,
      entry_gate: 'OPEN',
      exit_gate: 'OPEN',
      updatedAt: nowIso,
      updatedAtMs: nowMs,
    };
  } else if (rawEvent === 'MANUAL_ENTRY_CLOSE') {
    state.status = { ...state.status, entry_gate: 'CLOSED', updatedAt: nowIso, updatedAtMs: nowMs };
  } else if (rawEvent === 'MANUAL_EXIT_CLOSE') {
    state.status = { ...state.status, exit_gate: 'CLOSED', updatedAt: nowIso, updatedAtMs: nowMs };
  } else if (rawEvent === 'MANUAL_BOTH_CLOSE') {
    state.status = {
      ...state.status,
      entry_gate: 'CLOSED',
      exit_gate: 'CLOSED',
      updatedAt: nowIso,
      updatedAtMs: nowMs,
    };
  } else if (rawEvent === 'CAR_ENTERED' || rawEvent === 'ENTRY_TIMEOUT_NO_VEHICLE') {
    state.status = {
      ...state.status,
      entry_gate: 'CLOSED',
      occupied: occupied !== null ? occupied : state.status.occupied,
      available: available !== null ? available : state.status.available,
      updatedAt: nowIso,
      updatedAtMs: nowMs,
    };
  } else if (rawEvent === 'CAR_EXITED' || rawEvent === 'EXIT_TIMEOUT_NO_VEHICLE') {
    state.status = {
      ...state.status,
      exit_gate: 'CLOSED',
      occupied: occupied !== null ? occupied : state.status.occupied,
      available: available !== null ? available : state.status.available,
      updatedAt: nowIso,
      updatedAtMs: nowMs,
    };
  }

  if (isFirebaseReady()) {
    const db = getFirestoreDb();
    try {
      await db.collection('events').doc(eventDoc.id).set(eventDoc);
      state.stats.firestoreWritesCount += 1;
    } catch (err) {
      console.error('[Firestore] Error saving event:', err.message);
    }
  }

  // Lưu lịch sử xe vào/ra theo cặp phiên gửi xe
  if (rawEvent === 'CAR_ENTERED' && uid) {
    sessionQueue = sessionQueue.then(() =>
      recordVehicleEntry(uid, occupied, available, nowIso, nowMs)
    );
    await sessionQueue;
  } else if (rawEvent === 'CAR_EXITED' && uid) {
    sessionQueue = sessionQueue.then(() =>
      recordVehicleExit(uid, occupied, available, nowIso, nowMs)
    );
    await sessionQueue;
  }
}

async function handleAlert(data, nowIso, nowMs) {
  const gasAlert = Boolean(data.gas_alert);
  const flameAlert = Boolean(data.flame_alert);
  const aiFireAlert = Boolean(data.ai_fire_alert);
  const aiFireProb = parseNum(data.ai_fire_prob);
  const aiLevel = normalizeAILevel(
    data.ai_level,
    aiFireAlert ? 'FIRE' : 'SAFE'
  );

  state.alertState = {
    gas_alert: gasAlert,
    flame_alert: flameAlert,
    ai_fire_alert: aiFireAlert,
    ai_level: aiLevel,
    ai_fire_prob: aiFireProb ?? state.alertState.ai_fire_prob,
    updatedAt: nowIso,
    updatedAtMs: nowMs,
  };

  const db = isFirebaseReady() ? getFirestoreDb() : null;

  if (gasAlert || flameAlert || aiFireAlert) {
    const probText =
      aiFireProb !== null ? ` (${Math.round(aiFireProb * 100)}%)` : '';
    let alertType = 'GAS_ALERT';
    let title = 'Cảnh báo Khí Gas (MQ2)';
    let message = `Nồng độ khí gas đo từ cảm biến MQ2 vượt ngưỡng an toàn (> ${GAS_THRESHOLD}).`;
    let severity = 'High';

    if (aiFireAlert && (gasAlert || flameAlert)) {
      alertType = 'AI_AND_SENSOR_ALERT';
      title = `Khẩn cấp: AI Báo Cháy${probText} & Cảm biến`;
      message =
        'TinyML AI và cảm biến phần cứng đồng thời báo cháy! Cả 2 cổng đã tự động mở và khóa đóng từ App.';
      severity = 'Critical';
    } else if (aiFireAlert) {
      alertType = 'AI_FIRE_ALERT';
      title = `TinyML AI Báo Cháy Sớm${probText}`;
      message =
        'Mô hình AI trên ESP32 phát hiện tổ hợp Nhiệt độ – Độ ẩm – Khí Gas có nguy cơ cháy cao! Đã mở 2 cổng & khóa đóng.';
      severity = 'Critical';
    } else if (gasAlert && flameAlert) {
      alertType = 'GAS_AND_FLAME_ALERT';
      title = 'Cảnh báo Khí Gas & Phát hiện Lửa';
      message = 'Cảm biến MQ2 và cảm biến lửa đang báo động!';
      severity = 'Critical';
    } else if (flameAlert) {
      alertType = 'FLAME_ALERT';
      title = 'Cảnh báo Phát hiện Lửa';
      message = 'Phát hiện tín hiệu lửa tại bãi đỗ xe.';
      severity = 'Critical';
    }

    const latest = state.alerts[0];
    if (latest && latest.active && !latest.acknowledged && latest.alertType === alertType) {
      state.alerts[0] = {
        ...latest,
        title,
        message,
        aiFireAlert,
        aiFireProb: aiFireProb ?? latest.aiFireProb ?? null,
        aiLevel,
        updatedAt: nowIso,
        updatedAtMs: nowMs,
      };
      return;
    }

    const alertDoc = {
      id: `ALT-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      alertType,
      title,
      message,
      severity,
      gasAlert,
      flameAlert,
      aiFireAlert,
      aiFireProb,
      aiLevel,
      active: true,
      acknowledged: false,
      createdAt: nowIso,
      createdAtMs: nowMs,
      clearedAt: null,
      acknowledgedAt: null,
    };
    state.alerts = [alertDoc, ...state.alerts].slice(0, 50);

    if (db) {
      try {
        await db.collection('alerts').doc(alertDoc.id).set(alertDoc);
        state.stats.firestoreWritesCount += 1;
      } catch (err) {
        console.error('[Firestore] Error saving alert:', err.message);
      }
    }
  } else {
    for (let i = 0; i < state.alerts.length; i += 1) {
      if (state.alerts[i].active) {
        const cleared = {
          ...state.alerts[i],
          active: false,
          clearedAt: nowIso,
        };
        state.alerts[i] = cleared;
        if (db) {
          try {
            await db.collection('alerts').doc(cleared.id).set(cleared, { merge: true });
            state.stats.firestoreWritesCount += 1;
          } catch (err) {
            console.error('[Firestore] Error clearing alert:', err.message);
          }
        }
      }
    }
  }
}

async function hydrateFromFirestore() {
  if (!isFirebaseReady()) return;
  const db = getFirestoreDb();

  try {
    const [statusSnap, telemetryLatestSnap, sessionsSnap, eventsSnap, logsSnap, alertsSnap] =
      await Promise.all([
        db.collection('parking_status').doc('current').get(),
        db.collection('telemetry_latest').doc('current').get(),
        db.collection('parking_sessions').orderBy('createdAtMs', 'desc').limit(50).get(),
        db.collection('events').orderBy('createdAtMs', 'desc').limit(50).get(),
        db.collection('telemetry_logs').orderBy('createdAtMs', 'desc').limit(50).get(),
        db.collection('alerts').orderBy('createdAtMs', 'desc').limit(30).get(),
      ]);

    if (statusSnap.exists) {
      state.status = { ...state.status, ...statusSnap.data() };
    }
    if (telemetryLatestSnap.exists) {
      state.telemetry = { ...state.telemetry, ...telemetryLatestSnap.data() };
    }
    state.sessions = sessionsSnap.docs.map((d) => d.data());
    state.events = eventsSnap.docs.map((d) => d.data());
    state.telemetryLogs = logsSnap.docs.map((d) => d.data());
    state.alerts = alertsSnap.docs.map((d) => d.data());

    console.log(
      `[Firestore] Hydrated ${state.sessions.length} sessions, ${state.telemetryLogs.length} telemetry logs, ${state.events.length} events.`
    );
  } catch (err) {
    console.warn('[Firestore] Hydration warning:', err.message);
  }
}

async function acknowledgeAlertById(id) {
  const nowIso = new Date().toISOString();
  const idx = state.alerts.findIndex((a) => a.id === id);
  if (idx !== -1) {
    state.alerts[idx] = {
      ...state.alerts[idx],
      acknowledged: true,
      acknowledgedAt: nowIso,
    };
  }

  if (isFirebaseReady()) {
    const db = getFirestoreDb();
    await db.collection('alerts').doc(id).set(
      {
        acknowledged: true,
        acknowledgedAt: nowIso,
      },
      { merge: true }
    );
    state.stats.firestoreWritesCount += 1;
  }

  return idx !== -1 ? state.alerts[idx] : { id, acknowledged: true, acknowledgedAt: nowIso };
}

function startMqttWorker() {
  const brokerUrl = state.mqttBrokerUrl;
  state.mqttStatusText = `Connecting to ${brokerUrl}...`;

  client = mqtt.connect(brokerUrl, {
    clientId: `smartparking_backend_${Math.random().toString(16).slice(2, 8)}`,
    clean: true,
    connectTimeout: 5000,
    reconnectPeriod: 4000,
  });

  client.on('connect', () => {
    state.mqttConnected = true;
    state.mqttStatusText = `Connected to ${brokerUrl}`;
    console.log(`[MQTT Worker] Connected to HiveMQ: ${brokerUrl}`);

    TOPICS.forEach((topic) => {
      client.subscribe(topic, { qos: 0 }, (err) => {
        if (err) {
          console.error(`[MQTT Worker] Subscribe error (${topic}):`, err.message);
        } else {
          console.log(`[MQTT Worker] Subscribed: ${topic}`);
        }
      });
    });
  });

  client.on('reconnect', () => {
    state.mqttConnected = false;
    state.mqttStatusText = `Reconnecting to ${brokerUrl}...`;
  });

  client.on('error', (err) => {
    state.mqttConnected = false;
    state.mqttStatusText = `Error: ${err.message}`;
    console.warn('[MQTT Worker] Error:', err.message);
  });

  client.on('close', () => {
    state.mqttConnected = false;
    state.mqttStatusText = 'Disconnected';
  });

  client.on('message', async (topic, rawBuffer) => {
    try {
      const rawText = rawBuffer.toString();
      const parsed = JSON.parse(rawText);
      if (!isRecord(parsed)) return;

      const now = new Date();
      const nowIso = now.toISOString();
      const nowMs = now.getTime();

      state.espOnline = true;
      state.lastSeenAt = nowIso;
      state.stats.totalMessagesReceived += 1;

      switch (topic) {
        case 'smartparking/telemetry':
          await handleTelemetry(parsed, nowIso, nowMs);
          break;
        case 'smartparking/status':
          await handleStatus(parsed, nowIso, nowMs);
          break;
        case 'smartparking/event':
          await handleEvent(parsed, nowIso, nowMs);
          break;
        case 'smartparking/alert':
          await handleAlert(parsed, nowIso, nowMs);
          break;
      }
    } catch (err) {
      console.warn(`[MQTT Worker] Failed handling ${topic}:`, err.message);
    }
  });
}

function getLiveSnapshot() {
  return {
    mqttConnected: state.mqttConnected,
    mqttBrokerUrl: state.mqttBrokerUrl,
    mqttStatusText: state.mqttStatusText,
    espOnline: state.espOnline,
    lastSeenAt: state.lastSeenAt,
    status: state.status,
    telemetry: state.telemetry,
    alertState: state.alertState,
    todayStats: computeTodayStats(),
    stats: state.stats,
    telemetryLogIntervalMs: TELEMETRY_LOG_INTERVAL_MS,
  };
}

function publishGateCommand({ gate, action, source = 'api' }) {
  const normalizedGate = typeof gate === 'string' ? gate.trim().toLowerCase() : '';
  const normalizedAction = typeof action === 'string' ? action.trim().toLowerCase() : '';

  if (!['entry', 'exit', 'both'].includes(normalizedGate)) {
    throw new Error('Invalid gate target (expected entry, exit, or both)');
  }
  if (!['open', 'close'].includes(normalizedAction)) {
    const err = new Error('Invalid gate action (expected open or close)');
    err.statusCode = 400;
    throw err;
  }
  if (normalizedAction === 'close' && hasActiveCriticalAlert()) {
    const err = new Error(
      'Đang có cảnh báo cháy (AI/Lửa/Khí Gas) — hệ thống khóa lệnh đóng cổng để đảm bảo thoát hiểm!'
    );
    err.statusCode = 409;
    throw err;
  }
  if (!client || !state.mqttConnected) {
    const err = new Error('MQTT broker is not connected');
    err.statusCode = 503;
    throw err;
  }

  const payload = {
    gate: normalizedGate,
    action: normalizedAction,
    source,
    requestedAt: new Date().toISOString(),
  };

  client.publish(COMMAND_TOPIC, JSON.stringify(payload), { qos: 0 });
  return { topic: COMMAND_TOPIC, payload };
}

module.exports = {
  state,
  hydrateFromFirestore,
  startMqttWorker,
  getLiveSnapshot,
  computeTodayStats,
  acknowledgeAlertById,
  publishGateCommand,
};
