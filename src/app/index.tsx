import { router } from 'expo-router';
import React from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  FloorComparisonChartCard,
  OccupancyRateChartCard,
  PeakHourChartCard,
  RevenueAnalyticsChartCard,
} from '@/components/parking-charts';
import {
  AI_METRICS_DATA,
  AI_RECENT_ALLOCATIONS,
  ESP32_GAS_ADC_MAX,
  ESP32_GAS_THRESHOLD,
  GateState,
  HardwareEventCategory,
  useParking,
} from '@/context/parking-context';

function getGateVisual(gate: GateState) {
  if (gate === 'OPEN') {
    return {
      bg: '#f0fdf4',
      border: '#86efac',
      badgeBg: '#dcfce7',
      textColor: '#15803d',
      label: 'OPEN',
    };
  }
  if (gate === 'CLOSED') {
    return {
      bg: '#f8fafc',
      border: '#cbd5e1',
      badgeBg: '#e2e8f0',
      textColor: '#334155',
      label: 'CLOSED',
    };
  }
  return {
    bg: '#f9fafb',
    border: '#e5e7eb',
    badgeBg: '#f3f4f6',
    textColor: '#6b7280',
    label: 'CHỜ DỮ LIỆU',
  };
}

function getEventCategoryStyle(category: HardwareEventCategory) {
  switch (category) {
    case 'vehicle':
      return { bg: '#dcfce7', text: '#15803d', icon: '🚗' };
    case 'gate':
      return { bg: '#dbeafe', text: '#1d4ed8', icon: '🚧' };
    case 'denied':
      return { bg: '#fee2e2', text: '#b91c1c', icon: '⛔' };
    case 'environment':
      return { bg: '#ffedd5', text: '#c2410c', icon: '🌡️' };
    default:
      return { bg: '#f1f5f9', text: '#334155', icon: '📡' };
  }
}

function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return '--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--';
  return `${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} (${d.toLocaleDateString('vi-VN')})`;
}

