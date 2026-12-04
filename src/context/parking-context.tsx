import {
  apiService,
  BackendAlertItem,
  BackendEventItem,
  BackendOverviewResponse,
  BackendSessionItem,
  BackendTelemetryLogItem,
  buildBackendBaseUrl,
  DEFAULT_BACKEND_PORT,
  TodayHardwareStats,
} from "@/services/api-service";
import {
  buildMqttBrokerUrl,
  DEFAULT_MQTT_CONFIG,
  MQTTConfig,
  MQTTConnectionState,
  MQTTMessagePayload,
  mqttService,
} from "@/services/mqtt-service";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

export type DataMode = "live" | "demo";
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
  hasReceivedAlert: boolean;
  updatedAt: string | null;
  updatedTimeText: string | null;
}

export interface HardwareAlertItem {
  id: string;
  alertType: "GAS_ALERT" | "FLAME_ALERT" | "GAS_AND_FLAME_ALERT";
  title: string;
  message: string;
  severity: "High" | "Critical";
  gasAlert: boolean;
  flameAlert: boolean;
  receivedAt: string;
  timeText: string;
  active: boolean;
  acknowledged: boolean;
}

export type SlotStatus =
  | "available"
  | "occupied"
  | "reserved"
  | "maintenance"
  | "locked";
export type VehicleType = "car" | "motorcycle" | "truck" | "disabled";

export interface ParkingSlotItem {
  id: string;
  floor: number;
  area: "A" | "B" | "C" | "D" | "E";
  slotNumber: string;
  status: SlotStatus;
  vehicleType: VehicleType;
  licensePlate?: string;
}

export interface FloorAvailabilitySummary {
  floor: number;
  area: "A" | "B" | "C" | "D" | "E";
  total: number;
  available: number;
  occupied: number;
}

export interface ParkingSessionItem {
  id: string;
  ticketNumber: string;
  vehicle: string;
  vehicleType: VehicleType;
  floor: string;
  slot: string;
  entryTime: string;
  entryDate: string;
  duration: string;
  status: "Active" | "Completed";
  fee: number;
}

export interface BookingItem {
  id: string;
  customer: string;
  vehicle: string;
  slot: string;
  date: string;
  time: string;
  status: "Confirmed" | "Pending" | "Cancelled";
}

export interface ExceptionCaseItem {
  id: string;
  type: string;
  vehicle: string;
  slot: string;
  time: string;
  severity: "High" | "Medium" | "Low";
  resolved?: boolean;
}

export interface ZoneMonitoringFloor {
  floor: string;
  zones: {
    name: string;
    occupied: number;
    total: number;
    status: "normal" | "high" | "critical";
  }[];
}

export type MoreSectionType =
  | "bookings"
  | "revenue"
  | "analytics"
  | "users"
  | "exceptions"
  | "settings";

interface ParkingContextValue {
  // Chế độ hiển thị: Live ESP32 (mặc định) hoặc Demo giả lập
  dataMode: DataMode;
  setDataMode: (mode: DataMode) => void;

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

  // State điều hướng & giao diện
  isDrawerOpen: boolean;
  setIsDrawerOpen: (open: boolean) => void;
  activeMoreSection: MoreSectionType;
  setActiveMoreSection: (section: MoreSectionType) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;

  // Dữ liệu Demo tách biệt (biểu đồ, 300 slot giả lập, check-in/out thủ công)
  slots: ParkingSlotItem[];
  floorSummaries: FloorAvailabilitySummary[];
  sessions: ParkingSessionItem[];
  bookings: BookingItem[];
  exceptions: ExceptionCaseItem[];
  zoneMonitoring: ZoneMonitoringFloor[];
  revenueToday: number;
  totalVehiclesToday: number;
  lastUpdated: Date;
  updateSlotStatus: (id: string, status: SlotStatus) => void;
  lockSlot: (id: string) => void;
  addNewSlot: (params: {
    floor: number;
    area: "A" | "B" | "C";
    slotNumber: string;
    vehicleType: VehicleType;
  }) => void;
  autoAssignSlotForFloor: (floor: number) => ParkingSlotItem | null;
  createCheckInSession: (params: {
    licensePlate: string;
    vehicleType: VehicleType;
    floor: number;
    slot: ParkingSlotItem;
    entryTime: Date;
  }) => ParkingSessionItem;
  completeCheckOutSession: (params: {
    ticketNumber: string;
    licensePlate: string;
    totalFee: number;
    paymentMethod: "cash" | "qr" | "card";
  }) => void;
  refreshAvailability: () => void;
  toggleBookingStatus: (id: string) => void;
  addBooking: (booking: Omit<BookingItem, "id">) => void;
  resolveException: (id: string) => void;
}

