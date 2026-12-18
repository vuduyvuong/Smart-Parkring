import {
  AIRiskLevel,
  apiService,
  BackendAlertItem,
  BackendEventItem,
  BackendOverviewResponse,
  BackendSessionItem,
  BackendTelemetryLogItem,
  buildBackendBaseUrl,
  DEFAULT_BACKEND_PORT,
  GateControlAction,
  GateControlTarget,
  HardwareAlertType,
  TodayHardwareStats,
} from "@/services/api-service";
import {
  buildMqttBrokerUrl,
  DEFAULT_MQTT_CONFIG,
  MQTT_COMMAND_TOPIC,
  MQTTConfig,
  MQTTConnectionState,
  MQTTMessagePayload,
  mqttService,
} from "@/services/mqtt-service";
import { notificationService } from "@/services/notification-service";
import { router } from "expo-router";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

export type { AIRiskLevel, GateControlAction, GateControlTarget };

export type GateState = "OPEN" | "CLOSED" | "UNKNOWN";

export interface LiveParkingStatus {
  capacity: number;
  occupied: number;
  available: number;
  entry_gate: GateState;
  exit_gate: GateState;
  hasReceivedStatus: boolean;
  updatedAt: string | null;
  updatedTimeText: string | null;
}

export interface LiveTelemetry {
  temperature: number | null;
  humidity: number | null;
  gas: number | null;
  flame: boolean | null;
  ai_fire_prob: number | null;
  ai_level: AIRiskLevel;
  ai_fire_alert: boolean;
  hasReceivedTelemetry: boolean;
  updatedAt: string | null;
  updatedTimeText: string | null;
}

export type HardwareEventCategory =
  | "vehicle"
  | "gate"
  | "denied"
  | "environment"
  | "system";

export interface HardwareEventItem {
  id: string;
  event: string;
  label: string;
  category: HardwareEventCategory;
  uid?: string;
  occupied?: number;
  available?: number;
  receivedAt: string;
  timeText: string;
  dateText: string;
}

export interface LiveAlertState {
  gas_alert: boolean;
  flame_alert: boolean;
  ai_fire_alert: boolean;
  ai_level: AIRiskLevel;
  ai_fire_prob: number | null;
  hasReceivedAlert: boolean;
  updatedAt: string | null;
  updatedTimeText: string | null;
}

export interface HardwareAlertItem {
  id: string;
  alertType: HardwareAlertType;
  title: string;
  message: string;
  severity: "High" | "Critical";
  gasAlert: boolean;
  flameAlert: boolean;
  aiFireAlert: boolean;
  aiFireProb?: number | null;
  aiLevel?: AIRiskLevel;
  receivedAt: string;
  timeText: string;
  active: boolean;
  acknowledged: boolean;
}

export type MoreSectionType = "revenue" | "exceptions" | "settings";

interface ParkingContextValue {
  // Trạng thái kết nối MQTT / HiveMQ & thiết bị ESP32
  mqttConfig: MQTTConfig;
  mqttBrokerUrl: string | null;
  mqttConnected: boolean;
  mqttConnectionState: MQTTConnectionState;
  mqttStatusText: string;
  lastMqttMessage: MQTTMessagePayload | null;
  mqttMessageCount: number;
  espOnline: boolean;
  lastDeviceSeenAt: string | null;
  lastDeviceSeenTimeText: string | null;
  connectMqtt: (config: Partial<MQTTConfig>) => boolean;
  reconnectMqtt: (config?: Partial<MQTTConfig>) => boolean;
  disconnectMqtt: () => void;
  publishMqtt: (topic: string, data: object | string) => boolean;
  sendGateCommand: (
    gate: GateControlTarget,
    action: GateControlAction,
  ) => Promise<{ ok: boolean; via: "mqtt" | "api" | "none"; message: string }>;

  // Trạng thái Backend API & Firebase Firestore
  backendPort: number;
  backendUrl: string | null;
  backendConnected: boolean;
  firebaseReady: boolean;
  backendProjectId: string | null;
  backendStatusText: string;
  backendLastSyncText: string | null;
  liveSessions: BackendSessionItem[];
  telemetryLogs: BackendTelemetryLogItem[];
  todayStats: TodayHardwareStats;
  refreshBackendData: (
    overrideHost?: string,
    overridePort?: number,
  ) => Promise<boolean>;
  updateServerConnection: (params: {
    host: string;
    wsPort: number | null;
    wsPath: string;
    protocol: "ws" | "wss";
    backendPort: number;
    username?: string;
    password?: string;
  }) => Promise<boolean>;

  // Dữ liệu thật từ ESP32 qua 4 topic MQTT + lịch sử Firestore
  liveStatus: LiveParkingStatus;
  liveTelemetry: LiveTelemetry;
  hardwareEvents: HardwareEventItem[];
  liveAlertState: LiveAlertState;
  hardwareAlerts: HardwareAlertItem[];
  acknowledgeHardwareAlert: (id: string) => void;
  clearHardwareEvents: () => void;
  clearHardwareAlerts: () => void;
  notificationsEnabled: boolean;
  testEmergencyNotification: () => Promise<boolean>;

  // State điều hướng & giao diện
  isDrawerOpen: boolean;
  setIsDrawerOpen: (open: boolean) => void;
  activeMoreSection: MoreSectionType;
  setActiveMoreSection: (section: MoreSectionType) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
}

export const ESP32_GAS_THRESHOLD = 3000;
export const ESP32_GAS_ADC_MAX = 4095;
export const ESP32_AI_WARNING_THRESHOLD = 0.35;
export const ESP32_AI_FIRE_THRESHOLD = 0.7;

