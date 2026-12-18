export const DEFAULT_BACKEND_PORT = 3000;

export interface BackendSessionItem {
  id: string;
  uid: string;
  status: 'Active' | 'Completed';
  entryTime: string | null;
  entryTimeMs?: number | null;
  exitTime: string | null;
  exitTimeMs?: number | null;
  durationMinutes: number;
  durationText: string;
  fee: number;
  currency: string;
  occupiedAfter?: number | null;
  availableAfter?: number | null;
  createdAt: string;
  createdAtMs: number;
}

export type AIRiskLevel = 'SAFE' | 'WARNING' | 'FIRE';

export interface BackendTelemetryLogItem {
  id: string;
  temperature: number | null;
  humidity: number | null;
  gas: number | null;
  flame: boolean;
  gasAlert: boolean;
  aiFireProb?: number | null;
  aiLevel?: AIRiskLevel;
  aiFireAlert?: boolean;
  createdAt: string;
  createdAtMs: number;
}

export interface BackendEventItem {
  id: string;
  event: string;
  label: string;
  category: 'vehicle' | 'gate' | 'denied' | 'environment' | 'system';
  uid: string | null;
  occupied: number | null;
  available: number | null;
  createdAt: string;
  createdAtMs: number;
}

export type HardwareAlertType =
  | 'GAS_ALERT'
  | 'FLAME_ALERT'
  | 'GAS_AND_FLAME_ALERT'
  | 'AI_FIRE_ALERT'
  | 'AI_AND_SENSOR_ALERT';

export interface BackendAlertItem {
  id: string;
  alertType: HardwareAlertType;
  title: string;
  message: string;
  severity: 'High' | 'Critical';
  gasAlert: boolean;
  flameAlert: boolean;
  aiFireAlert?: boolean;
  aiFireProb?: number | null;
  aiLevel?: AIRiskLevel;
  active: boolean;
  acknowledged: boolean;
  createdAt: string;
  createdAtMs: number;
  clearedAt?: string | null;
  acknowledgedAt?: string | null;
}

export interface TodayHardwareStats {
  vehiclesEnteredToday: number;
  activeVehiclesCount: number;
  completedTodayCount: number;
  revenueToday: number;
  currency: string;
  hourlyRate: number;
}

export interface BackendOverviewResponse {
  ok: boolean;
  firebaseReady: boolean;
  projectId: string | null;
  mqttConnected: boolean;
  espOnline: boolean;
  lastSeenAt: string | null;
  status: {
    capacity: number;
    occupied: number;
    available: number;
    entry_gate: 'OPEN' | 'CLOSED' | 'UNKNOWN';
    exit_gate: 'OPEN' | 'CLOSED' | 'UNKNOWN';
    updatedAt: string | null;
    updatedAtMs: number;
  };
  telemetry: {
    temperature: number | null;
    humidity: number | null;
    gas: number | null;
    flame: boolean | null;
    ai_fire_prob?: number | null;
    ai_level?: AIRiskLevel;
    ai_fire_alert?: boolean;
    updatedAt: string | null;
    updatedAtMs: number;
  };
  alertState: {
    gas_alert: boolean;
    flame_alert: boolean;
    ai_fire_alert?: boolean;
    ai_level?: AIRiskLevel;
    ai_fire_prob?: number | null;
    updatedAt: string | null;
    updatedAtMs: number;
  };
  todayStats: TodayHardwareStats;
}

export type GateControlTarget = 'entry' | 'exit' | 'both';
export type GateControlAction = 'open' | 'close';

interface GateControlResponse {
  ok: boolean;
  topic: string;
  payload: {
    gate: GateControlTarget;
    action: GateControlAction;
    source: string;
    requestedAt: string;
  };
}

interface ListResponse<T> {
  ok: boolean;
  source: string;
  items: T[];
}

export function buildBackendBaseUrl(host: string, port: number | null): string | null {
  const cleanHost = host.trim();
  if (!cleanHost || port === null || !Number.isInteger(port) || port < 1 || port > 65535) {
    return null;
  }
  return `http://${cleanHost}:${port}`;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) {
      let errMsg = `HTTP ${response.status}`;
      try {
        const errBody = (await response.json()) as { error?: string };
        if (errBody && typeof errBody.error === 'string' && errBody.error.trim()) {
          errMsg = errBody.error.trim();
        }
      } catch {
        // ignore JSON parse failure on error body
      }
      throw new Error(errMsg);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timeoutId);
  }
}

class ApiService {
  public async fetchOverview(baseUrl: string): Promise<BackendOverviewResponse> {
    return fetchJson<BackendOverviewResponse>(`${baseUrl}/api/overview`);
  }

  public async fetchSessions(baseUrl: string, limit = 50): Promise<BackendSessionItem[]> {
    const res = await fetchJson<ListResponse<BackendSessionItem>>(
      `${baseUrl}/api/sessions?limit=${limit}`,
    );
    return res.items ?? [];
  }

  public async fetchTelemetryHistory(
    baseUrl: string,
    limit = 30,
  ): Promise<BackendTelemetryLogItem[]> {
    const res = await fetchJson<ListResponse<BackendTelemetryLogItem>>(
      `${baseUrl}/api/telemetry/history?limit=${limit}`,
    );
    return res.items ?? [];
  }

  public async fetchEvents(baseUrl: string, limit = 50): Promise<BackendEventItem[]> {
    const res = await fetchJson<ListResponse<BackendEventItem>>(
      `${baseUrl}/api/events?limit=${limit}`,
    );
    return res.items ?? [];
  }

  public async fetchAlerts(baseUrl: string, limit = 30): Promise<BackendAlertItem[]> {
    const res = await fetchJson<ListResponse<BackendAlertItem>>(
      `${baseUrl}/api/alerts?limit=${limit}`,
    );
    return res.items ?? [];
  }

  public async acknowledgeAlert(baseUrl: string, id: string): Promise<void> {
    await fetchJson(`${baseUrl}/api/alerts/${encodeURIComponent(id)}/acknowledge`, {
      method: 'PATCH',
    });
  }

  public async controlGate(
    baseUrl: string,
    gate: GateControlTarget,
    action: GateControlAction,
  ): Promise<GateControlResponse> {
    return fetchJson<GateControlResponse>(`${baseUrl}/api/gates/control`, {
      method: 'POST',
      body: JSON.stringify({ gate, action, source: 'mobile_app_api' }),
    });
  }
}

export const apiService = new ApiService();