export const ESP32_GAS_THRESHOLD = 2000;
export const ESP32_GAS_ADC_MAX = 4095;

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
    receivedAt: alt.createdAt,
    timeText: formatTimeFromIso(alt.createdAt) ?? "--:--",
    active: alt.active,
    acknowledged: alt.acknowledged,
  };
}

function buildHardwareAlertDetails(
  gasAlert: boolean,
  flameAlert: boolean,
): {
  alertType: HardwareAlertItem["alertType"];
  title: string;
  message: string;
  severity: HardwareAlertItem["severity"];
} {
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
    message: "Nồng độ khí gas đo từ cảm biến MQ2 vượt ngưỡng an toàn.",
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
  hasReceivedTelemetry: false,
  updatedAt: null,
  updatedTimeText: null,
};

const INITIAL_LIVE_ALERT_STATE: LiveAlertState = {
  gas_alert: false,
  flame_alert: false,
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

const INITIAL_FLOOR_SUMMARIES: FloorAvailabilitySummary[] = [
  { floor: 1, area: "A", total: 100, available: 23, occupied: 77 },
  { floor: 2, area: "B", total: 100, available: 45, occupied: 55 },
  { floor: 3, area: "C", total: 100, available: 67, occupied: 33 },
  { floor: 4, area: "D", total: 100, available: 38, occupied: 62 },
  { floor: 5, area: "E", total: 100, available: 82, occupied: 18 },
];

const SAMPLE_PLATES = [
  "ABC-1234",
  "XYZ-5678",
  "LMN-9012",
  "DEF-3456",
  "GHI-7890",
  "JKL-2468",
  "MNO-1357",
  "PQR-8642",
  "STU-9753",
  "VWX-4826",
];

function generateInitialSlots(): ParkingSlotItem[] {
  const result: ParkingSlotItem[] = [];
  const areas: ("A" | "B" | "C")[] = ["A", "B", "C"];
  const vehicleTypes: VehicleType[] = [
    "car",
    "motorcycle",
    "truck",
    "disabled",
  ];

  let seed = 42;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let floor = 1; floor <= 5; floor++) {
    for (const area of areas) {
      for (let num = 1; num <= 20; num++) {
        const r = nextRand();
        let status: SlotStatus = "available";
        if (r < 0.36) status = "available";
        else if (r < 0.72) status = "occupied";
        else if (r < 0.84) status = "reserved";
        else if (r < 0.93) status = "maintenance";
        else status = "locked";

        const vt = vehicleTypes[Math.floor(nextRand() * vehicleTypes.length)];
        const plateNum = Math.floor(1000 + nextRand() * 9000);
        const prefix =
          SAMPLE_PLATES[Math.floor(nextRand() * SAMPLE_PLATES.length)].split(
            "-",
          )[0];

        result.push({
          id: `${floor}-${area}-${num}`,
          floor,
          area,
          slotNumber: `${area}${num.toString().padStart(2, "0")}`,
          status,
          vehicleType: vt,
          licensePlate:
            status === "occupied" ? `${prefix}-${plateNum}` : undefined,
        });
      }
    }
  }
  return result;
}

