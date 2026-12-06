import mqtt, { MqttClient } from "mqtt";

export interface MQTTConfig {
  host: string;
  /** Cổng MQTT TCP mà ESP32 sử dụng (mặc định 1883, chỉ để hiển thị tham chiếu). */
  tcpPort: number;
  /**
   * Cổng WebSocket của HiveMQ Docker dùng cho Mobile App / Web.
   * Để null khi chưa xác nhận cấu hình Docker (không tự mặc định 8080 hay tự đổi 1883).
   */
  wsPort: number | null;
  wsPath: string;
  protocol: "ws" | "wss";
  username?: string;
  password?: string;
}

export const DEFAULT_MQTT_CONFIG: MQTTConfig = {
  host: "192.168.137.1",
  tcpPort: 1883,
  wsPort: 8000,
  wsPath: "/mqtt",
  protocol: "ws",
};

export const MQTT_TOPICS = [
  "smartparking/telemetry",
  "smartparking/status",
  "smartparking/event",
  "smartparking/alert",
] as const;

export const MQTT_COMMAND_TOPIC = "smartparking/command";

export type MQTTTopic = (typeof MQTT_TOPICS)[number];

export type MQTTConnectionState =
  | "unconfigured"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "error";

export interface MQTTMessagePayload {
  topic: string;
  data: unknown;
  raw: string;
  receivedAt: string;
  timestamp: string;
}

type MessageHandler = (payload: MQTTMessagePayload) => void;
type ConnectionStatusHandler = (
  connected: boolean,
  statusText: string,
  state: MQTTConnectionState,
) => void;

export function buildMqttBrokerUrl(config: MQTTConfig): string | null {
  const host = config.host.trim();
  const wsPort = config.wsPort;

  if (
    !host ||
    wsPort === null ||
    !Number.isInteger(wsPort) ||
    wsPort < 1 ||
    wsPort > 65535
  ) {
    return null;
  }

  const trimmedPath = config.wsPath.trim();
  const normalizedPath = !trimmedPath
    ? ""
    : trimmedPath.startsWith("/")
      ? trimmedPath
      : `/${trimmedPath}`;

  return `${config.protocol}://${host}:${wsPort}${normalizedPath}`;
}

class MQTTService {
  private client: MqttClient | null = null;
  private messageListeners: MessageHandler[] = [];
  private statusListeners: ConnectionStatusHandler[] = [];
  private isConnected: boolean = false;
  private connectionState: MQTTConnectionState = "unconfigured";
  private statusText: string =
    "Chưa cấu hình cổng WebSocket HiveMQ (TCP ESP32: 1883). Vào Settings để nhập WS Port.";
  private currentConfig: MQTTConfig = { ...DEFAULT_MQTT_CONFIG };

  private cleanupClient() {
    if (this.client) {
      try {
        this.client.removeAllListeners();
        this.client.end(true);
      } catch (err) {
        console.warn("[MQTT] Error closing existing client:", err);
      }
      this.client = null;
    }
  }