const EVENT_META_MAP: Record<
  string,
  { label: string; category: HardwareEventCategory }
> = {
  SMART_PARKING_ONLINE: {
    label: "ESP32 kết nối hệ thống",
    category: "system",
  },
  ENTRY_GATE_OPEN: {
    label: "Cổng vào mở",
    category: "gate",
  },
  EXIT_GATE_OPEN: {
    label: "Cổng ra mở",
    category: "gate",
  },
  MANUAL_ENTRY_OPEN: {
    label: "Mở cổng vào từ App",
    category: "gate",
  },
  MANUAL_ENTRY_CLOSE: {
    label: "Đóng cổng vào từ App",
    category: "gate",
  },
  MANUAL_EXIT_OPEN: {
    label: "Mở cổng ra từ App",
    category: "gate",
  },
  MANUAL_EXIT_CLOSE: {
    label: "Đóng cổng ra từ App",
    category: "gate",
  },
  MANUAL_BOTH_OPEN: {
    label: "Mở cả 2 cổng từ App",
    category: "gate",
  },
  MANUAL_BOTH_CLOSE: {
    label: "Đóng cả 2 cổng từ App",
    category: "gate",
  },
  MANUAL_CLOSE_BLOCKED_ALERT: {
    label: "Chặn đóng cổng từ App do đang có cảnh báo",
    category: "denied",
  },
  CAR_ENTERED: {
    label: "Xe đã vào bãi thành công",
    category: "vehicle",
  },
  CAR_EXITED: {
    label: "Xe đã ra khỏi bãi thành công",
    category: "vehicle",
  },
  ENTRY_DENIED_FULL: {
    label: "Từ chối xe vào vì bãi đầy",
    category: "denied",
  },
  EXIT_DENIED_EMPTY: {
    label: "Không có xe để ra",
    category: "denied",
  },
  ENTRY_DENIED_GAS_ALERT: {
    label: "Từ chối xe vào do cảnh báo khí gas",
    category: "denied",
  },
  EXIT_DENIED_GAS_ALERT: {
    label: "Từ chối xe ra do cảnh báo khí gas",
    category: "denied",
  },
  RFID_INVALID: {
    label: "Thẻ RFID không hợp lệ",
    category: "denied",
  },
  ENTRY_TIMEOUT_NO_VEHICLE: {
    label: "Hết thời gian chờ xe vào",
    category: "denied",
  },
  EXIT_TIMEOUT_NO_VEHICLE: {
    label: "Hết thời gian chờ xe ra",
    category: "denied",
  },
  ENVIRONMENT_WARNING: {
    label: "Môi trường có cảnh báo",
    category: "environment",
  },
  AI_EARLY_WARNING: {
    label: "AI cảnh báo sớm nguy cơ cháy (35%–70%)",
    category: "environment",
  },
  ENVIRONMENT_NORMAL: {
    label: "Môi trường trở lại bình thường",
    category: "environment",
  },
};

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function parseFiniteNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) {
    return val;
  }
  if (typeof val === "string" && val.trim() !== "") {
    const num = Number(val);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

function normalizeGateState(val: unknown): GateState {
  if (typeof val !== "string") return "UNKNOWN";
  const upper = val.trim().toUpperCase();
  if (upper === "OPEN") return "OPEN";
  if (upper === "CLOSED") return "CLOSED";
  return "UNKNOWN";
}

function normalizeAILevel(
  val: unknown,
  fallback: AIRiskLevel = "SAFE",
): AIRiskLevel {
  if (typeof val !== "string") return fallback;
  const upper = val.trim().toUpperCase();
  if (upper === "SAFE" || upper === "WARNING" || upper === "FIRE") {
    return upper;
  }
  return fallback;
}

function formatTimeFromIso(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString();
}

function formatDateFromIso(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("vi-VN");
}

function mapBackendEventToItem(evt: BackendEventItem): HardwareEventItem {
  return {
    id: evt.id,
    event: evt.event,
    label: evt.label,
    category: evt.category,
    uid: evt.uid ?? undefined,
    occupied: evt.occupied ?? undefined,
    available: evt.available ?? undefined,
    receivedAt: evt.createdAt,
    timeText: formatTimeFromIso(evt.createdAt) ?? "--:--",
    dateText: formatDateFromIso(evt.createdAt),
  };
}

function mapBackendAlertToItem(alt: BackendAlertItem): HardwareAlertItem {
  return {
    id: alt.id,
    alertType: alt.alertType,
    title: alt.title,
    message: alt.message,
    severity: alt.severity,
    gasAlert: alt.gasAlert,
    flameAlert: alt.flameAlert,
    aiFireAlert: Boolean(alt.aiFireAlert),
    aiFireProb: alt.aiFireProb ?? null,
    aiLevel: alt.aiLevel,
    receivedAt: alt.createdAt,
    timeText: formatTimeFromIso(alt.createdAt) ?? "--:--",
    active: alt.active,
    acknowledged: alt.acknowledged,
  };
}

function buildHardwareAlertDetails(
  gasAlert: boolean,
  flameAlert: boolean,
  aiFireAlert: boolean,
  aiFireProb?: number | null,
): {
  alertType: HardwareAlertItem["alertType"];
  title: string;
  message: string;
  severity: HardwareAlertItem["severity"];
} {
  const probText =
    typeof aiFireProb === "number" ? ` (${Math.round(aiFireProb * 100)}%)` : "";

  if (aiFireAlert && (gasAlert || flameAlert)) {
    return {
      alertType: "AI_AND_SENSOR_ALERT",
      title: `Khẩn cấp: AI Báo Cháy${probText} & Cảm biến`,
      message:
        "TinyML AI và cảm biến phần cứng đồng thời báo cháy! Cả 2 cổng đã mở & khóa đóng từ App.",
      severity: "Critical",
    };
  }
  if (aiFireAlert) {
    return {
      alertType: "AI_FIRE_ALERT",
      title: `TinyML AI Báo Cháy Sớm${probText}`,
      message:
        "AI trên ESP32 phát hiện nguy cơ cháy cao từ tổ hợp Nhiệt độ – Độ ẩm – Gas! Đã tự mở 2 cổng & khóa đóng.",
      severity: "Critical",
    };
  }
  if (gasAlert && flameAlert) {
    return {
      alertType: "GAS_AND_FLAME_ALERT",
      title: "Cảnh báo Khí Gas & Phát hiện Lửa",
      message: "Cảm biến MQ2 và cảm biến lửa đều đang ở trạng thái cảnh báo!",
      severity: "Critical",
    };
  }
  if (flameAlert) {
    return {
      alertType: "FLAME_ALERT",
      title: "Cảnh báo Phát hiện Lửa",
      message: "Hệ thống phát hiện tín hiệu lửa trong khu vực bãi đỗ xe.",
      severity: "Critical",
    };
  }
  return {
    alertType: "GAS_ALERT",
    title: "Cảnh báo Khí Gas (MQ2)",
    message: `Nồng độ khí gas đo từ cảm biến MQ2 vượt ngưỡng dự phòng (> ${ESP32_GAS_THRESHOLD}).`,
    severity: "High",
  };
}

const INITIAL_LIVE_STATUS: LiveParkingStatus = {
  capacity: 10,
  occupied: 0,
  available: 10,
  entry_gate: "UNKNOWN",
  exit_gate: "UNKNOWN",
  hasReceivedStatus: false,
  updatedAt: null,
  updatedTimeText: null,
};

const INITIAL_LIVE_TELEMETRY: LiveTelemetry = {
  temperature: null,
  humidity: null,
  gas: null,
  flame: null,
  ai_fire_prob: null,
  ai_level: "SAFE",
  ai_fire_alert: false,
  hasReceivedTelemetry: false,
  updatedAt: null,
  updatedTimeText: null,
};

const INITIAL_LIVE_ALERT_STATE: LiveAlertState = {
  gas_alert: false,
  flame_alert: false,
  ai_fire_alert: false,
  ai_level: "SAFE",
  ai_fire_prob: null,
  hasReceivedAlert: false,
  updatedAt: null,
  updatedTimeText: null,
};

const INITIAL_TODAY_STATS: TodayHardwareStats = {
  vehiclesEnteredToday: 0,
  activeVehiclesCount: 0,
  completedTodayCount: 0,
  revenueToday: 0,
  currency: "VND",
  hourlyRate: 5000,
};

const ParkingContext = createContext<ParkingContextValue | null>(null);

export function ParkingProvider({ children }: { children: React.ReactNode }) {
  // MQTT & Thiết bị thật
  const [mqttConfig, setMqttConfig] = useState<MQTTConfig>({
    ...DEFAULT_MQTT_CONFIG,
  });
  const [mqttConnected, setMqttConnected] = useState<boolean>(false);
  const [mqttConnectionState, setMqttConnectionState] =
    useState<MQTTConnectionState>("unconfigured");
  const [mqttStatusText, setMqttStatusText] = useState<string>(
    "Đang khởi tạo kết nối HiveMQ...",
  );
  const [lastMqttMessage, setLastMqttMessage] =
    useState<MQTTMessagePayload | null>(null);
  const [mqttMessageCount, setMqttMessageCount] = useState<number>(0);

  const [espOnline, setEspOnline] = useState<boolean>(false);
  const [lastDeviceSeenAt, setLastDeviceSeenAt] = useState<string | null>(null);
  const [lastDeviceSeenTimeText, setLastDeviceSeenTimeText] = useState<
    string | null
  >(null);

  // Backend API & Firebase Firestore
  const [backendPort, setBackendPort] = useState<number>(DEFAULT_BACKEND_PORT);
  const [backendConnected, setBackendConnected] = useState<boolean>(false);
  const [firebaseReady, setFirebaseReady] = useState<boolean>(false);
  const [backendProjectId, setBackendProjectId] = useState<string | null>(null);
  const [backendStatusText, setBackendStatusText] = useState<string>(
    "Đang kết nối Backend...",
  );
  const [backendLastSyncText, setBackendLastSyncText] = useState<string | null>(
    null,
  );
  const [liveSessions, setLiveSessions] = useState<BackendSessionItem[]>([]);
  const [telemetryLogs, setTelemetryLogs] = useState<
    BackendTelemetryLogItem[]
  >([]);
  const [todayStats, setTodayStats] =
    useState<TodayHardwareStats>(INITIAL_TODAY_STATS);

  const [liveStatus, setLiveStatus] =
    useState<LiveParkingStatus>(INITIAL_LIVE_STATUS);
  const [liveTelemetry, setLiveTelemetry] = useState<LiveTelemetry>(
    INITIAL_LIVE_TELEMETRY,
  );
  const [hardwareEvents, setHardwareEvents] = useState<HardwareEventItem[]>(
    [],
  );
  const [liveAlertState, setLiveAlertState] = useState<LiveAlertState>(
    INITIAL_LIVE_ALERT_STATE,
  );
  const [hardwareAlerts, setHardwareAlerts] = useState<HardwareAlertItem[]>(
    [],
  );
  const [notificationsEnabled, setNotificationsEnabled] =
    useState<boolean>(false);
  const notifiedEnvStateRef = useRef<{
    gas: boolean;
    flame: boolean;
    aiFire: boolean;
  }>({
    gas: false,
    flame: false,
    aiFire: false,
  });
  const criticalAlertActiveRef = useRef<boolean>(false);

  // Điều hướng & tìm kiếm
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const [activeMoreSection, setActiveMoreSection] =
    useState<MoreSectionType>("settings");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const backendUrl = buildBackendBaseUrl(mqttConfig.host, backendPort);
  const backendUrlRef = useRef<string | null>(backendUrl);

  useEffect(() => {
    backendUrlRef.current = backendUrl;
  }, [backendUrl]);

  const applyBackendSnapshot = useCallback(
    (
      overview: BackendOverviewResponse,
      sessionList: BackendSessionItem[],
      telemetryList: BackendTelemetryLogItem[],
      eventList?: BackendEventItem[],
      alertList?: BackendAlertItem[],
    ) => {
      setBackendConnected(true);
      setFirebaseReady(overview.firebaseReady);
      setBackendProjectId(overview.projectId);
      setBackendStatusText(
        overview.firebaseReady
          ? `Đã nối Backend & Firebase (${overview.projectId})`
          : "Đã nối Backend (Firestore chưa sẵn sàng)",
      );
      setBackendLastSyncText(new Date().toLocaleTimeString());

      setLiveSessions(sessionList);
      setTelemetryLogs(telemetryList);
      setTodayStats(overview.todayStats ?? INITIAL_TODAY_STATS);

      if (overview.espOnline) {
        setEspOnline(true);
        if (overview.lastSeenAt) {
          setLastDeviceSeenAt(overview.lastSeenAt);
          setLastDeviceSeenTimeText(formatTimeFromIso(overview.lastSeenAt));
        }
      }

      if (overview.status && overview.status.updatedAt) {
        setLiveStatus((prev) => {
          if (prev.hasReceivedStatus && prev.updatedAt) return prev;
          return {
            capacity: overview.status.capacity || 10,
            occupied: overview.status.occupied ?? 0,
            available: overview.status.available ?? 10,
            entry_gate: overview.status.entry_gate ?? "UNKNOWN",
            exit_gate: overview.status.exit_gate ?? "UNKNOWN",
            hasReceivedStatus: true,
            updatedAt: overview.status.updatedAt,
            updatedTimeText: formatTimeFromIso(overview.status.updatedAt),
          };
        });
      }

      if (overview.telemetry && overview.telemetry.updatedAt) {
        setLiveTelemetry((prev) => {
          if (prev.hasReceivedTelemetry && prev.updatedAt) return prev;
          const aiAlert = Boolean(overview.telemetry.ai_fire_alert);
          return {
            temperature: overview.telemetry.temperature,
            humidity: overview.telemetry.humidity,
            gas: overview.telemetry.gas,
            flame: overview.telemetry.flame,
            ai_fire_prob: overview.telemetry.ai_fire_prob ?? null,
            ai_level: normalizeAILevel(
              overview.telemetry.ai_level,
              aiAlert ? "FIRE" : "SAFE",
            ),
            ai_fire_alert: aiAlert,
            hasReceivedTelemetry: true,
            updatedAt: overview.telemetry.updatedAt,
            updatedTimeText: formatTimeFromIso(overview.telemetry.updatedAt),
          };
        });
      }

      if (overview.alertState && overview.alertState.updatedAt) {
        setLiveAlertState((prev) => {
          if (prev.hasReceivedAlert && prev.updatedAt) return prev;
          const aiAlert = Boolean(overview.alertState.ai_fire_alert);
          return {
            gas_alert: Boolean(overview.alertState.gas_alert),
            flame_alert: Boolean(overview.alertState.flame_alert),
            ai_fire_alert: aiAlert,
            ai_level: normalizeAILevel(
              overview.alertState.ai_level,
              aiAlert ? "FIRE" : "SAFE",
            ),
            ai_fire_prob: overview.alertState.ai_fire_prob ?? null,
            hasReceivedAlert: true,
            updatedAt: overview.alertState.updatedAt,
            updatedTimeText: formatTimeFromIso(overview.alertState.updatedAt),
          };
        });
      }

      if (eventList && eventList.length > 0) {
        setHardwareEvents((prev) =>
          prev.length > 0 ? prev : eventList.map(mapBackendEventToItem),
        );
      }

      if (alertList && alertList.length > 0) {
        setHardwareAlerts((prev) =>
          prev.length > 0 ? prev : alertList.map(mapBackendAlertToItem),
        );
      }
    },
    [],
  );

  const fetchBackendBundle = useCallback(
    async (targetUrl: string) => {
      return Promise.all([
        apiService.fetchOverview(targetUrl),
        apiService.fetchSessions(targetUrl, 50),
        apiService.fetchTelemetryHistory(targetUrl, 30),
        apiService.fetchEvents(targetUrl, 50),
        apiService.fetchAlerts(targetUrl, 30),
      ]);
    },
    [],
  );

  const refreshBackendData = useCallback(
    async (overrideHost?: string, overridePort?: number): Promise<boolean> => {
      const targetHost = overrideHost ?? mqttConfig.host;
      const targetPort = overridePort ?? backendPort;
      const targetUrl = buildBackendBaseUrl(targetHost, targetPort);

      if (!targetUrl) {
        setBackendConnected(false);
        setFirebaseReady(false);
        setBackendStatusText("Địa chỉ Backend không hợp lệ");
        return false;
      }

      try {
        const [overview, sessionList, telemetryList, eventList, alertList] =
          await fetchBackendBundle(targetUrl);
        applyBackendSnapshot(
          overview,
          sessionList,
          telemetryList,
          eventList,
          alertList,
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Network error";
        setBackendConnected(false);
        setBackendStatusText(`Chưa nối được Backend (${targetUrl}): ${msg}`);
        return false;
      }
    },
    [mqttConfig.host, backendPort, fetchBackendBundle, applyBackendSnapshot],
  );

  const maybeNotifyEnvHazard = useCallback(
    (
      nextGas: boolean,
      nextFlame: boolean,
      nextAiFire: boolean,
      gasValue?: number | null,
      aiFireProb?: number | null,
    ) => {
      const prev = notifiedEnvStateRef.current;
      const newFlame = nextFlame && !prev.flame;
      const newGas = nextGas && !prev.gas;
      const newAiFire = nextAiFire && !prev.aiFire;

      notifiedEnvStateRef.current = {
        gas: nextGas,
        flame: nextFlame,
        aiFire: nextAiFire,
      };

      if (!newFlame && !newGas && !newAiFire) {
        return;
      }

      const probPct =
        typeof aiFireProb === "number" ? `${Math.round(aiFireProb * 100)}%` : "";

      let title = "⚠️ CẢNH BÁO KHÍ GAS CAO (MQ2)!";
      let body = `Nồng độ khí gas${typeof gasValue === "number" ? ` (${gasValue})` : ""} vượt ngưỡng an toàn (> ${ESP32_GAS_THRESHOLD}). Cả 2 cổng đã mở & khóa đóng.`;

      if (nextAiFire && (nextFlame || nextGas)) {
        title = `🚨 KHẨN CẤP: AI BÁO CHÁY ${probPct} & CẢM BIẾN!`;
        body =
          "TinyML AI và cảm biến phần cứng đồng thời báo cháy! Cả 2 barie đã tự mở khẩn cấp và khóa lệnh đóng từ App.";
      } else if (nextAiFire) {
        title = `🤖🔥 TINYML AI BÁO CHÁY SỚM (${probPct || "≥70%"})!`;
        body =
          "AI trên ESP32 phát hiện nguy cơ cháy cao! Cả 2 cổng đã tự động mở và khóa không cho đóng từ App.";
      } else if (nextFlame && nextGas) {
        title = "🚨 KHẨN CẤP: PHÁT HIỆN LỬA & KHÍ GAS!";
        body =
          "Hệ thống phát hiện lửa và khí gas vượt ngưỡng! Cả 2 cửa đã tự động mở để thoát hiểm.";
      } else if (nextFlame) {
        title = "🔥 CẢNH BÁO PHÁT HIỆN LỬA!";
        body =
          "Cảm biến phát hiện tín hiệu lửa tại bãi đỗ xe! Cả 2 cửa đã tự động mở và khóa đóng.";
      }

      void notificationService
        .sendEmergencyNotification({
          title,
          body,
          data: {
            type: "env-alert",
            gasAlert: nextGas,
            flameAlert: nextFlame,
            aiFireAlert: nextAiFire,
          },
        })
        .then((sent) => {
          if (sent) {
            setNotificationsEnabled(true);
          }
        });
    },
    [],
  );

  const testEmergencyNotification = useCallback(async (): Promise<boolean> => {
    const sent = await notificationService.sendEmergencyNotification({
      title: "🔥 Thử nghiệm cảnh báo cháy / khí gas",
      body: "Thanh thông báo điện thoại đã sẵn sàng nhận cảnh báo từ Smart Parking!",
      data: { type: "test-alert" },
    });
    setNotificationsEnabled(sent);
    return sent;
  }, []);

  // Khởi tạo MQTT real-time & đồng bộ dữ liệu ban đầu từ Backend Firebase
  useEffect(() => {
    void notificationService.init().then((granted) => {
      setNotificationsEnabled(granted);
    });

    const unsubNotifTap = notificationService.addTapListener(() => {
      router.navigate("/" as never);
    });

    const unsubStatus = mqttService.onStatusChange(
      (connected, text, connState) => {
        setMqttConnected(connected);
        setMqttStatusText(text);
        setMqttConnectionState(connState);
      },
    );

    const unsubMsg = mqttService.onMessage((payload) => {
      setLastMqttMessage(payload);
      setMqttMessageCount((prev) => prev + 1);
      setEspOnline(true);
      setLastDeviceSeenAt(payload.receivedAt);
      setLastDeviceSeenTimeText(payload.timestamp);

      const data = isRecord(payload.data) ? payload.data : null;
      if (!data) return;

      switch (payload.topic) {
        case "smartparking/telemetry": {
          const temperature = parseFiniteNumber(data.temperature);
          const humidity = parseFiniteNumber(data.humidity);
          const gas = parseFiniteNumber(data.gas);
          const flame =
            typeof data.flame === "boolean" ? data.flame : null;
          const aiFireProb = parseFiniteNumber(data.ai_fire_prob);
          const aiFireAlert =
            typeof data.ai_fire_alert === "boolean"
              ? data.ai_fire_alert
              : null;
          const aiLevel =
            typeof data.ai_level === "string"
              ? normalizeAILevel(data.ai_level)
              : null;

          setLiveTelemetry((prev) => {
            const nextAiAlert = aiFireAlert ?? prev.ai_fire_alert;
            const nextAiLevel =
              aiLevel ?? (nextAiAlert ? "FIRE" : prev.ai_level);
            return {
              temperature: temperature ?? prev.temperature,
              humidity: humidity ?? prev.humidity,
              gas: gas ?? prev.gas,
              flame: flame ?? prev.flame,
              ai_fire_prob: aiFireProb ?? prev.ai_fire_prob,
              ai_level: nextAiLevel,
              ai_fire_alert: nextAiAlert,
              hasReceivedTelemetry: true,
              updatedAt: payload.receivedAt,
              updatedTimeText: payload.timestamp,
            };
          });

          if (aiFireAlert !== null || aiLevel !== null || aiFireProb !== null) {
            setLiveAlertState((prev) => {
              const nextAiAlert = aiFireAlert ?? prev.ai_fire_alert;
              return {
                ...prev,
                ai_fire_alert: nextAiAlert,
                ai_level: aiLevel ?? (nextAiAlert ? "FIRE" : prev.ai_level),
                ai_fire_prob: aiFireProb ?? prev.ai_fire_prob,
              };
            });
          }

          const nextGasHazard =
            gas !== null
              ? gas > ESP32_GAS_THRESHOLD
              : notifiedEnvStateRef.current.gas;
          const nextFlameHazard =
            flame !== null ? flame : notifiedEnvStateRef.current.flame;
          const nextAiFireHazard =
            aiFireAlert !== null
              ? aiFireAlert
              : notifiedEnvStateRef.current.aiFire;
          maybeNotifyEnvHazard(
            nextGasHazard,
            nextFlameHazard,
            nextAiFireHazard,
            gas,
            aiFireProb,
          );
          break;
        }

        case "smartparking/status": {
          const capacityNum = parseFiniteNumber(data.capacity);
          const occupiedNum = parseFiniteNumber(data.occupied);
          const availableNum = parseFiniteNumber(data.available);
          const entryGate = normalizeGateState(data.entry_gate);
          const exitGate = normalizeGateState(data.exit_gate);

          setLiveStatus((prev) => {
            const capacity =
              capacityNum !== null && capacityNum > 0
                ? capacityNum
                : prev.capacity;
            const occupied =
              occupiedNum !== null && occupiedNum >= 0
                ? occupiedNum
                : prev.occupied;
            const available =
              availableNum !== null && availableNum >= 0
                ? availableNum
                : Math.max(0, capacity - occupied);

            return {
              capacity,
              occupied,
              available,
              entry_gate: entryGate !== "UNKNOWN" ? entryGate : prev.entry_gate,
              exit_gate: exitGate !== "UNKNOWN" ? exitGate : prev.exit_gate,
              hasReceivedStatus: true,
              updatedAt: payload.receivedAt,
              updatedTimeText: payload.timestamp,
            };
          });
          break;
        }

        case "smartparking/event": {
          const rawEvent =
            typeof data.event === "string" && data.event.trim()
              ? data.event.trim().toUpperCase()
              : "UNKNOWN_EVENT";
          const meta = EVENT_META_MAP[rawEvent] ?? {
            label: rawEvent,
            category: "system" as const,
          };

          const uid =
            typeof data.uid === "string" && data.uid.trim()
              ? data.uid.trim()
              : undefined;
          const occupied = parseFiniteNumber(data.occupied) ?? undefined;
          const available = parseFiniteNumber(data.available) ?? undefined;
          const nowDate = new Date(payload.receivedAt);

          const item: HardwareEventItem = {
            id: `EVT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            event: rawEvent,
            label: meta.label,
            category: meta.category,
            uid,
            occupied,
            available,
            receivedAt: payload.receivedAt,
            timeText: payload.timestamp,
            dateText: nowDate.toLocaleDateString("vi-VN"),
          };

          setHardwareEvents((prev) => [item, ...prev].slice(0, 100));

          // Đồng bộ tức thì cổng & số chỗ từ event (giảm độ trễ 2s chờ packet status)
          if (
            rawEvent === "ENTRY_GATE_OPEN" ||
            rawEvent === "MANUAL_ENTRY_OPEN"
          ) {
            setLiveStatus((prev) => ({
              ...prev,
              entry_gate: "OPEN",
              hasReceivedStatus: true,
              updatedAt: payload.receivedAt,
              updatedTimeText: payload.timestamp,
            }));
          } else if (
            rawEvent === "EXIT_GATE_OPEN" ||
            rawEvent === "MANUAL_EXIT_OPEN"
          ) {
            setLiveStatus((prev) => ({
              ...prev,
              exit_gate: "OPEN",
              hasReceivedStatus: true,
              updatedAt: payload.receivedAt,
              updatedTimeText: payload.timestamp,
            }));
          } else if (rawEvent === "MANUAL_BOTH_OPEN") {
            setLiveStatus((prev) => ({
              ...prev,
              entry_gate: "OPEN",
              exit_gate: "OPEN",
              hasReceivedStatus: true,
              updatedAt: payload.receivedAt,
              updatedTimeText: payload.timestamp,
            }));
          } else if (rawEvent === "MANUAL_ENTRY_CLOSE") {
            setLiveStatus((prev) => ({
              ...prev,
              entry_gate: "CLOSED",
              hasReceivedStatus: true,
              updatedAt: payload.receivedAt,
              updatedTimeText: payload.timestamp,
            }));
          } else if (rawEvent === "MANUAL_EXIT_CLOSE") {
            setLiveStatus((prev) => ({
              ...prev,
              exit_gate: "CLOSED",
              hasReceivedStatus: true,
              updatedAt: payload.receivedAt,
              updatedTimeText: payload.timestamp,
            }));
          } else if (rawEvent === "MANUAL_BOTH_CLOSE") {
            setLiveStatus((prev) => ({
              ...prev,
              entry_gate: "CLOSED",
              exit_gate: "CLOSED",
              hasReceivedStatus: true,
              updatedAt: payload.receivedAt,
              updatedTimeText: payload.timestamp,
            }));
          } else if (
            rawEvent === "CAR_ENTERED" ||
            rawEvent === "ENTRY_TIMEOUT_NO_VEHICLE"
          ) {
            setLiveStatus((prev) => ({
              ...prev,
              entry_gate: "CLOSED",
              occupied: occupied ?? prev.occupied,
              available: available ?? prev.available,
              hasReceivedStatus: true,
              updatedAt: payload.receivedAt,
              updatedTimeText: payload.timestamp,
            }));
          } else if (
            rawEvent === "CAR_EXITED" ||
            rawEvent === "EXIT_TIMEOUT_NO_VEHICLE"
          ) {
            setLiveStatus((prev) => ({
              ...prev,
              exit_gate: "CLOSED",
              occupied: occupied ?? prev.occupied,
              available: available ?? prev.available,
              hasReceivedStatus: true,
              updatedAt: payload.receivedAt,
              updatedTimeText: payload.timestamp,
            }));
          }

          // Khi có xe vào/ra, đợi 500ms để Backend ghi xong Firestore rồi kéo lại danh sách phiên xe
          if (rawEvent === "CAR_ENTERED" || rawEvent === "CAR_EXITED") {
            setTimeout(() => {
              const currentUrl = backendUrlRef.current;
              if (currentUrl) {
                Promise.all([
                  apiService.fetchOverview(currentUrl),
                  apiService.fetchSessions(currentUrl, 50),
                ])
                  .then(([ov, ses]) => {
                    setBackendConnected(true);
                    setFirebaseReady(ov.firebaseReady);
                    setTodayStats(ov.todayStats ?? INITIAL_TODAY_STATS);
                    setLiveSessions(ses);
                    setBackendLastSyncText(new Date().toLocaleTimeString());
                  })
                  .catch(() => {});
              }
            }, 500);
          }
          break;
        }

        case "smartparking/alert": {
          const gasAlert = Boolean(data.gas_alert);
          const flameAlert = Boolean(data.flame_alert);
          const aiFireAlert = Boolean(data.ai_fire_alert);
          const aiFireProb = parseFiniteNumber(data.ai_fire_prob);
          const aiLevel = normalizeAILevel(
            data.ai_level,
            aiFireAlert ? "FIRE" : "SAFE",
          );

          setLiveAlertState({
            gas_alert: gasAlert,
            flame_alert: flameAlert,
            ai_fire_alert: aiFireAlert,
            ai_level: aiLevel,
            ai_fire_prob: aiFireProb,
            hasReceivedAlert: true,
            updatedAt: payload.receivedAt,
            updatedTimeText: payload.timestamp,
          });

          maybeNotifyEnvHazard(
            gasAlert,
            flameAlert,
            aiFireAlert,
            undefined,
            aiFireProb,
          );

          if (gasAlert || flameAlert || aiFireAlert) {
            const details = buildHardwareAlertDetails(
              gasAlert,
              flameAlert,
              aiFireAlert,
              aiFireProb,
            );
            setHardwareAlerts((prev) => {
              const latest = prev[0];
              if (
                latest &&
                latest.active &&
                !latest.acknowledged &&
                latest.alertType === details.alertType
              ) {
                return [
                  {
                    ...latest,
                    title: details.title,
                    message: details.message,
                    aiFireAlert,
                    aiFireProb,
                    aiLevel,
                    receivedAt: payload.receivedAt,
                    timeText: payload.timestamp,
                  },
                  ...prev.slice(1),
                ];
              }

              const newAlert: HardwareAlertItem = {
                id: `ALT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                ...details,
                gasAlert,
                flameAlert,
                aiFireAlert,
                aiFireProb,
                aiLevel,
                receivedAt: payload.receivedAt,
                timeText: payload.timestamp,
                active: true,
                acknowledged: false,
              };
              return [newAlert, ...prev].slice(0, 50);
            });
          } else {
            setHardwareAlerts((prev) =>
              prev.map((item) =>
                item.active ? { ...item, active: false } : item,
              ),
            );
          }
          break;
        }
      }
    });

    mqttService.connect(DEFAULT_MQTT_CONFIG);

    return () => {
      unsubNotifTap();
      unsubStatus();
      unsubMsg();
      mqttService.disconnect();
    };
  }, [maybeNotifyEnvHazard]);

  // Tải lịch sử từ Backend/Firebase lúc mới mở App và tự làm mới lịch sử mỗi 30 giây
  useEffect(() => {
    let cancelled = false;

    const syncNow = () => {
      const currentUrl = buildBackendBaseUrl(mqttConfig.host, backendPort);
      if (!currentUrl) return;

      fetchBackendBundle(currentUrl)
        .then(([overview, sessionList, telemetryList, eventList, alertList]) => {
          if (cancelled) return;
          applyBackendSnapshot(
            overview,
            sessionList,
            telemetryList,
            eventList,
            alertList,
          );
        })
        .catch((err) => {
          if (cancelled) return;
          const msg = err instanceof Error ? err.message : "Network error";
          setBackendConnected(false);
          setBackendStatusText(`Chưa nối được Backend (${currentUrl}): ${msg}`);
        });
    };

    syncNow();
    const timer = setInterval(syncNow, 30000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [mqttConfig.host, backendPort, fetchBackendBundle, applyBackendSnapshot]);

  const connectMqtt = (config: Partial<MQTTConfig>): boolean => {
    const merged: MQTTConfig = {
      host: "host" in config ? (config.host ?? "").trim() : mqttConfig.host,
      tcpPort:
        "tcpPort" in config && typeof config.tcpPort === "number"
          ? config.tcpPort
          : mqttConfig.tcpPort,
      wsPort: "wsPort" in config ? (config.wsPort ?? null) : mqttConfig.wsPort,
      wsPath: "wsPath" in config ? (config.wsPath ?? "") : mqttConfig.wsPath,
      protocol:
        "protocol" in config && config.protocol
          ? config.protocol
          : mqttConfig.protocol,
      username:
        "username" in config ? config.username : mqttConfig.username,
      password:
        "password" in config ? config.password : mqttConfig.password,
    };
    setMqttConfig(merged);
    return mqttService.connect(merged);
  };

  const reconnectMqtt = (config?: Partial<MQTTConfig>): boolean => {
    return connectMqtt(config ?? mqttConfig);
  };

  const disconnectMqtt = () => {
    mqttService.disconnect();
  };

  const publishMqtt = (topic: string, data: object | string) => {
    return mqttService.publish(topic, data);
  };

  // Luon cap nhat ref trang thai canh bao khan cap de chan lenh dong cong o tang service
  useEffect(() => {
    const gasExceeded =
      liveTelemetry.gas !== null && liveTelemetry.gas > ESP32_GAS_THRESHOLD;
    criticalAlertActiveRef.current = Boolean(
      liveAlertState.gas_alert ||
        liveAlertState.flame_alert ||
        liveAlertState.ai_fire_alert ||
        liveTelemetry.flame === true ||
        liveTelemetry.ai_fire_alert ||
        gasExceeded,
    );
  }, [liveAlertState, liveTelemetry]);

  const sendGateCommand = useCallback(
    async (
      gate: GateControlTarget,
      action: GateControlAction,
    ): Promise<{ ok: boolean; via: "mqtt" | "api" | "none"; message: string }> => {
      if (action === "close" && criticalAlertActiveRef.current) {
        return {
          ok: false,
          via: "none",
          message:
            "⛔ Đang có cảnh báo cháy (AI/Lửa/Khí Gas) — khóa lệnh đóng barie để thoát hiểm",
        };
      }

      const gateLabel =
        gate === "entry"
          ? "Cổng vào"
          : gate === "exit"
            ? "Cổng ra"
            : "Cả 2 cổng";
      const actionLabel = action === "open" ? "mở" : "đóng";

      if (mqttService.getConnected()) {
        const sent = mqttService.publish(MQTT_COMMAND_TOPIC, {
          gate,
          action,
          source: "mobile_app",
          requestedAt: new Date().toISOString(),
        });
        if (sent) {
          return {
            ok: true,
            via: "mqtt",
            message: `✓ Đã gửi lệnh ${actionLabel} ${gateLabel} qua HiveMQ`,
          };
        }
      }

      const currentUrl = backendUrlRef.current;
      if (currentUrl) {
        try {
          await apiService.controlGate(currentUrl, gate, action);
          return {
            ok: true,
            via: "api",
            message: `✓ Đã gửi lệnh ${actionLabel} ${gateLabel} qua Backend API`,
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Network error";
          return {
            ok: false,
            via: "none",
            message: `✗ Không gửi được lệnh (${msg})`,
          };
        }
      }

      return {
        ok: false,
        via: "none",
        message: "✗ Chưa kết nối HiveMQ hoặc Backend để gửi lệnh",
      };
    },
    [],
  );

  const updateServerConnection = async ({
    host,
    wsPort,
    wsPath,
    protocol,
    backendPort: nextBackendPort,
    username,
    password,
  }: {
    host: string;
    wsPort: number | null;
    wsPath: string;
    protocol: "ws" | "wss";
    backendPort: number;
    username?: string;
    password?: string;
  }): Promise<boolean> => {
    const cleanHost = host.trim();
    setBackendPort(nextBackendPort);
    connectMqtt({
      host: cleanHost,
      wsPort,
      wsPath,
      protocol,
      username,
      password,
    });
    return refreshBackendData(cleanHost, nextBackendPort);
  };

  const acknowledgeHardwareAlert = (id: string) => {
    setHardwareAlerts((prev) =>
      prev.map((a) => (a.id === id ? { ...a, acknowledged: true } : a)),
    );
    const currentUrl = backendUrlRef.current;
    if (currentUrl) {
      apiService.acknowledgeAlert(currentUrl, id).catch(() => {});
    }
  };

  const clearHardwareEvents = () => {
    setHardwareEvents([]);
  };

  const clearHardwareAlerts = () => {
    setHardwareAlerts([]);
  };

  const mqttBrokerUrl = buildMqttBrokerUrl(mqttConfig);

  const value: ParkingContextValue = {
    mqttConfig,
    mqttBrokerUrl,
    mqttConnected,
    mqttConnectionState,
    mqttStatusText,
    lastMqttMessage,
    mqttMessageCount,
    espOnline,
    lastDeviceSeenAt,
    lastDeviceSeenTimeText,
    connectMqtt,
    reconnectMqtt,
    disconnectMqtt,
    publishMqtt,
    sendGateCommand,
    backendPort,
    backendUrl,
    backendConnected,
    firebaseReady,
    backendProjectId,
    backendStatusText,
    backendLastSyncText,
    liveSessions,
    telemetryLogs,
    todayStats,
    refreshBackendData,
    updateServerConnection,
    liveStatus,
    liveTelemetry,
    hardwareEvents,
    liveAlertState,
    hardwareAlerts,
    acknowledgeHardwareAlert,
    clearHardwareEvents,
    clearHardwareAlerts,
    notificationsEnabled,
    testEmergencyNotification,
    isDrawerOpen,
    setIsDrawerOpen,
    activeMoreSection,
    setActiveMoreSection,
    searchQuery,
    setSearchQuery,
  };

  return (
    <ParkingContext.Provider value={value}>{children}</ParkingContext.Provider>
  );
}

export function useParking() {
  const ctx = useContext(ParkingContext);
  if (!ctx) {
    throw new Error("useParking must be used within a ParkingProvider");
  }
  return ctx;
}