const INITIAL_SESSIONS: ParkingSessionItem[] = [
  {
    id: "PS-4521",
    ticketNumber: "TKT-452108",
    vehicle: "ABC-1234",
    vehicleType: "car",
    floor: "B1",
    slot: "A-45",
    entryTime: "10:30 AM",
    entryDate: "May 16, 2026",
    duration: "2h 15m",
    status: "Active",
    fee: 11.5,
  },
  {
    id: "PS-4520",
    ticketNumber: "TKT-452019",
    vehicle: "XYZ-5678",
    vehicleType: "car",
    floor: "G",
    slot: "C-23",
    entryTime: "09:15 AM",
    entryDate: "May 16, 2026",
    duration: "3h 45m",
    status: "Active",
    fee: 19.5,
  },
  {
    id: "PS-4519",
    ticketNumber: "TKT-451932",
    vehicle: "LMN-9012",
    vehicleType: "motorcycle",
    floor: "B2",
    slot: "D-12",
    entryTime: "11:00 AM",
    entryDate: "May 16, 2026",
    duration: "1h 30m",
    status: "Active",
    fee: 8.0,
  },
  {
    id: "PS-4518",
    ticketNumber: "TKT-451804",
    vehicle: "DEF-3456",
    vehicleType: "car",
    floor: "B1",
    slot: "B-78",
    entryTime: "08:45 AM",
    entryDate: "May 16, 2026",
    duration: "4h 15m",
    status: "Completed",
    fee: 21.5,
  },
  {
    id: "PS-4517",
    ticketNumber: "TKT-451789",
    vehicle: "GHI-7890",
    vehicleType: "truck",
    floor: "G",
    slot: "E-34",
    entryTime: "10:00 AM",
    entryDate: "May 16, 2026",
    duration: "2h 30m",
    status: "Completed",
    fee: 13.0,
  },
];

const INITIAL_BOOKINGS: BookingItem[] = [
  {
    id: "BK-1001",
    customer: "Sarah Johnson",
    vehicle: "BMW X5",
    slot: "A-12",
    date: "May 16, 2026",
    time: "2:00 PM - 5:00 PM",
    status: "Confirmed",
  },
  {
    id: "BK-1002",
    customer: "Mike Chen",
    vehicle: "Tesla Model 3",
    slot: "C-45",
    date: "May 16, 2026",
    time: "3:30 PM - 6:30 PM",
    status: "Confirmed",
  },
  {
    id: "BK-1003",
    customer: "Emily Davis",
    vehicle: "Honda Accord",
    slot: "B-23",
    date: "May 17, 2026",
    time: "9:00 AM - 12:00 PM",
    status: "Pending",
  },
  {
    id: "BK-1004",
    customer: "Robert Wilson",
    vehicle: "Audi A4",
    slot: "D-67",
    date: "May 17, 2026",
    time: "1:00 PM - 4:00 PM",
    status: "Confirmed",
  },
];

const INITIAL_EXCEPTIONS: ExceptionCaseItem[] = [
  {
    id: "EX-301",
    type: "Overstay",
    vehicle: "ABC-1234",
    slot: "A-45",
    time: "2h 15m over",
    severity: "Medium",
  },
  {
    id: "EX-302",
    type: "Unauthorized Entry",
    vehicle: "XYZ-9999",
    slot: "B-12",
    time: "15m ago",
    severity: "High",
  },
  {
    id: "EX-303",
    type: "Payment Failed",
    vehicle: "LMN-5678",
    slot: "C-34",
    time: "30m ago",
    severity: "Low",
  },
];

const INITIAL_ZONE_MONITORING: ZoneMonitoringFloor[] = [
  {
    floor: "Ground Floor",
    zones: [
      { name: "Zone A", occupied: 18, total: 25, status: "normal" },
      { name: "Zone B", occupied: 22, total: 25, status: "high" },
      { name: "Zone C", occupied: 12, total: 25, status: "normal" },
    ],
  },
  {
    floor: "Basement 1",
    zones: [
      { name: "Zone A", occupied: 25, total: 30, status: "high" },
      { name: "Zone B", occupied: 28, total: 30, status: "critical" },
      { name: "Zone C", occupied: 20, total: 30, status: "normal" },
    ],
  },
  {
    floor: "Basement 2",
    zones: [
      { name: "Zone A", occupied: 15, total: 30, status: "normal" },
      { name: "Zone B", occupied: 18, total: 30, status: "normal" },
      { name: "Zone C", occupied: 22, total: 30, status: "high" },
    ],
  },
];