  public connect(config: Partial<MQTTConfig> = {}): boolean {
    const nextConfig: MQTTConfig = {
      host: "host" in config ? (config.host ?? "").trim() : this.currentConfig.host,
      tcpPort:
        "tcpPort" in config && typeof config.tcpPort === "number"
          ? config.tcpPort
          : this.currentConfig.tcpPort,
      wsPort:
        "wsPort" in config ? (config.wsPort ?? null) : this.currentConfig.wsPort,
      wsPath:
        "wsPath" in config ? (config.wsPath ?? "") : this.currentConfig.wsPath,
      protocol:
        "protocol" in config && config.protocol
          ? config.protocol
          : this.currentConfig.protocol,
      username:
        "username" in config ? config.username : this.currentConfig.username,
      password:
        "password" in config ? config.password : this.currentConfig.password,
    };

    this.currentConfig = nextConfig;
    this.cleanupClient();

    const brokerUrl = buildMqttBrokerUrl(nextConfig);
    if (!brokerUrl) {
      this.isConnected = false;
      this.connectionState = "unconfigured";
      const missingMsg = !nextConfig.host
        ? "Chưa nhập địa chỉ IP MQTT Broker."
        : "Chưa cấu hình cổng WebSocket HiveMQ (TCP ESP32: 1883). Vào Settings để nhập WS Port.";
      this.notifyStatus(false, missingMsg, "unconfigured");
      return false;
    }

    this.isConnected = false;
    this.notifyStatus(false, `Đang kết nối ${brokerUrl}...`, "connecting");

    try {
      const clientId = `smartparking_app_${Math.random().toString(16).substring(2, 8)}`;

      const client = mqtt.connect(brokerUrl, {
        clientId,
        clean: true,
        connectTimeout: 5000,
        reconnectPeriod: 4000,
        username: nextConfig.username?.trim() || undefined,
        password: nextConfig.password?.trim() || undefined,
      });

      this.client = client;

      client.on("connect", () => {
        if (this.client !== client) return;
        this.isConnected = true;
        this.notifyStatus(true, `Đã kết nối ${brokerUrl}`, "connected");
        console.log(`[MQTT] Connected to broker: ${brokerUrl}`);

        MQTT_TOPICS.forEach((topic) => {
          client.subscribe(topic, { qos: 0 }, (err) => {
            if (err) {
              console.error(`[MQTT] Failed to subscribe to ${topic}:`, err);
            } else {
              console.log(`[MQTT] Subscribed to topic: ${topic}`);
            }
          });
        });
      });

      client.on("reconnect", () => {
        if (this.client !== client) return;
        this.isConnected = false;
        this.notifyStatus(
          false,
          `Đang thử kết nối lại ${brokerUrl}...`,
          "reconnecting",
        );
      });

      client.on("message", (topic, message) => {
        if (this.client !== client) return;
        try {
          const rawStr = message.toString();
          let parsedData: unknown;
          try {
            parsedData = JSON.parse(rawStr);
          } catch {
            parsedData = rawStr;
          }

          const now = new Date();
          const payload: MQTTMessagePayload = {
            topic,
            data: parsedData,
            raw: rawStr,
            receivedAt: now.toISOString(),
            timestamp: now.toLocaleTimeString(),
          };

          this.messageListeners.forEach((listener) => listener(payload));
        } catch (err) {
          console.error("[MQTT] Message parsing error:", err);
        }
      });

      client.on("error", (err) => {
        if (this.client !== client) return;
        console.warn("[MQTT] Connection error:", err.message);
        this.isConnected = false;
        this.notifyStatus(false, `Lỗi kết nối: ${err.message}`, "error");
      });

      client.on("close", () => {
        if (this.client !== client) return;
        this.isConnected = false;
        if (this.connectionState !== "error" && this.connectionState !== "unconfigured") {
          this.notifyStatus(false, "Đã ngắt kết nối broker", "disconnected");
        }
      });

      client.on("offline", () => {
        if (this.client !== client) return;
        this.isConnected = false;
        this.notifyStatus(false, "Broker ngoại tuyến / mất mạng", "disconnected");
      });

      return true;
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : "Connection error";
      this.isConnected = false;
      this.notifyStatus(false, `Lỗi khởi tạo MQTT: ${errMsg}`, "error");
      console.error("[MQTT] Exception starting client:", e);
      return false;
    }
  }

  public publish(topic: string, message: object | string) {
    if (!this.client || !this.isConnected) {
      console.warn("[MQTT] Cannot publish, client not connected");
      return false;
    }
    const payloadStr =
      typeof message === "string" ? message : JSON.stringify(message);
    this.client.publish(topic, payloadStr);
    return true;
  }

  public onMessage(handler: MessageHandler) {
    this.messageListeners.push(handler);
    return () => {
      this.messageListeners = this.messageListeners.filter(
        (l) => l !== handler,
      );
    };
  }

  public onStatusChange(handler: ConnectionStatusHandler) {
    this.statusListeners.push(handler);
    handler(this.isConnected, this.statusText, this.connectionState);
    return () => {
      this.statusListeners = this.statusListeners.filter((l) => l !== handler);
    };
  }

  private notifyStatus(
    connected: boolean,
    statusText: string,
    state: MQTTConnectionState,
  ) {
    this.isConnected = connected;
    this.statusText = statusText;
    this.connectionState = state;
    this.statusListeners.forEach((listener) =>
      listener(connected, statusText, state),
    );
  }

  public getConnected(): boolean {
    return this.isConnected;
  }

  public getConfig(): MQTTConfig {
    return { ...this.currentConfig };
  }

  public getBrokerUrl(): string | null {
    return buildMqttBrokerUrl(this.currentConfig);
  }

  public disconnect() {
    this.cleanupClient();
    this.isConnected = false;
    const nextState: MQTTConnectionState = buildMqttBrokerUrl(this.currentConfig)
      ? "disconnected"
      : "unconfigured";
    const msg =
      nextState === "unconfigured"
        ? "Chưa cấu hình cổng WebSocket HiveMQ (TCP ESP32: 1883)."
        : "Đã ngắt kết nối thủ công";
    this.notifyStatus(false, msg, nextState);
  }
}

export const mqttService = new MQTTService();
