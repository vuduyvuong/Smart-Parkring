import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  ESP32_GAS_ADC_MAX,
  ESP32_GAS_THRESHOLD,
  GateControlAction,
  GateControlTarget,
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
    sendGateCommand,
  } = useParking();

  const [sendingGateKey, setSendingGateKey] = useState<string | null>(null);
  const [gateFeedback, setGateFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const gateFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (gateFeedbackTimerRef.current) {
        clearTimeout(gateFeedbackTimerRef.current);
      }
    };
  }, []);

  const showGateFeedback = (ok: boolean, text: string) => {
    if (gateFeedbackTimerRef.current) {
      clearTimeout(gateFeedbackTimerRef.current);
    }
    setGateFeedback({ ok, text });
    gateFeedbackTimerRef.current = setTimeout(() => {
      setGateFeedback(null);
    }, 3500);
  };

  const handleGateCommand = async (
    gate: GateControlTarget,
    action: GateControlAction,
  ) => {
    if (action === 'close' && hasActiveEnvAlert) {
      showGateFeedback(
        false,
        '⛔ Đang có cảnh báo cháy (AI/Lửa/Khí Gas) — khóa lệnh đóng barie để thoát hiểm',
      );
      return;
    }

    const commandKey = `${gate}:${action}`;
    setSendingGateKey(commandKey);
    try {
      const result = await sendGateCommand(gate, action);
      showGateFeedback(result.ok, result.message);
    } finally {
      setSendingGateKey(null);
    }
  };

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
  const aiFireProbValue =
    liveTelemetry.ai_fire_prob ?? liveAlertState.ai_fire_prob;
  const aiFireProbPct =
    aiFireProbValue !== null ? Math.round(aiFireProbValue * 100) : null;
  const aiFireAlertActive =
    liveAlertState.ai_fire_alert || liveTelemetry.ai_fire_alert;
  const aiLevel = aiFireAlertActive
    ? 'FIRE'
    : liveTelemetry.ai_level !== 'SAFE'
      ? liveTelemetry.ai_level
      : liveAlertState.ai_level;
  const hasActiveEnvAlert =
    liveAlertState.gas_alert ||
    liveAlertState.flame_alert ||
    aiFireAlertActive ||
    liveTelemetry.flame === true ||
    gasExceededFromTelemetry;
  const hasAiEarlyWarning = !hasActiveEnvAlert && aiLevel === 'WARNING';
  const isEnvVerifiedSafe =
    !hasActiveEnvAlert &&
    !hasAiEarlyWarning &&
    (liveAlertState.hasReceivedAlert ||
      (liveTelemetry.hasReceivedTelemetry &&
        liveTelemetry.gas !== null &&
        liveTelemetry.gas <= ESP32_GAS_THRESHOLD));
  const activeAlertReasons: string[] = [];
  if (aiFireAlertActive) {
    activeAlertReasons.push(
      `TinyML AI báo cháy${aiFireProbPct !== null ? ` (${aiFireProbPct}%)` : ''}`,
    );
  }
  if (liveAlertState.gas_alert || gasExceededFromTelemetry) {
    activeAlertReasons.push(`Khí Gas vượt ngưỡng > ${ESP32_GAS_THRESHOLD}`);
  }
  if (liveAlertState.flame_alert || liveTelemetry.flame === true) {
    activeAlertReasons.push('Phát hiện lửa (flame: true)');
  }

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}>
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

            {/* Trạng thái & Điều khiển cổng Entry / Exit */}
            <View style={styles.gatesRow}>
              {(
                [
                  {
                    key: 'entry' as const,
                    title: 'Cổng vào (Entry Gate)',
                    ui: entryGateUi,
                  },
                  {
                    key: 'exit' as const,
                    title: 'Cổng ra (Exit Gate)',
                    ui: exitGateUi,
                  },
                ] as const
              ).map((gateItem) => {
                const closeBlocked = hasActiveEnvAlert;
                const isBusy = sendingGateKey !== null;
                return (
                  <View
                    key={gateItem.key}
                    style={[
                      styles.gateBox,
                      {
                        backgroundColor: gateItem.ui.bg,
                        borderColor: gateItem.ui.border,
                      },
                    ]}>
                    <Text style={styles.gateLabel}>{gateItem.title}</Text>
                    <View
                      style={[
                        styles.gateBadge,
                        { backgroundColor: gateItem.ui.badgeBg },
                      ]}>
                      <Text style={[styles.gateValue, { color: gateItem.ui.textColor }]}>
                        {gateItem.ui.label}
                      </Text>
                    </View>
                    <View style={styles.gateActionsRow}>
                      <Pressable
                        disabled={isBusy}
                        onPress={() => handleGateCommand(gateItem.key, 'open')}
                        style={[
                          styles.gateActionBtn,
                          styles.gateOpenBtn,
                          isBusy && styles.gateBtnDisabled,
                        ]}>
                        <Text style={styles.gateActionBtnText}>🔓 Mở</Text>
                      </Pressable>
                      <Pressable
                        disabled={isBusy || closeBlocked}
                        onPress={() => handleGateCommand(gateItem.key, 'close')}
                        style={[
                          styles.gateActionBtn,
                          styles.gateCloseBtn,
                          (isBusy || closeBlocked) && styles.gateBtnDisabled,
                        ]}>
                        <Text style={styles.gateActionBtnText}>🔒 Đóng</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>

            <View style={styles.bothGatesRow}>
              <Pressable
                disabled={sendingGateKey !== null}
                onPress={() => handleGateCommand('both', 'open')}
                style={[
                  styles.bothGateBtn,
                  styles.gateOpenBtn,
                  sendingGateKey !== null && styles.gateBtnDisabled,
                ]}>
                <Text style={styles.gateActionBtnText}>🔓 Mở cả 2 cửa</Text>
              </Pressable>
              <Pressable
                disabled={sendingGateKey !== null || hasActiveEnvAlert}
                onPress={() => handleGateCommand('both', 'close')}
                style={[
                  styles.bothGateBtn,
                  styles.gateCloseBtn,
                  (sendingGateKey !== null || hasActiveEnvAlert) &&
                    styles.gateBtnDisabled,
                ]}>
                <Text style={styles.gateActionBtnText}>🔒 Đóng cả 2 cửa</Text>
              </Pressable>
            </View>

            {hasActiveEnvAlert && (
              <Text style={styles.gateWarningNote}>
                🔥 Đang có cảnh báo cháy ({activeAlertReasons.join(' • ')}) — 2 cổng mở khẩn cấp & khóa lệnh đóng từ App.
              </Text>
            )}

            {gateFeedback && (
              <View
                style={[
                  styles.gateFeedbackPill,
                  {
                    backgroundColor: gateFeedback.ok ? '#dcfce7' : '#fee2e2',
                    borderColor: gateFeedback.ok ? '#86efac' : '#fca5a5',
                  },
                ]}>
                <Text
                  style={[
                    styles.gateFeedbackText,
                    { color: gateFeedback.ok ? '#15803d' : '#b91c1c' },
                  ]}>
                  {gateFeedback.text}
                </Text>
              </View>
            )}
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

            {/* Thanh đánh giá nguy cơ cháy từ TinyML AI trên ESP32 */}
            <View
              style={[
                styles.aiRiskBox,
                aiLevel === 'FIRE'
                  ? { backgroundColor: '#fef2f2', borderColor: '#fca5a5' }
                  : aiLevel === 'WARNING'
                    ? { backgroundColor: '#fffbeb', borderColor: '#fcd34d' }
                    : { backgroundColor: '#f8fafc', borderColor: '#e2e8f0' },
              ]}>
              <View style={styles.aiRiskHeader}>
                <Text style={styles.aiRiskTitle}>
                  🤖 Nguy cơ cháy TinyML AI (ESP32)
                </Text>
                <View
                  style={[
                    styles.pillBadge,
                    {
                      backgroundColor:
                        aiLevel === 'FIRE'
                          ? '#fee2e2'
                          : aiLevel === 'WARNING'
                            ? '#fef3c7'
                            : '#dcfce7',
                    },
                  ]}>
                  <Text
                    style={[
                      styles.pillBadgeText,
                      {
                        color:
                          aiLevel === 'FIRE'
                            ? '#b91c1c'
                            : aiLevel === 'WARNING'
                              ? '#b45309'
                              : '#15803d',
                      },
                    ]}>
                    {aiFireProbPct !== null ? `${aiFireProbPct}% • ` : ''}
                    {aiLevel === 'FIRE'
                      ? 'BÁO CHÁY'
                      : aiLevel === 'WARNING'
                        ? 'CẢNH BÁO SỚM'
                        : 'AN TOÀN'}
                  </Text>
                </View>
              </View>
              <View style={styles.aiProgressTrack}>
                <View
                  style={[
                    styles.aiProgressFill,
                    {
                      width: `${Math.min(100, Math.max(0, aiFireProbPct ?? 0))}%`,
                      backgroundColor:
                        aiLevel === 'FIRE'
                          ? '#dc2626'
                          : aiLevel === 'WARNING'
                            ? '#f59e0b'
                            : '#16a34a',
                    },
                  ]}
                />
              </View>
              <Text style={styles.aiRiskMeta}>
                Cấp 0: &lt;35% An toàn • Cấp 1: 35–70% Bíp cảnh báo • Cấp 2: ≥70% Mở 2 cổng &amp; khóa đóng App
              </Text>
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
                        (log.gasAlert || log.aiFireAlert) && {
                          color: '#dc2626',
                          fontWeight: '800',
                        },
                      ]}>
                      Gas: {log.gas !== null ? log.gas : '--'}
                      {typeof log.aiFireProb === 'number'
                        ? ` • AI ${Math.round(log.aiFireProb * 100)}%`
                        : ''}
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
              hasActiveEnvAlert
                ? {
                    borderColor: '#ef4444',
                    backgroundColor: '#fef2f2',
                  }
                : hasAiEarlyWarning
                  ? {
                      borderColor: '#f59e0b',
                      backgroundColor: '#fffbeb',
                    }
                  : null,
            ]}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Text style={styles.sectionIcon}>
                  {hasActiveEnvAlert ? '🚨' : hasAiEarlyWarning ? '⚠️' : '🛡️'}
                </Text>
                <Text style={styles.sectionTitle}>Cảnh báo Môi trường &amp; AI</Text>
              </View>
              <View
                style={[
                  styles.pillBadge,
                  {
                    backgroundColor: hasActiveEnvAlert
                      ? '#fee2e2'
                      : hasAiEarlyWarning
                        ? '#fef3c7'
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
                        : hasAiEarlyWarning
                          ? '#b45309'
                          : isEnvVerifiedSafe
                            ? '#15803d'
                            : '#6b7280',
                    },
                  ]}>
                  {hasActiveEnvAlert
                    ? 'KHẨN CẤP'
                    : hasAiEarlyWarning
                      ? 'CẢNH BÁO SỚM'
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
                    : hasAiEarlyWarning
                      ? '#fef3c7'
                      : isEnvVerifiedSafe
                        ? '#f0fdf4'
                        : '#f9fafb',
                  borderColor: hasActiveEnvAlert
                    ? '#fca5a5'
                    : hasAiEarlyWarning
                      ? '#fcd34d'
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
                      : hasAiEarlyWarning
                        ? '#92400e'
                        : isEnvVerifiedSafe
                          ? '#166534'
                          : '#4b5563',
                  },
                ]}>
                {hasActiveEnvAlert
                  ? `PHÁT HIỆN NGUY HIỂM: ${activeAlertReasons.join(' & ')}. Cả 2 cổng đã tự mở và KHÓA lệnh đóng từ App!`
                  : hasAiEarlyWarning
                    ? `TinyML AI cảnh báo sớm (${aiFireProbPct ?? '--'}%): Có dấu hiệu khí thải/nhiệt ẩm tăng — còi bíp nhẹ, barie vẫn đóng.`
                    : liveAlertState.hasReceivedAlert
                      ? `Môi trường an toàn (AI: ${aiFireProbPct !== null ? `${aiFireProbPct}% ` : ''}${aiLevel}, gas_alert: false, flame_alert: false)${
                          liveAlertState.updatedTimeText
                            ? ` • Lúc ${liveAlertState.updatedTimeText}`
                            : ''
                        }`
                      : isEnvVerifiedSafe
                        ? `Bình thường — AI ${aiFireProbPct !== null ? `${aiFireProbPct}% (${aiLevel})` : 'An toàn'} • Gas ${liveTelemetry.gas} <= ${ESP32_GAS_THRESHOLD}`
                        : 'Đang lắng nghe smartparking/alert (ai_fire_alert, gas_alert, flame_alert).'}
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
  gateActionsRow: {
    flexDirection: 'row',
    gap: 6,
    width: '100%',
    marginTop: 4,
  },
  gateActionBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bothGatesRow: {
    flexDirection: 'row',
    gap: 10,
  },
  bothGateBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gateOpenBtn: {
    backgroundColor: '#16a34a',
  },
  gateCloseBtn: {
    backgroundColor: '#334155',
  },
  gateBtnDisabled: {
    opacity: 0.45,
  },
  gateActionBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  gateWarningNote: {
    fontSize: 11,
    fontWeight: '600',
    color: '#b91c1c',
    textAlign: 'center',
  },
  gateFeedbackPill: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  gateFeedbackText: {
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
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
  aiRiskBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  aiRiskHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  aiRiskTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
    flex: 1,
  },
  aiProgressTrack: {
    height: 8,
    borderRadius: 999,
    backgroundColor: '#e2e8f0',
    overflow: 'hidden',
  },
  aiProgressFill: {
    height: '100%',
    borderRadius: 999,
  },
  aiRiskMeta: {
    fontSize: 11,
    color: '#64748b',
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
  subHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1f2937',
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
});