export const PEAK_HOUR_DATA = [
  { hour: "6 AM", vehicles: 12 },
  { hour: "7 AM", vehicles: 35 },
  { hour: "8 AM", vehicles: 78 },
  { hour: "9 AM", vehicles: 125 },
  { hour: "10 AM", vehicles: 98 },
  { hour: "11 AM", vehicles: 85 },
  { hour: "12 PM", vehicles: 105 },
  { hour: "1 PM", vehicles: 92 },
  { hour: "2 PM", vehicles: 88 },
  { hour: "3 PM", vehicles: 95 },
  { hour: "4 PM", vehicles: 115 },
  { hour: "5 PM", vehicles: 135 },
  { hour: "6 PM", vehicles: 145 },
  { hour: "7 PM", vehicles: 98 },
];

export const OCCUPANCY_PIE_DATA = [
  { name: "Occupied", value: 342, percent: 61, color: "#3b82f6" },
  { name: "Available", value: 158, percent: 28, color: "#10b981" },
  { name: "Reserved", value: 45, percent: 8, color: "#f59e0b" },
  { name: "Maintenance", value: 12, percent: 2, color: "#ef4444" },
];

export const FLOOR_COMPARISON_DATA = [
  { floor: "Ground", occupied: 85, available: 35, capacity: 120 },
  { floor: "B1", occupied: 98, available: 22, capacity: 120 },
  { floor: "B2", occupied: 75, available: 45, capacity: 120 },
  { floor: "B3", occupied: 84, available: 36, capacity: 120 },
  { floor: "Reserved", occupied: 45, available: 20, capacity: 65 },
];

export const WEEKLY_REVENUE_DATA = [
  { day: "Mon", revenue: 4500, target: 5000 },
  { day: "Tue", revenue: 5200, target: 5000 },
  { day: "Wed", revenue: 4800, target: 5000 },
  { day: "Thu", revenue: 6100, target: 5000 },
  { day: "Fri", revenue: 7200, target: 5000 },
  { day: "Sat", revenue: 8500, target: 5000 },
  { day: "Sun", revenue: 6800, target: 5000 },
];

export const AI_METRICS_DATA = [
  { label: "AI Efficiency", value: 94, color: "#2563eb" },
  { label: "Optimization Rate", value: 87, color: "#16a34a" },
  { label: "Response Time", value: 98, color: "#9333ea" },
];

export const AI_RECENT_ALLOCATIONS = [
  { vehicle: "ABC-1234", slot: "B1-A45", confidence: 98, time: "Just now" },
  { vehicle: "XYZ-5678", slot: "G-C23", confidence: 95, time: "2 min ago" },
  { vehicle: "LMN-9012", slot: "B2-D12", confidence: 92, time: "5 min ago" },
];

const ParkingContext = createContext<ParkingContextValue | null>(null);

