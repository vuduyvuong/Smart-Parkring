import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  MoreSectionType,
  useParking,
} from '@/context/parking-context';
import { buildBackendBaseUrl } from '@/services/api-service';
import { buildMqttBrokerUrl } from '@/services/mqtt-service';

const SECTIONS: { key: MoreSectionType; label: string; icon: string }[] = [
  { key: 'settings', label: 'MQTT & Cài đặt', icon: '⚙️' },
  { key: 'exceptions', label: 'Cảnh báo', icon: '⚠️' },
  { key: 'revenue', label: 'Doanh thu', icon: '💰' },
];

export default function ManagementHubScreen() {
  const {
    activeMoreSection,
    setActiveMoreSection,
    hardwareAlerts,
    acknowledgeHardwareAlert,
    clearHardwareAlerts,
    mqttConfig,
    mqttBrokerUrl,
    mqttConnected,
    mqttConnectionState,
    mqttStatusText,
    lastMqttMessage,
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
    todayStats,
    refreshBackendData,
    updateServerConnection,
    notificationsEnabled,
    testEmergencyNotification,
  } = useParking();

  // MQTT & Backend Config Form State (chung 1 Host LAN IP)
  const [mqttHost, setMqttHost] = useState(mqttConfig.host);
  const [mqttWsPort, setMqttWsPort] = useState(
    mqttConfig.wsPort !== null ? String(mqttConfig.wsPort) : '',
  );
  const [backendPortInput, setBackendPortInput] = useState(String(backendPort));
  const [mqttWsPath, setMqttWsPath] = useState(mqttConfig.wsPath);
  const [mqttProtocol, setMqttProtocol] = useState<'ws' | 'wss'>(
    mqttConfig.protocol,
  );
  const [mqttUsername, setMqttUsername] = useState(mqttConfig.username ?? '');
  const [mqttPassword, setMqttPassword] = useState(mqttConfig.password ?? '');
  const [wsValidationError, setWsValidationError] = useState<string | null>(
    null,
  );
  const [syncingBackend, setSyncingBackend] = useState(false);

  const [testTopic, setTestTopic] = useState('smartparking/telemetry');
  const [testPayload, setTestPayload] = useState(
    '{"temperature": 26.7, "humidity": 93.0, "gas": 784, "flame": false}',
  );
  const [publishFeedback, setPublishFeedback] = useState<string | null>(null);
  const [notifFeedback, setNotifFeedback] = useState<string | null>(null);

  const parsedWsPort =
    mqttWsPort.trim() === '' ? null : parseInt(mqttWsPort.trim(), 10);
  const parsedBackendPort =
    backendPortInput.trim() === ''
      ? null
      : parseInt(backendPortInput.trim(), 10);
  const previewBrokerUrl = buildMqttBrokerUrl({
    host: mqttHost,
    tcpPort: mqttConfig.tcpPort,
    wsPort:
      parsedWsPort !== null && Number.isInteger(parsedWsPort)
        ? parsedWsPort
        : null,
    wsPath: mqttWsPath,
    protocol: mqttProtocol,
  });
  const previewBackendUrl = buildBackendBaseUrl(
    mqttHost,
    parsedBackendPort !== null && Number.isInteger(parsedBackendPort)
      ? parsedBackendPort
      : null,
  );

  const handleConnectAll = async () => {
    const cleanHost = mqttHost.trim();
    if (!cleanHost) {
      setWsValidationError('Vui lòng nhập địa chỉ IP máy chủ (vd: 192.168.137.1).');
      return;
    }

    if (mqttWsPort.trim() === '') {
      setWsValidationError(
        'Vui lòng nhập cổng WebSocket theo cấu hình HiveMQ Docker (vd: 8000).',
      );
      return;
    }

    const wsPortNum = Number(mqttWsPort.trim());
    if (!Number.isInteger(wsPortNum) || wsPortNum < 1 || wsPortNum > 65535) {
      setWsValidationError('Cổng WebSocket không hợp lệ (1 - 65535).');
      return;
    }

    const apiPortNum = Number(backendPortInput.trim() || '3000');
    if (!Number.isInteger(apiPortNum) || apiPortNum < 1 || apiPortNum > 65535) {
      setWsValidationError('Cổng Backend API không hợp lệ (1 - 65535).');
      return;
    }

    setWsValidationError(null);
    setSyncingBackend(true);
    try {
      await updateServerConnection({
        host: cleanHost,
        wsPort: wsPortNum,
        wsPath: mqttWsPath,
        protocol: mqttProtocol,
        backendPort: apiPortNum,
        username: mqttUsername,
        password: mqttPassword,
      });
    } finally {
      setSyncingBackend(false);
    }
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}>
      {/* Horizontal Section Tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabsRow}>
        {SECTIONS.map((sec) => {
          const active = activeMoreSection === sec.key;
          return (
            <Pressable
              key={sec.key}
              onPress={() => setActiveMoreSection(sec.key)}
              style={[styles.sectionTab, active && styles.sectionTabActive]}>
              <Text style={styles.sectionTabIcon}>{sec.icon}</Text>
              <Text
                style={[
                  styles.sectionTabText,
                  active && styles.sectionTabTextActive,
                ]}>
                {sec.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* 1. SETTINGS & HIVEMQ MQTT SECTION */}
      {activeMoreSection === 'settings' && (
        <View style={styles.sectionWrap}>
          {/* MQTT & HiveMQ Docker Config Card */}
          <View style={styles.card}>
            <View style={styles.mqttHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>MQTT Broker (HiveMQ Docker)</Text>
                <Text style={styles.itemMeta}>
                  ESP32 TCP: {mqttConfig.tcpPort} • App kết nối qua WebSocket (WS/WSS)
                </Text>
              </View>
              <View
                style={[
                  styles.badge,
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
                    styles.badgeText,
                    {
                      color: mqttConnected
                        ? '#15803d'
                        : mqttConnectionState === 'unconfigured'
                          ? '#b45309'
                          : '#b91c1c',
                    },
                  ]}>
                  {mqttConnected
                    ? 'Connected'
                    : mqttConnectionState === 'unconfigured'
                      ? 'Chưa đặt WS Port'
                      : 'Offline'}
                </Text>
              </View>
            </View>

            <View style={styles.infoNoticeBox}>
              <Text style={styles.infoNoticeText}>
                Kiểm tra cấu hình HiveMQ Docker (config.xml / docker-compose) để lấy đúng cổng WebSocket (thường là 8000 hoặc 8083). Hệ thống không tự mặc định cổng 8080.
              </Text>
            </View>

            <View style={{ gap: 10 }}>
              <Text style={{ fontSize: 12, color: '#374151', fontWeight: '600' }}>
                Trạng thái: {mqttStatusText}
              </Text>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 2 }}>
                  <Text style={styles.fieldLabel}>Server LAN IP (Dùng chung MQTT & Backend)</Text>
                  <TextInput
                    value={mqttHost}
                    onChangeText={setMqttHost}
                    placeholder="192.168.137.1"
                    placeholderTextColor="#9ca3af"
                    autoCapitalize="none"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Backend Port</Text>
                  <TextInput
                    value={backendPortInput}
                    onChangeText={(txt) => {
                      setBackendPortInput(txt.replace(/[^0-9]/g, ''));
                      setWsValidationError(null);
                    }}
                    placeholder="3000"
                    placeholderTextColor="#9ca3af"
                    keyboardType="numeric"
                    style={styles.input}
                  />
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>WS Port (HiveMQ)</Text>
                  <TextInput
                    value={mqttWsPort}
                    onChangeText={(txt) => {
                      setMqttWsPort(txt.replace(/[^0-9]/g, ''));
                      setWsValidationError(null);
                    }}
                    placeholder="8000"
                    placeholderTextColor="#9ca3af"
                    keyboardType="numeric"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>WS Path</Text>
                  <TextInput
                    value={mqttWsPath}
                    onChangeText={setMqttWsPath}
                    placeholder="/mqtt"
                    placeholderTextColor="#9ca3af"
                    autoCapitalize="none"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 0.9 }}>
                  <Text style={styles.fieldLabel}>Protocol</Text>
                  <View style={styles.protocolRow}>
                    {(['ws', 'wss'] as const).map((proto) => (
                      <Pressable
                        key={proto}
                        onPress={() => setMqttProtocol(proto)}
                        style={[
                          styles.protocolBtn,
                          mqttProtocol === proto && styles.protocolBtnActive,
                        ]}>
                        <Text
                          style={[
                            styles.protocolText,
                            mqttProtocol === proto && styles.protocolTextActive,
                          ]}>
                          {proto}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              </View>

              {parsedWsPort === 1883 && (
                <Text style={styles.warnHintText}>
                  ⚠️ Lưu ý: 1883 thường là cổng MQTT TCP cho ESP32. Hãy xác nhận lại xem HiveMQ Docker có thực sự mở WebSocket trên cổng 1883 không.
                </Text>
              )}

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Username (nếu có)</Text>
                  <TextInput
                    value={mqttUsername}
                    onChangeText={setMqttUsername}
                    placeholder="Optional"
                    placeholderTextColor="#9ca3af"
                    autoCapitalize="none"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Password (nếu có)</Text>
                  <TextInput
                    value={mqttPassword}
                    onChangeText={setMqttPassword}
                    placeholder="Optional"
                    placeholderTextColor="#9ca3af"
                    secureTextEntry
                    style={styles.input}
                  />
                </View>
              </View>

              <View style={styles.urlPreviewBox}>
                <Text style={styles.urlPreviewLabel}>URL kết nối dự kiến:</Text>
                <Text style={styles.urlPreviewValue}>
                  MQTT: {previewBrokerUrl ?? 'Chưa hợp lệ'}
                </Text>
                <Text style={styles.urlPreviewValue}>
                  Backend: {previewBackendUrl ?? 'Chưa hợp lệ'}
                </Text>
                {mqttBrokerUrl && (
                  <Text style={styles.urlActiveValue}>
                    Đang cấu hình: {mqttBrokerUrl} | {backendUrl ?? '--'}
                  </Text>
                )}
              </View>

              {wsValidationError && (
                <Text style={styles.errorText}>{wsValidationError}</Text>
              )}

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  onPress={handleConnectAll}
                  style={[styles.primaryBtn, { flex: 1, paddingVertical: 11 }]}>
                  <Text style={styles.primaryBtnText}>
                    {syncingBackend ? '⏳ Đang kết nối...' : '🔄 Kết nối HiveMQ & Backend'}
                  </Text>
                </Pressable>
                {(mqttConnected || mqttConnectionState === 'reconnecting') && (
                  <Pressable
                    onPress={disconnectMqtt}
                    style={styles.disconnectBtn}>
                    <Text style={styles.disconnectBtnText}>Ngắt</Text>
                  </Pressable>
                )}
              </View>

              {/* Subscribed Topics List */}
              <View style={styles.topicsBox}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#374151' }}>
                  Subscribed Topics (ESP32 → App):
                </Text>
                <Text style={styles.topicLine}>
                  • smartparking/telemetry (temperature, humidity, gas, flame, ai_fire_prob, ai_level, ai_fire_alert)
                </Text>
                <Text style={styles.topicLine}>
                  • smartparking/status (capacity, occupied, available, entry_gate, exit_gate)
                </Text>
                <Text style={styles.topicLine}>
                  • smartparking/event (CAR_ENTERED, CAR_EXITED, AI_EARLY_WARNING, MANUAL_CLOSE_BLOCKED_ALERT...)
                </Text>
                <Text style={styles.topicLine}>
                  • smartparking/alert (gas_alert, flame_alert, ai_fire_alert, ai_level, ai_fire_prob)
                </Text>
                <Text style={styles.topicLine}>
                  • smartparking/command (gate: entry|exit|both, action: open|close)
                </Text>
              </View>

              {/* Last MQTT Message */}
              {lastMqttMessage && (
                <View style={styles.lastMsgBox}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#1d4ed8' }}>
                    Bản tin gần nhất ({lastMqttMessage.timestamp}):
                  </Text>
                  <Text style={{ fontSize: 11, color: '#1e40af' }}>
                    Topic: {lastMqttMessage.topic}
                  </Text>
                  <Text style={{ fontSize: 11, color: '#1e40af' }} numberOfLines={3}>
                    Data: {JSON.stringify(lastMqttMessage.data)}
                  </Text>
                </View>
              )}

              {/* Test Publish Section */}
              <View style={{ marginTop: 6, gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#374151' }}>
                  Test Publish (Kiểm thử luồng JSON):
                </Text>
                <TextInput
                  value={testTopic}
                  onChangeText={setTestTopic}
                  placeholder="smartparking/telemetry"
                  placeholderTextColor="#9ca3af"
                  autoCapitalize="none"
                  style={styles.input}
                />
                <TextInput
                  value={testPayload}
                  onChangeText={setTestPayload}
                  placeholder='{"temperature": 26.7}'
                  placeholderTextColor="#9ca3af"
                  style={styles.input}
                />
                <Pressable
                  onPress={() => {
                    const ok = publishMqtt(testTopic, testPayload);
                    setPublishFeedback(
                      ok
                        ? '✓ Đã gửi bản tin qua HiveMQ!'
                        : '✗ Không thể gửi: chưa kết nối WebSocket HiveMQ',
                    );
                    setTimeout(() => setPublishFeedback(null), 3000);
                  }}
                  style={[
                    styles.primaryBtn,
                    { backgroundColor: '#16a34a', paddingVertical: 10 },
                  ]}>
                  <Text style={styles.primaryBtnText}>📤 Publish to Topic</Text>
                </Pressable>
                {publishFeedback && (
                  <Text
                    style={{
                      fontSize: 12,
                      textAlign: 'center',
                      color: publishFeedback.startsWith('✓') ? '#16a34a' : '#dc2626',
                      fontWeight: '600',
                    }}>
                    {publishFeedback}
                  </Text>
                )}
              </View>
            </View>
          </View>

          {/* Firebase / Storage Status Card */}
          <View style={styles.card}>
            <View style={styles.mqttHeaderRow}>
              <Text style={styles.cardTitle}>Backend & Firebase Firestore</Text>
              <View
                style={[
                  styles.badge,
                  {
                    backgroundColor:
                      backendConnected && firebaseReady
                        ? '#dcfce7'
                        : backendConnected
                          ? '#fef3c7'
                          : '#fee2e2',
                  },
                ]}>
                <Text
                  style={[
                    styles.badgeText,
                    {
                      color:
                        backendConnected && firebaseReady
                          ? '#15803d'
                          : backendConnected
                            ? '#b45309'
                            : '#b91c1c',
                    },
                  ]}>
                  {backendConnected && firebaseReady
                    ? 'Firestore Connected'
                    : backendConnected
                      ? 'Backend OK'
                      : 'Backend Offline'}
                </Text>
              </View>
            </View>
            <Text style={styles.itemMeta}>
              {backendStatusText}
              {backendProjectId ? ` • Project: ${backendProjectId}` : ''}
              {backendLastSyncText ? ` • Đồng bộ lúc ${backendLastSyncText}` : ''}
            </Text>
            <Text style={styles.itemMeta}>
              Collections đang lưu qua Backend: parking_status, telemetry_logs (nhiệt độ, độ ẩm, gas), parking_sessions (xe vào/ra), events, alerts.
            </Text>
            <Pressable
              onPress={() => refreshBackendData()}
              style={[styles.primaryBtn, { paddingVertical: 10 }]}>
              <Text style={styles.primaryBtnText}>🔥 Đồng bộ lại dữ liệu Firebase</Text>
            </Pressable>
          </View>

          {/* Local Phone Notification Card */}
          <View style={styles.card}>
            <View style={styles.mqttHeaderRow}>
              <Text style={styles.cardTitle}>Thông báo thanh trạng thái điện thoại</Text>
              <View
                style={[
                  styles.badge,
                  {
                    backgroundColor: notificationsEnabled ? '#dcfce7' : '#fef3c7',
                  },
                ]}>
                <Text
                  style={[
                    styles.badgeText,
                    { color: notificationsEnabled ? '#15803d' : '#b45309' },
                  ]}>
                  {notificationsEnabled ? 'Đã cấp quyền' : 'Chưa cấp quyền / Web'}
                </Text>
              </View>
            </View>
            <Text style={styles.itemMeta}>
              Khi có cảnh báo cháy từ TinyML AI, cảm biến lửa hoặc khí gas trên ESP32 (khi App đang mở hoặc chạy ẩn), điện thoại sẽ tự bật thông báo kèm chuông &amp; rung.
            </Text>
            <Pressable
              onPress={async () => {
                const ok = await testEmergencyNotification();
                setNotifFeedback(
                  ok
                    ? '✓ Đã gửi thông báo thử ra thanh trạng thái!'
                    : '✗ Thiết bị chưa cấp quyền hoặc đang chạy trên trình duyệt Web',
                );
                setTimeout(() => setNotifFeedback(null), 3500);
              }}
              style={[
                styles.primaryBtn,
                { backgroundColor: '#dc2626', paddingVertical: 10 },
              ]}>
              <Text style={styles.primaryBtnText}>🔔 Test thử thông báo báo cháy</Text>
            </Pressable>
            {notifFeedback && (
              <Text
                style={{
                  fontSize: 12,
                  textAlign: 'center',
                  color: notifFeedback.startsWith('✓') ? '#16a34a' : '#dc2626',
                  fontWeight: '600',
                }}>
                {notifFeedback}
              </Text>
            )}
          </View>
        </View>
      )}

      {/* 2. ALERTS SECTION */}
      {activeMoreSection === 'exceptions' && (
        <View style={styles.sectionWrap}>
          <View style={styles.card}>
            <View style={styles.mqttHeaderRow}>
              <Text style={styles.cardTitle}>
                Cảnh báo ESP32 ({hardwareAlerts.length})
              </Text>
              {hardwareAlerts.length > 0 && (
                <Pressable onPress={clearHardwareAlerts}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#dc2626' }}>
                    Xóa lịch sử
                  </Text>
                </Pressable>
              )}
            </View>
            {hardwareAlerts.length === 0 ? (
              <Text style={styles.itemMeta}>
                Chưa có cảnh báo nào từ topic smartparking/alert.
              </Text>
            ) : (
              hardwareAlerts.map((alt) => (
                <View key={alt.id} style={styles.itemCard}>
                  <View style={styles.itemTopRow}>
                    <Text style={styles.itemTitle}>{alt.title}</Text>
                    {!alt.acknowledged ? (
                      <Pressable
                        onPress={() => acknowledgeHardwareAlert(alt.id)}
                        style={styles.resolveBtn}>
                        <Text style={styles.resolveBtnText}>✓ Xác nhận</Text>
                      </Pressable>
                    ) : (
                      <View style={[styles.badge, { backgroundColor: '#f3f4f6' }]}>
                        <Text style={[styles.badgeText, { color: '#4b5563' }]}>
                          Đã xác nhận
                        </Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.itemMeta}>
                    {alt.message} • {alt.timeText} •{' '}
                    {alt.active ? `Đang kích hoạt (${alt.severity})` : 'Đã an toàn'}
                  </Text>
                </View>
              ))
            )}
          </View>
        </View>
      )}

      {/* 3. REVENUE SECTION */}
      {activeMoreSection === 'revenue' && (
        <View style={styles.sectionWrap}>
          <View style={styles.revenueHero}>
            <Text style={styles.revenueHeroLabel}>Doanh thu hôm nay (Firebase)</Text>
            <Text style={styles.revenueHeroVal}>
              {todayStats.revenueToday.toLocaleString('vi-VN')} {todayStats.currency}
            </Text>
            <Text style={styles.revenueHeroTrend}>
              {todayStats.vehiclesEnteredToday} lượt vào • {todayStats.activeVehiclesCount} đang gửi • Đơn giá {todayStats.hourlyRate.toLocaleString('vi-VN')} {todayStats.currency}/giờ
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              Lịch sử phiên xe từ Firestore ({liveSessions.length})
            </Text>
            {liveSessions.length === 0 ? (
              <Text style={styles.itemMeta}>
                Chưa có giao dịch xe vào/ra nào được lưu trên Firestore.
              </Text>
            ) : (
              liveSessions.map((s) => (
                <View key={s.id} style={styles.revRow}>
                  <View>
                    <Text style={styles.itemTitle}>UID: {s.uid}</Text>
                    <Text style={styles.itemMeta}>
                      {s.status === 'Active' ? 'Đang gửi' : 'Hoàn tất'} • {s.durationText}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.revAmount,
                      s.status === 'Active' && { color: '#2563eb' },
                    ]}>
                    {s.status === 'Active'
                      ? 'Đang gửi'
                      : `${s.fee.toLocaleString('vi-VN')} ${s.currency}`}
                  </Text>
                </View>
              ))
            )}
          </View>
        </View>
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
  tabsRow: {
    gap: 8,
    paddingBottom: 2,
  },
  sectionTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  sectionTabActive: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  sectionTabIcon: {
    fontSize: 14,
  },
  sectionTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
  },
  sectionTabTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  sectionWrap: {
    gap: 14,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    gap: 12,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  mqttHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  infoNoticeBox: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 10,
    padding: 10,
  },
  infoNoticeText: {
    fontSize: 12,
    color: '#1e40af',
    lineHeight: 17,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#4b5563',
    marginBottom: 4,
  },
  readOnlyBox: {
    height: 44,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 10,
    backgroundColor: '#f3f4f6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  readOnlyText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#4b5563',
  },
  protocolRow: {
    flexDirection: 'row',
    height: 44,
    gap: 4,
  },
  protocolBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f9fafb',
  },
  protocolBtnActive: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  protocolText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#374151',
    textTransform: 'uppercase',
  },
  protocolTextActive: {
    color: '#ffffff',
  },
  warnHintText: {
    fontSize: 11,
    color: '#b45309',
    backgroundColor: '#fffbeb',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  urlPreviewBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 10,
    gap: 2,
  },
  urlPreviewLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
  },
  urlPreviewValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },
  urlActiveValue: {
    fontSize: 11,
    color: '#2563eb',
    fontWeight: '600',
  },
  errorText: {
    fontSize: 12,
    color: '#dc2626',
    fontWeight: '600',
  },
  disconnectBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#fca5a5',
    backgroundColor: '#fef2f2',
    justifyContent: 'center',
    alignItems: 'center',
  },
  disconnectBtnText: {
    color: '#dc2626',
    fontSize: 13,
    fontWeight: '700',
  },
  topicsBox: {
    backgroundColor: '#f9fafb',
    padding: 10,
    borderRadius: 8,
    gap: 4,
    marginTop: 4,
  },
  topicLine: {
    fontSize: 11,
    color: '#4b5563',
  },
  lastMsgBox: {
    backgroundColor: '#eff6ff',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#bfdbfe',
    gap: 2,
  },
  input: {
    height: 44,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
    color: '#111827',
    backgroundColor: '#f9fafb',
  },
  primaryBtn: {
    backgroundColor: '#2563eb',
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  itemCard: {
    backgroundColor: '#f9fafb',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    gap: 6,
  },
  itemTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
  },
  itemMeta: {
    fontSize: 12,
    color: '#6b7280',
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  revenueHero: {
    backgroundColor: '#2563eb',
    borderRadius: 14,
    padding: 20,
    alignItems: 'center',
    gap: 4,
  },
  revenueHeroLabel: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 13,
    fontWeight: '600',
  },
  revenueHeroVal: {
    color: '#ffffff',
    fontSize: 40,
    fontWeight: '800',
  },
  revenueHeroTrend: {
    color: '#bfdbfe',
    fontSize: 12,
    fontWeight: '600',
  },
  revRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  revAmount: {
    fontSize: 15,
    fontWeight: '800',
    color: '#16a34a',
  },
  resolveBtn: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  resolveBtnText: {
    color: '#15803d',
    fontSize: 12,
    fontWeight: '700',
  },
});