export default function DashboardScreen() {
  const {
    dataMode,
    setDataMode,
    mqttConfig,
    mqttBrokerUrl,
    mqttConnected,
    mqttConnectionState,
    mqttStatusText,
    mqttMessageCount,
    espOnline,
    lastDeviceSeenTimeText,
    reconnectMqtt,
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
    setActiveMoreSection,
    liveStatus,
    liveTelemetry,
    hardwareEvents,
    liveAlertState,
    hardwareAlerts,
    acknowledgeHardwareAlert,
    clearHardwareEvents,
    // Demo data
    sessions,
    bookings,
    exceptions,
    zoneMonitoring,
    revenueToday,
    totalVehiclesToday,
    toggleBookingStatus,
    resolveException,
  } = useParking();

  const openMqttSettings = () => {
    setActiveMoreSection('settings');
    router.navigate('/explore' as never);
  };

  const occupancyPct =
    liveStatus.hasReceivedStatus && liveStatus.capacity > 0
      ? Math.round((liveStatus.occupied / liveStatus.capacity) * 100)
      : null;

  const entryGateUi = getGateVisual(liveStatus.entry_gate);
  const exitGateUi = getGateVisual(liveStatus.exit_gate);
  const gasExceededFromTelemetry =
    liveTelemetry.gas !== null && liveTelemetry.gas > ESP32_GAS_THRESHOLD;
  const hasActiveEnvAlert =
    liveAlertState.gas_alert ||
    liveAlertState.flame_alert ||
    gasExceededFromTelemetry;
  const isEnvVerifiedSafe =
    !hasActiveEnvAlert &&
    (liveAlertState.hasReceivedAlert ||
      (liveTelemetry.hasReceivedTelemetry &&
        liveTelemetry.gas !== null &&
        liveTelemetry.gas <= ESP32_GAS_THRESHOLD));

  const kpiCards = [
    {
      title: 'Total Vehicles',
      value: totalVehiclesToday.toString(),
      icon: '🚗',
      iconBg: '#dbeafe',
      trend: { value: 12, isPositive: true },
    },
    {
      title: 'Available Slots',
      value: '158',
      icon: '✅',
      iconBg: '#dcfce7',
    },
    {
      title: 'Occupied Slots',
      value: '342',
      icon: '🅿️',
      iconBg: '#fee2e2',
      trend: { value: 8, isPositive: true },
    },
    {
      title: 'Reserved Slots',
      value: '45',
      icon: '🕒',
      iconBg: '#ffedd5',
    },
    {
      title: 'Revenue Today',
      value: `$${revenueToday.toLocaleString()}`,
      icon: '💲',
      iconBg: '#d1fae5',
      trend: { value: 15, isPositive: true },
    },
    {
      title: 'Occupancy Rate',
      value: '68.4%',
      icon: '📈',
      iconBg: '#f3e8ff',
      trend: { value: 5, isPositive: true },
    },
  ];

  const getZoneStyle = (status: 'normal' | 'high' | 'critical') => {
    switch (status) {
      case 'critical':
        return {
          bg: '#fef2f2',
          border: '#fecaca',
          text: '#b91c1c',
          bar: '#ef4444',
        };
      case 'high':
        return {
          bg: '#fff7ed',
          border: '#fed7aa',
          text: '#c2410c',
          bar: '#f97316',
        };
      default:
        return {
          bg: '#f0fdf4',
          border: '#bbf7d0',
          text: '#15803d',
          bar: '#3b82f6',
        };
    }
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}>
      {/* Mode Switcher: Live ESP32 (mặc định) vs Demo Mode tách biệt */}
      <View style={styles.modeSwitchWrap}>
        <Pressable
          onPress={() => setDataMode('live')}
          style={[
            styles.modeBtn,
            dataMode === 'live' && styles.modeBtnLiveActive,
          ]}>
          <Text
            style={[
              styles.modeBtnText,
              dataMode === 'live' && styles.modeBtnTextActive,
            ]}>
            📡 Live ESP32 (MQTT)
          </Text>
        </Pressable>
        <Pressable
          onPress={() => setDataMode('demo')}
          style={[
            styles.modeBtn,
            dataMode === 'demo' && styles.modeBtnDemoActive,
          ]}>
          <Text
            style={[
              styles.modeBtnText,
              dataMode === 'demo' && styles.modeBtnTextActive,
            ]}>
            🧪 Demo Mode (Giả lập)
          </Text>
        </Pressable>
      </View>

      {dataMode === 'live' ? (
        <>
          {/* 1. HiveMQ Broker, Backend & Firebase Status */}
          <View style={styles.card}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Text style={styles.sectionIcon}>🔌</Text>
                <Text style={styles.sectionTitle}>HiveMQ & Backend Firebase</Text>
              </View>
              <View
                style={[
                  styles.pillBadge,
                  {
                    backgroundColor: mqttConnected
                      ? '#dcfce7'
                      : mqttConnectionState === 'unconfigured'
                        ? '#fef3c7'
                        : '#fee2e2',
                  },
                ]}>
                <Text
                  style={[
                    styles.pillBadgeText,
                    {
                      color: mqttConnected
                        ? '#15803d'
                        : mqttConnectionState === 'unconfigured'
                          ? '#b45309'
                          : '#b91c1c',
                    },
                  ]}>
                  {mqttConnected
                    ? '● MQTT Connected'
                    : mqttConnectionState === 'unconfigured'
                      ? '● Cần nhập WS Port'
                      : '● Disconnected'}
                </Text>
              </View>
            </View>

            <View style={styles.connMetaBox}>
              <Text style={styles.connMetaLine}>
                Host LAN: <Text style={styles.rowMetaBold}>{mqttConfig.host}</Text> • TCP ESP32:{' '}
                <Text style={styles.rowMetaBold}>{mqttConfig.tcpPort}</Text>
              </Text>
              <Text style={styles.connMetaLine}>
                WebSocket:{' '}
                <Text style={styles.rowMetaBold}>
                  {mqttBrokerUrl ?? 'Chưa cấu hình'}
                </Text>
              </Text>
              <Text style={styles.connStatusMsg}>{mqttStatusText}</Text>

              <View style={styles.backendStatusBlock}>
                <View style={styles.backendStatusRow}>
                  <View
                    style={[
                      styles.deviceDot,
                      {
                        backgroundColor:
                          backendConnected && firebaseReady
                            ? '#16a34a'
                            : backendConnected
                              ? '#f59e0b'
                              : '#ef4444',
                      },
                    ]}
                  />
                  <Text style={styles.deviceStatusText}>
                    {backendConnected && firebaseReady
                      ? `Firebase OK (${backendProjectId ?? 'Firestore'}) • ${backendUrl ?? ''}`
                      : backendStatusText}
                  </Text>
                </View>
                {backendLastSyncText && (
                  <Text style={styles.syncMetaText}>
                    Đồng bộ Firebase lúc {backendLastSyncText}
                  </Text>
                )}
              </View>

              <View style={styles.deviceStatusRow}>
                <View
                  style={[
                    styles.deviceDot,
                    {
                      backgroundColor: espOnline
                        ? '#16a34a'
                        : mqttConnected
                          ? '#f59e0b'
                          : '#9ca3af',
                    },
                  ]}
                />
                <Text style={styles.deviceStatusText}>
                  {espOnline && lastDeviceSeenTimeText
                    ? `ESP32 Online • Nhận lúc ${lastDeviceSeenTimeText} (${mqttMessageCount} bản tin)`
                    : mqttConnected
                      ? 'Đã nối HiveMQ • Đang chờ bản tin từ ESP32...'
                      : 'Chưa có dữ liệu thời gian thực từ ESP32'}
                </Text>
              </View>
            </View>

            <View style={styles.connActionsRow}>
              <Pressable onPress={openMqttSettings} style={styles.connPrimaryBtn}>
                <Text style={styles.connPrimaryBtnText}>⚙️ Cấu hình</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  refreshBackendData();
                }}
                style={styles.connSecondaryBtn}>
                <Text style={styles.connSecondaryBtnText}>🔥 Tải Firebase</Text>
              </Pressable>
              {mqttBrokerUrl && (
                <Pressable
                  onPress={() => reconnectMqtt()}
                  style={styles.connSecondaryBtn}>
                  <Text style={styles.connSecondaryBtnText}>↻ MQTT</Text>
                </Pressable>
              )}
            </View>
          </View>

          {/* 2. Trạng thái Bãi đỗ xe thật (smartparking/status) */}
          <View style={styles.card}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Text style={styles.sectionIcon}>🅿️</Text>
                <Text style={styles.sectionTitle}>Trạng thái Bãi đỗ xe</Text>
              </View>
              <Text style={styles.countText}>
                {liveStatus.updatedTimeText
                  ? `Cập nhật ${liveStatus.updatedTimeText}`
                  : 'Chờ topic status'}
              </Text>
            </View>

            <View style={styles.kpiGrid}>
              <View style={styles.kpiCard}>
                <View style={styles.kpiHeader}>
                  <Text style={styles.kpiTitle}>Tổng sức chứa</Text>
                  <View style={[styles.kpiIconBox, { backgroundColor: '#dbeafe' }]}>
                    <Text style={styles.kpiIcon}>🏢</Text>
                  </View>
                </View>
                <Text style={styles.kpiValue}>{liveStatus.capacity}</Text>
                <Text style={styles.kpiTrendMuted}>Capacity (ESP32)</Text>
              </View>

              <View style={styles.kpiCard}>
                <View style={styles.kpiHeader}>
                  <Text style={styles.kpiTitle}>Tỷ lệ lấp đầy</Text>
                  <View style={[styles.kpiIconBox, { backgroundColor: '#f3e8ff' }]}>
                    <Text style={styles.kpiIcon}>📈</Text>
                  </View>
                </View>
                <Text style={styles.kpiValue}>
                  {occupancyPct !== null ? `${occupancyPct}%` : '--'}
                </Text>
                <Text style={styles.kpiTrendMuted}>Theo topic status</Text>
              </View>

              <View style={styles.kpiCard}>
                <View style={styles.kpiHeader}>
                  <Text style={styles.kpiTitle}>Đã có xe (Occupied)</Text>
                  <View style={[styles.kpiIconBox, { backgroundColor: '#fee2e2' }]}>
                    <Text style={styles.kpiIcon}>🚗</Text>
                  </View>
                </View>
                <Text style={[styles.kpiValue, { color: '#dc2626' }]}>
                  {liveStatus.hasReceivedStatus ? liveStatus.occupied : '--'}
                </Text>
                <Text style={styles.kpiTrendMuted}>Chỗ đang sử dụng</Text>
              </View>

              <View style={styles.kpiCard}>
                <View style={styles.kpiHeader}>
                  <Text style={styles.kpiTitle}>Còn trống (Available)</Text>
                  <View style={[styles.kpiIconBox, { backgroundColor: '#dcfce7' }]}>
                    <Text style={styles.kpiIcon}>✅</Text>
                  </View>
                </View>
                <Text style={[styles.kpiValue, { color: '#16a34a' }]}>
                  {liveStatus.hasReceivedStatus ? liveStatus.available : '--'}
                </Text>
                <Text style={styles.kpiTrendMuted}>Chỗ sẵn sàng</Text>
              </View>
            </View>

            {/* Thanh trực quan sức chứa 10 chỗ */}
            <View style={styles.capacityStripWrap}>
              <Text style={styles.subHeading}>
                Sức chứa thực tế ({liveStatus.capacity} chỗ)
              </Text>
              <View style={styles.capacityStripRow}>
                {Array.from({ length: Math.min(liveStatus.capacity, 20) }).map(
                  (_, idx) => {
                    const isOcc =
                      liveStatus.hasReceivedStatus && idx < liveStatus.occupied;
                    return (
                      <View
                        key={idx}
                        style={[
                          styles.capacityBlock,
                          {
                            backgroundColor: !liveStatus.hasReceivedStatus
                              ? '#e5e7eb'
                              : isOcc
                                ? '#ef4444'
                                : '#22c55e',
                          },
                        ]}>
                        <Text
                          style={[
                            styles.capacityBlockText,
                            !liveStatus.hasReceivedStatus && { color: '#6b7280' },
                          ]}>
                          {idx + 1}
                        </Text>
                      </View>
                    );
                  },
                )}
              </View>
            </View>

            {/* Trạng thái cổng Entry / Exit */}
            <View style={styles.gatesRow}>
              <View
                style={[
                  styles.gateBox,
                  {
                    backgroundColor: entryGateUi.bg,
                    borderColor: entryGateUi.border,
                  },
                ]}>
                <Text style={styles.gateLabel}>Cổng vào (Entry Gate)</Text>
                <View
                  style={[
                    styles.gateBadge,
                    { backgroundColor: entryGateUi.badgeBg },
                  ]}>
                  <Text style={[styles.gateValue, { color: entryGateUi.textColor }]}>
                    {entryGateUi.label}
                  </Text>
                </View>
              </View>

              <View
                style={[
                  styles.gateBox,
                  {
                    backgroundColor: exitGateUi.bg,
                    borderColor: exitGateUi.border,
                  },
                ]}>
                <Text style={styles.gateLabel}>Cổng ra (Exit Gate)</Text>
                <View
                  style={[
                    styles.gateBadge,
                    { backgroundColor: exitGateUi.badgeBg },
                  ]}>
                  <Text style={[styles.gateValue, { color: exitGateUi.textColor }]}>
                    {exitGateUi.label}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {/* 3. Giám sát Môi trường & Lịch sử Firebase (smartparking/telemetry) */}
          <View style={styles.card}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Text style={styles.sectionIcon}>🌡️</Text>
                <Text style={styles.sectionTitle}>Giám sát Môi trường</Text>
              </View>
              <Text style={styles.countText}>
                {liveTelemetry.updatedTimeText
                  ? `Cập nhật ${liveTelemetry.updatedTimeText}`
                  : 'Chờ topic telemetry'}
              </Text>
            </View>

            <View style={styles.telemetryGrid}>
              <View style={styles.telemetryTile}>
                <Text style={styles.telemetryIcon}>🌡️</Text>
                <Text style={styles.telemetryLabel}>Nhiệt độ</Text>
                <Text style={styles.telemetryValue}>
                  {liveTelemetry.temperature !== null
                    ? `${liveTelemetry.temperature.toFixed(1)} °C`
                    : '-- °C'}
                </Text>
              </View>

              <View style={styles.telemetryTile}>
                <Text style={styles.telemetryIcon}>💧</Text>
                <Text style={styles.telemetryLabel}>Độ ẩm</Text>
                <Text style={styles.telemetryValue}>
                  {liveTelemetry.humidity !== null
                    ? `${liveTelemetry.humidity.toFixed(1)} %`
                    : '-- %'}
                </Text>
              </View>

              <View
                style={[
                  styles.telemetryTile,
                  (liveAlertState.gas_alert || gasExceededFromTelemetry) && {
                    backgroundColor: '#fef2f2',
                    borderColor: '#fca5a5',
                  },
                ]}>
                <Text style={styles.telemetryIcon}>💨</Text>
                <Text style={styles.telemetryLabel}>Khí Gas (MQ2)</Text>
                <Text
                  style={[
                    styles.telemetryValue,
                    (liveAlertState.gas_alert || gasExceededFromTelemetry) && {
                      color: '#dc2626',
                    },
                  ]}>
                  {liveTelemetry.gas !== null ? `${liveTelemetry.gas}` : '--'}
                </Text>
                <Text style={styles.telemetrySubMeta}>
                  Ngưỡng &gt; {ESP32_GAS_THRESHOLD} / {ESP32_GAS_ADC_MAX}
                </Text>
              </View>

              <View
                style={[
                  styles.telemetryTile,
                  liveTelemetry.flame === true && {
                    backgroundColor: '#fef2f2',
                    borderColor: '#fca5a5',
                  },
                ]}>
                <Text style={styles.telemetryIcon}>🔥</Text>
                <Text style={styles.telemetryLabel}>Cảm biến lửa</Text>
                <Text
                  style={[
                    styles.telemetryValueSmall,
                    liveTelemetry.flame === true
                      ? { color: '#dc2626' }
                      : liveTelemetry.flame === false
                        ? { color: '#16a34a' }
                        : { color: '#6b7280' },
                  ]}>
                  {liveTelemetry.flame === null
                    ? '--'
                    : liveTelemetry.flame
                      ? 'CÓ LỬA'
                      : 'An toàn'}
                </Text>
              </View>
            </View>

            {/* Lịch sử nhiệt độ / độ ẩm / khí gas đã lưu lên Firebase */}
            <View style={styles.subSectionDivider} />
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.subHeading}>
                🔥 Lịch sử đã lưu trên Firebase ({telemetryLogs.length})
              </Text>
              <Text style={styles.countText}>telemetry_logs</Text>
            </View>
            {telemetryLogs.length === 0 ? (
              <Text style={styles.emptyHistoryHint}>
                Chưa có bản ghi telemetry_logs từ Backend. Khi Backend chạy cùng HiveMQ, dữ liệu nhiệt độ / độ ẩm / gas sẽ tự động lưu mỗi 30 giây (hoặc ngay khi biến động).
              </Text>
            ) : (
              <View style={styles.telemetryHistoryTable}>
                {telemetryLogs.slice(0, 6).map((log) => (
                  <View key={log.id} style={styles.telemetryLogRow}>
                    <Text style={styles.telemetryLogTime}>
                      {formatShortDateTime(log.createdAt)}
                    </Text>
                    <Text style={styles.telemetryLogVal}>
                      {log.temperature !== null ? `${log.temperature.toFixed(1)}°C` : '--'}
                    </Text>
                    <Text style={styles.telemetryLogVal}>
                      {log.humidity !== null ? `${log.humidity.toFixed(0)}%` : '--'}
                    </Text>
                    <Text
                      style={[
                        styles.telemetryLogVal,
                        log.gasAlert && { color: '#dc2626', fontWeight: '800' },
                      ]}>
                      Gas: {log.gas !== null ? log.gas : '--'}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* 4. Dữ liệu Xe đã vào / ra lưu trên Firebase (parking_sessions) */}
          <View style={styles.card}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Text style={styles.sectionIcon}>🚘</Text>
                <Text style={styles.sectionTitle}>Lịch sử Xe vào / ra (Firebase)</Text>
              </View>
              <Text style={styles.countText}>{liveSessions.length} lượt</Text>
            </View>

            <View style={styles.todayStatsRow}>
              <View style={styles.todayStatPill}>
                <Text style={styles.todayStatLabel}>Vào hôm nay</Text>
                <Text style={styles.todayStatVal}>
                  {todayStats.vehiclesEnteredToday}
                </Text>
              </View>
              <View style={styles.todayStatPill}>
                <Text style={styles.todayStatLabel}>Đang gửi</Text>
                <Text style={[styles.todayStatVal, { color: '#2563eb' }]}>
                  {todayStats.activeVehiclesCount}
                </Text>
              </View>
              <View style={styles.todayStatPill}>
                <Text style={styles.todayStatLabel}>Doanh thu</Text>
                <Text style={[styles.todayStatVal, { color: '#16a34a' }]}>
                  {todayStats.revenueToday.toLocaleString('vi-VN')} {todayStats.currency}
                </Text>
              </View>
            </View>

            {liveSessions.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyBoxTitle}>
                  Chưa có lượt xe vào/ra nào trong Firestore
                </Text>
                <Text style={styles.emptyBoxSub}>
                  Khi xe quẹt thẻ RFID vào/ra (CAR_ENTERED / CAR_EXITED), Backend sẽ tự lưu giờ vào, giờ ra, thời gian đỗ và tiền phí vào collection parking_sessions.
                </Text>
              </View>
            ) : (
              <View style={styles.listStack}>
                {liveSessions.slice(0, 10).map((ses) => {
                  const isActive = ses.status === 'Active';
                  return (
                    <View key={ses.id} style={styles.rowCard}>
                      <View style={styles.rowCardTop}>
                        <View style={styles.rowIdGroup}>
                          <Text style={styles.rowPlateBadge}>UID: {ses.uid}</Text>
                          <Text style={styles.rowPrimaryId}>
                            {isActive
                              ? 'Đang đỗ trong bãi'
                              : `${ses.fee.toLocaleString('vi-VN')} ${ses.currency}`}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.statusBadge,
                            {
                              backgroundColor: isActive ? '#dcfce7' : '#f3f4f6',
                            },
                          ]}>
                          <Text
                            style={[
                              styles.statusBadgeText,
                              { color: isActive ? '#15803d' : '#4b5563' },
                            ]}>
                            {isActive ? 'Đang gửi' : 'Đã ra'}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.rowCardDetails}>
                        <Text style={styles.rowMetaItem}>
                          Vào: <Text style={styles.rowMetaBold}>{formatShortDateTime(ses.entryTime)}</Text>
                        </Text>
                        {ses.exitTime && (
                          <Text style={styles.rowMetaItem}>
                            Ra: <Text style={styles.rowMetaBold}>{formatShortDateTime(ses.exitTime)}</Text>
                          </Text>
                        )}
                        <Text style={styles.rowMetaItem}>
                          ⏱ <Text style={styles.rowMetaBold}>{ses.durationText}</Text>
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>

          {/* 4. Cảnh báo Môi trường (smartparking/alert) */}
          <View
            style={[
              styles.card,
              hasActiveEnvAlert && {
                borderColor: '#ef4444',
                backgroundColor: '#fef2f2',
              },
            ]}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Text style={styles.sectionIcon}>
                  {hasActiveEnvAlert ? '🚨' : '🛡️'}
                </Text>
                <Text style={styles.sectionTitle}>Cảnh báo Môi trường</Text>
              </View>
              <View
                style={[
                  styles.pillBadge,
                  {
                    backgroundColor: hasActiveEnvAlert
                      ? '#fee2e2'
                      : isEnvVerifiedSafe
                        ? '#dcfce7'
                        : '#f3f4f6',
                  },
                ]}>
                <Text
                  style={[
                    styles.pillBadgeText,
                    {
                      color: hasActiveEnvAlert
                        ? '#b91c1c'
                        : isEnvVerifiedSafe
                          ? '#15803d'
                          : '#6b7280',
                    },
                  ]}>
                  {hasActiveEnvAlert
                    ? 'CẢNH BÁO'
                    : isEnvVerifiedSafe
                      ? 'An toàn'
                      : 'Chờ dữ liệu'}
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.alertStatusBanner,
                {
                  backgroundColor: hasActiveEnvAlert
                    ? '#fee2e2'
                    : isEnvVerifiedSafe
                      ? '#f0fdf4'
                      : '#f9fafb',
                  borderColor: hasActiveEnvAlert
                    ? '#fca5a5'
                    : isEnvVerifiedSafe
                      ? '#bbf7d0'
                      : '#e5e7eb',
                },
              ]}>
              <Text
                style={[
                  styles.alertBannerText,
                  {
                    color: hasActiveEnvAlert
                      ? '#991b1b'
                      : isEnvVerifiedSafe
                        ? '#166534'
                        : '#4b5563',
                  },
                ]}>
                {hasActiveEnvAlert
                  ? `Phát hiện cảnh báo: ${
                      liveAlertState.gas_alert || gasExceededFromTelemetry
                        ? `Khí Gas vượt ngưỡng > ${ESP32_GAS_THRESHOLD}`
                        : ''
                    }${
                      (liveAlertState.gas_alert || gasExceededFromTelemetry) &&
                      liveAlertState.flame_alert
                        ? ' & '
                        : ''
                    }${
                      liveAlertState.flame_alert
                        ? 'Phát hiện lửa (flame_alert: true)'
                        : ''
                    }`
                  : liveAlertState.hasReceivedAlert
                    ? `Môi trường an toàn (gas_alert: false, flame_alert: false)${
                        liveAlertState.updatedTimeText
                          ? ` • Lúc ${liveAlertState.updatedTimeText}`
                          : ''
                      }`
                    : isEnvVerifiedSafe
                      ? `Bình thường — Gas hiện tại ${liveTelemetry.gas} <= ${ESP32_GAS_THRESHOLD} (topic alert chỉ gửi khi đổi trạng thái)`
                      : 'Đang lắng nghe smartparking/alert (gas_alert, flame_alert).'}
              </Text>
            </View>

            {hardwareAlerts.length > 0 && (
              <View style={styles.listStack}>
                {hardwareAlerts.slice(0, 5).map((alt) => (
                  <View key={alt.id} style={styles.rowCard}>
                    <View style={styles.rowCardTop}>
                      <Text style={styles.rowPrimaryId}>{alt.title}</Text>
                      <View
                        style={[
                          styles.statusBadge,
                          {
                            backgroundColor: alt.active ? '#fee2e2' : '#dcfce7',
                          },
                        ]}>
                        <Text
                          style={[
                            styles.statusBadgeText,
                            { color: alt.active ? '#b91c1c' : '#15803d' },
                          ]}>
                          {alt.active ? alt.severity : 'Đã an toàn'}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.exceptionBottomRow}>
                      <Text style={[styles.rowMetaItem, { flex: 1 }]}>
                        {alt.message} • {alt.timeText}
                      </Text>
                      {!alt.acknowledged && (
                        <Pressable
                          onPress={() => acknowledgeHardwareAlert(alt.id)}
                          style={styles.resolveActionBtn}>
                          <Text style={styles.resolveActionText}>Xác nhận</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* 5. Lịch sử hoạt động (smartparking/event) */}
          <View style={styles.card}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Text style={styles.sectionIcon}>📜</Text>
                <Text style={styles.sectionTitle}>Lịch sử sự kiện (MQTT)</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text style={styles.countText}>{hardwareEvents.length} sự kiện</Text>
                {hardwareEvents.length > 0 && (
                  <Pressable onPress={clearHardwareEvents}>
                    <Text style={styles.clearLinkText}>Xóa</Text>
                  </Pressable>
                )}
              </View>
            </View>

            {hardwareEvents.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyBoxTitle}>
                  Chưa có sự kiện nào từ smartparking/event
                </Text>
                <Text style={styles.emptyBoxSub}>
                  Khi có xe quẹt RFID (CAR_ENTERED, CAR_EXITED, RFID_INVALID...) hoặc ESP32 gửi sự kiện, lịch sử kèm thời gian nhận sẽ hiển thị tại đây.
                </Text>
              </View>
            ) : (
              <View style={styles.listStack}>
                {hardwareEvents.slice(0, 15).map((evt) => {
                  const cat = getEventCategoryStyle(evt.category);
                  return (
                    <View key={evt.id} style={styles.rowCard}>
                      <View style={styles.rowCardTop}>
                        <View style={[styles.rowIdGroup, { flex: 1 }]}>
                          <Text>{cat.icon}</Text>
                          <Text style={[styles.rowPrimaryId, { flex: 1 }]}>
                            {evt.label}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.statusBadge,
                            { backgroundColor: cat.bg },
                          ]}>
                          <Text
                            style={[
                              styles.statusBadgeText,
                              { color: cat.text },
                            ]}>
                            {evt.event}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.rowCardDetails}>
                        {evt.uid && (
                          <Text style={styles.rowMetaItem}>
                            RFID UID:{' '}
                            <Text style={styles.rowPlateBadge}>{evt.uid}</Text>
                          </Text>
                        )}
                        {typeof evt.occupied === 'number' &&
                          typeof evt.available === 'number' && (
                            <Text style={styles.rowMetaItem}>
                              Chỗ:{' '}
                              <Text style={styles.rowMetaBold}>
                                {evt.occupied} đỗ / {evt.available} trống
                              </Text>
                            </Text>
                          )}
                        <Text style={styles.rowMetaItem}>
                          🕒 {evt.timeText} ({evt.dateText})
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </>
      ) : (
        <>
          {/* DEMO MODE BANNER */}
          <View style={styles.demoNoticeBanner}>
            <Text style={styles.demoNoticeTitle}>
              🧪 Đang bật Chế độ Demo Giả Lập
            </Text>
            <Text style={styles.demoNoticeSub}>
              Số liệu dưới đây (500 chỗ, biểu đồ tuần, AI allocation, phiên gửi xe mẫu) chỉ dùng để minh họa UI — hoàn toàn tách biệt khỏi dữ liệu thật từ ESP32.
            </Text>
          </View>

          {/* Quick Action Shortcuts for Demo Mode */}
          <View style={styles.quickActionsRow}>
            <Pressable
              onPress={() => router.navigate('/check-in' as never)}
              style={[styles.quickBtn, { backgroundColor: '#2563eb' }]}>
              <Text style={styles.quickBtnIcon}>📥</Text>
              <Text style={styles.quickBtnText}>Check-In</Text>
            </Pressable>
            <Pressable
              onPress={() => router.navigate('/check-out' as never)}
              style={[styles.quickBtn, { backgroundColor: '#16a34a' }]}>
              <Text style={styles.quickBtnIcon}>📤</Text>
              <Text style={styles.quickBtnText}>Check-Out</Text>
            </Pressable>
            <Pressable
              onPress={() => router.navigate('/slots' as never)}
              style={[styles.quickBtn, { backgroundColor: '#0f172a' }]}>
              <Text style={styles.quickBtnIcon}>🅿️</Text>
              <Text style={styles.quickBtnText}>300 Slots</Text>
            </Pressable>
          </View>

          {/* 6 KPI Stat Cards (Demo) */}
          <View style={styles.kpiGrid}>
            {kpiCards.map((item) => (
              <View key={item.title} style={styles.kpiCard}>
                <View style={styles.kpiHeader}>
                  <Text style={styles.kpiTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <View style={[styles.kpiIconBox, { backgroundColor: item.iconBg }]}>
                    <Text style={styles.kpiIcon}>{item.icon}</Text>
                  </View>
                </View>
                <Text style={styles.kpiValue}>{item.value}</Text>
                {item.trend ? (
                  <Text
                    style={[
                      styles.kpiTrend,
                      { color: item.trend.isPositive ? '#16a34a' : '#dc2626' },
                    ]}>
                    {item.trend.isPositive ? '+' : ''}
                    {item.trend.value}% from yesterday
                  </Text>
                ) : (
                  <Text style={styles.kpiTrendMuted}>Demo simulated count</Text>
                )}
              </View>
            ))}
          </View>

          {/* 4 Analytics Charts (Demo) */}
          <PeakHourChartCard />
          <OccupancyRateChartCard />
          <FloorComparisonChartCard />
          <RevenueAnalyticsChartCard />

          {/* Smart AI Slot Allocation (Demo) */}
          <View style={[styles.card, styles.aiCard]}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Text style={styles.sectionIcon}>🤖</Text>
                <Text style={styles.sectionTitle}>Smart AI Slot Allocation</Text>
              </View>
              <View style={[styles.pillBadge, { backgroundColor: '#dcfce7' }]}>
                <Text style={[styles.pillBadgeText, { color: '#15803d' }]}>
                  ● Demo
                </Text>
              </View>
            </View>

            <View style={styles.aiMetricsWrap}>
              {AI_METRICS_DATA.map((metric) => (
                <View key={metric.label} style={styles.aiMetricItem}>
                  <View style={styles.aiMetricTop}>
                    <Text style={styles.aiMetricLabel}>{metric.label}</Text>
                    <Text style={[styles.aiMetricVal, { color: metric.color }]}>
                      {metric.value}%
                    </Text>
                  </View>
                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        { width: `${metric.value}%`, backgroundColor: metric.color },
                      ]}
                    />
                  </View>
                </View>
              ))}
            </View>

            <Text style={styles.subHeading}>Recent Allocations</Text>
            <View style={styles.allocationsList}>
              {AI_RECENT_ALLOCATIONS.map((alloc) => (
                <View key={alloc.vehicle} style={styles.allocationCard}>
                  <View style={styles.allocationTop}>
                    <Text style={styles.allocationPlate}>{alloc.vehicle}</Text>
                    <View style={styles.matchBadge}>
                      <Text style={styles.matchBadgeText}>
                        {alloc.confidence}% match
                      </Text>
                    </View>
                  </View>
                  <View style={styles.allocationBottom}>
                    <Text style={styles.allocationMeta}>Slot: {alloc.slot}</Text>
                    <Text style={styles.allocationMeta}>{alloc.time}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>

          {/* Zone Monitoring (Demo) */}
          <View style={styles.card}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Text style={styles.sectionIcon}>📡</Text>
                <Text style={styles.sectionTitle}>Zone Monitoring (Demo)</Text>
              </View>
              <View style={[styles.pillBadge, { backgroundColor: '#fef3c7' }]}>
                <Text style={[styles.pillBadgeText, { color: '#b45309' }]}>
                  Simulated
                </Text>
              </View>
            </View>

            <View style={styles.zonesWrapper}>
              {zoneMonitoring.map((floorObj) => (
                <View key={floorObj.floor} style={styles.floorZoneSection}>
                  <Text style={styles.floorZoneTitle}>{floorObj.floor}</Text>
                  {floorObj.zones.map((zone) => {
                    const zStyle = getZoneStyle(zone.status);
                    const pct = Math.round((zone.occupied / zone.total) * 100);
                    const filledSegs = Math.floor((zone.occupied / zone.total) * 15);
                    return (
                      <View
                        key={`${floorObj.floor}-${zone.name}`}
                        style={[
                          styles.zoneCard,
                          {
                            backgroundColor: zStyle.bg,
                            borderColor: zStyle.border,
                          },
                        ]}>
                        <View style={styles.zoneCardTop}>
                          <Text style={[styles.zoneName, { color: zStyle.text }]}>
                            {zone.name}
                          </Text>
                          <View style={styles.zonePctPill}>
                            <Text style={styles.zonePctText}>{pct}%</Text>
                          </View>
                        </View>
                        <View style={styles.zoneCardMid}>
                          <Text style={[styles.zoneMeta, { color: zStyle.text }]}>
                            {zone.occupied} / {zone.total} occupied
                          </Text>
                          <Text
                            style={[
                              styles.zoneAvailText,
                              { color: zStyle.text },
                            ]}>
                            {zone.total - zone.occupied} available
                          </Text>
                        </View>
                        <View style={styles.segmentsRow}>
                          {Array.from({ length: 15 }).map((_, segIdx) => (
                            <View
                              key={segIdx}
                              style={[
                                styles.segmentBlock,
                                {
                                  backgroundColor:
                                    segIdx < filledSegs ? zStyle.bar : '#d1d5db',
                                },
                              ]}
                            />
                          ))}
                        </View>
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          </View>

          {/* Recent Parking Sessions (Demo) */}
          <View style={styles.card}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Recent Parking Sessions</Text>
              <Text style={styles.countText}>{sessions.length} total</Text>
            </View>

            <View style={styles.listStack}>
              {sessions.slice(0, 6).map((session) => {
                const isActive = session.status === 'Active';
                return (
                  <View key={session.id} style={styles.rowCard}>
                    <View style={styles.rowCardTop}>
                      <View style={styles.rowIdGroup}>
                        <Text style={styles.rowPrimaryId}>{session.id}</Text>
                        <Text style={styles.rowPlateBadge}>{session.vehicle}</Text>
                      </View>
                      <View
                        style={[
                          styles.statusBadge,
                          {
                            backgroundColor: isActive ? '#dcfce7' : '#f3f4f6',
                          },
                        ]}>
                        <Text
                          style={[
                            styles.statusBadgeText,
                            { color: isActive ? '#15803d' : '#4b5563' },
                          ]}>
                          {session.status}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.rowCardDetails}>
                      <Text style={styles.rowMetaItem}>
                        Floor: <Text style={styles.rowMetaBold}>{session.floor}</Text>
                      </Text>
                      <Text style={styles.rowMetaItem}>
                        Slot: <Text style={styles.rowMetaBold}>{session.slot}</Text>
                      </Text>
                      <Text style={styles.rowMetaItem}>
                        In: <Text style={styles.rowMetaBold}>{session.entryTime}</Text>
                      </Text>
                      <Text style={styles.rowMetaItem}>
                        ⏱ <Text style={styles.rowMetaBold}>{session.duration}</Text>
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>

          {/* Active Bookings (Demo) */}
          <View style={styles.card}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Active Bookings</Text>
              <Text style={styles.countText}>{bookings.length} bookings</Text>
            </View>

            <View style={styles.listStack}>
              {bookings.map((bk) => {
                const isConfirmed = bk.status === 'Confirmed';
                return (
                  <View key={bk.id} style={styles.rowCard}>
                    <View style={styles.rowCardTop}>
                      <View>
                        <Text style={styles.rowPrimaryId}>
                          {bk.id} • {bk.customer}
                        </Text>
                        <Text style={styles.bookingVehicleText}>
                          {bk.vehicle} • Slot <Text style={styles.rowMetaBold}>{bk.slot}</Text>
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => toggleBookingStatus(bk.id)}
                        style={[
                          styles.statusBadge,
                          {
                            backgroundColor: isConfirmed ? '#dbeafe' : '#fef9c3',
                          },
                        ]}>
                        <Text
                          style={[
                            styles.statusBadgeText,
                            { color: isConfirmed ? '#1d4ed8' : '#a16207' },
                          ]}>
                          {bk.status}
                        </Text>
                      </Pressable>
                    </View>
                    <View style={styles.rowCardDetails}>
                      <Text style={styles.rowMetaItem}>📅 {bk.date}</Text>
                      <Text style={styles.rowMetaItem}>🕒 {bk.time}</Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>

          {/* Exception Cases (Demo) */}
          <View style={styles.card}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Text style={styles.sectionIcon}>⚠️</Text>
                <Text style={styles.sectionTitle}>Exception Cases (Demo)</Text>
              </View>
              <View style={[styles.pillBadge, { backgroundColor: '#fee2e2' }]}>
                <Text style={[styles.pillBadgeText, { color: '#b91c1c' }]}>
                  {exceptions.length} Active
                </Text>
              </View>
            </View>

            {exceptions.length === 0 ? (
              <View style={styles.emptyExceptions}>
                <Text style={styles.emptyExceptionsText}>
                  No active exception cases 🎉
                </Text>
              </View>
            ) : (
              <View style={styles.listStack}>
                {exceptions.map((ex) => {
                  const sevColors =
                    ex.severity === 'High'
                      ? { bg: '#fee2e2', text: '#b91c1c' }
                      : ex.severity === 'Medium'
                        ? { bg: '#ffedd5', text: '#c2410c' }
                        : { bg: '#fef9c3', text: '#a16207' };

                  return (
                    <View key={ex.id} style={styles.rowCard}>
                      <View style={styles.rowCardTop}>
                        <View style={styles.rowIdGroup}>
                          <Text style={styles.rowPrimaryId}>{ex.id}</Text>
                          <Text style={styles.exceptionType}>{ex.type}</Text>
                        </View>
                        <View
                          style={[
                            styles.statusBadge,
                            { backgroundColor: sevColors.bg },
                          ]}>
                          <Text
                            style={[
                              styles.statusBadgeText,
                              { color: sevColors.text },
                            ]}>
                            {ex.severity}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.exceptionBottomRow}>
                        <Text style={styles.rowMetaItem}>
                          Vehicle <Text style={styles.rowMetaBold}>{ex.vehicle}</Text> • Slot{' '}
                          <Text style={styles.rowMetaBold}>{ex.slot}</Text> • {ex.time}
                        </Text>
                        <Pressable
                          onPress={() => resolveException(ex.id)}
                          style={styles.resolveActionBtn}>
                          <Text style={styles.resolveActionText}>Resolve</Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  content: {
    padding: 14,
    paddingBottom: 32,
    gap: 14,
  },
  modeSwitchWrap: {
    flexDirection: 'row',
    backgroundColor: '#e5e7eb',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeBtnLiveActive: {
    backgroundColor: '#2563eb',
  },
  modeBtnDemoActive: {
    backgroundColor: '#d97706',
  },
  modeBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4b5563',
  },
  modeBtnTextActive: {
    color: '#ffffff',
  },
  connMetaBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 4,
  },
  connMetaLine: {
    fontSize: 12,
    color: '#475569',
  },
  connStatusMsg: {
    fontSize: 12,
    color: '#1e293b',
    fontWeight: '600',
    marginTop: 2,
  },
  deviceStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  deviceDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  deviceStatusText: {
    fontSize: 12,
    color: '#334155',
    fontWeight: '600',
    flex: 1,
  },
  connActionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  connPrimaryBtn: {
    flex: 1,
    backgroundColor: '#2563eb',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  connPrimaryBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  connSecondaryBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#ffffff',
    alignItems: 'center',
  },
  connSecondaryBtnText: {
    color: '#111827',
    fontSize: 13,
    fontWeight: '700',
  },
  capacityStripWrap: {
    gap: 8,
  },
  capacityStripRow: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
  },
  capacityBlock: {
    width: 26,
    height: 28,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  capacityBlockText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '800',
  },
  gatesRow: {
    flexDirection: 'row',
    gap: 10,
  },
  gateBox: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 6,
    alignItems: 'center',
  },
  gateLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4b5563',
  },
  gateBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
  },
  gateValue: {
    fontSize: 13,
    fontWeight: '800',
  },
  telemetryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  telemetryTile: {
    width: '48.3%',
    flexGrow: 1,
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 4,
  },
  telemetryIcon: {
    fontSize: 18,
  },
  telemetryLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  telemetryValue: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0f172a',
  },
  telemetryValueSmall: {
    fontSize: 16,
    fontWeight: '800',
  },
  telemetrySubMeta: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '500',
  },
  backendStatusBlock: {
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    gap: 2,
  },
  backendStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  syncMetaText: {
    fontSize: 11,
    color: '#64748b',
    marginLeft: 14,
  },
  subSectionDivider: {
    height: 1,
    backgroundColor: '#e5e7eb',
    marginVertical: 2,
  },
  emptyHistoryHint: {
    fontSize: 12,
    color: '#64748b',
    lineHeight: 17,
  },
  telemetryHistoryTable: {
    gap: 6,
  },
  telemetryLogRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 6,
  },
  telemetryLogTime: {
    fontSize: 11,
    color: '#64748b',
    flex: 1.4,
  },
  telemetryLogVal: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'right',
  },
  todayStatsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  todayStatPill: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 10,
    gap: 2,
  },
  todayStatLabel: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '600',
  },
  todayStatVal: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
  },
  alertStatusBanner: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  alertBannerText: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  clearLinkText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#dc2626',
  },
  emptyBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 4,
  },
  emptyBoxTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
  emptyBoxSub: {
    fontSize: 12,
    color: '#64748b',
    lineHeight: 17,
  },
  demoNoticeBanner: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 12,
    padding: 12,
    gap: 3,
  },
  demoNoticeTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#92400e',
  },
  demoNoticeSub: {
    fontSize: 12,
    color: '#b45309',
    lineHeight: 17,
  },
  quickActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  quickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
  },
  quickBtnIcon: {
    fontSize: 15,
  },
  quickBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiCard: {
    width: '48.3%',
    flexGrow: 1,
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    gap: 6,
  },
  kpiHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  kpiTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6b7280',
    flex: 1,
  },
  kpiIconBox: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiIcon: {
    fontSize: 14,
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111827',
  },
  kpiTrend: {
    fontSize: 11,
    fontWeight: '600',
  },
  kpiTrendMuted: {
    fontSize: 11,
    color: '#9ca3af',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    gap: 14,
  },
  aiCard: {
    borderColor: '#bfdbfe',
    backgroundColor: '#f8fbff',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionIcon: {
    fontSize: 18,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  countText: {
    fontSize: 12,
    color: '#6b7280',
    fontWeight: '500',
  },
  pillBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pillBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  aiMetricsWrap: {
    gap: 12,
  },
  aiMetricItem: {
    gap: 6,
  },
  aiMetricTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  aiMetricLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
  },
  aiMetricVal: {
    fontSize: 13,
    fontWeight: '800',
  },
  progressTrack: {
    height: 8,
    backgroundColor: '#dbeafe',
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  subHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1f2937',
  },
  allocationsList: {
    gap: 8,
  },
  allocationCard: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    gap: 4,
  },
  allocationTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  allocationPlate: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
  },
  matchBadge: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  matchBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  allocationBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  allocationMeta: {
    fontSize: 12,
    color: '#6b7280',
  },
  zonesWrapper: {
    gap: 14,
  },
  floorZoneSection: {
    gap: 8,
  },
  floorZoneTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
  zoneCard: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 6,
  },
  zoneCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  zoneName: {
    fontSize: 14,
    fontWeight: '700',
  },
  zonePctPill: {
    backgroundColor: 'rgba(255,255,255,0.85)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  zonePctText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1f2937',
  },
  zoneCardMid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  zoneMeta: {
    fontSize: 12,
  },
  zoneAvailText: {
    fontSize: 12,
    fontWeight: '700',
  },
  segmentsRow: {
    flexDirection: 'row',
    gap: 3,
    marginTop: 2,
  },
  segmentBlock: {
    flex: 1,
    height: 7,
    borderRadius: 2,
  },
  listStack: {
    gap: 10,
  },
  rowCard: {
    backgroundColor: '#f9fafb',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    gap: 8,
  },
  rowCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  rowIdGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowPrimaryId: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111827',
  },
  rowPlateBadge: {
    fontSize: 12,
    fontWeight: '800',
    color: '#2563eb',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  rowCardDetails: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  rowMetaItem: {
    fontSize: 12,
    color: '#6b7280',
  },
  rowMetaBold: {
    fontWeight: '700',
    color: '#1f2937',
  },
  bookingVehicleText: {
    fontSize: 12,
    color: '#4b5563',
    marginTop: 2,
  },
  exceptionType: {
    fontSize: 13,
    fontWeight: '700',
    color: '#b91c1c',
  },
  exceptionBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  resolveActionBtn: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  resolveActionText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#16a34a',
  },
  emptyExceptions: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  emptyExceptionsText: {
    fontSize: 13,
    color: '#16a34a',
    fontWeight: '600',
  },
});