export function ParkingProvider({ children }: { children: React.ReactNode }) {
  // Mặc định ưu tiên chế độ Live ESP32
  const [dataMode, setDataMode] = useState<DataMode>("live");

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

  // Điều hướng & tìm kiếm
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const [activeMoreSection, setActiveMoreSection] =
    useState<MoreSectionType>("settings");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Dữ liệu Demo tách biệt hoàn toàn
  const [slots, setSlots] = useState<ParkingSlotItem[]>(() =>
    generateInitialSlots(),
  );
  const [floorSummaries, setFloorSummaries] = useState<
    FloorAvailabilitySummary[]
  >(INITIAL_FLOOR_SUMMARIES);
  const [sessions, setSessions] =
    useState<ParkingSessionItem[]>(INITIAL_SESSIONS);
  const [bookings, setBookings] = useState<BookingItem[]>(INITIAL_BOOKINGS);
  const [exceptions, setExceptions] =
    useState<ExceptionCaseItem[]>(INITIAL_EXCEPTIONS);
  const [zoneMonitoring] = useState<ZoneMonitoringFloor[]>(
    INITIAL_ZONE_MONITORING,
  );
  const [revenueToday, setRevenueToday] = useState<number>(8542);
  const [totalVehiclesToday, setTotalVehiclesToday] = useState<number>(342);
  const [lastUpdated, setLastUpdated] = useState<Date>(() => new Date());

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
          return {
            temperature: overview.telemetry.temperature,
            humidity: overview.telemetry.humidity,
            gas: overview.telemetry.gas,
            flame: overview.telemetry.flame,
            hasReceivedTelemetry: true,
            updatedAt: overview.telemetry.updatedAt,
            updatedTimeText: formatTimeFromIso(overview.telemetry.updatedAt),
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

  // Khởi tạo MQTT real-time & đồng bộ dữ liệu ban đầu từ Backend Firebase
  useEffect(() => {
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

          setLiveTelemetry((prev) => ({
            temperature: temperature ?? prev.temperature,
            humidity: humidity ?? prev.humidity,
            gas: gas ?? prev.gas,
            flame: flame ?? prev.flame,
            hasReceivedTelemetry: true,
            updatedAt: payload.receivedAt,
            updatedTimeText: payload.timestamp,
          }));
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
          if (rawEvent === "ENTRY_GATE_OPEN") {
            setLiveStatus((prev) => ({
              ...prev,
              entry_gate: "OPEN",
              hasReceivedStatus: true,
              updatedAt: payload.receivedAt,
              updatedTimeText: payload.timestamp,
            }));
          } else if (rawEvent === "EXIT_GATE_OPEN") {
            setLiveStatus((prev) => ({
              ...prev,
              exit_gate: "OPEN",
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

          setLiveAlertState({
            gas_alert: gasAlert,
            flame_alert: flameAlert,
            hasReceivedAlert: true,
            updatedAt: payload.receivedAt,
            updatedTimeText: payload.timestamp,
          });

          if (gasAlert || flameAlert) {
            const details = buildHardwareAlertDetails(gasAlert, flameAlert);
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
      unsubStatus();
      unsubMsg();
      mqttService.disconnect();
    };
  }, []);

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

  // === Các hàm Demo tách biệt ===
  const updateSlotStatus = (id: string, status: SlotStatus) => {
    setSlots((prev) =>
      prev.map((slot) =>
        slot.id === id
          ? {
              ...slot,
              status,
              licensePlate:
                status === "occupied"
                  ? slot.licensePlate || "NEW-1024"
                  : undefined,
            }
          : slot,
      ),
    );
    setLastUpdated(new Date());
  };

  const lockSlot = (id: string) => {
    updateSlotStatus(id, "locked");
  };

  const addNewSlot = ({
    floor,
    area,
    slotNumber,
    vehicleType,
  }: {
    floor: number;
    area: "A" | "B" | "C";
    slotNumber: string;
    vehicleType: VehicleType;
  }) => {
    const cleanSlotNumber = slotNumber.trim().toUpperCase() || `${area}21`;
    const newSlot: ParkingSlotItem = {
      id: `${floor}-${area}-${Date.now()}`,
      floor,
      area,
      slotNumber: cleanSlotNumber,
      status: "available",
      vehicleType,
    };
    setSlots((prev) => [newSlot, ...prev]);
    setFloorSummaries((prev) =>
      prev.map((f) =>
        f.floor === floor
          ? { ...f, total: f.total + 1, available: f.available + 1 }
          : f,
      ),
    );
    setLastUpdated(new Date());
  };

  const autoAssignSlotForFloor = (floor: number): ParkingSlotItem | null => {
    const availableInGrid = slots.filter(
      (s) => s.floor === floor && s.status === "available",
    );
    if (availableInGrid.length > 0) {
      return availableInGrid[
        Math.floor(Math.random() * availableInGrid.length)
      ];
    }
    const areaMap: Record<number, "A" | "B" | "C" | "D" | "E"> = {
      1: "A",
      2: "B",
      3: "C",
      4: "D",
      5: "E",
    };
    const area = areaMap[floor] || "A";
    const num = Math.floor(1 + Math.random() * 99)
      .toString()
      .padStart(2, "0");
    return {
      id: `${floor}-${area}-${num}`,
      floor,
      area,
      slotNumber: `${area}${num}`,
      status: "available",
      vehicleType: "car",
    };
  };

  const createCheckInSession = ({
    licensePlate,
    vehicleType,
    floor,
    slot,
    entryTime,
  }: {
    licensePlate: string;
    vehicleType: VehicleType;
    floor: number;
    slot: ParkingSlotItem;
    entryTime: Date;
  }): ParkingSessionItem => {
    const nextNum = 4522 + sessions.length;
    const newSession: ParkingSessionItem = {
      id: `PS-${nextNum}`,
      ticketNumber: `TKT-${Math.floor(100000 + Math.random() * 900000)}`,
      vehicle: licensePlate.toUpperCase(),
      vehicleType,
      floor: `F${floor}`,
      slot: slot.slotNumber,
      entryTime: entryTime.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
      }),
      entryDate: entryTime.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
      duration: "0h 01m",
      status: "Active",
      fee: 5.0,
    };

    setSessions((prev) => [newSession, ...prev]);
    setSlots((prev) =>
      prev.map((s) =>
        s.id === slot.id
          ? {
              ...s,
              status: "occupied",
              licensePlate: licensePlate.toUpperCase(),
              vehicleType,
            }
          : s,
      ),
    );
    setFloorSummaries((prev) =>
      prev.map((f) =>
        f.floor === floor && f.available > 0
          ? { ...f, available: f.available - 1, occupied: f.occupied + 1 }
          : f,
      ),
    );
    setTotalVehiclesToday((prev) => prev + 1);
    setLastUpdated(new Date());
    return newSession;
  };

  const completeCheckOutSession = ({
    ticketNumber,
    licensePlate,
    totalFee,
  }: {
    ticketNumber: string;
    licensePlate: string;
    totalFee: number;
    paymentMethod: "cash" | "qr" | "card";
  }) => {
    setSessions((prev) =>
      prev.map((s) =>
        s.ticketNumber.toUpperCase() === ticketNumber.toUpperCase() ||
        s.vehicle.toUpperCase() === licensePlate.toUpperCase()
          ? { ...s, status: "Completed", fee: totalFee }
          : s,
      ),
    );
    setSlots((prev) =>
      prev.map((s) =>
        s.licensePlate?.toUpperCase() === licensePlate.toUpperCase()
          ? { ...s, status: "available", licensePlate: undefined }
          : s,
      ),
    );
    setRevenueToday((prev) => Math.round((prev + totalFee) * 100) / 100);
    setLastUpdated(new Date());
  };

  const refreshAvailability = () => {
    setLastUpdated(new Date());
  };

  const toggleBookingStatus = (id: string) => {
    setBookings((prev) =>
      prev.map((b) =>
        b.id === id
          ? {
              ...b,
              status: b.status === "Confirmed" ? "Pending" : "Confirmed",
            }
          : b,
      ),
    );
  };

  const addBooking = (booking: Omit<BookingItem, "id">) => {
    const nextId = `BK-${1005 + bookings.length}`;
    setBookings((prev) => [{ id: nextId, ...booking }, ...prev]);
  };

  const resolveException = (id: string) => {
    setExceptions((prev) => prev.filter((item) => item.id !== id));
  };

  const mqttBrokerUrl = buildMqttBrokerUrl(mqttConfig);

  const value: ParkingContextValue = {
    dataMode,
    setDataMode,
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
    isDrawerOpen,
    setIsDrawerOpen,
    activeMoreSection,
    setActiveMoreSection,
    searchQuery,
    setSearchQuery,
    slots,
    floorSummaries,
    sessions,
    bookings,
    exceptions,
    zoneMonitoring,
    revenueToday,
    totalVehiclesToday,
    lastUpdated,
    updateSlotStatus,
    lockSlot,
    addNewSlot,
    autoAssignSlotForFloor,
    createCheckInSession,
    completeCheckOutSession,
    refreshAvailability,
    toggleBookingStatus,
    addBooking,
    resolveException,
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
